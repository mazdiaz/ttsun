<script lang="ts">
	import Icon from '$lib/ui/Icon.svelte';
	import { onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import BookCover from './BookCover.svelte';
	import { prepareCover } from './cover-image';
	import { storageError, type Collection, type CollectionsDatabase } from './database';
	import { filterLibrary, readingProgress, readLibraryPreferences, saveLibraryPreferences, SORT_OPTIONS, type LibraryCollection, type LibrarySort, type LibraryView } from './library';
	import { deleteCollection, renameCollection, setCover } from './management';

	let { database, collections, lastImportedId, onChange }: {
		database: CollectionsDatabase;
		collections: LibraryCollection[];
		lastImportedId?: string;
		onChange: (id: string, collection?: Collection) => void;
	} = $props();

	let search = $state('');
	let sort = $state<LibrarySort>('imported');
	let view = $state<LibraryView>('grid');
	let visibleCollections = $derived(filterLibrary(collections, search, sort));
	let dialog: HTMLDialogElement;
	let opener: HTMLButtonElement | undefined;
	let searchInput = $state<HTMLInputElement>();
	let deleteButton = $state<HTMLButtonElement>();
	let cancelDeleteButton = $state<HTMLButtonElement>();
	let selectedId = $state<string>();
	let selected = $derived(collections.find((collection) => collection.id === selectedId));
	let coverId = $derived(selected?.hasCover ? selected.id : undefined);
	let coverRevision = $derived(selected?.coverRevision);
	let title = $state('');
	let coverUrl = $state('');
	let recentCover = $state.raw<{ id: string; revision: number | undefined; blob: Blob }>();
	let confirmDeletion = $state(false);
	let busy = $state(false);
	let error = $state('');
	let notice = $state('');

	onMount(() => {
		const saved = readLibraryPreferences();
		sort = saved.sort;
		view = saved.view;
	});

	function changeView(value: LibraryView) {
		view = value;
		saveLibraryPreferences({ sort, view });
	}

	function changeSort(value: string) {
		const next = SORT_OPTIONS.find(([key]) => key === value)?.[0];
		if (!next) return;
		sort = next;
		saveLibraryPreferences({ sort, view });
	}

	$effect(() => {
		if (selectedId && !selected && dialog?.open) dialog.close();
	});

	$effect(() => {
		if (lastImportedId) search = '';
	});

	$effect(() => {
		const id = coverId;
		const revision = coverRevision;
		const connection = database;
		coverUrl = '';
		if (!id) return;
		if (recentCover?.id === id && recentCover.revision === revision) {
			const url = URL.createObjectURL(recentCover.blob);
			coverUrl = url;
			return () => URL.revokeObjectURL(url);
		}
		let active = true;
		let url: string | undefined;
		void connection.get('covers', id).then((record) => {
			if (active && record) {
				url = URL.createObjectURL(record.blob);
				coverUrl = url;
			}
		}).catch(() => { if (active) error = 'Could not load the saved cover.'; });
		return () => {
			active = false;
			if (url) URL.revokeObjectURL(url);
		};
	});

	function openManager(collection: Collection, button: HTMLButtonElement) {
		selectedId = collection.id;
		opener = button;
		title = collection.title;
		confirmDeletion = false;
		error = '';
		notice = '';
		dialog.showModal();
	}

	function restoreFocus() {
		selectedId = undefined;
		if (opener?.isConnected) opener.focus();
		else if (searchInput?.isConnected) searchInput.focus();
		else document.getElementById('import-jiten-csv')?.focus();
		opener = undefined;
	}

	async function showDeletion() {
		confirmDeletion = true;
		await tick();
		cancelDeleteButton?.focus();
	}

	async function cancelDeletion() {
		confirmDeletion = false;
		await tick();
		deleteButton?.focus();
	}

	async function manage(
		change: (id: string) => Promise<Collection | void>,
		failure: string | ((cause: unknown) => string),
		success = ''
	) {
		if (!selected || busy) return;
		const id = selected.id;
		busy = true;
		error = '';
		notice = '';
		try {
			const saved = await change(id);
			if (!saved?.hasCover && recentCover?.id === id) recentCover = undefined;
			onChange(id, saved || undefined);
			notice = success;
		} catch (cause) {
			error = storageError(cause, typeof failure === 'string' ? failure : failure(cause));
		} finally {
			busy = false;
		}
	}

	function saveTitle() {
		if (!title.trim()) {
			error = 'Enter a collection title.';
			return;
		}
		void manage((id) => renameCollection(database, id, title), 'Could not rename the collection.', 'Title saved.');
	}

	function chooseCover(file: File) {
		let prepared = false;
		void manage(async (id) => {
			const image = await prepareCover(file);
			prepared = true;
			const saved = await setCover(database, id, image);
			recentCover = { id, revision: saved.coverRevision, blob: image.blob };
			return saved;
		}, (cause) => !prepared && cause instanceof Error ? cause.message : 'Could not save the cover.', 'Cover saved.');
	}
</script>

{#if collections.length}
	<div class="shelf-tools">
		<div class="search-field">
			<label class="visually-hidden" for="collection-search">Search collections</label>
			<input id="collection-search" type="search" placeholder="Search collections" bind:value={search} bind:this={searchInput} />
		</div>
		<div class="display-tools">
			<label class="visually-hidden" for="collection-sort">Sort collections</label>
			<select id="collection-sort" value={sort} onchange={(event) => changeSort(event.currentTarget.value)}>
				{#each SORT_OPTIONS as [value, label]}<option {value}>{label}</option>{/each}
			</select>
			<div class="view-toggle" role="group" aria-label="Library view">
				<button type="button" aria-label="Grid view" aria-pressed={view === 'grid'} onclick={() => changeView('grid')}><Icon name="grid" size={16} /><span class="visually-hidden">Grid</span></button>
				<button type="button" aria-label="List view" aria-pressed={view === 'list'} onclick={() => changeView('list')}><Icon name="list" size={16} /><span class="visually-hidden">List</span></button>
			</div>
		</div>
	</div>

	{#if !visibleCollections.length}<p class="empty-search" role="status">No matching collections.</p>{/if}
	<ul class="collections" class:list-view={view === 'list'} aria-label="Collections" data-sveltekit-reload>
		{#each visibleCollections as collection (collection.id)}
			{@const progress = readingProgress(collection)}
			<li>
				<a class="book-link" href="{base}/reader/?{new URLSearchParams({ id: collection.id })}" aria-label={collection.title}>
					<div class="cover-frame"><BookCover {database} {collection} localCover={recentCover?.id === collection.id ? recentCover : undefined} /></div>
					<span class="book-title" dir="auto">{collection.title}</span>
				</a>
				<div class="book-details">
					<div class="book-meta">
						<small>{collection.counts.sentence} {collection.counts.sentence === 1 ? 'sentence' : 'sentences'} · {collection.counts.vocabulary} {collection.counts.vocabulary === 1 ? 'word' : 'words'}</small>
						{#if progress}
							<progress value={progress.entry} max={progress.count} aria-label="Saved position for {collection.title}"></progress>
							<small>{progress.label}</small>
						{:else}
							<progress value={0} max={1} aria-label="Not started"></progress>
							<small>Not started</small>
						{/if}
					</div>
					<button class="book-menu icon-button" type="button" aria-label="Manage {collection.title}" aria-haspopup="dialog" title="Manage collection" disabled={busy} onclick={(event) => openManager(collection, event.currentTarget)}><Icon name="more" size={20} /></button>
				</div>
			</li>
		{/each}
	</ul>
{/if}

<dialog bind:this={dialog} aria-labelledby="manage-heading" onclose={restoreFocus} oncancel={(event) => { if (busy) event.preventDefault(); }}>
	<div class="manage-header">
		<h3 id="manage-heading">Manage collection</h3>
		<button type="button" aria-label="Close collection settings" disabled={busy} onclick={() => dialog.close()}>Close</button>
	</div>
	{#if selected}
		<div class="manage-panel">
			{#if selected.jitenDeckId}<p class="muted">Source: <a href={"https://jiten.moe/decks/media/"+selected.jitenDeckId+"/detail"} target="_blank" rel="noopener noreferrer">Jiten</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a></p>{/if}
			<form onsubmit={(event) => { event.preventDefault(); saveTitle(); }}>
				<label for="collection-title">Collection title</label>
				<div class="actions">
					<input id="collection-title" bind:value={title} disabled={busy} required />
					<button class="primary" type="submit" disabled={busy}>Save title</button>
				</div>
			</form>
			<div class="cover">
				{#if coverUrl}<img src={coverUrl} alt="Custom cover preview" />{/if}
				<label for="collection-cover">Custom cover</label>
				<div class="actions">
					<input id="collection-cover" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onchange={(event) => {
						const file = event.currentTarget.files?.[0];
						event.currentTarget.value = '';
						if (file) chooseCover(file);
					}} />
					{#if selected.hasCover}
						<button type="button" disabled={busy} onclick={() => manage((id) => setCover(database, id), 'Could not remove the cover.', 'Cover removed.')}>Remove cover</button>
					{/if}
				</div>
			</div>
			{#if confirmDeletion}
				<p>Permanently delete <strong>{selected.title}</strong> and its saved reading positions from this browser?</p>
				<div class="actions">
					<button type="button" bind:this={cancelDeleteButton} disabled={busy} onclick={cancelDeletion}>Cancel deletion</button>
					<button class="danger" type="button" disabled={busy} onclick={() => manage((id) => deleteCollection(database, id), 'Could not delete the collection.')}>Permanently delete</button>
				</div>
			{:else}
				<button class="danger" type="button" bind:this={deleteButton} disabled={busy} onclick={showDeletion}>Delete collection</button>
			{/if}
			{#if error}<p role="alert">{error}</p>{/if}
			{#if notice}<p role="status">{notice}</p>{/if}
		</div>
	{/if}
</dialog>

<style>
	.shelf-tools, .display-tools, .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 0.55rem; }
	.shelf-tools { justify-content: space-between; margin-bottom: 1.4rem; }
	.search-field { flex: 0 1 19rem; min-width: 0; }
	input[type='search'] { width: 100%; }
	.view-toggle { display: inline-flex; }
	.view-toggle button + button { margin-inline-start: -1px; }
	.view-toggle button:focus-visible { z-index: 1; }
	.view-toggle button:first-child { border-start-end-radius: 0; border-end-end-radius: 0; }
	.view-toggle button:last-child { border-start-start-radius: 0; border-end-start-radius: 0; }
	.view-toggle button[aria-pressed='true'] { background: var(--selected); color: var(--text); }
	.empty-search { padding-block: 2rem; color: var(--muted); }
	.collections {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(9.4rem, 100%), 11rem));
		gap: 1.75rem clamp(1rem, 2.4vw, 2rem);
		padding: 0;
		margin: 0;
		list-style: none;
	}
	.collections li { min-width: 0; }
	.book-link { display: grid; gap: 0.52rem; color: var(--text); text-decoration: none; }
	.book-link:hover .book-title { text-decoration: underline; }
	.book-title {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		overflow-wrap: anywhere;
		font-size: 0.95rem;
		font-weight: 650;
	}
	.book-details { display: flex; justify-content: space-between; align-items: start; gap: 0.25rem; margin-top: 0.27rem; }
	.book-meta { display: grid; gap: 0.2rem; min-width: 0; flex: 1; color: var(--muted); }
	.book-meta small { font-size: 0.78rem; overflow-wrap: anywhere; }
	.book-meta progress { width: 100%; height: 4px; accent-color: var(--link); }
	.book-menu { min-height: 36px; min-width: 36px; color: var(--link); border-color: var(--border); }
	.list-view { display: block; }
	.list-view li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(8rem, 0.6fr);
		align-items: center;
		gap: 0.5rem;
		border-bottom: 1px solid var(--border);
		padding-block: 0.65rem;
	}
	.list-view .book-link { display: flex; align-items: center; min-width: 0; gap: 0.7rem; }
	.list-view .cover-frame { flex: 0 0 2.6rem; --cover-title-size: 0.36rem; }
	.list-view .book-details { margin: 0; }
	.manage-header { display: flex; justify-content: space-between; align-items: center; gap: 0.35rem; }
	.manage-header h3 { margin: 0; }
	.manage-panel { display: grid; gap: 20px; margin-top: 20px; }
	.manage-panel form, .manage-panel .cover { padding-bottom: 20px; border-bottom: 1px solid var(--border); }
	.manage-header h3 { font-family: var(--serif); font-size: 1.4rem; font-weight: 500; }
	.manage-panel > button { justify-self: start; }
	.manage-panel label { display: block; margin-bottom: 0.25rem; }
	.manage-panel input { max-width: 100%; }
	.manage-panel input:not([type='file']) { flex: 1 1 11rem; min-width: 0; }
	.manage-panel p { margin: 0; }
	.cover img { display: block; width: auto; height: auto; max-width: 5rem; max-height: 7.5rem; margin-bottom: 0.35rem; }
	@media (max-width: 30rem) {
		.shelf-tools { align-items: stretch; }
		.search-field { flex: 1 0 100%; }
		.collections { grid-template-columns: repeat(2, minmax(0, 1fr)); }
		.list-view li { grid-template-columns: minmax(0, 1fr); }
		.list-view .book-details { padding-inline-start: 3.3rem; }
	}
</style>

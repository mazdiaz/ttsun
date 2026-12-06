<script lang="ts">
	import Icon from '$lib/ui/Icon.svelte';
	import ActionMenu from '$lib/ui/ActionMenu.svelte';
	import { onMount, tick, onDestroy, type Snippet } from 'svelte';
	import { base } from '$app/paths';
	import BookCover from './BookCover.svelte';
	import { prepareCover } from './cover-image';
	import { storageError, type Collection, type CollectionsDatabase } from './database';
	import { filterLibrary, searchLibrary, groupLibrary, seriesPartLabel, readingProgress, readLibraryPreferences, saveLibraryPreferences, SORT_OPTIONS, type LibraryCollection, type LibrarySort, type LibraryView, type ShelfItem } from './library';
	import { loadJitenDetail, preferredCover, seriesMetadata, seriesTitle } from '$lib/importing/jiten';
	import { deleteCollection, deleteCollections, renameCollection, setCover, updateJitenDetails } from './management';

	let { database, collections, lastImportedId, feedback, onChange, onBatchDelete }: {
		database: CollectionsDatabase;
		collections: LibraryCollection[];
		lastImportedId?: string;
		feedback: Snippet;
		onChange: (id: string, collection?: Collection) => void;
		onBatchDelete: (ids: string[]) => void;
	} = $props();

	let search = $state('');
	let volumeSearch = $state('');
	let sort = $state<LibrarySort>('imported');
	let view = $state<LibraryView>('grid');
	let orderedCollections = $derived(filterLibrary(collections, '', sort));
	let visibleCollections = $derived(searchLibrary(orderedCollections, search));
	let groupSeries = $state(true);
	let activeSeriesId = $state<number>();
	let allShelfItems = $derived(groupLibrary(orderedCollections));
	let matchingIds = $derived(new Set(visibleCollections.map(book => book.id)));
	let shelfItems = $derived(allShelfItems.filter(item =>
		item.kind === 'series' ? item.members.some(book => matchingIds.has(book.id)) : matchingIds.has(item.collection.id)));
	let activeSeries = $derived(allShelfItems.find(item => item.kind === 'series' && item.id === activeSeriesId));
	let displayedCollections = $derived(activeSeries?.kind === 'series' ? searchLibrary(activeSeries.members, volumeSearch, false) : visibleCollections);
	let backButton = $state<HTMLButtonElement>();
	let selecting = $state(false);
	let chosen = $state.raw<Set<string>>(new Set());
	let selectedBooks = $derived(collections.filter(book=>chosen.has(book.id)));
	let visibleIds = $derived(displayedCollections.map(book=>book.id));
	let batchDialog = $state<HTMLDialogElement>();
	let selectButton = $state<HTMLButtonElement>();
	let batchDeleteButton = $state<HTMLButtonElement>();
	let batchCancelButton = $state<HTMLButtonElement>();
	let confirmedBooks = $state.raw<{id:string;title:string}[]>([]);
	let batchBusy = $state(false);
	let batchError = $state('');
	let batchNotice = $state('');
	function setChosen(ids:readonly string[],checked:boolean) {
		const next=new Set(chosen);
		for(const id of ids) { if(checked) next.add(id); else next.delete(id); }
		chosen=next;
	}
	function selectSeries(input: HTMLInputElement, members: LibraryCollection[]) {
		const visible = members.filter(book => matchingIds.has(book.id));
		setChosen(visible.map(book => book.id), !visible.every(book => chosen.has(book.id)));
		input.checked = members.every(book => chosen.has(book.id));
		input.indeterminate = !input.checked && members.some(book => chosen.has(book.id));
	}

	async function openSeries(series: Extract<ShelfItem, { kind: 'series' }>) {
		volumeSearch = '';
		activeSeriesId = series.id;
		await tick();
		backButton?.focus();
		window.scrollTo(0, 0);
	}

	async function closeSeries() {
		const id = activeSeriesId;
		activeSeriesId = undefined;
		await tick();
		(document.getElementById('series-' + id) ?? searchInput)?.focus();
	}
	function leaveSelection() { selecting=false; chosen=new Set(); batchError=''; }
	function toggleSelection() {
		if(selecting) leaveSelection();
		else {selecting=true;batchNotice='';batchError='';}
	}
	async function reviewBatch() {
		if(!selectedBooks.length || batchBusy) return;
		confirmedBooks=selectedBooks.map(({id,title})=>({id,title}));
		batchError='';
		batchDialog?.showModal();
		await tick();batchCancelButton?.focus();
	}
	function closeBatch() {
		confirmedBooks=[];
		batchError='';
		if(batchDeleteButton?.isConnected) batchDeleteButton.focus();
		else selectButton?.focus();
	}
	async function removeBatch() {
		if(batchBusy || !confirmedBooks.length) return;
		const ids=confirmedBooks.map(book=>book.id);
		batchBusy=true;batchError='';
		try {
			await deleteCollections(database,ids);
			if(recentCover && ids.includes(recentCover.id)) recentCover=undefined;
			onBatchDelete(ids);
			leaveSelection();
			batchNotice='Deleted '+ids.length+' '+(ids.length===1?'collection.':'collections.');
			batchDialog?.close();
			await tick();
			if(selectButton?.isConnected) selectButton.focus();
			else document.getElementById('library-import')?.focus();
		} catch(cause) {batchError=storageError(cause,'Could not delete the selected collections. Nothing was deleted.');}
		finally {batchBusy=false;}
	}
	let refreshRequest:AbortController|undefined;
	onDestroy(()=>refreshRequest?.abort());
	function changeGrouping(value:boolean) {
		groupSeries=value;activeSeriesId=undefined;
		try {localStorage.setItem('ttsun:group-series-v1',value?'1':'0');} catch { /* Session fallback. */ }
	}
	$effect(()=>{if(activeSeriesId!==undefined && !activeSeries) activeSeriesId=undefined;});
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
		try {groupSeries=localStorage.getItem('ttsun:group-series-v1')!=='0';} catch { /* Default grouping. */ }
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
		else document.getElementById('library-import')?.focus();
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

	function refreshJitenDetails() {
		const source=selected;
		if(!source?.jitenDeckId || busy) return;
		const deckId=source.jitenDeckId;
		const request=new AbortController();refreshRequest=request;
		void manage(async id=>{
			try {
				const signal=AbortSignal.any([request.signal,AbortSignal.timeout(30000)]);
				const detail=await loadJitenDetail(deckId,signal);
				const series=seriesMetadata(detail.deck,detail.parent)??(detail.total?{id:detail.deck.id,title:detail.deck.title}:undefined);
				const image=source.hasCover?undefined:await preferredCover(detail.deck,detail.parent,signal);
				signal.throwIfAborted();
				const saved=await updateJitenDetails(database,id,deckId,seriesTitle(series,detail.deck.title),series,image);
				title=saved.title;
				return saved;
			} finally {if(refreshRequest===request) refreshRequest=undefined;}
		},cause=>cause instanceof Error?cause.message:'Could not refresh Jiten details.','Jiten details refreshed.');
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
	{#if activeSeries?.kind === 'series'}
		<div class="series-heading">
			<button class="quiet back-to-library" type="button" bind:this={backButton} onclick={closeSeries}><Icon name="back" size={16} /> Back to library</button>
			<div class="series-identity">
				<div class="series-header-cover"><BookCover {database} collection={{...activeSeries.cover, title: activeSeries.title}} localCover={recentCover?.id === activeSeries.cover.id ? recentCover : undefined} /></div>
				<div class="series-header-info">
					<h2 class="heading" id="library-heading" dir="auto">{activeSeries.title}</h2>
					<small>{activeSeries.members.length} imported {activeSeries.members.length === 1 ? 'collection' : 'collections'}</small>
				</div>
			</div>
		</div>
	{:else}
		<header class="shelf-heading">
			<h2 class="heading" id="library-heading">Your library</h2>
			<small>
				{#if groupSeries}{shelfItems.length} {shelfItems.length === 1 ? 'shelf item' : 'shelf items'} · {/if}
				{visibleCollections.length} {visibleCollections.length === 1 ? 'collection' : 'collections'}
			</small>
		</header>
	{/if}
	{@render feedback()}

	<div class="shelf-tools" class:series-tools={activeSeries !== undefined}>
		{#if activeSeries}<h3 class="section-heading">Volumes</h3>{/if}
		<div class="search-field">
			{#if activeSeries}
				<label class="visually-hidden" for="volume-search">Search volumes</label>
				<input id="volume-search" type="search" placeholder="Search volumes" bind:value={volumeSearch} bind:this={searchInput} />
			{:else}
				<label class="visually-hidden" for="collection-search">Search collections</label>
				<input id="collection-search" type="search" placeholder="Search collections" bind:value={search} bind:this={searchInput} />
			{/if}
		</div>
		{#if activeSeries}
			<small class="volume-order">Volume order</small>
		{:else}
			<div class="sort-control">
				<label class="visually-hidden" for="collection-sort">Sort collections</label>
				<select id="collection-sort" value={sort} onchange={(event) => changeSort(event.currentTarget.value)}>
					{#each SORT_OPTIONS as [value, label]}<option {value}>{label}</option>{/each}
				</select>
				<Icon name="chevron" size={16} />
			</div>
			<div class="group-control">
				<ActionMenu id="library-grouping" label={groupSeries ? 'Grouped' : 'Flat'} accessibleLabel={groupSeries ? 'Grouped series' : 'Flat library'} items={[
					{ label: 'Grouped by series', description: 'Show related volumes together', checked: groupSeries, action: () => changeGrouping(true) },
					{ label: 'Flat library', description: 'Show every collection separately', checked: !groupSeries, action: () => changeGrouping(false) }
				]} />
			</div>
		{/if}
		<button class="select-toggle" type="button" bind:this={selectButton} aria-pressed={selecting}
			aria-label={selecting ? 'Done selecting' : 'Select'} disabled={busy || batchBusy} onclick={toggleSelection}>{selecting ? 'Done' : 'Select'}</button>
		<div class="view-toggle" role="group" aria-label="Library view">
			<button type="button" aria-label="Grid view" aria-pressed={view === 'grid'} onclick={() => changeView('grid')}><Icon name="grid" /></button>
			<button type="button" aria-label="List view" aria-pressed={view === 'list'} onclick={() => changeView('list')}><Icon name="list" /></button>
		</div>
	</div>

	{#if selecting}
		<div class="batch-toolbar" role="group" aria-label="Batch actions">
			<span role="status">{selectedBooks.length} selected</span>
			<small>Selections stay across search and series.</small>
			<button type="button" class="select-visible" disabled={!visibleIds.length || visibleIds.every(id => chosen.has(id)) || batchBusy} onclick={() => setChosen(visibleIds, true)}>Select all visible</button>
			<button type="button" class="clear-selection" aria-label="Clear selection" disabled={!selectedBooks.length || batchBusy} onclick={() => { chosen = new Set(); }}>
				<span class="clear-wide">Clear selection</span><span class="clear-narrow">Clear</span>
			</button>
			<button type="button" class="danger delete-selected" bind:this={batchDeleteButton} disabled={!selectedBooks.length || batchBusy} onclick={reviewBatch}>Delete selected</button>
		</div>
	{/if}
	{#if !displayedCollections.length}
		<p class="empty-search" role="status">{activeSeries ? 'No matching volumes.' : 'No matching collections.'}</p>
	{/if}
	{#snippet book(collection: LibraryCollection)}
		{@const progress = readingProgress(collection)}
		{@const insideSeries = activeSeriesId !== undefined && collection.jitenSeries?.id === activeSeriesId}
		<li class:batch-selected={selecting && chosen.has(collection.id)}>
			{#if selecting}
				<label class="select-book"><input type="checkbox" aria-label={'Select ' + collection.title} checked={chosen.has(collection.id)} onchange={event => setChosen([collection.id], event.currentTarget.checked)} /></label>
			{/if}
			<a class="book-link" href="{base}/reader/?{new URLSearchParams({ id: collection.id })}" aria-label={collection.title} title={collection.title}
				onclick={event => { if (selecting) { event.preventDefault(); setChosen([collection.id], !chosen.has(collection.id)); } }}>
				<div class="cover-frame"><BookCover {database} {collection} generatedTitle={insideSeries && collection.jitenSeries?.partTitle ? seriesPartLabel(collection) : undefined} localCover={recentCover?.id === collection.id ? recentCover : undefined} /></div>
				<div class="book-description">
					<span class="book-title" dir="auto">{insideSeries ? seriesPartLabel(collection) : collection.title}</span>
					<small>{collection.counts.vocabulary} {collection.counts.vocabulary === 1 ? 'word' : 'words'}{#if collection.counts.sentence} · {collection.counts.sentence} {collection.counts.sentence === 1 ? 'sentence' : 'sentences'}{/if}</small>
				</div>
			</a>
			<div class="book-progress">
				{#if progress}
					<progress value={progress.entry} max={progress.count} aria-label="Saved position for {collection.title}"></progress>
					<small>{progress.label}</small>
				{:else}
					<progress value={0} max={1} aria-label="Not started"></progress>
					<small>Not started</small>
				{/if}
			</div>
			{#if !selecting}
				<button class="book-menu icon-button quiet" type="button" aria-label="Manage {collection.title}" aria-haspopup="dialog" title="Manage collection" disabled={busy} onclick={event => openManager(collection, event.currentTarget)}><Icon name="more" /></button>
			{/if}
		</li>
	{/snippet}
	<ul class="collections" class:list-view={view === 'list'} class:selecting-view={selecting} aria-label="Collections" data-sveltekit-reload>
		{#if groupSeries && activeSeriesId === undefined}
			{#each shelfItems as item (item.key)}
				{#if item.kind === 'book'}
					{@render book(item.collection)}
				{:else}
					{@const picked = item.members.filter(book => chosen.has(book.id)).length}
					<li class="series-card" class:batch-selected={selecting && picked === item.members.length}>
						{#if selecting}
							<label class="select-book"><input type="checkbox" aria-label={'Select visible collections in ' + item.title}
								checked={picked === item.members.length} indeterminate={picked > 0 && picked < item.members.length}
								onchange={event => selectSeries(event.currentTarget, item.members)} /></label>
						{/if}
						<button id={'series-' + item.id} type="button" class="series-link" aria-label={'Open series ' + item.title} onclick={() => openSeries(item)}>
							<div class="cover-frame"><BookCover {database} collection={{...item.cover, title: item.title}} localCover={recentCover?.id === item.cover.id ? recentCover : undefined} /></div>
							<span class="book-description">
								<span class="book-title" dir="auto">{item.title}</span>
								<small>{item.members.length} imported {item.members.length === 1 ? 'collection' : 'collections'}</small>
							</span>
						</button>
						<div class="book-progress series-progress"><small>{selecting && picked ? picked + ' of ' + item.members.length + ' selected' : 'Open series'}</small></div>
					</li>
				{/if}
			{/each}
		{:else}
			{#each displayedCollections as collection (collection.id)}{@render book(collection)}{/each}
		{/if}
	</ul>
{/if}

{#if batchNotice}<p role="status" class="muted">{batchNotice}</p>{/if}
<dialog class="batch-dialog" bind:this={batchDialog} aria-labelledby="batch-delete-heading" onclose={closeBatch} oncancel={event => { if (batchBusy) event.preventDefault(); }}>
	<h3 id="batch-delete-heading">Delete {confirmedBooks.length} {confirmedBooks.length === 1 ? 'collection' : 'collections'}?</h3>
	<p>This permanently removes the following local {confirmedBooks.length === 1 ? 'collection' : 'collections'}.</p>
	<ul class="delete-review">{#each confirmedBooks as book (book.id)}<li dir="auto">{book.title}</li>{/each}</ul>
	<p>Vocabulary, sentences, covers, bookmarks and reading progress will be removed for the listed collections.</p>
	<p class="muted">Restore from a backup to recover deleted collections.</p>
	{#if batchError}<p role="alert">{batchError}</p>{/if}
	<div class="actions">
		<button type="button" bind:this={batchCancelButton} disabled={batchBusy} onclick={()=>batchDialog?.close()}>Cancel deletion</button>
		<button type="button" class="delete-confirm" disabled={batchBusy} onclick={removeBatch}>{batchBusy ? 'Deleting…' : 'Delete ' + confirmedBooks.length + (confirmedBooks.length === 1 ? ' collection' : ' collections')}</button>
	</div>
</dialog>

<dialog bind:this={dialog} aria-labelledby="manage-heading" onclose={restoreFocus} oncancel={(event) => { if (busy) event.preventDefault(); }}>
	<div class="manage-header">
		<h3 id="manage-heading">Manage collection</h3>
		<button type="button" aria-label="Close collection settings" disabled={busy} onclick={() => dialog.close()}>Close</button>
	</div>
	{#if selected}
		<div class="manage-panel">
			{#if selected.jitenDeckId}<p class="muted">Source: <a href={"https://jiten.moe/decks/media/"+selected.jitenDeckId+"/detail"} target="_blank" rel="noopener noreferrer">Jiten</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a></p>{/if}
			{#if selected.jitenDeckId}<button type="button" disabled={busy} onclick={refreshJitenDetails}>Refresh Jiten details</button>{/if}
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
	.shelf-heading { display: grid; gap: 6px; margin-bottom: 24px; }
	.shelf-heading .heading, .series-heading .heading { font-weight: 500; overflow-wrap: anywhere; }
	.shelf-heading small, .series-header-info small { font-size: 0.8125rem; }
	.shelf-tools {
		display: grid;
		grid-template-columns: minmax(10rem, 21.5rem) minmax(0, 1fr) minmax(8rem, auto) minmax(7.25rem, auto) minmax(6.25rem, auto) auto;
		grid-template-areas: "search . sort group select view";
		gap: 12px;
		align-items: center;
		margin-bottom: 24px;
	}
	.shelf-tools.series-tools {
		grid-template-areas: "volumes volumes volumes volumes volumes volumes" "search . order . select view";
	}
	.series-tools h3 { grid-area: volumes; font: 500 1.5rem / 1.25 var(--serif); }
	.search-field { grid-area: search; min-width: 0; }
	.sort-control { grid-area: sort; display: grid; align-items: center; position: relative; min-width: 0; }
	.sort-control :global(svg) { position: absolute; inset-inline-end: 8px; pointer-events: none; color: var(--link); }
	.sort-control select { appearance: none; padding-inline-end: 26px; text-overflow: ellipsis; cursor: pointer; }
	.group-control { grid-area: group; min-width: 0; }
	.select-toggle { grid-area: select; justify-content: start; }
	.volume-order { grid-area: order; white-space: nowrap; }
	.shelf-tools :is(input, select, .select-toggle) { width: 100%; min-height: var(--touch-target); border-color: var(--border); }
	.view-toggle { grid-area: view; display: flex; background: var(--surface); border: 1px solid var(--border); border-radius: var(--control-radius); }
	.view-toggle button { min-width: var(--touch-target); min-height: var(--touch-target); padding: 0; border: 0; border-radius: var(--control-radius); color: var(--link); }
	.view-toggle button:focus-visible { z-index: 1; }
	.empty-search { padding-block: 1.5rem; color: var(--muted); }
	.batch-toolbar {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) repeat(3, auto);
		grid-template-areas: "count hint visible clear delete";
		align-items: center;
		gap: 8px 12px;
		margin: -8px 0 24px;
		padding: 8px 12px;
		border: 1px solid var(--border);
		border-radius: var(--notice-radius);
		background: var(--surface);
	}
	.batch-toolbar > span { grid-area: count; font-weight: 650; }
	.batch-toolbar small { grid-area: hint; }
	.batch-toolbar button { min-height: var(--touch-target); border-color: var(--border); }
	.select-visible { grid-area: visible; }
	.clear-selection { grid-area: clear; }
	.delete-selected { grid-area: delete; }
	.clear-narrow { display: none; }
	.select-book {
		position: absolute;
		inset-block-start: 4px;
		inset-inline-start: 4px;
		z-index: 1;
		display: grid;
		place-items: center;
		width: var(--touch-target);
		height: var(--touch-target);
		cursor: pointer;
	}
	.select-book input {
		position: relative;
		width: 20px;
		height: 20px;
		margin: 0;
		cursor: inherit;
	}
	.select-book::before { position: absolute; inset: 6px; border-radius: var(--control-radius); background: var(--surface); content: ''; }
	.batch-selected .cover-frame { outline: 2px solid var(--link); outline-offset: 2px; border-radius: 4px; }
	.collections {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(9rem, 100%), 11rem));
		gap: 8px clamp(1rem, 2vw, 1.75rem);
		padding: 0;
		margin: 0;
		list-style: none;
	}
	.collections li {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-rows: subgrid;
		grid-row: span 4;
		min-width: 0;
		margin-bottom: 12px;
	}
	.book-link, .series-link {
		grid-area: 1 / 1 / 4 / -1;
		display: grid;
		grid-template-rows: subgrid;
		min-width: 0;
		align-items: start;
		color: var(--text);
		text-decoration: none;
		text-align: start;
	}
	.series-link {
		width: 100%;
		padding: 0;
		border: 0;
		justify-content: stretch;
		background: transparent;
		font-weight: inherit;
	}
	.series-link:is(:hover, :active) { background: transparent; }
	.book-link:hover .book-title, .series-link:hover .book-title { text-decoration: underline; }
	.cover-frame { margin-inline-end: 4px; }
	.book-description { display: grid; grid-row: span 2; grid-template-rows: subgrid; min-width: 0; }
	.book-title {
		display: block;
		min-height: 2.4em;
		overflow-wrap: anywhere;
		font-size: 0.9375rem;
		font-weight: 650;
		line-height: 1.2;
	}
	.book-link .book-title { padding-inline-end: 2.4rem; }
	.selecting-view .book-title { padding-inline-end: 0; }
	.book-description small, .book-progress small { font-size: 0.75rem; overflow-wrap: anywhere; }
	.book-progress { grid-area: 4 / 1 / 5 / -1; display: grid; gap: 5px; min-width: 0; align-self: start; }
	.book-progress progress { width: 100%; height: 4px; }
	.series-progress { align-self: end; color: var(--link); }
	.book-menu {
		grid-area: 2 / 2;
		align-self: start;
		z-index: 1;
		min-width: var(--touch-target);
		min-height: var(--touch-target);
		margin-top: -10px;
		padding: 0;
		color: var(--link);
	}
	.series-heading { display: grid; justify-items: start; gap: 8px; margin-bottom: 24px; }
	.back-to-library { padding-inline-start: 0; color: var(--link); min-height: var(--touch-target); }
	.series-identity { display: flex; align-items: center; gap: 24px; width: 100%; min-width: 0; padding-bottom: 24px; border-bottom: 1px solid var(--border); }
	.series-header-cover { flex: 0 0 120px; width: 120px; min-width: 0; }
	.series-header-info { display: grid; gap: 10px; flex: 1; min-width: 0; }
	.series-link .cover-frame { box-shadow: 4px 4px 0 var(--border), 8px 8px 0 var(--control-border); border-radius: 4px; }
	.list-view { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0; }
	.list-view li {
		grid-row: auto;
		grid-template-columns: minmax(0, 1fr) minmax(7rem, 22%) var(--touch-target);
		grid-template-rows: auto;
		align-items: center;
		gap: 8px 24px;
		margin: 0;
		padding-block: 8px;
		border-bottom: 1px solid var(--border);
	}
	.list-view :is(.book-link, .series-link) {
		grid-area: 1 / 1;
		grid-template: auto / 48px minmax(0, 1fr);
		gap: 16px;
		align-items: center;
	}
	.list-view .book-title { min-height: 0; padding: 0; }
	.list-view .book-description { grid-row: auto; grid-template-rows: auto auto; gap: 6px; }
	.list-view .book-menu { grid-area: 1 / 3; margin: 0; }
	.list-view .book-progress { grid-area: 1 / 2; align-self: center; }
	.list-view.selecting-view li { padding-inline-start: calc(var(--touch-target) + 8px); }
	.list-view .select-book { inset-block: 50% auto; inset-inline-start: 0; transform: translateY(-50%); }
	.list-view .cover-frame { margin-inline-end: 0; box-shadow: none; }
	.actions { display: flex; align-items: center; flex-wrap: wrap; gap: 0.55rem; }
	.batch-dialog { width: min(calc(100% - 1.5rem), 34rem); padding: 24px; }
	.batch-dialog h3 { margin: 0; font: 500 1.75rem / 1.2 var(--serif); }
	.batch-dialog .actions { justify-content: end; margin-top: 24px; }
	.batch-dialog button { min-height: var(--touch-target); }
	.delete-confirm { background: var(--danger); border-color: var(--danger); color: var(--on-accent); }
	.delete-confirm:is(:hover, :active):not(:disabled) { background: color-mix(in srgb, var(--danger) 94%, var(--text)); }
	.delete-review { display: grid; gap: 12px; max-height: 35dvh; overflow: auto; overflow-wrap: anywhere; list-style: none; padding: 16px 0; border-block: 1px solid var(--border); }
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
	@media (max-width: 45rem) {
		.shelf-tools:not(.series-tools) {
			display: flex;
			flex-wrap: wrap;
			gap: 10px 8px;
		}
		.shelf-tools:not(.series-tools) .search-field { flex: 1 0 calc(100% - 98px); }
		.shelf-tools:not(.series-tools) .view-toggle { order: 1; }
		.shelf-tools :is(.sort-control, .group-control, .select-toggle) {
			order: 2;
			flex: 1 1 0;
			min-width: 0;
		}
		.shelf-tools .sort-control { flex-grow: 1.18; }
		.shelf-tools:not(.series-tools) .select-toggle { flex-grow: 0.76; width: auto; }
		.shelf-tools.series-tools {
			grid-template-columns: minmax(0, 1fr) auto;
			grid-template-areas: "volumes select" "search view";
		}
		.series-tools .volume-order { display: none; }
		.series-tools .select-toggle { min-width: 5.5rem; }
		.shelf-heading { margin-bottom: 16px; }
		.batch-toolbar {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
			grid-template-areas: "count clear" "visible delete";
		}
		.batch-toolbar small, .clear-wide { display: none; }
		.clear-narrow { display: inline; }
		.batch-toolbar .clear-selection { justify-self: end; border-color: transparent; color: var(--link); }
	}
	@media (max-width: 30rem) {
		.collections { grid-template-columns: repeat(2, minmax(0, 1fr)); }
		.list-view { grid-template-columns: minmax(0, 1fr); }
		.list-view li { grid-template-columns: minmax(0, 1fr) var(--touch-target); grid-template-rows: auto auto; gap: 8px; }
		.list-view .book-menu { grid-area: 1 / 2; }
		.list-view .book-progress { grid-area: 2 / 1 / 3 / -1; margin-inline-start: 64px; }
		.series-identity { align-items: start; gap: 16px; }
		.series-header-cover { flex: 0 0 88px; width: 88px; }
		.series-header-info { align-self: center; }
		.series-header-info .heading { font-size: 1.5rem; }
	}
</style>

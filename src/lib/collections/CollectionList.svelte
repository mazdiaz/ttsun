<script lang="ts">
	import Icon from '$lib/ui/Icon.svelte';
	import { onMount, tick, onDestroy } from 'svelte';
	import { base } from '$app/paths';
	import BookCover from './BookCover.svelte';
	import { prepareCover } from './cover-image';
	import { storageError, type Collection, type CollectionsDatabase } from './database';
	import { filterLibrary, groupLibrary, seriesPartLabel, readingProgress, readLibraryPreferences, saveLibraryPreferences, SORT_OPTIONS, type LibraryCollection, type LibrarySort, type LibraryView } from './library';
	import { loadJitenDetail, preferredCover, seriesMetadata, seriesTitle } from '$lib/importing/jiten';
	import { deleteCollection, deleteCollections, renameCollection, setCover, updateJitenDetails } from './management';

	let { database, collections, lastImportedId, onChange, onBatchDelete }: {
		database: CollectionsDatabase;
		collections: LibraryCollection[];
		lastImportedId?: string;
		onChange: (id: string, collection?: Collection) => void;
		onBatchDelete: (ids: string[]) => void;
	} = $props();

	let search = $state('');
	let sort = $state<LibrarySort>('imported');
	let view = $state<LibraryView>('grid');
	let visibleCollections = $derived(filterLibrary(collections, search, sort));
	let groupSeries = $state(true);
	let activeSeriesId = $state<number>();
	let shelfItems = $derived(groupLibrary(visibleCollections));
	let activeSeries = $derived(shelfItems.find(item=>item.kind==='series' && item.id===activeSeriesId));
	let displayedCollections = $derived(activeSeries?.kind==='series'?activeSeries.members:visibleCollections);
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
			else document.getElementById('import-jiten-csv')?.focus();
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
	<div class="shelf-tools">
		<div class="search-field">
			<label class="visually-hidden" for="collection-search">Search collections</label>
			<input id="collection-search" type="search" placeholder="Search collections" bind:value={search} bind:this={searchInput} />
		</div>
		<div class="display-tools">
			<button type="button" bind:this={selectButton} aria-pressed={selecting} disabled={busy || batchBusy} onclick={toggleSelection}>{selecting?'Done selecting':'Select'}</button>
			<label class="group-control"><input type="checkbox" checked={groupSeries} onchange={event=>changeGrouping(event.currentTarget.checked)}/> Group series</label>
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

	{#if selecting}
		<div class="batch-toolbar" role="group" aria-label="Batch actions">
			<span role="status">{selectedBooks.length} selected</span>
			<button type="button" disabled={!visibleIds.length || visibleIds.every(id=>chosen.has(id)) || batchBusy} onclick={()=>setChosen(visibleIds,true)}>Select all visible</button>
			<button type="button" disabled={!chosen.size || batchBusy} onclick={()=>{chosen=new Set();}}>Clear selection</button>
			<button type="button" class="danger" bind:this={batchDeleteButton} disabled={!selectedBooks.length || batchBusy} onclick={reviewBatch}>Delete selected</button>
		</div>
		<p class="batch-hint muted">Selection stays when you change filters or open a series. Only selected collections will be deleted.</p>
	{/if}
	{#if !visibleCollections.length}<p class="empty-search" role="status">No matching collections.</p>{/if}
	{#snippet book(collection:LibraryCollection)}
			{@const progress = readingProgress(collection)}
			{@const insideSeries = groupSeries && activeSeriesId !== undefined && collection.jitenSeries?.id === activeSeriesId}
			<li class:batch-selected={selecting && chosen.has(collection.id)}>
				{#if selecting}
					<label class="select-book"><input type="checkbox" aria-label={'Select '+collection.title} checked={chosen.has(collection.id)} onchange={event=>setChosen([collection.id],event.currentTarget.checked)}/> Select</label>
				{/if}
				<a class="book-link" href="{base}/reader/?{new URLSearchParams({ id: collection.id })}" aria-label={collection.title} title={collection.title} onclick={event=>{if(selecting){event.preventDefault();setChosen([collection.id],!chosen.has(collection.id));}}}>
					<div class="cover-frame"><BookCover {database} {collection} generatedTitle={insideSeries && collection.jitenSeries?.partTitle ? seriesPartLabel(collection) : undefined} localCover={recentCover?.id === collection.id ? recentCover : undefined} /></div>
					<span class="book-title" class:series-part-title={insideSeries} dir="auto">{insideSeries ? seriesPartLabel(collection) : collection.title}</span>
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
					<button class="book-menu icon-button" type="button" aria-label="Manage {collection.title}" aria-haspopup="dialog" title="Manage collection" disabled={busy || selecting} onclick={(event) => openManager(collection, event.currentTarget)}><Icon name="more" size={20} /></button>
				</div>
			</li>
	{/snippet}
	{#if groupSeries && activeSeries?.kind==='series'}
		<div class="series-heading">
			<button type="button" onclick={()=>{activeSeriesId=undefined;}}>Back to library</button>
			<div class="series-identity">
				<div class="series-header-cover"><BookCover {database} collection={{...activeSeries.cover,title:activeSeries.title}} localCover={recentCover?.id===activeSeries.cover.id ? recentCover : undefined} /></div>
				<div class="series-header-info">
					<h3 class="section-heading" dir="auto">{activeSeries.title}</h3>
					<small class="muted">{activeSeries.members.length} imported {activeSeries.members.length===1?'collection':'collections'}</small>
				</div>
			</div>
		</div>
	{/if}
	<ul class="collections" class:list-view={view === 'list'} aria-label="Collections" data-sveltekit-reload>
		{#if groupSeries && activeSeriesId===undefined}
			{#each shelfItems as item (item.key)}
				{#if item.kind==='book'}
					{@render book(item.collection)}
				{:else}
					<li class="series-card" class:batch-selected={selecting && item.members.some(book=>chosen.has(book.id))}>
						{#if selecting}<label class="select-book"><input type="checkbox" aria-label={'Select visible collections in '+item.title} checked={item.members.every(book=>chosen.has(book.id))} indeterminate={item.members.some(book=>chosen.has(book.id)) && !item.members.every(book=>chosen.has(book.id))} onchange={event=>setChosen(item.members.map(book=>book.id),event.currentTarget.checked)}/> Select {item.members.length}</label>{/if}
						<button type="button" class="series-link" aria-label={'Open series '+item.title} onclick={()=>{activeSeriesId=item.id;}}>
							<div class="cover-frame"><BookCover {database} collection={{...item.cover,title:item.title}} /></div>
							<span class="book-title" dir="auto">{item.title}</span>
						</button>
						<small class="muted">{item.members.length} imported {item.members.length===1?'collection':'collections'} · Series</small>
					</li>
				{/if}
			{/each}
		{:else}
			{#each displayedCollections as collection (collection.id)}{@render book(collection)}{/each}
		{/if}
	</ul>
{/if}

{#if batchNotice}<p role="status" class="muted">{batchNotice}</p>{/if}
<dialog bind:this={batchDialog} aria-labelledby="batch-delete-heading" onclose={closeBatch} oncancel={event=>{if(batchBusy)event.preventDefault();}}>
	<h3 id="batch-delete-heading">Delete selected collections?</h3>
	<p>Permanently delete these {confirmedBooks.length} collections, including their vocabulary, sentences, covers, bookmarks and reading progress, from this browser?</p>
	<ul class="delete-review">{#each confirmedBooks as book (book.id)}<li dir="auto">{book.title}</li>{/each}</ul>
	<p class="muted">This cannot be undone without a backup. Other collections are not affected.</p>
	{#if batchError}<p role="alert">{batchError}</p>{/if}
	<div class="actions">
		<button type="button" bind:this={batchCancelButton} disabled={batchBusy} onclick={()=>batchDialog?.close()}>Cancel deletion</button>
		<button type="button" class="danger" disabled={batchBusy} onclick={removeBatch}>{batchBusy?'Deleting…':'Permanently delete '+confirmedBooks.length}</button>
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
	.batch-toolbar { display:flex; align-items:center; flex-wrap:wrap; gap:8px; padding:12px; border:1px solid var(--border); border-radius:8px; }
	.batch-toolbar span { margin-inline-end:auto; font-weight:600; }
	.batch-hint { font-size:13px; margin:8px 0 16px; }
	.select-book { display:flex; align-items:center; gap:8px; min-height:44px; font-size:13px; }
	.batch-selected .cover-frame { outline:2px solid var(--link); outline-offset:3px; border-radius:4px; }
	.list-view .select-book { grid-column:1/-1; }
	.delete-review { max-height:35dvh; overflow:auto; overflow-wrap:anywhere; padding-inline-start:24px; }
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
	.group-control { display:flex; align-items:center; gap:6px; font-size:13px; white-space:nowrap; }
	.series-heading { display:grid; justify-items:start; gap:16px; margin-bottom:24px; }
	.series-identity { display:flex; align-items:center; gap:24px; width:100%; min-width:0; padding-bottom:24px; border-bottom:1px solid var(--border); }
	.series-header-cover { flex:0 0 120px; width:120px; min-width:0; }
	.series-header-info { display:grid; gap:8px; flex:1; min-width:0; }
	.series-heading h3 { margin:0; overflow-wrap:anywhere; }
	@media (max-width:30rem) {
		.series-identity { flex-direction:column; gap:12px; text-align:center; }
		.series-header-cover { flex:none; width:96px; }
		.series-header-info { width:100%; }
	}
	.series-link { display:grid; gap:0.52rem; width:100%; min-width:0; padding:0; border:0; background:none; text-align:start; color:var(--text); }
	.series-link .cover-frame { margin-inline-end:5px; box-shadow:3px 3px 0 var(--border),6px 6px 0 var(--control-border); border-radius:4px; }
	.series-card small { display:block; margin-top:6px; font-size:0.78rem; }
	.list-view .series-link { display:flex; align-items:center; gap:0.7rem; }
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
	/* The part label must never disappear behind the two-line shelf clamp. */
	.book-title.series-part-title { display:block; -webkit-line-clamp:unset; line-clamp:unset; overflow:visible; }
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

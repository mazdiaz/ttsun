<script lang="ts">
	import Icon from '$lib/ui/Icon.svelte';
	import ActionMenu from '$lib/ui/ActionMenu.svelte';
	import { onMount, tick, onDestroy, type Snippet } from 'svelte';
	import { base } from '$app/paths';
	import BookCover from './BookCover.svelte';
	import CollectionKnownStats from './CollectionKnownStats.svelte';
	import SeriesKnownStats from './SeriesKnownStats.svelte';
	import type { CollectionKnownStats as KnownStatsData } from '$lib/reader/known-words';
	import { prepareCover } from './cover-image';
	import { storageError, type Collection, type CollectionsDatabase } from './database';
	import { filterLibrary, searchLibrary, groupLibrary, groupByMediaType, seriesPartLabel, readingProgress, readLibraryPreferences, saveLibraryPreferences, SORT_OPTIONS, type LibraryCollection, type LibrarySort, type LibraryView, type ShelfItem } from './library';
	import { downloadJitenCsv, loadJitenDetail, preferredCover, seriesMetadata, seriesTitle, type JitenDeck, type JitenOptions } from '$lib/importing/jiten';
	import { createCsvImport, type CsvImportFile } from '$lib/importing/csv-import.svelte';
	import { COVER_SOURCE_LABELS, downloadVolumeCover, localCoversStatus, matchVolumeCover, searchVolumeCovers, type CoverSource, type VolumeCoverCandidate } from '$lib/importing/covers';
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
	type GroupMode = 'series' | 'media' | 'flat';
	let groupMode = $state<GroupMode>('series');
	let groupSeries = $derived(groupMode !== 'flat');
	let activeSeriesId = $state<number>();
	let allShelfItems = $derived(groupLibrary(orderedCollections));
	let matchingIds = $derived(new Set(visibleCollections.map(book => book.id)));
	let shelfItems = $derived(allShelfItems.filter(item =>
		item.kind === 'series' ? item.members.some(book => matchingIds.has(book.id)) : matchingIds.has(item.collection.id)));
	let mediaGroups = $derived(groupByMediaType(shelfItems));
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
	function changeGrouping(value: GroupMode) {
		groupMode = value;
		activeSeriesId = undefined;
		try { localStorage.setItem('ttsun:group-series-v1', value === 'flat' ? '0' : value === 'media' ? 'media' : '1'); } catch { /* Session fallback. */ }
	}
	$effect(()=>{if(activeSeriesId!==undefined && !activeSeries) activeSeriesId=undefined;});
	let dialog: HTMLDialogElement;
	let opener: HTMLButtonElement | undefined;
	let searchInput = $state<HTMLInputElement>();
	let deleteButton = $state<HTMLButtonElement>();
	let cancelDeleteButton = $state<HTMLButtonElement>();
	let selectedId = $state<string>();
	let selected = $derived(collections.find((collection) => collection.id === selectedId));
	let selectedStats = $state<KnownStatsData>();
	let selectedProgress = $derived(selected ? readingProgress(selected) : undefined);
	let coverId = $derived(selected?.hasCover ? selected.id : undefined);
	let coverRevision = $derived(selected?.coverRevision);
	let title = $state('');
	let coverUrl = $state('');
	let recentCover = $state.raw<{ id: string; revision: number | undefined; blob: Blob }>();
	let confirmDeletion = $state(false);
	let busy = $state(false);
	let error = $state('');
	let notice = $state('');
	let coverSearchAvailable = $state(false);
	let coverSearchOpen = $state(false);
	let coverSearchQuery = $state('');
	let coverSearchSource = $state<CoverSource>('auto');
	let coverSearchResults = $state.raw<VolumeCoverCandidate[]>([]);
	let coverSearchBusy = $state(false);
	let coverSearchError = $state('');
	let bulkCoverBusy = $state(false);
	let bulkCoverStatus = $state('');
	let newVolumesDialog = $state<HTMLDialogElement>();
	let newVolumesBusy = $state(false);
	let newVolumesError = $state('');
	let newVolumesStatus = $state('');
	let newVolumesParent = $state<JitenDeck>();
	let missingVolumes = $state.raw<JitenDeck[]>([]);
	let selectedNewIds = $state.raw<Set<number>>(new Set());
	let newVolumeTotal = $state(0);
	let newVolumeOrder = $state<JitenOptions['order']>(3);
	let newVolumeMinimum = $state<JitenOptions['minimum']>(0);
	let newVolumeExcludeKana = $state(false);
	let newVolumesRequest: AbortController | undefined;
	const newVolumeImporter = createCsvImport(
		() => database,
		(saved) => { onChange(saved.id, saved); }
	);
	onDestroy(() => {
		newVolumesRequest?.abort();
		newVolumeImporter.dispose();
	});

	onMount(() => {
		const saved = readLibraryPreferences();
		sort = saved.sort;
		view = saved.view;
		try {
			const storedGroup = localStorage.getItem('ttsun:group-series-v1');
			groupMode = storedGroup === '0' ? 'flat' : storedGroup === 'media' ? 'media' : 'series';
		} catch { /* Default grouping. */ }
		void localCoversStatus().then((available) => { coverSearchAvailable = available; });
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
		selectedStats = undefined;
		opener = button;
		title = collection.title;
		confirmDeletion = false;
		coverSearchOpen = false;
		coverSearchQuery = collection.jitenSeries?.title ?? collection.title;
		coverSearchSource = 'auto';
		coverSearchResults = [];
		coverSearchError = '';
		error = '';
		notice = '';
		dialog.showModal();
	}

	function restoreFocus() {
		selectedId = undefined;
		selectedStats = undefined;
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
				const saved=await updateJitenDetails(database,id,deckId,seriesTitle(series,detail.deck.title),series,image,detail.deck.mediaType??detail.parent?.mediaType);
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

	async function findVolumeCovers() {
		const query = coverSearchQuery.trim();
		if (!query || coverSearchBusy) return;
		coverSearchBusy = true;
		coverSearchError = '';
		try {
			const found = await searchVolumeCovers(query, { source: coverSearchSource });
			coverSearchResults = found.items;
			if (!coverSearchResults.length) {
				coverSearchError = found.warning
					? `No matching covers found (${found.warning}).`
					: 'No matching volume covers found. Try another title or source.';
			}
		} catch (cause) {
			coverSearchError = cause instanceof Error ? cause.message : 'Could not search for volume covers.';
		} finally {
			coverSearchBusy = false;
		}
	}

	function applyVolumeCover(candidate: VolumeCoverCandidate) {
		void manage(async (id) => {
			const image = await downloadVolumeCover(candidate.imageUrl);
			const saved = await setCover(database, id, image);
			recentCover = { id, revision: saved.coverRevision, blob: image.blob };
			coverSearchOpen = false;
			return saved;
		}, (cause) => cause instanceof Error ? cause.message : 'Could not save volume cover.', `Cover saved from ${COVER_SOURCE_LABELS[candidate.source]}.`);
	}
	async function fetchAllSeriesCovers(series: Extract<ShelfItem, { kind: 'series' }>) {
		if (bulkCoverBusy || batchBusy) return;
		bulkCoverBusy = true;
		bulkCoverStatus = 'Searching for volume covers…';
		try {
			const found = await searchVolumeCovers(series.title, { source: 'auto' });
			if (!found.items.length) {
				bulkCoverStatus = found.warning
					? `No covers found (${found.warning}).`
					: 'No matching volume covers found.';
				return;
			}
			const sourceLabel = found.source ? COVER_SOURCE_LABELS[found.source] : 'cover source';
			let updated = 0;
			let skipped = 0;
			for (const [index, member] of series.members.entries()) {
				bulkCoverStatus = `Matching covers… ${index + 1} / ${series.members.length}`;
				const partTitle = member.jitenSeries?.partTitle ?? member.title;
				const match = matchVolumeCover(partTitle, found.items, series.title);
				if (!match) {
					skipped++;
					continue;
				}
				try {
					const image = await downloadVolumeCover(match.imageUrl);
					const saved = await setCover(database, member.id, image);
					recentCover = { id: member.id, revision: saved.coverRevision, blob: image.blob };
					onChange(member.id, saved);
					updated++;
				} catch {
					skipped++;
				}
			}
			bulkCoverStatus = updated
				? `Updated ${updated} of ${series.members.length} ${series.members.length === 1 ? 'volume' : 'volumes'} from ${sourceLabel}.${skipped ? ` ${skipped} unmatched.` : ''}`
				: 'Could not match any volumes in this series.';
		} catch (cause) {
			bulkCoverStatus = cause instanceof Error ? cause.message : 'Could not fetch volume covers.';
		} finally {
			bulkCoverBusy = false;
		}
	}

	async function checkForNewVolumes(series: Extract<ShelfItem, { kind: 'series' }>) {
		if (newVolumesBusy || newVolumeImporter.phase) return;
		newVolumesParent = undefined;
		missingVolumes = [];
		selectedNewIds = new Set();
		newVolumeTotal = 0;
		newVolumesError = '';
		newVolumesStatus = 'Checking Jiten for new volumes…';
		newVolumesBusy = true;
		newVolumesDialog?.showModal();
		const request = new AbortController();
		newVolumesRequest = request;
		try {
			const signal = AbortSignal.any([request.signal, AbortSignal.timeout(45_000)]);
			const first = await loadJitenDetail(series.id, signal, 0);
			const byId = new Map(first.children.map((item) => [item.id, item]));
			let nextOffset = first.nextOffset;
			while (nextOffset !== undefined) {
				const page = await loadJitenDetail(series.id, signal, nextOffset);
				for (const child of page.children) byId.set(child.id, child);
				nextOffset = page.nextOffset;
			}
			const existingIds = new Set(series.members.map((m) => m.jitenDeckId).filter((id): id is number => id !== undefined));
			const allChildren = [...byId.values()];
			const missing = allChildren.filter((item) => !existingIds.has(item.id));
			newVolumesParent = first.deck;
			newVolumeTotal = first.total || allChildren.length;
			missingVolumes = missing;
			selectedNewIds = new Set(missing.map((item) => item.id));
			newVolumesStatus = missing.length
				? `Found ${missing.length} new ${missing.length === 1 ? 'volume' : 'volumes'} not yet in your library.`
				: `You already have all ${newVolumeTotal} ${newVolumeTotal === 1 ? 'volume' : 'volumes'} from Jiten.`;
		} catch (cause) {
			if (!request.signal.aborted) {
				newVolumesError = cause instanceof Error ? cause.message : 'Could not check Jiten for new volumes.';
				newVolumesStatus = '';
			}
		} finally {
			if (newVolumesRequest === request) newVolumesRequest = undefined;
			newVolumesBusy = false;
		}
	}

	function toggleNewVolume(id: number, checked: boolean) {
		const next = new Set(selectedNewIds);
		if (checked) next.add(id);
		else next.delete(id);
		selectedNewIds = next;
	}

	async function downloadSelectedNewVolumes() {
		const parent = newVolumesParent;
		const targets = missingVolumes.filter((item) => selectedNewIds.has(item.id));
		if (!parent || !targets.length || newVolumesBusy || newVolumeImporter.phase) return;
		newVolumesBusy = true;
		newVolumesError = '';
		const request = new AbortController();
		newVolumesRequest = request;
		const files: CsvImportFile[] = [];
		const coverCache = new Map<string, Awaited<ReturnType<typeof preferredCover>>>();
		try {
			let volumeCovers: VolumeCoverCandidate[] | undefined;
			if (coverSearchAvailable) {
				newVolumesStatus = 'Searching for volume covers…';
				try {
					const found = await searchVolumeCovers(parent.title, { mediaType: parent.mediaType }, request.signal);
					volumeCovers = found.items;
				} catch {
					request.signal.throwIfAborted();
				}
			}
			const options: JitenOptions = { order: newVolumeOrder, excludeKana: newVolumeExcludeKana, minimum: newVolumeMinimum };
			for (const [index, selected] of targets.entries()) {
				newVolumesStatus = `Downloading ${index + 1} of ${targets.length} · ${selected.title}…`;
				const series = seriesMetadata(selected, parent);
				const title = seriesTitle(series, selected.title);
				const file = await downloadJitenCsv({ ...selected, title }, options, request.signal);
				const item: CsvImportFile = { file, deckId: selected.id, series, mediaType: selected.mediaType ?? parent.mediaType };
				if (volumeCovers?.length) {
					const match = matchVolumeCover(selected.title, volumeCovers, parent.title);
					if (match) {
						try {
							item.cover = await downloadVolumeCover(match.imageUrl, AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]));
							item.isVolumeCover = true;
						} catch {
							request.signal.throwIfAborted();
						}
					}
				}
				if (!item.cover && (selected.coverUrl || parent.coverUrl)) {
					item.cover = await preferredCover(selected, parent, request.signal, coverCache);
				}
				files.push(item);
			}
			newVolumesStatus = 'Saving volumes to your library…';
			newVolumeImporter.begin(files);
			const downloadedIds = new Set(targets.map((item) => item.id));
			missingVolumes = missingVolumes.filter((item) => !downloadedIds.has(item.id));
			selectedNewIds = new Set();
			newVolumesStatus = `Queued ${files.length} ${files.length === 1 ? 'volume' : 'volumes'} to save locally.`;
		} catch (cause) {
			if (!request.signal.aborted) {
				newVolumesError = cause instanceof Error ? cause.message : 'Could not download selected volumes.';
				newVolumesStatus = '';
			}
		} finally {
			if (newVolumesRequest === request) newVolumesRequest = undefined;
			newVolumesBusy = false;
		}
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
					<SeriesKnownStats {database} collections={activeSeries.members} />
					<div class="series-cover-actions">
						<button type="button" disabled={newVolumesBusy || !!newVolumeImporter.phase || batchBusy} onclick={() => { if (activeSeries?.kind === 'series') void checkForNewVolumes(activeSeries); }}>
							Check for new volumes
						</button>
						{#if coverSearchAvailable}
							<button type="button" disabled={bulkCoverBusy || batchBusy} onclick={() => { if (activeSeries?.kind === 'series') void fetchAllSeriesCovers(activeSeries); }}>
								{bulkCoverBusy ? 'Fetching covers…' : 'Fetch volume covers'}
							</button>
						{/if}
						{#if bulkCoverStatus}<small role="status">{bulkCoverStatus}</small>{/if}
					</div>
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
				<ActionMenu id="library-grouping" label={groupMode === 'media' ? 'By type' : groupMode === 'series' ? 'Grouped' : 'Flat'} accessibleLabel={groupMode === 'media' ? 'Grouped by media type' : groupMode === 'series' ? 'Grouped series' : 'Flat library'} items={[
					{ label: 'Grouped by series', description: 'Show related volumes together', checked: groupMode === 'series', action: () => changeGrouping('series') },
					{ label: 'Grouped by media type', description: 'Organize by novel, manga, anime, game', checked: groupMode === 'media', action: () => changeGrouping('media') },
					{ label: 'Flat library', description: 'Show every collection separately', checked: groupMode === 'flat', action: () => changeGrouping('flat') }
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
				<div class="cover-frame"><BookCover {database} {collection} generatedTitle={insideSeries && collection.jitenSeries?.partTitle && !collection.isVolumeCover ? seriesPartLabel(collection) : undefined} localCover={recentCover?.id === collection.id ? recentCover : undefined} /></div>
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
	{#snippet shelfCard(item: ShelfItem)}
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
	{/snippet}
	{#if groupMode === 'media' && activeSeriesId === undefined}
		<div class="media-sections" aria-label="Collections by media type">
			{#each mediaGroups as group (group.key)}
				<section class="media-section" aria-labelledby={'media-heading-' + group.key}>
					<header class="media-section-heading">
						<h3 id={'media-heading-' + group.key} class="section-heading">{group.label}</h3>
						<small>{group.items.length}</small>
					</header>
					<ul class="collections" class:list-view={view === 'list'} class:selecting-view={selecting} data-sveltekit-reload>
						{#each group.items as item (item.key)}{@render shelfCard(item)}{/each}
					</ul>
				</section>
			{/each}
		</div>
	{:else}
		<ul class="collections" class:list-view={view === 'list'} class:selecting-view={selecting} aria-label="Collections" data-sveltekit-reload>
			{#if groupMode === 'series' && activeSeriesId === undefined}
				{#each shelfItems as item (item.key)}{@render shelfCard(item)}{/each}
			{:else}
				{#each displayedCollections as collection (collection.id)}{@render book(collection)}{/each}
			{/if}
		</ul>
	{/if}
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

<dialog class="manage-dialog" bind:this={newVolumesDialog} aria-labelledby="new-volumes-heading" onclose={() => { newVolumesRequest?.abort(); }} oncancel={(event) => { if (newVolumesBusy || newVolumeImporter.phase) event.preventDefault(); }}>
	<div class="manage-header">
		<h3 id="new-volumes-heading">Check for new volumes</h3>
		<button type="button" class="icon-button quiet" aria-label="Close new volumes dialog" disabled={newVolumesBusy || !!newVolumeImporter.phase} onclick={() => newVolumesDialog?.close()}><Icon name="close" /></button>
	</div>
	<div class="manage-panel">
		{#if newVolumesStatus}<p class="muted" role="status">{newVolumesStatus}</p>{/if}
		{#if newVolumeImporter.phase}<p class="muted" role="status">Saving volume {newVolumeImporter.index + 1}…</p>{/if}
		{#if newVolumeImporter.notice && !newVolumeImporter.phase}<p role="status">{newVolumeImporter.notice}</p>{/if}
		{#if newVolumesError}<p role="alert">{newVolumesError}</p>{/if}
		{#if newVolumeImporter.error}<p role="alert">{newVolumeImporter.error}</p>{/if}
		{#if missingVolumes.length}
			<div class="new-volumes-tools">
				<small>{selectedNewIds.size} of {missingVolumes.length} selected</small>
				<div class="actions">
					<button type="button" disabled={newVolumesBusy || !!newVolumeImporter.phase} onclick={() => { selectedNewIds = new Set(missingVolumes.map((item) => item.id)); }}>Select all</button>
					<button type="button" disabled={newVolumesBusy || !!newVolumeImporter.phase || !selectedNewIds.size} onclick={() => { selectedNewIds = new Set(); }}>Clear</button>
				</div>
			</div>
			<ul class="new-volumes-list" aria-label="New volumes available on Jiten">
				{#each missingVolumes as item (item.id)}
					<li>
						<label class="new-volume-row">
							<input type="checkbox" checked={selectedNewIds.has(item.id)} disabled={newVolumesBusy || !!newVolumeImporter.phase} onchange={(event) => toggleNewVolume(item.id, event.currentTarget.checked)} />
							<span dir="auto">{item.title}</span>
							{#if item.uniqueWords !== undefined}<small>{item.uniqueWords.toLocaleString()} words</small>{/if}
						</label>
					</li>
				{/each}
			</ul>
			<div class="new-volumes-options">
				<label class="new-volume-field">
					<span>Vocabulary order</span>
					<select bind:value={newVolumeOrder} disabled={newVolumesBusy || !!newVolumeImporter.phase}>
						<option value={3}>Title occurrences</option>
						<option value={2}>General frequency</option>
						<option value={1}>Chronological</option>
					</select>
				</label>
				<label class="new-volume-field">
					<span>Minimum occurrences</span>
					<select bind:value={newVolumeMinimum} disabled={newVolumesBusy || !!newVolumeImporter.phase}>
						<option value={0}>All words</option>
						<option value={2}>2 or more</option>
						<option value={5}>5 or more</option>
						<option value={10}>10 or more</option>
					</select>
				</label>
				<label class="check-inline"><input type="checkbox" bind:checked={newVolumeExcludeKana} disabled={newVolumesBusy || !!newVolumeImporter.phase} /> Exclude kana-only words</label>
			</div>
		{/if}
		<div class="actions dialog-actions">
			<button type="button" disabled={newVolumesBusy || !!newVolumeImporter.phase} onclick={() => newVolumesDialog?.close()}>Close</button>
			{#if missingVolumes.length}
				<button type="button" class="primary" disabled={newVolumesBusy || !!newVolumeImporter.phase || !selectedNewIds.size} onclick={() => void downloadSelectedNewVolumes()}>
					Download {selectedNewIds.size} selected
				</button>
			{/if}
		</div>
	</div>
</dialog>

<dialog class="manage-dialog" bind:this={dialog} aria-labelledby="manage-heading" onclose={restoreFocus} oncancel={(event) => { if (busy) event.preventDefault(); }}>
	<div class="manage-header">
		<h3 id="manage-heading">Manage collection</h3>
		<button type="button" class="icon-button quiet" aria-label="Close collection settings" disabled={busy} onclick={() => dialog.close()}><Icon name="close" /></button>
	</div>
	{#if selected}
		<div class="manage-panel">
			<div class="manage-hero">
				<div class="hero-identity">
					<div class="hero-cover">
						<BookCover
							{database}
							collection={selected}
							localCover={recentCover?.id === selected.id ? recentCover : undefined}
						/>
					</div>
					<div class="hero-meta">
						<h4 class="hero-title" dir="auto">{selected.title}</h4>
						<p class="muted">
							{selected.counts.vocabulary.toLocaleString()} {selected.counts.vocabulary === 1 ? 'word' : 'words'}{#if selected.counts.sentence} · {selected.counts.sentence.toLocaleString()} {selected.counts.sentence === 1 ? 'sentence' : 'sentences'}{/if}
						</p>
						{#if selectedProgress}<p class="muted">{selectedProgress.label}</p>{/if}
						{#if selected.jitenDeckId}
							<p class="muted hero-source">
								Source: <a href={"https://jiten.moe/decks/media/"+selected.jitenDeckId+"/detail"} target="_blank" rel="noopener noreferrer">Jiten</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>
							</p>
						{/if}
					</div>
				</div>
				<div class="hero-actions" data-sveltekit-reload>
					<a class="control primary" href="{base}/reader/?{new URLSearchParams({ id: selected.id })}">Open Reader</a>
					<a class="control" href="{base}/study/?{new URLSearchParams({ id: selected.id })}">Study</a>
					{#if selectedStats && selectedStats.knownListSize > 0}
						<a class="control quiet" href="{base}/reader/?{new URLSearchParams({ id: selected.id, unknown: '1' })}">Read unknown only</a>
					{/if}
					{#if selected.jitenDeckId}
						<button type="button" class="quiet" disabled={busy} onclick={refreshJitenDetails}>Refresh Jiten details</button>
					{/if}
				</div>
			</div>

			<CollectionKnownStats {database} collection={selected} onStats={(next) => { selectedStats = next; }} />

			<section class="manage-settings" aria-label="Collection settings">
				<span class="manage-eyebrow">Settings</span>
				<form onsubmit={(event) => { event.preventDefault(); saveTitle(); }}>
					<label for="collection-title">Collection title</label>
					<div class="actions">
						<input id="collection-title" bind:value={title} disabled={busy} required />
						<button class="primary" type="submit" disabled={busy}>Save title</button>
					</div>
				</form>
				<div class="cover">
					<label for="collection-cover">Custom cover</label>
					<div class="cover-row">
						{#if coverUrl}<img src={coverUrl} alt="Custom cover preview" />{/if}
						<div class="actions">
							<input id="collection-cover" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onchange={(event) => {
								const file = event.currentTarget.files?.[0];
								event.currentTarget.value = '';
								if (file) chooseCover(file);
							}} />
							{#if selected.hasCover}
								<button type="button" disabled={busy} onclick={() => manage((id) => setCover(database, id), 'Could not remove the cover.', 'Cover removed.')}>Remove cover</button>
							{/if}
							{#if coverSearchAvailable}
								<button type="button" disabled={busy} onclick={() => { coverSearchOpen = !coverSearchOpen; if (coverSearchOpen && !coverSearchResults.length) void findVolumeCovers(); }}>
									{coverSearchOpen ? 'Hide cover search' : 'Find volume covers'}
								</button>
							{/if}
						</div>
					</div>
					{#if coverSearchOpen}
						<div class="rakuten-picker">
							<div class="actions">
								<input type="search" aria-label="Search for volume covers" bind:value={coverSearchQuery} disabled={coverSearchBusy || busy} onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void findVolumeCovers(); } }} placeholder="Japanese series or volume title" />
								<select aria-label="Cover source" bind:value={coverSearchSource} disabled={coverSearchBusy || busy}>
									<option value="auto">Auto</option>
									<option value="ranobedb">RanobeDB</option>
									<option value="mangadex">MangaDex</option>
									<option value="openbd">NDL / openBD</option>
								</select>
								<button type="button" disabled={coverSearchBusy || busy || !coverSearchQuery.trim()} onclick={() => void findVolumeCovers()}>
									{coverSearchBusy ? 'Searching…' : 'Search'}
								</button>
							</div>
							{#if coverSearchError}<p class="muted" role="alert">{coverSearchError}</p>{/if}
							{#if coverSearchResults.length}
								<ul class="rakuten-grid" aria-label="Volume cover results">
									{#each coverSearchResults as candidate (candidate.id)}
										<li>
											<button type="button" class="rakuten-option" disabled={busy} onclick={() => applyVolumeCover(candidate)} title={candidate.originalTitle ?? candidate.title}>
												<img src={candidate.imageUrl} alt={candidate.originalTitle ?? candidate.title} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
												<span dir="auto">{candidate.originalTitle ?? candidate.title}</span>
											</button>
										</li>
									{/each}
								</ul>
							{/if}
						</div>
					{/if}
				</div>
				{#if error}<p role="alert">{error}</p>{/if}
				{#if notice}<p role="status">{notice}</p>{/if}
			</section>

			<section class="manage-danger" aria-label="Danger zone">
				{#if confirmDeletion}
					<p>Permanently delete <strong>{selected.title}</strong> and its saved reading positions from this browser?</p>
					<div class="actions">
						<button type="button" bind:this={cancelDeleteButton} disabled={busy} onclick={cancelDeletion}>Cancel deletion</button>
						<button class="danger" type="button" disabled={busy} onclick={() => manage((id) => deleteCollection(database, id), 'Could not delete the collection.')}>Permanently delete</button>
					</div>
				{:else}
					<div class="danger-row">
						<p class="muted">Remove this collection and its saved reading positions from this browser.</p>
						<button class="danger" type="button" bind:this={deleteButton} disabled={busy} onclick={showDeletion}>Delete collection</button>
					</div>
				{/if}
			</section>
		</div>
	{/if}
</dialog>

<style>
	.shelf-heading { display: grid; gap: 6px; margin-bottom: 24px; }
	.shelf-heading .heading, .series-heading .heading { font-weight: 500; overflow-wrap: anywhere; }
	.shelf-heading small, .series-header-info small { font-size: 0.8125rem; }
	.series-cover-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 6px; }
	.series-cover-actions button { min-height: var(--touch-target); }
	.new-volumes-tools { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
	.new-volumes-list { display: grid; gap: 6px; max-height: 40dvh; overflow: auto; list-style: none; padding: 0; margin: 0; }
	.new-volume-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--control-radius); cursor: pointer; }
	.new-volume-row input[type='checkbox'], .check-inline input[type='checkbox'] { width: 18px; height: 18px; margin: 0; flex: none; }
	.new-volume-row small { white-space: nowrap; }
	.new-volumes-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; align-items: end; }
	.new-volume-field { display: grid; gap: 4px; font-size: 0.8125rem; min-width: 0; }
	.new-volumes-options select { width: 100%; min-width: 0; min-height: var(--touch-target); }
	.check-inline { grid-column: 1 / -1; display: inline-flex; align-items: center; min-height: var(--touch-target); gap: 8px; font-size: 0.875rem; }
	.dialog-actions { justify-content: end; }
	.dialog-actions button { min-height: var(--touch-target); }
	.media-sections { display: grid; gap: 28px; }
	.media-section-heading { display: flex; align-items: baseline; gap: 8px; margin-bottom: 14px; padding-bottom: 8px; border-bottom: 1px solid var(--border); }
	.media-section-heading h3 { margin: 0; font: 500 1.25rem / 1.25 var(--serif); }
	.media-section-heading small { font-size: 0.8125rem; color: var(--muted); }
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
	.manage-dialog { width: min(calc(100% - 1.5rem), 36rem); padding: 24px; }
	.manage-header { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; padding-bottom: 14px; border-bottom: 1px solid var(--border); }
	.manage-header h3 { margin: 0; font: 500 1.35rem / 1.2 var(--serif); }
	.manage-header button { min-width: var(--touch-target); min-height: var(--touch-target); color: var(--link); flex: none; }
	.manage-panel { display: grid; gap: 16px; margin-top: 16px; }
	.manage-panel p { margin: 0; }
	.manage-hero { display: grid; gap: 14px; padding: 16px; border: 1px solid var(--border); border-radius: var(--panel-radius); background: var(--background); }
	.hero-identity { display: flex; align-items: center; gap: 16px; min-width: 0; }
	.hero-cover { flex: 0 0 64px; width: 64px; border-radius: 4px; overflow: hidden; }
	.hero-meta { display: grid; gap: 4px; min-width: 0; }
	.hero-title { margin: 0; font: 500 1.25rem / 1.25 var(--serif); overflow-wrap: anywhere; }
	.hero-meta p { font-size: 0.85rem; }
	.hero-source { font-size: 0.8rem; }
	.hero-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
	.hero-actions :is(.control, button) { min-height: var(--touch-target); }
	.manage-settings { display: grid; gap: 16px; padding: 16px; border: 1px solid var(--border); border-radius: var(--panel-radius); background: var(--background); }
	.manage-eyebrow { font-size: 0.72rem; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
	.manage-settings form { padding-bottom: 16px; border-bottom: 1px solid var(--border); }
	.manage-settings label { display: block; margin-bottom: 0.35rem; font-size: 0.875rem; font-weight: 500; }
	.manage-settings input { max-width: 100%; }
	.manage-settings input:not([type='file']) { flex: 1 1 11rem; min-width: 0; }
	.cover-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
	.cover img { display: block; width: auto; height: auto; max-width: 4.5rem; max-height: 6.75rem; border-radius: 4px; border: 1px solid var(--border); }
	.rakuten-picker { display: grid; gap: 10px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--border); }
	.rakuten-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; max-height: 18rem; overflow: auto; list-style: none; padding: 0; margin: 0; }
	.rakuten-option { display: grid; gap: 4px; align-content: start; width: 100%; height: 100%; padding: 6px; border-color: var(--border); text-align: left; font-size: 0.72rem; line-height: 1.25; }
	.rakuten-option img { width: 100%; max-width: none; max-height: 112px; aspect-ratio: 2 / 3; object-fit: cover; border-radius: 3px; }
	.rakuten-option span { display: -webkit-box; line-clamp: 2; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	.manage-danger { display: grid; gap: 12px; padding: 14px 16px; border: 1px solid color-mix(in srgb, var(--danger) 35%, var(--border)); border-radius: var(--panel-radius); background: color-mix(in srgb, var(--danger) 5%, var(--background)); }
	.danger-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
	.danger-row p { flex: 1 1 14rem; font-size: 0.85rem; }
	.manage-danger button { min-height: var(--touch-target); }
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

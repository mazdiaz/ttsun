<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { base } from '$app/paths';
	import Brand from '$lib/ui/Brand.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import { BLOCKED_STORAGE, CLOSED_STORAGE, openCollections, storageError, type CollectionsDatabase } from '$lib/collections/database';
	import { createCsvImport, type CsvImportFile, type CsvOutcome } from '$lib/importing/csv-import.svelte';
	import type { CoverImage } from '$lib/collections/database';
	import { downloadJitenCsv, jitenUrl, loadJitenDetail, preferredCover, seriesMetadata, seriesTitle, parseJitenId, searchJiten, JITEN_MEDIA_TYPES, mediaTypeLabel, type JitenDeck, type JitenOptions, type JitenSearchPage, type JitenDetail } from '$lib/importing/jiten';
	import { COVER_SOURCE_LABELS, downloadVolumeCover, localCoversStatus, matchVolumeCover, searchVolumeCovers, type VolumeCoverCandidate } from '$lib/importing/covers';
	let database = $state.raw<CollectionsDatabase>();
	let storageNotice = $state('');
	let disabled = $derived(!database);
	let channel: BroadcastChannel | undefined;
	let picker: HTMLInputElement;
	let chooseHeading = $state<HTMLElement>();
	let importHeading = $state<HTMLElement>();
	let findField = $state<HTMLInputElement>();

	type Attempt = 'downloading' | 'local' | 'download-error' | 'cancelled';
	type RowState = 'queued' | 'downloading' | 'downloaded' | CsvOutcome['state'];
	type ImportRow = { key: number; title: string; state: RowState; message?: string };
	let attempt = $state<Attempt>();
	let attemptTitle = $state('');
	let rows = $state.raw<ImportRow[]>([]);
	let downloadIndex = $state(0);
	let savedCount = $derived(rows.filter(row => row.state === 'imported').length);
	let skippedCount = $derived(rows.filter(row => row.state === 'skipped').length);
	let failedCount = $derived(rows.filter(row => row.state === 'failed').length);
	let downloadedCount = $derived(rows.filter(row => row.state === 'downloaded').length);
	let cancelled = $derived(attempt === 'cancelled' || rows.some(row => row.state === 'cancelled' && attempt === 'local'));
	const importer = createCsvImport(() => database, () => channel?.postMessage('collections-changed'), (index, outcome) => {
		updateRow(index, outcome.state, outcome.message);
	});

	function updateRow(index: number, state: RowState, message?: string) {
		rows = rows.map((row, i) => i === index ? { ...row, state, message } : row);
	}

	async function focusHeading(target: 'choose' | 'import' | 'find') {
		await tick();
		if (target === 'choose') chooseHeading?.focus();
		else if (target === 'import') importHeading?.focus();
		else findField?.focus();
	}

	beforeNavigate((navigation) => {
		if (active) navigation.cancel();
	});

	onMount(() => {
		let mounted = true;
		async function refreshDuplicate() {
			const connection = database;
			if (!connection || importer.phase !== 'duplicate') return;
			try {
				const records = await connection.getAll('collections');
				if (connection === database) importer.syncDuplicate(records);
			} catch { /* The duplicate actions recheck storage before writing. */ }
		}
		try {
			channel = new BroadcastChannel('ttsun-collections');
			channel.onmessage = ({ data }) => { if (data === 'collections-changed') void refreshDuplicate(); };
		} catch { /* Reading storage is still available without BroadcastChannel. */ }
		window.addEventListener('focus', refreshDuplicate);
		void localCoversStatus().then(available => { if (mounted) localCoversAvailable = available; });
		void openCollections({
			blocked() { if (mounted) storageNotice = BLOCKED_STORAGE; },
			closed() {
				if (!mounted) return;
				database = undefined;
				importer.disconnect();
				storageNotice = CLOSED_STORAGE;
			}
		}).then(connection => {
			if (!mounted) connection.close();
			else {
				database = connection;
				storageNotice = '';
			}
		}).catch(cause => {
			if (mounted) storageNotice = storageError(cause, 'Could not open browser storage. Reload Ttsun and retry.');
		});
		return () => {
			mounted = false;
			cancelRequest();
			importer.dispose();
			database?.close();
			database = undefined;
			channel?.close();
			channel = undefined;
			window.removeEventListener('focus', refreshDuplicate);
		};
	});
	let url = $state('');
	let mode = $state<'search'|'url'>('search');
	let titleQuery = $state('');
	let mediaType = $state(0);
	let result = $state.raw<JitenSearchPage>();
	let submittedQuery = $state('');
	let submittedType = $state(0);
	let deck = $state.raw<JitenDeck>();
	let detail = $state.raw<JitenDetail>();
	let selectedIds = $state.raw<Set<number>>(new Set());
	let scope = $state<'whole'|'parts'>('whole');
	let importCovers = $state(true);
	let localCoversAvailable = $state(false);
	let coverFailures = $state.raw<Set<string>>(new Set());
	const MAX_SELECTED = 50;
	let isMultiVolume = $derived(!!detail?.total && !!detail.children.length);
	let selectedDecks = $derived(
		scope === 'whole'
			? isMultiVolume
				? detail!.children
				: deck
					? [deck]
					: []
			: (detail?.children ?? []).filter(item => selectedIds.has(item.id))
	);
	function coverFailed(url:string) { coverFailures=new Set([...coverFailures,url]); }
	function resetSelection() { detail=undefined; selectedIds=new Set(); scope='whole'; }
	function selectPart(id:number,checked:boolean) {
		const next=new Set(selectedIds);
		if(checked && next.size<MAX_SELECTED) next.add(id);
		else if(!checked) next.delete(id);
		selectedIds=next;
	}
	let error = $state('');
	let status = $state('');
	let busy = $state(false);
	let active = $derived(busy || attempt === 'downloading' || !!importer.phase);
	let step = $derived(attempt ? 3 : deck ? 2 : 1);
	let order = $state<JitenOptions['order']>(3);
	let minimum = $state<JitenOptions['minimum']>(0);
	let excludeKana = $state(false);
	let controller:AbortController|undefined;
	let timeout:ReturnType<typeof setTimeout>|undefined;
	let fallbackId = $state<number>();
	function cancelRequest() {
		controller?.abort(); controller=undefined;
		clearTimeout(timeout); timeout=undefined; busy=false; status='';
	}
	function begin(message:string) {
		cancelRequest();
		const request=new AbortController();
		controller=request; busy=true; status=message; error='';
		timeout=setTimeout(()=>request.abort(),120000);
		return request;
	}
	function finish(request:AbortController) {
		if (controller!==request) return;
		controller=undefined; clearTimeout(timeout); timeout=undefined; busy=false; status='';
	}
	function edit() {
		cancelRequest(); deck=undefined; resetSelection(); fallbackId=undefined; error='';
	}
	function resetSearch() {
		edit(); result=undefined; submittedQuery=''; submittedType=0;
	}
	function clearSearch() {
		titleQuery = '';
		resetSearch();
		void focusHeading('find');
	}
	function switchMode(next:'search'|'url') {
		if (mode===next) return;
		resetSearch(); mode=next;
	}
	async function search(offset=0) {
		if (busy || disabled || !titleQuery.trim()) return;
		const term=titleQuery.trim(), type=mediaType;
		deck=undefined; resetSelection(); fallbackId=undefined; result=undefined;
		const request=begin('Searching Jiten…');
		try {
			const found=await searchJiten(term,type,offset,request.signal);
			if (controller===request && !disabled) {
				result=found; submittedQuery=term; submittedType=type;
			}
		} catch(cause) {
			if (controller===request) error=request.signal.aborted?'The search timed out. Try again.':cause instanceof Error?cause.message:'Could not search Jiten.';
		} finally { finish(request); }
	}
	async function selectDeck(selected:JitenDeck) {
		if (busy || disabled) return;
		resetSelection(); deck=selected; fallbackId=selected.id; error='';
		void focusHeading('choose');
		if (selected.childCount) await loadDetails(selected.id);
	}
	async function loadDetails(id:number,append=false) {
		if(busy || disabled) return;
		const offset=append?detail?.nextOffset:0;
		if(offset===undefined) return;
		const request=begin(append?'Loading more volumes or episodes…':'Loading title…');
		try {
			const found=await loadJitenDetail(id,request.signal,offset);
			if(controller!==request || disabled) return;
			const opening = !deck;
			deck=found.deck;
			if (opening) void focusHeading('choose');
			const children=append?[...(detail?.children??[]),...found.children]:found.children;
			detail={...found,children:[...new Map(children.map(item=>[item.id,item])).values()]};
		} catch(cause) {
			if(controller===request) error=request.signal.aborted?'The request timed out. Try again or use the manual export.':cause instanceof Error?cause.message:'Could not load the title.';
		} finally { finish(request); }
	}
	function backToResults() {
		edit();
		void focusHeading('find');
	}
	async function lookup() {
		if (busy || disabled) return;
		deck=undefined; resetSelection();
		let id:number;
		try { id=parseJitenId(url); fallbackId=id; }
		catch(cause) { error=cause instanceof Error?cause.message:'Invalid Jiten URL.'; return; }
		await loadDetails(id);
	}
	function startLocal(files: CsvImportFile[]) {
		attempt = 'local';
		importer.begin(files);
		void focusHeading('import');
	}

	function importManual(files: File[]) {
		if (active || disabled || !files.length) return;
		attemptTitle = 'Local CSV files';
		rows = files.map((file, key) => ({ key, title: file.name, state: 'queued' }));
		error = '';
		startLocal(files.map(file => ({ file })));
	}

	function backToOptions() {
		attempt = undefined;
		error = '';
		rows = [];
		void focusHeading('choose');
	}

	function resetWorkflow() {
		attempt = undefined;
		rows = [];
		url = '';
		titleQuery = '';
		mode = 'search';
		resetSearch();
		void focusHeading('find');
	}

	function cancelDownload() {
		cancelRequest();
		attempt = 'cancelled';
		rows = rows.map(row => ({ ...row, state: 'cancelled', message: 'Not saved.' }));
		void focusHeading('import');
	}

	async function importDeck() {
		if (active || disabled || !selectedDecks.length || (scope === 'parts' && selectedDecks.length > MAX_SELECTED)) return;
		const options = { order, excludeKana, minimum };
		const withCovers = importCovers;
		const importingParts = scope === 'parts' || isMultiVolume;
		const parent = importingParts ? deck : detail?.parent;
		const wholeSeries = detail?.total ? deck : undefined;
		let targets = [...selectedDecks];
		attemptTitle = deck?.title ?? targets[0].title;
		rows = targets.map(({ id, title }) => ({ key: id, title, state: 'queued' }));
		downloadIndex = 0;
		attempt = 'downloading';
		const request = begin(scope === 'whole' && isMultiVolume && detail?.nextOffset !== undefined ? 'Loading all volumes…' : 'Downloading vocabulary CSV…');
		void focusHeading('import');
		const files: CsvImportFile[] = [];
		const coverCache = new Map<string, CoverImage | undefined>();
		let volumeCovers: VolumeCoverCandidate[] | undefined;
		let coverSourceLabel = '';
		try {
			if (scope === 'whole' && isMultiVolume && deck && detail?.nextOffset !== undefined) {
				let nextOffset: number | undefined = detail.nextOffset;
				const byId = new Map(targets.map(item => [item.id, item]));
				while (nextOffset !== undefined) {
					const page = await loadJitenDetail(deck.id, request.signal, nextOffset);
					if (controller !== request) return;
					for (const child of page.children) byId.set(child.id, child);
					nextOffset = page.nextOffset;
				}
				targets = [...byId.values()];
				detail = { ...detail, children: targets, nextOffset: undefined };
				rows = targets.map(({ id, title }) => ({ key: id, title, state: 'queued' }));
			}
			if (withCovers && localCoversAvailable) {
				const searchTitle = parent?.title ?? deck?.title ?? targets[0].title;
				const mediaType = parent?.mediaType ?? deck?.mediaType ?? targets[0].mediaType;
				try {
					const found = await searchVolumeCovers(searchTitle, { mediaType }, request.signal);
					volumeCovers = found.items;
					coverSourceLabel = found.source ? COVER_SOURCE_LABELS[found.source] : '';
				} catch {
					request.signal.throwIfAborted();
					volumeCovers = undefined;
				}
			}
			for (const [i, selected] of targets.entries()) {
				downloadIndex = i;
				updateRow(i, 'downloading', 'Downloading vocabulary CSV…');
				const series = seriesMetadata(selected, parent) ?? (selected.id === wholeSeries?.id ? { id: selected.id, title: selected.title } : undefined);
				const title = seriesTitle(series, selected.title);
				const file = await downloadJitenCsv({ ...selected, title }, options, request.signal);
				if (controller !== request) return;
				const item: CsvImportFile = { file, deckId: selected.id, series, mediaType: selected.mediaType ?? parent?.mediaType };
				if (withCovers) {
					if (volumeCovers?.length) {
						const matched = matchVolumeCover(selected.title, volumeCovers, parent?.title ?? deck?.title);
						if (matched) {
							updateRow(i, 'downloading', coverSourceLabel ? `Saving volume cover from ${coverSourceLabel}…` : 'Saving volume cover…');
							try {
								item.cover = await downloadVolumeCover(matched.imageUrl, AbortSignal.any([request.signal, AbortSignal.timeout(10000)]));
								item.isVolumeCover = true;
							} catch {
								request.signal.throwIfAborted();
							}
						}
					}
					if (!item.cover && (selected.coverUrl || parent?.coverUrl)) {
						updateRow(i, 'downloading', 'Preparing available cover…');
						item.cover = await preferredCover(selected, parent, request.signal, coverCache);
						if (controller !== request) return;
					}
					if (!item.cover) item.coverWarning = 'Cover unavailable for ' + title + '.';
				}
				files.push(item);
				updateRow(i, 'downloaded', item.coverWarning || (item.cover ? 'CSV and cover prepared.' : 'CSV prepared.'));
			}
			if (controller !== request) return;
			finish(request);
			if (disabled) {
				rows = rows.map(row => ({ ...row, state: 'failed', message: 'Browser storage was unavailable. This file was not saved.' }));
				attempt = 'local';
				return;
			}
			startLocal(files);
		} catch (cause) {
			if (controller !== request) return;
			error = request.signal.aborted ? 'The download timed out. Try fewer selections or download manually.' :
				cause instanceof Error ? cause.message : 'Could not download CSV.';
			updateRow(downloadIndex, 'failed', error);
			attempt = 'download-error';
		} finally {
			finish(request);
		}
	}

	let processedCount = $derived(savedCount + skippedCount + failedCount);
	let resultHeading = $derived(attempt === 'downloading' ? 'Downloading vocabulary' :
		attempt === 'download-error' ? 'Could not download from Jiten' :
		importer.phase === 'duplicate' ? (importer.duplicate ? 'This collection already exists' : 'The existing collection was removed') :
		importer.phase ? 'Saving to your library' :
		cancelled ? 'Import cancelled' : failedCount ? 'Import finished with issues' : 'Import complete');

	$effect(() => {
		if (attempt && (!active || importer.phase === 'duplicate')) void focusHeading('import');
	});

	async function openExisting() {
		const existing = await importer.openExisting();
		if (!existing) return;
		importer.skipDuplicate();
		window.location.assign(base + '/reader/?' + new URLSearchParams({ id: existing.id }));
	}

	const rowLabels = {
		queued: 'Queued', downloading: 'In progress', downloaded: 'Downloaded',
		imported: 'Imported', skipped: 'Skipped', failed: 'Failed', cancelled: 'Cancelled'
	};
	function rowStatus(row: ImportRow, index: number) {
		if (attempt === 'local' && importer.phase && index === importer.index) {
			if (importer.phase === 'duplicate') return { label: 'Needs decision', message: importer.duplicate ? 'Already in your library.' : 'The existing collection was removed.' };
			if (importer.phase === 'saving') return { label: 'In progress', message: 'Saving the collection…' };
			return { label: 'In progress', message: importer.phase === 'checking' ? 'Checking the CSV…' : 'Processing the CSV…' };
		}
		if (attempt === 'local' && row.state === 'downloaded') return { label: 'Queued', message: 'Waiting to process.' };
		return { label: rowLabels[row.state], message: row.message || (row.state === 'imported' ? 'Saved locally.' : undefined) };
	}
</script>

<svelte:head><title>Import from Jiten · Ttsun</title></svelte:head>

{#snippet thumbnail(item: JitenDeck)}
	<div class="thumbnail">
		{#if item.coverUrl && !coverFailures.has(item.coverUrl)}
			<img src={item.coverUrl} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror={() => coverFailed(item.coverUrl!)} />
		{:else}
			<Brand markOnly size={32} />
		{/if}
	</div>
{/snippet}

{#snippet manualFallback()}
	<div class="panel manual">
		<h3 class="section-heading">Import manually instead</h3>
		<p>Download the vocabulary CSV on Jiten, then select it here.</p>
		<div class="actions">
			<a class="control" href={fallbackId === undefined ? 'https://jiten.moe/' : jitenUrl(fallbackId)} target="_blank" rel="noopener noreferrer">Open Jiten to download manually</a>
			<button type="button" onclick={() => picker.click()} disabled={disabled || active}>Import CSV</button>
		</div>
	</div>
{/snippet}

<div class="page">
	<header class="masthead"><div class="measure"><Brand /></div></header>
	<main class="measure">
		{#if active}
			<span class="back-link muted" aria-disabled="true"><Icon name="back" size={16} /> Back to library</span>
		{:else}
			<a class="back-link" href={base + '/'}><Icon name="back" size={16} /> Back to library</a>
		{/if}
		<h1 class="heading">Import from Jiten</h1>
		<p class="muted intro">Vocabulary and example sentences only.</p>
		<ol class="steps" aria-label="Import progress">
			{#each ['Find title', 'Choose', 'Import'] as label, index (label)}
				<li aria-current={step === index + 1 ? 'step' : undefined}>{label}</li>
			{/each}
		</ol>
		{#if storageNotice}<p class="notice" role="alert">{storageNotice}</p>{/if}
		<input hidden disabled={disabled || active} bind:this={picker} type="file" accept=".csv,text/csv" multiple
			onchange={event => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ''; importManual(files); }} />

		{#if step === 1}
			<div class="import-mode" role="group" aria-label="Find a Jiten title">
				<button type="button" aria-pressed={mode === 'search'} onclick={() => switchMode('search')} disabled={busy}>Search titles</button>
				<button type="button" aria-pressed={mode === 'url'} onclick={() => switchMode('url')} disabled={busy}>Paste URL</button>
			</div>
			{#if mode === 'url'}
				<form class="find-form url-form" onsubmit={event => { event.preventDefault(); void lookup(); }}>
					<label for="jiten-url">Jiten media URL or deck ID</label>
					<div class="find-fields">
						<input id="jiten-url" bind:this={findField} type="text" bind:value={url} oninput={edit} required maxlength="2048" placeholder="https://jiten.moe/decks/media/123/detail" disabled={busy} />
						<button class="primary" type="submit" disabled={busy || disabled || !url.trim()}>Find title</button>
					</div>
					<small>Paste a title page link or enter its numeric deck ID.</small>
				</form>
			{:else}
				<form class="find-form" onsubmit={event => { event.preventDefault(); void search(); }}>
					<label for="jiten-title-query">Search Jiten titles</label>
					<div class="find-fields">
						<input id="jiten-title-query" bind:this={findField} type="search" bind:value={titleQuery} oninput={resetSearch} required maxlength="200" placeholder="Japanese, romaji or English title" disabled={busy} />
						<label class="visually-hidden" for="jiten-media-type">Media type</label>
						<select id="jiten-media-type" bind:value={mediaType} onchange={resetSearch} disabled={busy}>
							{#each JITEN_MEDIA_TYPES as type (type.value)}<option value={type.value}>{type.label}</option>{/each}
						</select>
						<button class="primary" type="submit" disabled={busy || disabled || !titleQuery.trim()}>Search Jiten</button>
					</div>
				</form>
				{#if result?.decks.length}
					<p class="muted results-count" role="status">{result.total.toLocaleString()} matching titles</p>
						<ul class="results" aria-label="Jiten search results">
							{#each result.decks as item (item.id)}
								<li>
									<button type="button" class="result" disabled={busy || disabled} onclick={() => selectDeck(item)}>
										{@render thumbnail(item)}
										<span class="result-info">
											<strong dir="auto">{item.title}</strong>
											{#if item.alternativeTitle}<small dir="auto">{item.alternativeTitle}</small>{/if}
											<small>{[mediaTypeLabel(item.mediaType), item.uniqueWords === undefined ? undefined : item.uniqueWords.toLocaleString() + ' unique words'].filter(Boolean).join(' · ')}</small>
										</span>
									</button>
								</li>
							{/each}
						</ul>
						<div class="result-pages">
							<small>Showing {(result.offset + 1).toLocaleString()}–{(result.offset + result.decks.length).toLocaleString()} of {result.total.toLocaleString()}</small>
							<div class="actions">
								<button type="button" disabled={busy || result.offset === 0 || submittedQuery !== titleQuery.trim() || submittedType !== mediaType} onclick={() => void search(Math.max(0, (result?.offset ?? 0) - 20))}>Previous results</button>
								<button type="button" disabled={busy || result.nextOffset === undefined || submittedQuery !== titleQuery.trim() || submittedType !== mediaType} onclick={() => { if (result?.nextOffset !== undefined) void search(result.nextOffset); }}>Next results</button>
							</div>
						</div>
				{:else if result}
					<section class="panel find-panel" aria-labelledby="no-jiten-results">
						<h2 id="no-jiten-results" class="section-heading">No matching titles</h2>
						<p>Try a different spelling, a shorter title, or another media type.</p>
						<button type="button" onclick={clearSearch}>Clear search</button>
					</section>
				{:else if !busy && !error}
					<section class="panel find-panel" aria-labelledby="find-jiten-title">
						<h2 id="find-jiten-title" class="section-heading">Find your next title</h2>
						<p>Search by Japanese, romaji or English title, or paste a Jiten URL.</p>
					</section>
				{/if}
			{/if}
		{:else if step === 2 && deck}
			<section class="deck-preview" aria-labelledby="selected-title">
				{@render thumbnail(deck)}
				<div class="result-info">
					<h2 id="selected-title" class="section-heading" tabindex="-1" bind:this={chooseHeading} dir="auto">{deck.title}</h2>
					{#if deck.alternativeTitle}<small dir="auto">{deck.alternativeTitle}</small>{/if}
					<small>{[mediaTypeLabel(deck.mediaType), (detail?.total || deck.childCount) ? (detail?.total ?? deck.childCount) + ' volumes / episodes' : undefined, deck.uniqueWords === undefined ? undefined : deck.uniqueWords.toLocaleString() + ' unique words'].filter(Boolean).join(' · ')}</small>
					<a href={jitenUrl(deck.id)} target="_blank" rel="noopener noreferrer">View on Jiten</a>
				</div>
			</section>
			<form id="import-jiten-options" class="choose-form" onsubmit={event => { event.preventDefault(); void importDeck(); }}>
				<fieldset class="scope">
					<legend class="section-heading">Import scope</legend>
					{#if detail?.total}
						<label class="check"><input type="radio" name="import-scope" value="whole" bind:group={scope} disabled={busy} /> Complete series (each volume separately)</label>
						<label class="check"><input type="radio" name="import-scope" value="parts" bind:group={scope} disabled={busy} /> Select volumes / episodes</label>
					{:else if deck.childCount && !detail && !busy}
						<button type="button" onclick={() => { if (deck) void loadDetails(deck.id); }}>Load volumes / episodes</button>
					{/if}
					{#if scope === 'parts' && detail}
						<div class="part-summary">
							<div><p aria-live="polite">{selectedIds.size} selected · Maximum {MAX_SELECTED} per import</p><small>Each selected part becomes a separate collection.</small></div>
							<button type="button" onclick={() => { selectedIds = new Set(); }} disabled={busy || !selectedIds.size}>Clear</button>
						</div>
						<ul class="part-list" aria-label="Volumes and episodes">
							{#each detail.children as child (child.id)}
								<li><label class="part-row">
									<input type="checkbox" aria-label={child.title} checked={selectedIds.has(child.id)} disabled={busy || (!selectedIds.has(child.id) && selectedIds.size >= MAX_SELECTED)} onchange={event => selectPart(child.id, event.currentTarget.checked)} />
									{@render thumbnail(child)}
									<span class="result-info"><strong dir="auto">{child.title}</strong>{#if child.uniqueWords !== undefined}<small>{child.uniqueWords.toLocaleString()} unique words</small>{/if}</span>
								</label></li>
							{/each}
						</ul>
						{#if detail.nextOffset !== undefined}<button type="button" disabled={busy} onclick={() => { if (deck) void loadDetails(deck.id, true); }}>Load more parts</button>{/if}
					{:else if isMultiVolume && detail}
						<div class="panel whole">
							<h3 class="section-heading">All {detail.total} volumes separately</h3>
							<p>Downloads each volume as its own collection inside this series, with individual covers when available.</p>
							{#if detail.nextOffset !== undefined}<small>All remaining volume pages will load automatically on import.</small>{/if}
						</div>
					{:else}
						<div class="panel whole">
							<h3 class="section-heading">One collection</h3>
							<p>All vocabulary for this title, saved together.</p>
							{#if deck.uniqueWords !== undefined}<small>{deck.uniqueWords.toLocaleString()} unique words before filtering</small>{/if}
						</div>
					{/if}
				</fieldset>
				<fieldset class="panel options" disabled={busy}>
					<legend class="visually-hidden">Import options</legend>
					<h3 class="section-heading">Import options</h3>
					<label for="jiten-order">Vocabulary order</label>
					<select id="jiten-order" bind:value={order}>
						<option value={3}>Title occurrences</option><option value={2}>General frequency</option><option value={1}>Chronological</option>
					</select>
					<label for="jiten-minimum">Minimum occurrences</label>
					<select id="jiten-minimum" bind:value={minimum}>
						<option value={0}>All words</option><option value={2}>2 or more</option><option value={5}>5 or more</option><option value={10}>10 or more</option>
					</select>
					<label class="check"><input type="checkbox" bind:checked={excludeKana} /> Exclude kana-only words</label>
					<label class="check"><input type="checkbox" bind:checked={importCovers} /> Save available covers to library</label>
					{#if scope === 'parts'}<small>Applies to all selected parts.</small>{/if}
				</fieldset>
			</form>
		{:else if attempt}
			<!-- Remount changing status elements if an extension replaced their text nodes. -->
			{#key resultHeading}
				<h2 class="stage-heading" tabindex="-1" bind:this={importHeading}>{resultHeading}</h2>
			{/key}
			{#if attempt === 'downloading'}
				{#key downloadIndex}
					<p class="muted" role="status">Downloading {downloadIndex + 1} of {rows.length} · {rows[downloadIndex]?.title}</p>
				{/key}
			{:else if attempt === 'download-error'}
				<p class="muted">No downloaded files from this attempt were saved.</p>
			{:else if importer.phase}
				{#key importer.index}
					<p class="muted" role="status">File {importer.index + 1} of {rows.length} · {rows[importer.index]?.title}</p>
				{/key}
			{:else}
				<p class="muted" role="status">Imported {savedCount} of {rows.length} {rows.length === 1 ? 'collection' : 'collections'}{skippedCount ? ' · ' + skippedCount + ' skipped' : ''}{failedCount ? ' · ' + failedCount + ' failed' : ''}{cancelled ? ' · Remaining collections were not saved' : ''}</p>
			{/if}
			{#if attempt !== 'download-error'}
				<div class="panel progress-panel" class:finished={!active} class:duplicate={importer.phase === 'duplicate'}>
					<div>
						<h3 class="section-heading" dir="auto">{attemptTitle}</h3>
						<ul class="progress-rows" aria-label="Import files">
							{#each rows as row, index (row.key)}
								{@const display = rowStatus(row, index)}
								<li>
									<div><strong dir="auto">{row.title}</strong>{#if display.message}{#key display.message}<small>{display.message}</small>{/key}{/if}</div>
									{#key display.label}<span class:danger={row.state === 'failed'}>{display.label}</span>{/key}
								</li>
							{/each}
						</ul>
						{#if attempt === 'downloading'}
							<progress value={downloadedCount} max={rows.length} aria-label="Downloads completed"></progress>
							<small>Local saves begin after all downloads finish.</small>
						{:else if importer.phase && importer.phase !== 'duplicate'}
							<progress value={processedCount} max={rows.length} aria-label="Local files processed"></progress>
							<small>{importer.stopping ? 'Finishing the current save, then stopping.' : 'Keep this page open while saving.'}</small>
						{/if}
					</div>
					{#if importer.phase === 'duplicate'}
						<section class="panel duplicate-options" aria-label="Duplicate import options">
							<h3 class="section-heading">{importer.duplicate ? 'Keep your existing copy' : 'Continue with this file'}</h3>
							{#if importer.duplicate}
								<p>The original reading progress and bookmarks are preserved.</p>
								<button class="primary" type="button" onclick={importer.skipDuplicate}>Skip duplicate</button>
								<button type="button" onclick={() => importer.continueImport(true)}>Import independent copy</button>
								{#if rows.length === 1}<button type="button" onclick={openExisting}>Open existing</button>{/if}
								<small>The independent copy starts with separate progress.</small>
							{:else}
								<button class="primary" type="button" onclick={() => importer.continueImport(false)}>Continue import</button>
							{/if}
							{#if importer.error}<p role="alert">{importer.error}</p>{/if}
						</section>
					{/if}
				</div>
			{/if}
		{/if}
		{#if busy && attempt !== 'downloading'}
			<div class="panel find-panel">
				{#key status}<p role="status">{status}</p>{/key}
				<progress aria-label="Jiten request progress"></progress>
				{#if step === 1}<button type="button" onclick={cancelRequest}>Cancel request</button>{/if}
			</div>
		{/if}
		{#if error}{#key error}<p class="notice" role="alert">{error}</p>{/key}{/if}
		{#if attempt === 'download-error' || (error && !attempt)}{@render manualFallback()}{/if}
	</main>

	<footer class="page-footer">
		<div class="measure footer-inner">
			<div class="footer-copy">
				{#if step === 2}
					<p>{selectedDecks.length ? selectedDecks.length + (selectedDecks.length === 1 ? ' collection selected.' : ' collections selected.') : 'Select at least one volume to continue.'}</p>
				{/if}
				<small>Data from <a href="https://jiten.moe/" target="_blank" rel="noopener noreferrer">Jiten</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>. Cover art has separate rights.</small>
				{#if step === 1}<small>Direct browser access depends on Jiten’s allowed origins.</small>{/if}
			</div>
			<div class="actions">
				{#if attempt === 'downloading'}
					<button type="button" onclick={cancelDownload}>Cancel request</button>
				{:else if importer.phase === 'saving'}
					{#if importer.index + 1 < rows.length}
						<button type="button" disabled={importer.stopping} onclick={() => importer.cancel(true)}>{importer.stopping ? 'Stopping after this save…' : 'Cancel remaining'}</button>
					{:else}
						<button type="button" disabled>Saving…</button>
					{/if}
				{:else if importer.phase}
					<button type="button" onclick={() => importer.cancel(true)}>Cancel import</button>
				{:else if attempt === 'download-error'}
					<button type="button" onclick={backToOptions}>Back to options</button>
					<button class="primary" type="button" disabled={disabled} onclick={importDeck}>Try again</button>
				{:else if attempt}
					<button type="button" onclick={resetWorkflow}>Import another</button>
					<a class="control primary" href={base + '/'}>Back to library</a>
				{:else if busy}
					{#if step !== 1}<button type="button" onclick={cancelRequest}>Cancel request</button>{/if}
				{:else if deck}
					<button type="button" onclick={backToResults}>{mode === 'search' ? 'Back to results' : 'Back to URL'}</button>
					<button class="primary" type="submit" form="import-jiten-options" disabled={disabled || !selectedDecks.length}>{scope === 'parts' ? 'Import ' + selectedDecks.length + ' selected' : isMultiVolume && detail ? 'Import all ' + detail.total + ' volumes' : 'Import to library'}</button>
				{:else}
					<a class="control" href={base + '/'}>Cancel</a>
				{/if}
			</div>
		</div>
	</footer>
</div>

<style>
	.page { min-height: 100dvh; display: flex; flex-direction: column; }
	.measure { box-sizing: border-box; width: 100%; max-width: calc(var(--content-width) + var(--gutter) * 2); margin-inline: auto; padding-inline: var(--gutter); }
	.masthead, .page-footer { background: var(--surface); }
	.masthead { border-bottom: 1px solid var(--border); }
	.masthead .measure { min-height: 64px; display: flex; align-items: center; }
	main { flex: 1; min-width: 0; padding-block: 12px 40px; }
	.back-link { display: inline-flex; min-height: var(--touch-target); align-items: center; gap: 8px; font-size: 0.875rem; text-decoration: none; }
	.back-link:hover { text-decoration: underline; }
	.heading { margin-top: 8px; font-weight: 500; }
	.intro { margin: 8px 0 20px; font-size: 0.875rem; }
	.steps { display: flex; gap: clamp(8px, 4vw, 64px); padding: 0; margin: 0 0 32px; border-bottom: 1px solid var(--border); list-style: none; }
	.steps li { position: relative; min-width: min(7rem, 28%); padding: 8px 0 12px; color: var(--muted); font-size: 0.875rem; }
	.steps li[aria-current] { color: var(--link); font-weight: 650; }
	.steps li[aria-current]::after { position: absolute; inset: auto 0 -1px; height: 3px; background: var(--link); content: ''; }
	.import-mode { display: inline-flex; padding: 3px; border-radius: var(--notice-radius); background: var(--track); }
	.import-mode button { min-height: var(--touch-target); border-color: transparent; background: transparent; color: var(--muted); }
	.import-mode button[aria-pressed='true'] { background: var(--surface); color: var(--text); }
	.find-form { display: grid; gap: 8px; margin-top: 16px; }
	.find-fields { display: grid; grid-template-columns: minmax(0, 1fr) minmax(9rem, 14rem) minmax(8rem, 11rem); gap: 12px; }
	.url-form .find-fields { grid-template-columns: minmax(0, 1fr) minmax(9rem, 14rem); }
	.find-form label, .options > label { font-size: 0.875rem; }
	.find-form small { margin-top: 8px; }
	.find-fields > :is(input, select, button), .options select { width: 100%; min-width: 0; min-height: var(--touch-target); }
	.results-count { margin: 30px 0 10px; font-size: 0.875rem; }
	.results, .part-list, .progress-rows { margin: 0; padding: 0; list-style: none; }
	.results { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
	.result { justify-content: start; width: 100%; min-height: 106px; gap: 14px; padding: 10px 12px; border-color: var(--border); text-align: start; }
	.thumbnail { width: 58px; aspect-ratio: 2 / 3; flex: none; display: grid; place-items: center; overflow: hidden; border-radius: 4px; background: var(--selected); }
	.thumbnail img { display: block; width: 100%; height: 100%; object-fit: contain; }
	.result-info { display: grid; align-content: center; gap: 6px; min-width: 0; overflow-wrap: anywhere; }
	.result-info small, .progress-rows small { font-size: 0.78rem; }
	.result-pages { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-top: 20px; }
	.deck-preview { display: flex; align-items: start; gap: 16px; padding-bottom: 20px; border-bottom: 1px solid var(--border); }
	.deck-preview .thumbnail { width: 72px; }
	.section-heading { font-size: 1.45rem; font-weight: 500; }
	.deck-preview .section-heading { font-size: clamp(1.45rem, 3vw, 1.9rem); }
	.deck-preview a { width: fit-content; font-size: 0.875rem; }
	.choose-form { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(14rem, 0.95fr); align-items: start; gap: 36px; margin-top: 20px; }
	.scope { min-width: 0; padding: 0; border: 0; margin: 0; }
	.scope legend { padding: 0; margin-bottom: 4px; }
	.check { display: flex; align-items: center; min-height: var(--touch-target); gap: 10px; }
	.check input, .part-row input { flex: none; width: 18px; height: 18px; margin: 0; }
	.part-summary { display: flex; justify-content: space-between; flex-wrap: wrap; align-items: center; gap: 8px; margin: 12px 0; }
	.part-summary p { margin: 0 0 4px; font-size: 0.875rem; }
	.part-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 16px; margin-bottom: 12px; }
	.part-row { display: flex; align-items: center; min-height: 54px; gap: 10px; padding: 6px 10px; border: 1px solid var(--border); border-radius: var(--notice-radius); background: var(--surface); cursor: pointer; }
	.part-row:has(input:focus-visible) { outline: var(--focus-ring); outline-offset: var(--focus-offset); }
	.part-row .thumbnail { width: 36px; }
	.part-row :global(.brand) { transform: scale(0.75); }
	.panel { box-sizing: border-box; min-width: 0; padding: 20px; border: 1px solid var(--border); border-radius: var(--notice-radius); background: var(--surface); }
	.find-panel { display: grid; align-content: start; gap: 12px; margin-top: 24px; padding: clamp(16px, 3vw, 30px); }
	.find-panel p { margin: 0; color: var(--muted); line-height: 1.5; }
	.find-panel button { justify-self: start; min-height: var(--touch-target); }
	.find-panel progress { width: 100%; height: 6px; }
	.whole { margin-top: 12px; }
	.whole p, .manual p { color: var(--muted); line-height: 1.5; }
	.options { display: grid; align-content: start; gap: 8px; margin: 0; }
	.options .section-heading { margin-bottom: 8px; }
	.options > label:not(.check) { margin-top: 4px; }
	.stage-heading { margin: 0; font: 500 clamp(1.55rem, 3vw, 2.125rem) / 1.2 var(--serif); overflow-wrap: anywhere; }
	.progress-panel { display: grid; gap: 24px; margin-top: 22px; padding: 22px; }
	.progress-panel.duplicate { grid-template-columns: minmax(0, 1.35fr) minmax(14rem, 0.85fr); align-items: start; }
	.progress-panel > div { min-width: 0; max-width: 42rem; }
	.progress-rows { margin-block: 14px 18px; }
	.progress-rows li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 12px; padding-block: 12px; border-bottom: 1px solid var(--border); overflow-wrap: anywhere; }
	.progress-rows small, .progress-panel > div > small { display: block; margin-top: 5px; }
	.progress-rows li > span { color: var(--link); font-size: 0.875rem; }
	.progress-rows li > .danger { color: var(--danger); }
	.progress-panel progress { width: 100%; height: 6px; }
	.duplicate-options { display: grid; gap: 8px; }
	.duplicate-options p { margin: 0 0 12px; color: var(--muted); }
	.manual { margin-top: 16px; }
	.page-footer { position: sticky; bottom: 0; border-top: 1px solid var(--border); }
	.footer-inner { display: flex; align-items: center; justify-content: space-between; gap: 12px 24px; padding-block: 14px; }
	.footer-copy p { margin: 0 0 4px; font-size: 0.875rem; }
	.footer-copy small { display: block; font-size: 0.75rem; }
	.actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
	.actions > :is(button, a), .part-summary button, .scope > button, .duplicate-options button { min-height: var(--touch-target); }
	.actions > a.primary { color: var(--on-accent); }
	@media (max-width: 56rem) { .results { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
	@media (max-width: 40rem) {
		main { padding-bottom: 24px; }
		.steps { margin-bottom: 20px; }
		.find-fields { grid-template-columns: minmax(0, 1.4fr) minmax(7rem, 1fr); }
		.find-fields input { grid-column: 1 / -1; }
		.url-form .find-fields, .results, .choose-form, .part-list, .progress-panel.duplicate { grid-template-columns: minmax(0, 1fr); }
		.choose-form { gap: 20px; }
		.result { min-height: 108px; }
		.finished.progress-panel { padding: 0; border: 0; background: transparent; }
		.finished .progress-rows { display: grid; gap: 8px; }
		.finished .progress-rows li { padding: 12px; border: 1px solid var(--border); border-radius: var(--notice-radius); background: var(--surface); }
		.page-footer { position: static; }
		.footer-inner { align-items: start; flex-direction: column; }
		.footer-inner .actions { width: 100%; }
		.footer-inner .actions > * { flex: 1 1 auto; }
	}
	@media (max-height: 38rem) { .page-footer { position: static; } }
</style>

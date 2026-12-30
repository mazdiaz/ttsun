<script lang="ts">
	import { readKnownWords, unknownVocabulary } from '$lib/reader/known-words';
	import { lookupDictionary, readDictionaryInfo } from '$lib/dictionary/database';
	import type { DictionaryInfo } from '$lib/dictionary/parser';
	import { onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import Icon from '$lib/ui/Icon.svelte';
	import PitchGraph from '$lib/reader/PitchGraph.svelte';
	import StudyAnnotation from '$lib/ai/StudyAnnotation.svelte';
	import StudyExampleGenerator from '$lib/ai/StudyExampleGenerator.svelte';
	import { AI_PREFERENCES, readAiPreferences } from '$lib/ai/client';
	import { studyExample, type StudyHighlightStyle } from '$lib/reader/study-highlight';
	import { rubyParts, pitchPatterns } from '$lib/collections/pronunciation';
	import { openCollections, storageError, BLOCKED_STORAGE, CLOSED_STORAGE, type Collection, type CollectionsDatabase } from '$lib/collections/database';
	import { openReaderSource, type ReaderSource } from '$lib/collections/reader-source';
	import { readStudyEntries, searchStudy, saveStudyPosition, meaningPreview, studyColumns, STUDY_PAGE_SIZE, readOccurrenceCounts, readKanaOnlyIndices, orderStudyIndices, shuffledRanks, STUDY_ORDERS, MINIMUM_OCCURRENCES, type StudyOrder, type StudyEntry } from '$lib/collections/study';

	const VISIBILITY_KEY = 'ttsun:study-visibility-v1';
	let ai = $state(readAiPreferences());
	function updateAiPreferences(event: StorageEvent) {
		if (event.key === AI_PREFERENCES || event.key === null) ai = readAiPreferences();
	}
	let collection = $state.raw<Collection | undefined>(undefined);
	let database: CollectionsDatabase | undefined;
	let source: ReaderSource | undefined;
	let cards = $state.raw<(StudyEntry & { meaningFromDictionary?: boolean; readingFromDictionary?: boolean })[]>([]);
	let dictionaryInfo = $state<DictionaryInfo>();
	let expandedMeanings = $state.raw<Set<number>>(new Set());
	let controlsOpen = $state(true);
	let focusMode = $state(false);
	let panel = $state<'settings' | 'search' | undefined>(undefined);
	let panelOpener: HTMLButtonElement | undefined;
	let searchInput = $state<HTMLInputElement | undefined>(undefined);
	let settingsPanel = $state<HTMLElement | undefined>(undefined);
	let controlsButton = $state<HTMLButtonElement | undefined>(undefined);
	let jumpOpen = $state(false);
	let targetPage = $state<number>();
	let pageInput = $state<HTMLInputElement | undefined>(undefined);
	let jumpButton = $state<HTMLButtonElement | undefined>(undefined);
	let list = $state.raw<number[]>([]);
	let matches = $state.raw<number[] | undefined>(undefined);
	let bookmarks = $state.raw<Set<number>>(new Set());
	let query = $state('');
	let submittedQuery = $state('');
	let onlySaved = $state(false);
	let page = $state(1);
	let pageCount = $derived(Math.max(1,Math.ceil(list.length/STUDY_PAGE_SIZE)));
	let ready = $state(false);
	let busy = $state(true);
	let savingBookmark = $state(false);
	let error = $state('');
	let notice = $state('');
	let showReading = $state(true);
	let knownWords = $state.raw(new Set<string>());
	let hideKnown = $state(false);
	let unknownIndices: Set<number> | undefined;
	let showKanaOnly = $state(true);
	let kanaOnlyIndices: Set<number> | undefined;
	let showMeaning = $state(true);
	let showSentence = $state(true);
	let showAi = $derived(ai.enabled && showSentence && (ai.explanation || ai.translation));
	let highlightStyle = $state<StudyHighlightStyle>('background');
	let showOccurrences = $state(true);
	let showFurigana = $state(true);
	let showPitch = $state(true);
	let showFrequency = $state(true);
	let order = $state<StudyOrder>('original');
	let minimum = $state(0);
	let draftOrder = $state<StudyOrder>('original');
	let draftMinimum = $state(0);
	let counts: Map<number, number> | undefined;
	let ranks: Uint32Array | undefined;
	let indexing = $state(false);
	let visibleIndex = $state(0);
	let normalIndex = 0;
	let savedIndex = -1;
	let activityAt = 0;
	let timer: number | undefined;
	let generation = 0;
	let active = true;
	let region = $state<HTMLElement | undefined>(undefined);
	let columns = $derived(collection ? studyColumns(collection.headers) : undefined);
	let filtered = $derived(matches !== undefined || onlySaved || order !== 'original' || minimum > 0 || hideKnown || !showKanaOnly);
	let positionLabel = $derived(filtered ? (list.length ? (list.indexOf(visibleIndex)+1)+' of '+list.length : '0 matching entries') : (visibleIndex+1)+' of '+(collection?.counts.vocabulary ?? 0));

	function toggleMeaning(index: number) {
		const next = new Set(expandedMeanings);
		if (next.has(index)) next.delete(index); else next.add(index);
		expandedMeanings = next;
	}
	async function openPanel(kind: 'settings' | 'search', opener: HTMLButtonElement) {
		jumpOpen = false;
		if (panel === kind) { closePanel(); return; }
		panelOpener = opener;
		panel = kind;
		if (kind === 'settings') { draftOrder = order; draftMinimum = minimum; }
		await tick();
		if (kind === 'search') searchInput?.focus({preventScroll:true});
		else settingsPanel?.querySelector<HTMLElement>('input:not(:disabled), button')?.focus({preventScroll:true});
	}
	function closePanel() {
		panel = undefined;
		void tick().then(()=>panelOpener?.focus({preventScroll:true}));
	}
	function toggleControls() {
		if (focusMode) { focusMode = false; controlsOpen = true; }
		else controlsOpen = !controlsOpen;
		if (!controlsOpen) { panel = undefined; jumpOpen = false; }
	}
	function enterFocus() {
		panel = undefined; jumpOpen = false; controlsOpen = false; focusMode = true;
		void tick().then(()=>controlsButton?.focus({preventScroll:true}));
	}
	async function toggleJump() {
		panel = undefined; jumpOpen = !jumpOpen;
		if (jumpOpen) {
			targetPage = page;
			await tick(); pageInput?.focus({preventScroll:true}); pageInput?.select();
		} else jumpButton?.focus({preventScroll:true});
	}
	function keyboard(event: KeyboardEvent) {
		if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
		if (event.key === 'Escape') {
			if (panel) { event.preventDefault(); closePanel(); }
			else if (jumpOpen) { event.preventDefault(); void toggleJump(); }
			else if (focusMode) { event.preventDefault(); toggleControls(); }
			return;
		}
		if (panel || jumpOpen || busy || savingBookmark || !ready || document.querySelector('dialog[open]') || document.getSelection()?.toString()) return;
		const target = event.target;
		if (!(target instanceof Element) || target.closest('input, textarea, select, button, a, [contenteditable]:not([contenteditable="false"]), [role="dialog"], [role="menu"]')) return;
		if (target !== document.body && target !== document.documentElement && !region?.contains(target)) return;
		if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
		const next = page + (event.key === 'ArrowRight' ? 1 : -1);
		if (next < 1 || next > pageCount) return;
		event.preventDefault(); void go(next);
	}
	async function refresh() {
		if (!database || !collection || busy || savingBookmark) return;
		capture();
		try {
			if (!filtered) await saveStudyPosition(database,collection.id,normalIndex,performance.timeOrigin+performance.now());
			window.location.reload();
		} catch { notice = 'Study progress could not be saved. Try again.'; }
	}
	function visibility() {
		try { localStorage.setItem(VISIBILITY_KEY,JSON.stringify({reading:showReading,meaning:showMeaning,sentence:showSentence,occurrences:showOccurrences,furigana:showFurigana,pitch:showPitch,frequency:showFrequency,highlightStyle,showKanaOnly})); }
		catch { notice = 'Field visibility could not be saved.'; }
	}
	function readVisibility() {
		try {
			const saved = JSON.parse(localStorage.getItem(VISIBILITY_KEY) ?? 'null');
			showReading = saved?.reading !== false;
			showKanaOnly = saved?.showKanaOnly !== false;
			showMeaning = saved?.meaning !== false;
			showSentence = saved?.sentence !== false;
			showOccurrences = saved?.occurrences !== false;
			showFurigana = saved?.furigana !== false;
			showPitch = saved?.pitch !== false;
			showFrequency = saved?.frequency !== false;
			highlightStyle = saved?.highlightStyle === 'underline' ? 'underline' : 'background';
		} catch { /* Keep defaults. */ }
	}
	function rebuildList() {
		const all = matches ?? Array.from({length:collection?.counts.vocabulary ?? 0},(_,i)=>i);
		const selected = all.filter(index=>(!hideKnown || unknownIndices?.has(index)) && (!onlySaved || bookmarks.has(index)) && (showKanaOnly || !kanaOnlyIndices?.has(index)));
		list = orderStudyIndices(selected,order,minimum,counts,ranks);
	}
	// Restore the ordinary reading anchor or its next visible entry when only
	// the script filter is active; never rewrite saved unfiltered progress.
	async function resumeNormal() {
		const next = list.find(index=>index>=normalIndex) ?? list.at(-1);
		await loadPage(next === undefined ? 1 : Math.floor(list.indexOf(next)/STUDY_PAGE_SIZE)+1,next);
	}
	async function changeKnownVisibility(checked: boolean) {
		if (!ready || busy || savingBookmark || !source) return;
		leave();
		busy = true;
		try {
			if (checked && !unknownIndices) {
				const entries = await unknownVocabulary(source, knownWords);
				if (!active) return;
				unknownIndices = new Set(entries.map(entry => entry.index));
			}
			hideKnown = checked;
			rebuildList();
			if (matches !== undefined || onlySaved || order !== 'original' || minimum > 0) await loadPage(1);
			else await resumeNormal();
		} catch { error = 'Could not filter known words. Try again.'; }
		finally { if (active) busy = false; }
	}

	async function changeKanaVisibility(checked: boolean) {
		if (!ready || busy || savingBookmark || !database || !collection || checked === showKanaOnly) return;
		leave();
		const job = ++generation;
		busy = true; error = '';
		try {
			if (!checked && !kanaOnlyIndices) {
				const found = await readKanaOnlyIndices(database,collection,()=>!active || generation !== job);
				if (!found || !active || generation !== job) return;
				kanaOnlyIndices = found;
			}
			showKanaOnly = checked;
			visibility();
			rebuildList();
			if (matches !== undefined || onlySaved || order !== 'original' || minimum > 0) await loadPage(1);
			else await resumeNormal();
		} catch (cause) {
			if (active && generation === job) error = storageError(cause,'Could not filter kana-only words. Try again.');
		} finally {
			if (active && generation === job) busy = false;
		}
	}
	async function applyOrder() {
		if (!ready || busy || savingBookmark || !database || !collection) return;
		const nextOrder = draftOrder, nextMinimum = draftMinimum;
		if (nextOrder === order && nextMinimum === minimum) return;
		if (columns?.occurrences === -1 && (nextOrder === 'most' || nextOrder === 'least' || nextMinimum > 0)) return;
		leave();
		const job = ++generation;
		busy = true; error = '';
		try {
			if (!counts && (nextOrder === 'most' || nextOrder === 'least' || nextMinimum > 0)) {
				indexing = true;
				const found = await readOccurrenceCounts(database,collection,()=>!active || generation !== job);
				if (!found || !active || generation !== job) return;
				counts = found;
			}
			if (nextOrder === 'shuffle' && !ranks) ranks = shuffledRanks(collection.counts.vocabulary);
			order = nextOrder; minimum = nextMinimum;
			rebuildList();
			indexing = false;
			if (matches !== undefined || onlySaved || order !== 'original' || minimum > 0) await loadPage(1);
			else await resumeNormal();
			if (!error) closePanel();
		} catch (cause) {
			if (active && generation === job) error = storageError(cause,'Could not load word occurrences. Try again.');
		} finally {
			if (active) indexing = false;
			if (active && generation === job) busy = false;
		}
	}
	function capture() {
		if (!ready || busy || !cards.length || !region) return;
		const items = region.querySelectorAll<HTMLElement>('[data-study-index]');
		const first = Array.from(items).find(item=>item.getBoundingClientRect().bottom > 68);
		if (!first) return;
		visibleIndex = Number(first.dataset.studyIndex);
		if (!filtered && normalIndex !== visibleIndex) {
			normalIndex = visibleIndex;
			activityAt = performance.timeOrigin + performance.now();
		}
	}
	function persist() {
		window.clearTimeout(timer); timer = undefined;
		const db = database, id = collection?.id, index = normalIndex, at = activityAt;
		if (!db || !id || index === savedIndex || !at) return;
		// Record the queued index; later writes carry their own monotonic timestamp.
		savedIndex = index;
		void saveStudyPosition(db,id,index,at).catch(()=>{
			if (active && database === db) { if (savedIndex === index) savedIndex = -1; notice = 'Study progress could not be saved.'; }
		});
	}
	function onScroll() {
		capture();
		if (ready && !busy && !filtered && normalIndex !== savedIndex && timer === undefined) timer = window.setTimeout(persist,150);
	}
	function leave() { capture(); persist(); }
	function visibilityChange() { if (document.visibilityState === 'hidden') leave(); }

	async function loadPage(target: number, resume?: number) {
		if (!database || !collection) return;
		const job = ++generation;
		busy = true; error = '';
		try {
			const nextPage = Math.min(Math.max(1,target),pageCount);
			const indices = list.slice((nextPage-1)*STUDY_PAGE_SIZE,nextPage*STUDY_PAGE_SIZE);
			const batch = await readStudyEntries(database,collection,indices);
			if (!active || generation !== job) return;
			let enriched: (StudyEntry & { meaningFromDictionary?: boolean; readingFromDictionary?: boolean })[] = batch;
			if (dictionaryInfo) {
				const missing = batch.filter(entry => !entry.meaning || !entry.reading);
				if (missing.length) {
					try {
						const found = await lookupDictionary(missing.map(entry => ({
							key: String(entry.index),
							word: entry.word,
							reading: entry.reading || undefined
						})));
						if (!active || generation !== job) return;
						enriched = batch.map(entry => {
							const match = found.get(String(entry.index));
							if (!match) return entry;
							const fillMeaning = !entry.meaning && !!match.definition;
							const fillReading = !entry.reading && !!match.reading && match.reading !== entry.word;
							if (!fillMeaning && !fillReading) return entry;
							return {
								...entry,
								...(fillMeaning ? { meaning: match.definition, meaningFromDictionary: true } : {}),
								...(fillReading ? { reading: match.reading, readingFromDictionary: true } : {})
							};
						});
					} catch { /* Keep original entries if dictionary lookup fails. */ }
				}
			}
			cards = enriched; page = nextPage;
			expandedMeanings = new Set();
			await tick();
			if (!active || generation !== job) return;
			const next = resume !== undefined && indices.includes(resume) ? resume : indices[0];
			if (next !== undefined) {
				visibleIndex = next;
				if (!filtered && normalIndex !== next) {
					normalIndex = next; activityAt = performance.timeOrigin + performance.now(); persist();
				}
				if (resume !== undefined) document.getElementById('study-entry-'+next)?.scrollIntoView({block:'start'});
				else window.scrollTo(0,0);
			} else window.scrollTo(0,0);
		} catch (cause) { if (active && generation === job) error = storageError(cause,'Could not load study entries.'); }
		finally { if (active && generation === job) busy = false; }
	}
	async function go(target: number) {
		if (busy || savingBookmark) return;
		leave(); jumpOpen = false; await loadPage(target);
	}
	async function search() {
		if (busy || savingBookmark || !database || !collection || !query.trim()) return;
		leave();
		const job = ++generation;
		const q = query.trim();
		busy = true; error = '';
		try {
			const found = await searchStudy(database,collection,q,()=>!active || job !== generation);
			if (!found || !active || job !== generation) return;
			matches = found; submittedQuery = q;
			rebuildList();
			await loadPage(1);
			if (!error) closePanel();
		} catch (cause) { if (active && job === generation) error = storageError(cause,'Could not search this collection.'); }
		finally { if (active && job === generation) busy = false; }
	}
	async function clearSearch() {
		if (busy || savingBookmark) return;
		query = ''; submittedQuery = ''; matches = undefined;
		rebuildList();
		if (onlySaved || order !== 'original' || minimum > 0) await loadPage(1);
		else await resumeNormal();
		closePanel();
	}
	// A single reset returns to the saved unfiltered anchor, not the first
	// filtered result. Keep visibility preferences and bookmarks intact.
	async function clearFilters() {
		if (!ready || busy || savingBookmark) return;
		leave();
		query = ''; submittedQuery = ''; matches = undefined; onlySaved = false;
		order = 'original'; minimum = 0; draftOrder = order; draftMinimum = minimum;
		hideKnown = false;
		if (!showKanaOnly) { showKanaOnly = true; visibility(); }
		rebuildList();
		await resumeNormal();
	}
	async function filterSaved(checked: boolean) {
		if (busy || savingBookmark) return;
		leave(); onlySaved = checked; rebuildList();
		if (matches !== undefined || onlySaved || order !== 'original' || minimum > 0) await loadPage(1);
			else await resumeNormal();
	}
	async function toggleBookmark(index: number) {
		if (!source?.setBookmark || savingBookmark || busy) return;
		savingBookmark = true; notice = '';
		try {
			const items = await source.setBookmark('vocabulary',index,!bookmarks.has(index));
			if (!active) return;
			bookmarks = new Set(items.filter(item=>item.mode==='vocabulary').map(item=>item.index));
			if (onlySaved) { rebuildList(); await loadPage(page); }
		} catch (cause) { if (active) notice = cause instanceof Error ? cause.message : 'Could not save bookmark.'; }
		finally { if (active) savingBookmark = false; }
	}

	onMount(()=>{
		ai = readAiPreferences();
		window.addEventListener('storage', updateAiPreferences);
		readVisibility();
		async function init() {
			try {
				const id = new URLSearchParams(window.location.search).get('id');
				if (!id) throw new Error('Open a collection from the library first.');
				const callbacks = {blocked:()=>{if(active) notice=BLOCKED_STORAGE;},closed:()=>{if(active) notice=CLOSED_STORAGE;}};
				const db = await openCollections(callbacks);
				if (!active) {db.close();return;}
				database = db;
				const record = await db.get('collections',id);
				if (!record) throw new Error('This collection is unavailable.');
				const connection = await openReaderSource(id,callbacks);
				if (!active) {connection?.close();return;}
				if (!connection) throw new Error('This collection is unavailable.');
				source = connection;
				try { knownWords = await readKnownWords(); }
				catch { notice = 'Could not load your known word list.'; }
				try { dictionaryInfo = await readDictionaryInfo(); }
				catch { /* Dictionary fallback is optional. */ }
				if (!active) return;
				collection = record;
				bookmarks = new Set((connection.initialBookmarks ?? []).filter(item=>item.mode==='vocabulary').map(item=>item.index));
				normalIndex = Math.min(record.counts.vocabulary-1,Math.max(0,record.studyPosition?.index ?? 0));
				savedIndex = normalIndex;
				visibleIndex = normalIndex;
				if (!showKanaOnly) {
					const found = await readKanaOnlyIndices(db,record,()=>!active);
					if (!found || !active) return;
					kanaOnlyIndices = found;
				}
				rebuildList();
				ready = true;
				if (!showKanaOnly) await resumeNormal();
				else await loadPage(Math.floor(normalIndex/STUDY_PAGE_SIZE)+1,normalIndex > 0 ? normalIndex : undefined);
			} catch (cause) { if(active) { error = cause instanceof Error ? cause.message : 'Could not open Study.'; busy = false; } }
		}
		void init();
		window.addEventListener('scroll',onScroll,{passive:true});
		window.addEventListener('keydown',keyboard);
		window.addEventListener('pagehide',leave);
		document.addEventListener('visibilitychange',visibilityChange);
		return ()=>{
			window.removeEventListener('storage', updateAiPreferences);
			leave(); active=false; generation++;
			window.removeEventListener('scroll',onScroll);
			window.removeEventListener('keydown',keyboard);
			window.removeEventListener('pagehide',leave);
			document.removeEventListener('visibilitychange',visibilityChange);
			window.clearTimeout(timer);
			source?.close(); database?.close();
		};
	});
</script>

<svelte:head><title>{collection ? collection.title + ' · Study · Ttsun' : 'Study · Ttsun'}</title></svelte:head>

<div class="study-shell" class:focusMode class:panelOpen={!!panel} data-study-highlight={highlightStyle}>
	<div class="study-controls-shell" class:expanded={controlsOpen && !!collection}>
		<header class="study-actions toolbar-actions" data-reader-controls>
			<a hidden={focusMode} class="control study-home" href="{base}/" aria-label="Library" title="Back to library" onclick={leave}><Icon name="back" size={17}/> <span>Library</span></a>
			{#if collection}
				<h1 hidden={!controlsOpen} dir="auto" title={collection.title} aria-label={collection.title} data-study-text={collection.title}></h1>
				<div class="header-actions" hidden={!controlsOpen}>
					<button type="button" class="icon-button" aria-label="Search collection" title="Search collection" aria-expanded={panel === 'search'} aria-controls="study-search-panel" disabled={!ready || busy || savingBookmark} onclick={event=>openPanel('search',event.currentTarget)}><Icon name="search"/></button>
					<button type="button" class="icon-button" aria-label="Bookmarked only" title="Show bookmarked entries only" aria-pressed={onlySaved} disabled={!ready || busy || savingBookmark} onclick={()=>{panel=undefined;jumpOpen=false;void filterSaved(!onlySaved);}}><Icon name="bookmark"/></button>
					{#if knownWords.size}
						<button type="button" class="icon-button known-toggle" aria-label="Hide known words"
							aria-pressed={hideKnown} title={hideKnown ? 'Show all entries' : 'Hide known words'}
							disabled={!ready || busy || savingBookmark} onclick={() => { panel = undefined; jumpOpen = false; void changeKnownVisibility(!hideKnown); }}><Icon name="filter"/></button>
					{/if}
					<button type="button" class="icon-button" aria-label="Quick settings" title="Quick settings" aria-expanded={panel === 'settings'} aria-controls="study-settings" onclick={event=>openPanel('settings',event.currentTarget)}><Icon name="settings"/></button>
					<button type="button" class="icon-button" aria-label="Enter focus mode" title="Enter focus mode" onclick={enterFocus}><Icon name="focus"/></button>
				</div>
				<button type="button" class="icon-button" bind:this={controlsButton} aria-controls="study-controls" aria-expanded={controlsOpen} aria-label={focusMode ? 'Exit focus mode' : controlsOpen ? 'Hide reader controls' : 'Show reader controls'} title={focusMode ? 'Exit focus mode' : controlsOpen ? 'Hide reader controls' : 'Show reader controls'} onclick={toggleControls}><Icon name={focusMode ? 'focus' : controlsOpen ? 'close' : 'controls'}/></button>
			{/if}
		</header>
		{#if collection}
			<footer id="study-controls" aria-label="Reader controls" hidden={!controlsOpen} data-reader-controls>
				<nav class="modes reader-mode-tabs" aria-label="Reader mode">
					{#if collection.counts.sentence}
						<a aria-label="Sentences" data-label="Sentences" href="{base}/reader/?{new URLSearchParams({id:collection.id,mode:'sentence'})}" data-sveltekit-reload onclick={leave}></a>
					{:else}<span role="link" aria-disabled="true" aria-label="Sentences unavailable" data-label="Sentences unavailable"></span>{/if}
					<a aria-label="Vocabulary" data-label="Vocabulary" href="{base}/reader/?{new URLSearchParams({id:collection.id,mode:'vocabulary'})}" data-sveltekit-reload onclick={leave}></a>
					<a aria-label="Study" data-label="Study" href="{base}/study/?{new URLSearchParams({id:collection.id})}" aria-current="page" onclick={event=>event.preventDefault()}></a>
				</nav>
				<nav class="pager reader-pager" aria-label="Study navigation">
					<button type="button" class="icon-button" aria-label="Previous study page" title="Previous page" disabled={busy || savingBookmark || page===1} onclick={()=>go(page-1)}><Icon name="previous" size={17}/></button>
					<button type="button" class="reader-counter" data-counter={`Page ${page} of ${pageCount}`} aria-label={`Page ${page} of ${pageCount}`} bind:this={jumpButton} aria-expanded={jumpOpen} aria-controls="study-jump" disabled={busy || pageCount===1} onclick={toggleJump}><Icon name="chevron" size={14}/></button>
					<button type="button" class="icon-button" aria-label="Next study page" title="Next page" disabled={busy || savingBookmark || page>=pageCount} onclick={()=>go(page+1)}><Icon name="next" size={17}/></button>
					<button type="button" class="icon-button study-refresh" aria-label="Refresh page" title="Refresh page for fresh Migaku analysis" disabled={busy || savingBookmark} onclick={refresh}><Icon name="refresh" size={17}/></button>
				</nav>
				<div class="page-readout reader-position muted">
					<span class="reader-counter" data-counter={positionLabel} role="group" aria-label={positionLabel}></span>
					{#if !filtered}<progress value={visibleIndex+1} max={collection.counts.vocabulary} aria-label="Study position"></progress>{/if}
				</div>
				<form id="study-jump" class="notice page-jump" aria-label="Jump to page" hidden={!jumpOpen} onsubmit={event=>{
					event.preventDefault();
					if (targetPage && Number.isInteger(targetPage) && targetPage>=1 && targetPage<=pageCount) void go(targetPage);
				}}>
					<label for="study-page-number">Page number</label>
					<div><input id="study-page-number" type="number" min="1" max={pageCount} bind:this={pageInput} bind:value={targetPage} required/><button type="submit" class="primary">Go to page</button><button type="button" onclick={toggleJump}>Cancel</button></div>
				</form>
			</footer>
		{/if}
	</div>
	{#if collection}
		<aside id="study-settings" class="study-panel" aria-label="Quick settings" bind:this={settingsPanel} hidden={panel!=='settings'}>
			<div class="panel-body">
				<div class="panel-heading"><h2 class="section-heading">Study settings</h2></div>
				<fieldset class="field-visibility">
					<legend>Show fields</legend>
					<label><input type="checkbox" bind:checked={showReading} onchange={visibility} disabled={columns?.reading === -1 && !dictionaryInfo}/> Reading fallback</label>
					<label><input type="checkbox" bind:checked={showFurigana} onchange={visibility} disabled={columns?.furigana === -1 || columns?.reading === -1}/> Furigana</label>
					<label><input type="checkbox" bind:checked={showPitch} onchange={visibility} disabled={columns?.pitch === -1 || columns?.reading === -1}/> Pitch accent</label>
					<label><input type="checkbox" bind:checked={showOccurrences} onchange={visibility} disabled={columns?.occurrences === -1}/> Occurrences</label>
					<label><input type="checkbox" bind:checked={showFrequency} onchange={visibility} disabled={columns?.frequency === -1}/> Frequency rank</label>
					<label><input type="checkbox" bind:checked={showMeaning} onchange={visibility} disabled={columns?.meaning === -1 && !dictionaryInfo}/> Meaning</label>
					<label><input type="checkbox" bind:checked={showSentence} onchange={visibility} disabled={columns?.sentence === -1}/> Sentence</label>
				</fieldset>
				<div class="highlight-setting">
					<label for="study-highlight-style">Target word highlight</label>
					<select id="study-highlight-style" bind:value={highlightStyle} onchange={visibility} disabled={!showSentence || columns?.sentence === -1}>
						<option value="background">Background</option>
						<option value="underline">Underline</option>
					</select>
				</div>
				<div class="kana-setting">
					<label><input type="checkbox" checked={hideKnown} disabled={!knownWords.size || !ready || busy || savingBookmark} onchange={event => changeKnownVisibility(event.currentTarget.checked)}/> Hide known words</label>
					<a href="{base}/settings/?section=known" onclick={leave}>{knownWords.size ? 'Manage known words' : 'Import known words'}</a>
					<a href="{base}/settings/?section=dictionary" onclick={leave}>{dictionaryInfo ? 'Manage dictionary' : 'Import dictionary'}</a>
					<label><input type="checkbox" checked={showKanaOnly} disabled={!ready || busy || savingBookmark} onchange={event=>{void changeKanaVisibility(event.currentTarget.checked);}}/> Show kana-only words</label>
					<p class="muted missing">Turn off to skip hiragana- and katakana-only entries, including particles.</p>
				</div>
				<form class="order-settings" onsubmit={event=>{event.preventDefault();void applyOrder();}}>
					<label for="study-order">Study order</label>
					<select id="study-order" bind:value={draftOrder} disabled={busy || savingBookmark}>
						{#each STUDY_ORDERS as option}
							<option value={option.value} disabled={columns?.occurrences === -1 && (option.value === 'most' || option.value === 'least')}>{option.label}</option>
						{/each}
					</select>
					<label for="minimum-occurrences">Minimum occurrences</label>
					<select id="minimum-occurrences" bind:value={draftMinimum} disabled={busy || savingBookmark || columns?.occurrences === -1}>
						{#each MINIMUM_OCCURRENCES as count}<option value={count}>{count === 0 ? 'All words' : count+' or more'}</option>{/each}
					</select>
					{#if columns?.occurrences === -1}<p class="muted missing">This CSV has no occurrence count column.</p>{/if}
					<button type="submit" class="primary" disabled={busy || savingBookmark || (order === draftOrder && minimum === draftMinimum)}>Apply study order</button>
					<p class="muted missing">Sorting and filters last for this Study visit. Your original reading position is preserved.</p>
					{#if indexing}<p role="status">Reading word occurrences…</p>{/if}
					{#if error}<p role="alert">{error}</p>{/if}
				</form>
				{#if columns?.meaning === -1 && !dictionaryInfo}<p class="muted missing">This CSV has no recognized meaning column.</p>{/if}
				<a class="control quiet" href="{base}/settings/" onclick={leave}>Appearance settings</a>
			</div>
			<div class="panel-footer">
				<small>Field visibility saves automatically</small>
				<button type="button" class="icon-button" aria-label="Close quick settings" title="Close quick settings" onclick={closePanel}><Icon name="close"/></button>
			</div>
		</aside>
		<aside id="study-search-panel" class="study-panel" aria-label="Search collection" hidden={panel!=='search'}>
			<div class="panel-body">
				<div class="panel-heading"><h2 class="section-heading">Search collection</h2><button type="button" class="icon-button quiet" aria-label="Close search" onclick={closePanel}><Icon name="close"/></button></div>
				<form class="search" onsubmit={event=>{event.preventDefault();void search();}}>
					<label for="study-search">Search study vocabulary</label>
					<input id="study-search" type="search" bind:this={searchInput} bind:value={query} placeholder="Word, reading, meaning or sentence…" maxlength="256" disabled={busy}/>
					<div class="search-actions"><button type="submit" class="primary" disabled={busy || savingBookmark || !query.trim()}><Icon name="search" size={16}/> Search</button>
					{#if matches !== undefined}<button type="button" disabled={busy || savingBookmark} onclick={clearSearch}>Clear search</button>{/if}</div>
				</form>
				{#if busy}<p role="status">Searching…</p>{/if}
				{#if error}<p role="alert">{error}</p>{/if}
			</div>
			<div class="panel-footer"><small>Search all CSV fields</small></div>
		</aside>
		<main class="study-main" bind:this={region}>
			{#if filtered}
				<div class="study-filter-summary" role="region" aria-label="Active study filters">
					<div class="filter-labels">
						{#if submittedQuery}<p data-study-text={'Search: '+submittedQuery}></p>{/if}
						{#if onlySaved}<p>Bookmarked only</p>{/if}
						{#if order !== 'original' || minimum > 0 || hideKnown || !showKanaOnly}<p class="study-order-summary">{STUDY_ORDERS.find(option=>option.value===order)?.label}{minimum > 0 ? ' · '+minimum+' or more occurrences' : ''}{!showKanaOnly ? ' · Kana-only words hidden' : ''}{hideKnown ? ' · Known words hidden' : ''}</p>{/if}
						<p class="filter-count muted" aria-live="polite">{busy ? 'Updating matches…' : list.length.toLocaleString() + (list.length === 1 ? ' matching entry' : ' matching entries')}</p>
					</div>
					<div class="filter-actions">
						{#if submittedQuery}<button type="button" class="quiet" aria-label="Clear search filter" disabled={busy || savingBookmark} onclick={clearSearch}>Clear search</button>{/if}
						{#if onlySaved}<button type="button" class="quiet" aria-label="Show all bookmarks and unbookmarked entries" disabled={busy || savingBookmark} onclick={()=>filterSaved(false)}>Show all</button>{/if}
						{#if order !== 'original' || minimum > 0 || hideKnown || !showKanaOnly || (submittedQuery && onlySaved)}<button type="button" class="quiet" disabled={busy || savingBookmark} onclick={clearFilters}>Clear filters</button>{/if}
					</div>
				</div>
			{/if}
			{#if busy}<p role="status">Loading study entries…</p>{/if}
			{#if error && !panel}<p role="alert">{error}</p>{/if}
			{#if notice}<p role="status" class="notice">{notice}</p>{/if}
			{#if !busy && !cards.length && !error}
				<div class="study-empty notice">
					<p class="section-heading" role="status">No matching entries.</p>
					<p class="muted">Try a different search or clear your active filters.</p>
				</div>
			{/if}
			<div class="study-list" aria-label="Study entries" aria-busy={busy}>
				{#each cards as entry (entry.index)}
					{@const ruby = rubyParts(entry.word,entry.furigana,entry.reading)}
					{@const hasRuby = ruby.some(part=>!!part.reading)}
					<article class:editorial={(showAi || (ai.enabled && showSentence && !entry.sentence)) && ai.layout === 'editorial'} id={'study-entry-'+entry.index} data-study-index={entry.index} aria-label={'Study entry '+(entry.index+1)}>
						<div class="card-top">
							<small class="entry-number">#{entry.index+1}</small>
							<button type="button" class="icon-button bookmark" aria-label={(bookmarks.has(entry.index)?'Remove bookmark for entry ':'Bookmark entry ')+(entry.index+1)} aria-pressed={bookmarks.has(entry.index)} title={bookmarks.has(entry.index)?'Remove bookmark':'Bookmark'} disabled={savingBookmark || busy} onclick={()=>toggleBookmark(entry.index)}><Icon name="bookmark" size={20}/></button>
						</div>
						<div class="pronunciation-header">
							<div class="word-block">
								{#if showReading && !hasRuby && entry.reading && entry.reading !== entry.word}<p class="reading" lang="ja" data-study-text={entry.reading}></p>{/if}
						<!-- Study display text is generated from attributes, not parser-visible
							     text nodes. Keep actual example sentences in the normal DOM. -->
							<h2 class="word" lang="ja" aria-label={entry.word} aria-describedby={showFurigana && hasRuby ? 'study-reading-'+entry.index : undefined}>{#if showFurigana}{#each ruby as part}{#if part.reading}<span class="study-ruby"><span class="study-furigana" data-study-text={part.reading}></span><span class="study-ruby-base" data-study-text={part.text}></span></span>{:else}<span data-study-text={part.text}></span>{/if}{/each}{:else}<span data-study-text={entry.word}></span>{/if}</h2>
								{#if showFurigana && hasRuby}<span id={'study-reading-'+entry.index} class="visually-hidden" data-study-text={entry.reading}></span>{/if}
							</div>
							{#if showPitch && entry.pitchPositions && entry.reading && pitchPatterns(entry.reading,entry.pitchPositions).positions.length}
								<div class="pitch-block"><PitchGraph reading={entry.reading} positions={entry.pitchPositions}/></div>
							{/if}
						</div>
						{#if (showOccurrences && entry.occurrences !== undefined) || (showFrequency && entry.frequency !== undefined)}
						<div class="word-stats">
							{#if showOccurrences && entry.occurrences !== undefined}<p class="occurrences muted" title="Occurrences in this title"><strong>{entry.occurrences.toLocaleString()}</strong> {entry.occurrences === 1 ? 'occurrence' : 'occurrences'}</p>{/if}
							{#if showFrequency && entry.frequency !== undefined}<p class="frequency muted" title="General Japanese frequency rank (lower is more frequent)"><strong>{entry.frequency.toLocaleString()}</strong> frequency rank</p>{/if}
						</div>
						{/if}
						{#if showMeaning && entry.meaning}
							{@const preview = meaningPreview(entry.meaning)}
							{@const expanded = expandedMeanings.has(entry.index)}
							<p class="meaning" id={'study-meaning-'+entry.index} data-study-text={(expanded ? preview.full : preview.text)+(preview.expandable && !expanded ? '…' : '')}></p>
							{#if entry.meaningFromDictionary}
								<small class="dict-source muted" title={`Definition from ${dictionaryInfo?.name ?? 'local dictionary'}`}>Dictionary</small>
							{/if}
							{#if preview.expandable}
								<button type="button" class="meaning-toggle quiet" aria-expanded={expanded} aria-controls={'study-meaning-'+entry.index} onclick={()=>toggleMeaning(entry.index)}>{expanded ? 'Show less' : 'Show all meanings'} <Icon name="chevron" size={14}/></button>
							{/if}
						{/if}
						{#if showSentence && entry.sentence}<p class="example" lang="ja" use:studyExample={{sentence:entry.sentence,word:entry.word}}></p>{/if}
						{#if entry.sentence}
							{#if showAi}
								{#key JSON.stringify([entry.word, entry.sentence, ai])}
									<StudyAnnotation word={entry.word} sentence={entry.sentence} preferences={ai}/>
								{/key}
							{/if}
						{:else if ai.enabled && showSentence}
							{#key JSON.stringify([entry.word, entry.meaning, ai.model])}
								<StudyExampleGenerator word={entry.word} meaning={entry.meaning} preferences={ai}/>
							{/key}
						{:else if showAi}
							<p class="ai-missing muted">Example sentence unavailable for AI assistance.</p>
						{/if}
					</article>
				{/each}
			</div>
		</main>

	{:else}
		<main class="study-main">{#if error}<p role="alert">{error}</p>{:else}<p role="status">Opening collection…</p>{/if}{#if notice}<p role="status">{notice}</p>{/if}</main>
	{/if}
</div>

<style>
	.study-shell { writing-mode:horizontal-tb; --top-clearance:56px; --bottom-space:calc(136px + env(safe-area-inset-bottom)); }
	.study-main { box-sizing:border-box; max-width:min(100%,var(--reader-width)); margin:auto; padding:calc(var(--top-clearance) + 12px) clamp(12px,4vw,24px) max(var(--bottom-space),calc(100dvh - 68px - 120px)); }
	.study-controls-shell { position:fixed; z-index:1; inset:auto 0 0; pointer-events:none; font-size:14px; }
	.study-controls-shell :is(button,a) { transition:none; }
	.study-actions { display:flex; align-items:center; gap:8px; justify-content:space-between; padding:12px 24px max(16px,env(safe-area-inset-bottom)); }
	.study-actions > :is(a,button,.header-actions) { pointer-events:auto; }
	.study-actions > button:last-child { margin-inline-start:auto; }
	.study-home { min-width:112px !important; flex:none; font-size:13px; }
	.header-actions { display:flex; gap:8px; margin-inline-start:auto; }
	.header-actions button[aria-pressed=true] { color:var(--link); background:var(--selected); border-color:var(--link); }
	.study-refresh { color:var(--link); flex-shrink:0; }
	.expanded .study-actions { position:relative; min-height:56px; box-sizing:border-box; padding:6px 24px; border-top:1px solid var(--border); background:var(--surface); pointer-events:auto; justify-content:start; }
	.expanded .study-actions > button:last-child { margin-inline-start:0; }
	.study-actions h1 { position:absolute; left:50%; transform:translateX(-50%); width:min(56%,calc(100% - 520px)); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-align:center; font:500 1.125rem/1.25 var(--serif); margin:0; }
	footer { position:relative; pointer-events:auto; display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); align-items:center; gap:8px; box-sizing:border-box; min-height:64px; padding:10px 16px max(10px,env(safe-area-inset-bottom)); border-top:1px solid var(--border); background:var(--surface); }
	.modes { display:flex; gap:3px; background:var(--track); padding:3px; border-radius:8px; width:min(312px,100%); box-sizing:border-box; }
	.pager { display:flex; align-items:center; justify-content:center; gap:4px; }
	.pager button { min-height:var(--touch-target); white-space:nowrap; }
	.pager button.icon-button { min-width:var(--touch-target); }
	.page-readout { display:grid; justify-self:end; gap:8px; margin:0; width:min(198px,100%); font-size:12px; font-variant-numeric:tabular-nums; }
	.page-readout progress { width:100%; height:4px; }
	.page-jump { position:absolute; bottom:calc(100% + 64px); left:50%; transform:translateX(-50%); width:min(300px,calc(100vw - 32px)); box-sizing:border-box; display:grid; gap:8px; }
	.page-jump div { display:flex; flex-wrap:wrap; gap:6px; }
	.page-jump input { width:5rem; }
	.study-panel { position:fixed; z-index:3; top:var(--top-clearance); bottom:var(--bottom-space); right:0; width:min(360px,100%); display:flex; flex-direction:column; background:var(--surface); border:1px solid var(--border); box-sizing:border-box; box-shadow:0 4px 24px rgba(0,0,0,.08); }
	.panel-body { flex:1; min-height:0; overflow:auto; display:flex; flex-direction:column; gap:16px; padding:20px; }
	.panel-body h2 { margin:0; font:500 1.5rem/1.2 var(--serif); }
	.panel-heading { display:flex; align-items:center; justify-content:space-between; gap:8px; padding-bottom:8px; border-bottom:1px solid var(--border); }
	.panel-heading button { min-height:var(--touch-target); min-width:var(--touch-target); color:var(--link); flex:none; }
	.field-visibility { grid-template-columns:repeat(2,minmax(0,1fr)); gap:2px 8px; }
	.field-visibility label { font-size:13px; overflow-wrap:anywhere; }
	.field-visibility input { flex:none; }
	.panel-body :is(select, input[type=search], .primary) { min-height:var(--touch-target); }
	.panel-footer { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:12px 16px max(12px,env(safe-area-inset-bottom)); border-top:1px solid var(--border); }
	.panel-footer button { min-width:44px; min-height:44px; color:var(--link); flex:none; }
	fieldset { display:grid; gap:8px; border:0; padding:0; margin:0; min-width:0; }
	legend { font-weight:600; font-size:13px; margin-bottom:6px; }
	fieldset label { display:flex; align-items:center; gap:8px; font-size:14px; min-height:36px; }
	input[type=checkbox] { width:18px; height:18px; }
	.kana-setting { display:grid; gap:6px; border-top:1px solid var(--border); padding-top:16px; }
	.kana-setting label { display:flex; align-items:center; gap:8px; min-height:36px; font-size:14px; }
	.order-settings { display:grid; gap:8px; border-top:1px solid var(--border); padding-top:16px; }
	.order-settings select { width:100%; min-width:0; }
	.order-settings label { font-weight:500; font-size:13px; }
	.study-filter-summary { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:4px 16px; background:var(--selected); color:var(--text); border-radius:var(--notice-radius); padding:8px 12px; margin-bottom:12px; overflow-wrap:anywhere; }
	.filter-labels { flex:1 1 220px; min-width:0; }
	.filter-labels p { margin:0; font-size:13px; line-height:1.5; }
	.filter-labels .filter-count { font-size:12px; }
	.filter-actions { display:flex; flex-wrap:wrap; gap:4px; }
	.filter-actions button { color:var(--link); min-height:var(--touch-target); font-size:13px; }
	.study-empty { padding:24px; }
	.study-empty p { margin:0 0 8px; }
	.study-empty p:last-child { margin-bottom:0; }
	.word-stats { display:flex; flex-wrap:wrap; gap:4px 20px; }
	.occurrences, .frequency { margin:4px 0 8px; font-size:12px; font-variant-numeric:tabular-nums; }
	.occurrences strong { color:var(--link); font-size:16px; font-weight:600; }
	.frequency strong { color:var(--text); font-size:14px; font-weight:500; }
	.search { display:grid; gap:8px; }
	.search input { min-width:0; width:100%; box-sizing:border-box; }
	.search-actions { display:flex; flex-wrap:wrap; gap:8px; }
	.missing { font-size:13px; margin:0; }
	.study-list { display:grid; gap:12px; }
	/* Only sentences expose Japanese text nodes to page parsers. Generated
	   content is plain text, not HTML. Study annotations use ordinary spans
	   so extension rules targeting ruby/rt cannot hide them. */
	[data-study-text]::before { content:attr(data-study-text); }
	article { box-sizing:border-box; min-width:0; border:1px solid var(--border); border-radius:var(--panel-radius); background:var(--surface); padding:12px 16px 16px; scroll-margin-top:68px; overflow-wrap:anywhere; }
	.pronunciation-header { display:flex; flex-wrap:wrap; align-items:center; gap:8px 20px; }
	.word-block { flex:0 1 auto; min-width:0; max-width:100%; overflow-wrap:anywhere; }
	.pitch-block { flex:0 1 auto; min-width:0; max-width:100%; }
	/* Use the actual card width, not the viewport: a narrow reader width
	   on desktop should receive the same stacked layout as a small phone. */
	article { container-type:inline-size; }
	@container (max-width: 280px) {
		.pronunciation-header { flex-direction:column; align-items:stretch; gap:2px; }
		.word-block { flex:auto; }
	}
	.card-top { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; }
	.card-top .entry-number { padding-top:2px; font-size:12px; }
	.card-top .bookmark { margin-block:-8px -4px; flex:none; }
	.pronunciation-header { margin-top:2px; }
	.entry-number { color:var(--muted); font-variant-numeric:tabular-nums; }
	.focusMode .card-top { visibility:hidden; }
	.bookmark { min-width:44px; min-height:44px; border-color:transparent; }
	.bookmark[aria-pressed=true] { color:var(--link); background:var(--selected); }
	.reading { font:400 14px/1.6 var(--reader-font); color:var(--muted); margin:0; }
	.word { margin:0 0 8px; font:var(--reader-font-weight) max(24px,calc(var(--reader-font-size) * 1.25))/1.4 var(--reader-font); }
	.word > span { display:inline-block; vertical-align:bottom; }
	.word > .study-ruby { display:inline-grid; grid-template-columns:minmax(0,auto); text-align:center; vertical-align:bottom; max-width:100%; }
	.study-furigana { display:block; font:400 .48em/1.2 var(--reader-font); color:var(--muted); }
	.study-ruby-base { display:block; }
	.meaning { color:var(--text); font-size:15px; line-height:1.5; white-space:pre-wrap; margin:4px 0 0; }
	.dict-source { display:inline-block; margin-top:4px; font-size:11px; letter-spacing:0.02em; }
	.meaning-toggle { display:flex; justify-content:start; gap:4px; min-height:36px; margin:3px 0 0; padding:4px 0; color:var(--link); font-size:13px; }
	.meaning-toggle[aria-expanded=true] :global(svg) { transform:rotate(180deg); }
	.example { border-top:1px solid var(--border); margin:10px 0 0; padding-top:10px; font:var(--reader-font-weight) var(--reader-font-size)/var(--reader-line-height) var(--reader-font); white-space:pre-wrap; }
	.ai-missing { margin: 0; font-size: 12px; }
	.editorial { border-color: transparent; padding-block: 24px; padding-inline: clamp(16px, 5vw, 40px); }
	.highlight-setting { display:grid; gap:8px; border-top:1px solid var(--border); padding-top:16px; }
	.highlight-setting label { font-size:13px; font-weight:500; }
	.highlight-setting select { width:100%; min-width:0; }
	@media (min-width: 75rem) {
		.study-main { padding-inline: min(70px, 5vw); }
		.panelOpen .study-main { margin-right:max(360px,calc((100% - var(--reader-width) + 360px)/2)); margin-left:auto; max-width:min(var(--reader-width),calc(100% - 360px)); }
		article { padding-inline:20px; }
	}
	@media (max-width:62rem) {
		.study-shell { --bottom-space:calc(225px + env(safe-area-inset-bottom)); }
		footer { display:flex; flex-wrap:wrap; justify-content:space-between; }
		.page-readout { order:1; width:100%; }
	}
	@media (min-width: 52.01rem) {
		.study-actions:has(.known-toggle) h1 { width:min(56%,calc(100% - 620px)); }
	}
	@media (max-width:52rem) {
		.expanded .study-actions { display:grid; grid-template-columns:minmax(0,1fr) auto auto; gap:4px; padding-inline:10px; }
		.expanded .study-actions:has(.known-toggle) { padding-inline:4px; gap:0; }
		.expanded .study-actions h1 { position:static; transform:none; width:100%; grid-column:1/-1; grid-row:1; font-size:1rem; }
		.expanded .study-home { grid-row:2; min-width:44px !important; }
		.expanded .study-home span { display:none; }
		.header-actions { gap:4px; }
		.header-actions:has(.known-toggle) { gap:0; }
		.modes { width:min(312px,100%); }
		.study-panel { width:min(100%,360px); }
	}
	@media (pointer:coarse) { .meaning-toggle, .pager button { min-height:44px; } }
</style>

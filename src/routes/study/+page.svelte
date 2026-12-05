<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import Icon from '$lib/ui/Icon.svelte';
	import { openCollections, storageError, BLOCKED_STORAGE, CLOSED_STORAGE, type Collection, type CollectionsDatabase } from '$lib/collections/database';
	import { openReaderSource, type ReaderSource } from '$lib/collections/reader-source';
	import { readStudyEntries, searchStudy, saveStudyPosition, sentenceParts, studyColumns, STUDY_PAGE_SIZE, type StudyEntry } from '$lib/collections/study';

	const VISIBILITY_KEY = 'ttsun:study-visibility-v1';
	let collection = $state.raw<Collection | undefined>(undefined);
	let database: CollectionsDatabase | undefined;
	let source: ReaderSource | undefined;
	let cards = $state.raw<StudyEntry[]>([]);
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
	let showMeaning = $state(true);
	let showSentence = $state(true);
	let visibleIndex = $state(0);
	let normalIndex = 0;
	let savedIndex = -1;
	let activityAt = 0;
	let timer: number | undefined;
	let generation = 0;
	let active = true;
	let region: HTMLElement;
	let columns = $derived(collection ? studyColumns(collection.headers) : undefined);
	let filtered = $derived(matches !== undefined || onlySaved);

	function visibility() {
		try { localStorage.setItem(VISIBILITY_KEY,JSON.stringify({reading:showReading,meaning:showMeaning,sentence:showSentence})); }
		catch { notice = 'Field visibility could not be saved.'; }
	}
	function readVisibility() {
		try {
			const saved = JSON.parse(localStorage.getItem(VISIBILITY_KEY) ?? 'null');
			showReading = saved?.reading !== false;
			showMeaning = saved?.meaning !== false;
			showSentence = saved?.sentence !== false;
		} catch { /* Keep defaults. */ }
	}
	function rebuildList() {
		const all = matches ?? Array.from({length:collection?.counts.vocabulary ?? 0},(_,i)=>i);
		list = onlySaved ? all.filter(index=>bookmarks.has(index)) : all;
	}
	function capture() {
		if (!ready || busy || !cards.length) return;
		const items = region.querySelectorAll<HTMLElement>('[data-study-index]');
		const first = Array.from(items).find(item=>item.getBoundingClientRect().bottom > 16);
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
			cards = batch; page = nextPage;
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
		leave(); await loadPage(target);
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
		} catch (cause) { if (active && job === generation) error = storageError(cause,'Could not search this collection.'); }
		finally { if (active && job === generation) busy = false; }
	}
	async function clearSearch() {
		if (busy || savingBookmark) return;
		query = ''; submittedQuery = ''; matches = undefined;
		rebuildList();
		await loadPage(onlySaved ? 1 : Math.floor(normalIndex/STUDY_PAGE_SIZE)+1,onlySaved ? undefined : normalIndex);
	}
	async function filterSaved(checked: boolean) {
		if (busy || savingBookmark) return;
		leave(); onlySaved = checked; rebuildList();
		await loadPage(filtered ? 1 : Math.floor(normalIndex/STUDY_PAGE_SIZE)+1,filtered ? undefined : normalIndex);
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
				collection = record;
				bookmarks = new Set((connection.initialBookmarks ?? []).filter(item=>item.mode==='vocabulary').map(item=>item.index));
				normalIndex = Math.min(record.counts.vocabulary-1,Math.max(0,record.studyPosition?.index ?? 0));
				savedIndex = normalIndex;
				visibleIndex = normalIndex;
				rebuildList();
				ready = true;
				await loadPage(Math.floor(normalIndex/STUDY_PAGE_SIZE)+1,normalIndex > 0 ? normalIndex : undefined);
			} catch (cause) { if(active) { error = cause instanceof Error ? cause.message : 'Could not open Study.'; busy = false; } }
		}
		void init();
		window.addEventListener('scroll',onScroll,{passive:true});
		window.addEventListener('pagehide',leave);
		document.addEventListener('visibilitychange',visibilityChange);
		return ()=>{
			leave(); active=false; generation++;
			window.removeEventListener('scroll',onScroll);
			window.removeEventListener('pagehide',leave);
			document.removeEventListener('visibilitychange',visibilityChange);
			window.clearTimeout(timer);
			source?.close(); database?.close();
		};
	});
</script>

<svelte:head><title>{collection ? collection.title + ' · Study · Ttsun' : 'Study · Ttsun'}</title></svelte:head>

<div class="study-shell">
	<header class="study-header">
		<a class="control quiet" href="{base}/" aria-label="Library" data-sveltekit-reload onclick={leave}><Icon name="back" size={18}/> Library</a>
		<span class="wordmark">Ttsun</span>
		<a class="control icon-button quiet" href="{base}/settings/" aria-label="Settings" title="Settings" data-sveltekit-reload onclick={leave}><Icon name="settings"/></a>
	</header>
	{#if collection}
		<main class="study-main" bind:this={region}>
			<h1 class="heading" dir="auto">{collection.title}</h1>
			<p class="muted intro">Study the vocabulary from your collection, with its original CSV context.</p>
			<nav class="modes" aria-label="Reader mode">
				{#if collection.counts.sentence}
					<a href="{base}/reader/?{new URLSearchParams({id:collection.id,mode:'sentence'})}" data-sveltekit-reload onclick={leave}>Sentences</a>
				{:else}<span aria-disabled="true">Sentences</span>{/if}
				<a href="{base}/reader/?{new URLSearchParams({id:collection.id,mode:'vocabulary'})}" data-sveltekit-reload onclick={leave}>Vocabulary</a>
				<a href="{base}/study/?{new URLSearchParams({id:collection.id})}" aria-current="page" onclick={event=>event.preventDefault()}>Study</a>
			</nav>
			<div class="study-options">
				<fieldset>
					<legend>Show fields</legend>
					<label><input type="checkbox" bind:checked={showReading} onchange={visibility} disabled={columns?.reading === -1}/> Reading</label>
					<label><input type="checkbox" bind:checked={showMeaning} onchange={visibility} disabled={columns?.meaning === -1}/> Meaning</label>
					<label><input type="checkbox" bind:checked={showSentence} onchange={visibility} disabled={columns?.sentence === -1}/> Sentence</label>
				</fieldset>
				<form class="search" onsubmit={event=>{event.preventDefault();void search();}}>
					<label class="visually-hidden" for="study-search">Search study vocabulary</label>
					<input id="study-search" type="search" bind:value={query} placeholder="Word, reading, meaning or sentence…" maxlength="256" disabled={busy}/>
					<button type="submit" disabled={busy || savingBookmark || !query.trim()}><Icon name="search" size={16}/> Search</button>
					{#if matches !== undefined}<button type="button" disabled={busy || savingBookmark} onclick={clearSearch}>Clear search</button>{/if}
				</form>
				<label class="saved-filter"><input type="checkbox" checked={onlySaved} disabled={busy || savingBookmark} onchange={event=>filterSaved(event.currentTarget.checked)}/> Bookmarked only</label>
				{#if columns?.meaning === -1}<p class="muted missing">This CSV has no recognized meaning column.</p>{/if}
			</div>
			{#if submittedQuery}<p class="muted">Search: {submittedQuery}</p>{/if}
			{#if busy}<p role="status">Loading study entries…</p>{/if}
			{#if error}<p role="alert">{error}</p>{/if}
			{#if notice}<p role="status" class="notice">{notice}</p>{/if}
			{#if !busy && !cards.length && !error}<p role="status">No matching entries.</p>{/if}
			<div class="study-list" aria-label="Study entries" aria-busy={busy}>
				{#each cards as entry (entry.index)}
					<article id={'study-entry-'+entry.index} data-study-index={entry.index} aria-label={'Study entry '+(entry.index+1)}>
						<div class="card-top">
							<small>Entry {entry.index+1}</small>
							<button type="button" class="icon-button bookmark" aria-label={(bookmarks.has(entry.index)?'Remove bookmark for entry ':'Bookmark entry ')+(entry.index+1)} aria-pressed={bookmarks.has(entry.index)} title={bookmarks.has(entry.index)?'Remove bookmark':'Bookmark'} disabled={savingBookmark || busy} onclick={()=>toggleBookmark(entry.index)}><Icon name="bookmark" size={20}/></button>
						</div>
						{#if showReading && entry.reading}<p class="reading" lang="ja">{entry.reading}</p>{/if}
						<h2 class="word" lang="ja">{entry.word}</h2>
						{#if showMeaning && entry.meaning}<p class="meaning">{entry.meaning}</p>{/if}
						{#if showSentence && entry.sentence}<p class="example" lang="ja">{#each sentenceParts(entry.sentence,entry.word) as part}{#if part.marked}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}</p>{/if}
					</article>
				{/each}
			</div>
		</main>
		<footer class="study-footer" aria-label="Study navigation">
			<div class="pager">
				<button class="icon-button" aria-label="Previous study page" disabled={busy || savingBookmark || page===1} onclick={()=>go(page-1)}><Icon name="previous"/></button>
				<div class="page-readout"><strong>Page {page} of {pageCount}</strong><small>{filtered ? list.length+' matching entries' : 'Entry '+(visibleIndex+1)+' of '+collection.counts.vocabulary}</small></div>
				<button class="icon-button" aria-label="Next study page" disabled={busy || savingBookmark || page>=pageCount} onclick={()=>go(page+1)}><Icon name="next"/></button>
			</div>
		</footer>
	{:else}
		<main class="study-main">{#if error}<p role="alert">{error}</p>{:else}<p role="status">Opening collection…</p>{/if}{#if notice}<p role="status">{notice}</p>{/if}</main>
	{/if}
</div>

<style>
	.study-shell { writing-mode: horizontal-tb; }
	.study-header { display:flex; align-items:center; justify-content:space-between; gap:8px; max-width:760px; margin:auto; padding:16px; }
	.wordmark { font:500 1.35rem/1.2 var(--serif); }
	.study-main { box-sizing:border-box; max-width:760px; margin:auto; padding:12px clamp(12px,4vw,24px) max(100px,calc(100dvh - 100px)); }
	h1 { margin:0 0 8px; overflow-wrap:anywhere; }
	.intro { margin:0 0 20px; font-size:14px; line-height:1.5; }
	.modes { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:3px; background:var(--track); padding:3px; border-radius:8px; }
	.modes :is(a,span) { box-sizing:border-box; display:grid; place-items:center; min-height:44px; border-radius:6px; text-decoration:none; color:var(--link); font-size:13px; }
	.modes a[aria-current] { background:var(--link); color:var(--on-accent); }
	.modes span { opacity:.55; }
	.study-options { display:grid; gap:12px; padding:16px 0 20px; }
	fieldset { display:flex; flex-wrap:wrap; gap:8px 16px; border:0; padding:0; margin:0; min-width:0; }
	legend { font-weight:600; font-size:13px; margin-bottom:6px; }
	fieldset label,.saved-filter { display:flex; align-items:center; gap:5px; font-size:14px; min-height:36px; }
	input[type=checkbox] { width:18px; height:18px; }
	.search { display:flex; flex-wrap:wrap; gap:8px; }
	.search input { flex:1; min-width:140px; }
	.search button { white-space:nowrap; }
	.missing { font-size:13px; margin:0; }
	.study-list { display:grid; gap:12px; }
	article { box-sizing:border-box; min-width:0; border:1px solid var(--border); border-radius:12px; background:var(--surface); padding:16px; scroll-margin-top:16px; overflow-wrap:anywhere; }
	.card-top { display:flex; align-items:center; justify-content:space-between; }
	.bookmark { min-width:44px; min-height:44px; border-color:transparent; }
	.bookmark[aria-pressed=true] { color:var(--link); background:var(--selected); }
	.reading { font:400 14px/1.6 var(--reader-font); color:var(--muted); margin:0; }
	.word { margin:0 0 8px; font:var(--reader-font-weight) max(24px,var(--reader-font-size))/1.4 var(--reader-font); }
	.meaning { color:var(--text); font-size:15px; line-height:1.6; white-space:pre-wrap; margin:8px 0 0; }
	.example { border-top:1px solid var(--border); margin:14px 0 0; padding-top:12px; font:var(--reader-font-weight) var(--reader-font-size)/var(--reader-line-height) var(--reader-font); white-space:pre-wrap; }
	mark { color:var(--text); background:var(--search-match-background); text-decoration:underline; text-decoration-color:var(--search-match-underline); }
	.study-footer { position:fixed; z-index:1; inset:auto 0 0; background:var(--surface); border-top:1px solid var(--border); padding:8px 16px max(8px,env(safe-area-inset-bottom)); }
	.pager { display:flex; align-items:center; justify-content:space-between; max-width:700px; margin:auto; }
	.pager button { min-width:48px; min-height:44px; }
	.page-readout { display:grid; text-align:center; gap:3px; font-size:14px; font-variant-numeric:tabular-nums; }
</style>

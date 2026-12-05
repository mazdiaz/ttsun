<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import AppearanceFields from '$lib/reader/AppearanceFields.svelte';
	import BatchSizeFields from '$lib/reader/BatchSizeFields.svelte';
	import { DEFAULT_READER_PREFERENCES, effectiveBatchSize, paintReaderAppearance, readReaderPreferences, saveReaderPreferences, type Appearance, type BatchSizes } from '$lib/reader/preferences';
	import { openReaderSource, type ReaderSource } from '$lib/collections/reader-source';
	import { BLOCKED_STORAGE, CLOSED_STORAGE, storageError } from '$lib/collections/database';
	import { BATCH_SIZE, isMode, type Mode } from '$lib/prototype/fixtures';

	let header: HTMLElement;
	let textRegion: HTMLElement;
	let controlsButton: HTMLButtonElement;
	let controlsPanel: HTMLElement;
	let source: ReaderSource | undefined;
	let paragraphs: HTMLParagraphElement[] = [];
	let anchor = $state(0);
	let anchorActivityAt: number | undefined;
	let observedScrollY = 0;
	let saveTimer: number | undefined;
	let navigating = $state(false);

	let mode = $state<Mode>('sentence');
	let page = $state(1);
	let counts = $state<Record<Mode, number>>({ sentence: 0, vocabulary: 0 });
	let batchSize = $state(1);
	let entryCount = $state(0);
	let pageCount = $derived(Math.ceil(counts[mode] / batchSize));
	let collectionId = $state<string | null>(null);
	let collectionTitle = $state('');
	let loading = $state(true);
	let ready = $state(false);
	let controlsOpen = $state(false);
	let focusMode = $state(false);
	let targetPage = $state<number>();
	let loadError = $state('');
	let storageNotice = $state('');
	let positionError = $state(false);
	let appearanceError = $state(false);
	let appearance = $state<Appearance>(DEFAULT_READER_PREFERENCES.appearance);
	let batchPreferences = $state<BatchSizes>(DEFAULT_READER_PREFERENCES.batchSizes);
	let draftBatchSizes = $state<BatchSizes>({ ...DEFAULT_READER_PREFERENCES.batchSizes });
	let batchNotice = $state('');
	let readyTime = $state(0);

	function readerUrl(targetMode: Mode, targetPage?: number) {
		const params = new URLSearchParams({ mode: targetMode });
		if (collectionId !== null) params.set('id', collectionId);
		if (targetPage !== undefined) params.set('page', String(targetPage));
		return `${base}/reader/?${params}`;
	}

	function changeAppearance(patch: Partial<Appearance>) {
		captureAnchor();
		const current = anchor;
		try {
			appearance = saveReaderPreferences(patch).appearance;
			appearanceError = false;
		} catch {
			appearance = { ...appearance, ...patch };
			appearanceError = true;
		}
		paintReaderAppearance(appearance);
		restoreEntry(current);
	}

	function anchorLine() {
		const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--reader-anchor-gap'));
		return header.getBoundingClientRect().bottom + gap;
	}

	function firstVisibleEntry() {
		const line = anchorLine() + 0.5;
		let start = 0;
		let end = paragraphs.length;
		while (start < end) {
			const middle = Math.floor((start + end) / 2);
			if (paragraphs[middle].getBoundingClientRect().bottom > line) end = middle;
			else start = middle + 1;
		}
		return start < paragraphs.length ? Number(paragraphs[start].dataset.entryIndex) : anchor;
	}

	function restoreEntry(index: number) {
		const entry = paragraphs[index - (page - 1) * batchSize];
		if (!entry) return;
		anchor = index;
		window.scrollTo(0, window.scrollY + entry.getBoundingClientRect().top - anchorLine());
		observedScrollY = window.scrollY;
	}

	async function savePosition(index: number) {
		if (anchorActivityAt === undefined && collectionId !== null) return true;
		try {
			await source?.savePosition(mode, index, anchorActivityAt ?? performance.timeOrigin);
			positionError = false;
			return true;
		} catch {
			positionError = true;
			return false;
		}
	}

	function flushPosition() {
		window.clearTimeout(saveTimer);
		saveTimer = undefined;
		if (ready && !navigating) void savePosition(anchor);
	}

	function captureAnchor() {
		const scrollY = window.scrollY;
		if (scrollY === observedScrollY) return false;
		observedScrollY = scrollY;
		const current = firstVisibleEntry();
		if (current === anchor) return false;
		anchor = current;
		anchorActivityAt = performance.timeOrigin + performance.now();
		return true;
	}

	function onScroll() {
		if (!ready || navigating || !captureAnchor()) return;
		if (saveTimer === undefined) saveTimer = window.setTimeout(flushPosition, 120);
	}

	async function navigateTo(destination: string, allowUnsaved = false) {
		if (!ready || navigating) return;
		navigating = true;
		window.clearTimeout(saveTimer);
		saveTimer = undefined;
		captureAnchor();
		if (await savePosition(anchor) || allowUnsaved) window.location.assign(destination);
		else navigating = false;
	}

	function navigate(event: MouseEvent & { currentTarget: HTMLAnchorElement }, allowUnsaved = false) {
		if (!ready || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		void navigateTo(event.currentTarget.href, allowUnsaved);
	}

	function toggleControls() {
		if (focusMode) focusMode = false;
		else controlsOpen = !controlsOpen;
	}

	function enterFocus() {
		controlsOpen = false;
		focusMode = true;
		controlsButton.focus({ preventScroll: true });
	}

	async function applyBatchSizes() {
		if (!ready || collectionId === null || navigating) return;
		const patch: Partial<BatchSizes> = {};
		if (draftBatchSizes.sentence !== batchPreferences.sentence) patch.sentence = draftBatchSizes.sentence;
		if (draftBatchSizes.vocabulary !== batchPreferences.vocabulary) patch.vocabulary = draftBatchSizes.vocabulary;
		const next = { ...readReaderPreferences().batchSizes, ...patch };
		navigating = true;
		batchNotice = '';
		let retainedAnchor = anchor;
		if (effectiveBatchSize(next[mode], counts[mode]) !== batchSize) {
			window.clearTimeout(saveTimer);
			saveTimer = undefined;
			captureAnchor();
			retainedAnchor = anchor;
			anchorActivityAt = performance.timeOrigin + performance.now();
			if (!(await savePosition(retainedAnchor))) {
				navigating = false;
				return;
			}
		}
		try {
			batchPreferences = saveReaderPreferences({}, patch).batchSizes;
			draftBatchSizes = { ...batchPreferences };
			const nextSize = effectiveBatchSize(batchPreferences[mode], counts[mode]);
			if (nextSize !== batchSize) {
				window.location.assign(readerUrl(mode, Math.floor(retainedAnchor / nextSize) + 1));
				return;
			}
			batchNotice = 'Batch sizes saved.';
		} catch {
			batchNotice = 'Batch sizes could not be saved.';
		}
		navigating = false;
	}

	onMount(() => {
		let active = true;
		const previousScrollRestoration = history.scrollRestoration;
		history.scrollRestoration = 'manual';
		const preferences = readReaderPreferences();
		appearance = preferences.appearance;
		batchPreferences = preferences.batchSizes;
		draftBatchSizes = { ...batchPreferences };
		paintReaderAppearance(appearance);

		function onResize() {
			if (ready) restoreEntry(anchor);
		}

		function onVisibilityChange() {
			if (document.visibilityState === 'hidden') flushPosition();
		}

		function onPageShow(event: PageTransitionEvent) {
			if (event.persisted) navigating = false;
		}

		function closeControlsWithEscape(event: KeyboardEvent) {
			if (event.key !== 'Escape' || event.defaultPrevented || !controlsOpen ||
				!(event.target instanceof Node) || !controlsPanel.contains(event.target)) return;
			controlsOpen = false;
			controlsButton.focus({ preventScroll: true });
		}

		async function load() {
			try {
				const params = new URLSearchParams(window.location.search);
				const requestedMode = params.get('mode');
				collectionId = params.get('id');
				const indexedDBStart = performance.now();
				const connection = await openReaderSource(collectionId, {
					blocked() { if (active) storageNotice = BLOCKED_STORAGE; },
					closed() { if (active) storageNotice = CLOSED_STORAGE; }
				});
				if (!active) {
					connection?.close();
					return;
				}
				storageNotice = '';
				if (!connection) {
					loadError = 'This collection is unavailable. Return to the library to open a saved collection.';
					return;
				}
				source = connection;
				collectionTitle = connection.title;
				counts = connection.counts;
				const preferredMode = isMode(requestedMode) ? requestedMode : connection.lastMode;
				mode = counts[preferredMode] > 0 ? preferredMode : 'vocabulary';
				batchSize = collectionId === null ? BATCH_SIZE : effectiveBatchSize(batchPreferences[mode], counts[mode]);
				const saved = await connection.readPosition(mode);
				const resumePage = saved === undefined ? 1 : Math.floor(saved / batchSize) + 1;
				const requestedPage = Number(params.get('page'));
				const validPage = (value: number) => Number.isInteger(value) && value >= 1 && value <= pageCount;
				page = validPage(requestedPage) ? requestedPage : validPage(resumePage) ? resumePage : 1;
				targetPage = page;
				const start = (page - 1) * batchSize;
				const end = Math.min(start + batchSize, counts[mode]);
				const entries = await connection.readBatch(mode, start, end);
				performance.measure('ttsun:indexeddb', { start: indexedDBStart });
				if (!active) return;
				if (!entries.length || entries.length !== end - start) {
					throw new Error('Incomplete reader batch');
				}
				entryCount = entries.length;
				loading = false;
				await tick();
				if (!active) return;

				const mountStart = performance.now();
				const fragment = document.createDocumentFragment();
				paragraphs = entries.map((entry) => {
					const paragraph = document.createElement('p');
					paragraph.id = `${mode}-${entry.index}`;
					paragraph.dataset.entryIndex = String(entry.index);
					paragraph.textContent = entry.text;
					fragment.append(paragraph);
					return paragraph;
				});
				// The route owns the container. Svelte never manages its descendants.
				textRegion.append(fragment);
				performance.measure('ttsun:mount', { start: mountStart });
				const first = entries[0].index;
				const canResume = saved !== undefined && Number.isInteger(saved) && saved >= first && saved < first + entries.length;
				restoreEntry(canResume ? saved : first);
				readyTime = Math.round(performance.measure('ttsun:reader-ready', { start: 0 }).duration);
				ready = true;
				if (collectionId === null) {
					if (anchor !== saved || mode !== connection.lastMode) void savePosition(anchor);
				} else {
					const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
					const directNavigation = navigation?.type === 'navigate';
					const modeSelection = directNavigation && requestedMode === mode ? mode : undefined;
					// Opening a saved anchor records a visit, but only a deliberate batch change records progress.
					void connection.markOpened?.(performance.timeOrigin, modeSelection).catch(() => {
						if (active) storageNotice = 'Could not record when this collection was opened.';
					});
					if (directNavigation && validPage(requestedPage) && !canResume) {
						anchorActivityAt = performance.timeOrigin;
						void savePosition(anchor);
					}
				}
			} catch (cause) {
				if (active) {
					storageNotice = '';
					loadError = storageError(cause, 'The reader batch could not be loaded from browser storage.');
				}
			}
		}

		void load();
		window.addEventListener('scroll', onScroll, { passive: true });
		window.addEventListener('resize', onResize);
		window.addEventListener('keydown', closeControlsWithEscape);
		window.addEventListener('pageshow', onPageShow);
		document.addEventListener('visibilitychange', onVisibilityChange);

		return () => {
			active = false;
			flushPosition();
			source?.close();
			window.removeEventListener('scroll', onScroll);
			window.removeEventListener('resize', onResize);
			window.removeEventListener('keydown', closeControlsWithEscape);
			window.removeEventListener('pageshow', onPageShow);
			document.removeEventListener('visibilitychange', onVisibilityChange);
			history.scrollRestoration = previousScrollRestoration;
		};
	});
</script>

<svelte:head>
	<title>{collectionTitle || 'Reader'} · Ttsun</title>
</svelte:head>

<header class="reader-bar" class:focus-mode={focusMode} bind:this={header}>
	{#if !focusMode}<a href="{base}/" data-sveltekit-reload onclick={(event) => navigate(event, true)}>Ttsun</a>{/if}
	<button
		bind:this={controlsButton}
		type="button"
		aria-controls="reader-controls"
		aria-expanded={controlsOpen}
		disabled={!ready}
		onclick={toggleControls}
	>{focusMode ? 'Exit focus mode' : controlsOpen ? 'Hide reader controls' : 'Show reader controls'}</button>
</header>

<aside id="reader-controls" aria-label="Reader controls" hidden={!controlsOpen} bind:this={controlsPanel}>
	{#if controlsOpen}<h2 dir="auto">{collectionTitle}</h2>{/if}
	<nav class="reading-navigation" aria-label="Reader mode" data-sveltekit-reload>
		{#if mode === 'sentence'}
			<span class="current-mode" aria-current="true">Sentences</span>
			<a href={readerUrl('vocabulary')} onclick={navigate}>Vocabulary</a>
		{:else}
			{#if counts.sentence > 0}
				<a href={readerUrl('sentence')} onclick={navigate}>Sentences</a>
			{:else}
				<span>Sentences unavailable</span>
			{/if}
			<span class="current-mode" aria-current="true">Vocabulary</span>
		{/if}
	</nav>
	<nav class="reading-navigation" aria-label="Batch navigation" data-sveltekit-reload>
		{#if page > 1}<a href={readerUrl(mode, page - 1)} onclick={navigate}>Previous</a>{/if}
		<span>Page {page} of {pageCount}</span>
		{#if page < pageCount}<a href={readerUrl(mode, page + 1)} onclick={navigate}>Next</a>{/if}
	</nav>
	{#if pageCount > 1}
		<form class="page-jump" onsubmit={(event) => {
			event.preventDefault();
			if (targetPage && targetPage !== page && Number.isInteger(targetPage) && targetPage >= 1 && targetPage <= pageCount) {
				void navigateTo(readerUrl(mode, targetPage));
			}
		}}>
			<label for="target-page">Page number</label>
			<input id="target-page" type="number" min="1" max={pageCount} bind:value={targetPage} disabled={navigating} required />
			<button type="submit" disabled={navigating}>Go to page</button>
		</form>
	{/if}
	<div class="reading-navigation">
		<span>Entry {anchor + 1} of {counts[mode]}</span>
		<button type="button" onclick={enterFocus}>Enter focus mode</button>
	</div>
	<section class="reader-setting-group" aria-labelledby="quick-appearance">
		<h3 id="quick-appearance">Appearance</h3>
		<AppearanceFields value={appearance} onChange={changeAppearance} />
		{#if appearanceError}<p role="status">Appearance preferences could not be saved.</p>{/if}
	</section>
	{#if collectionId !== null}
		<section class="reader-setting-group" aria-labelledby="quick-batches">
			<h3 id="quick-batches">Batch sizes</h3>
			<BatchSizeFields value={draftBatchSizes} committed={batchPreferences} disabled={navigating}
				onChange={(mode, size) => (draftBatchSizes[mode] = size)} onApply={applyBatchSizes} />
			{#if batchNotice}<p role="status">{batchNotice}</p>{/if}
		</section>
	{/if}
	<small>{entryCount} {entryCount === 1 ? 'entry' : 'entries'} · reader ready in {readyTime} ms</small>
</aside>

{#if loadError}
	<p class="reader-message" role="alert">{loadError}
		<button type="button" onclick={() => window.location.reload()}>Retry</button>
	</p>
{:else if loading && !storageNotice}
	<p class="reader-message" role="status">Loading the batch…</p>
{/if}

{#if storageNotice}
	<p class={ready ? 'position-error' : 'reader-message'} role="status">{storageNotice}</p>
{/if}

{#if positionError && !storageNotice}
	<p class="position-error" role="alert">The reading position could not be saved. Try again or return to Ttsun.</p>
{/if}

<main class="reader-text" data-reader-text data-resumable lang="ja" bind:this={textRegion}></main>

<style>
	.focus-mode { justify-content: end; background: transparent; border-color: transparent; pointer-events: none; }
	.focus-mode button { pointer-events: auto; }

	aside {
		position: fixed;
		z-index: 2;
		inset: var(--reader-bar-height) 0 0 auto;
		box-sizing: border-box;
		width: min(100%, 21rem);
		overflow: auto;
		padding: 1rem;
		border-inline-start: 1px solid var(--border);
		background: var(--surface);
	}

	aside h2 { margin: 0; font-size: 1rem; overflow-wrap: anywhere; }
	aside > * + * { margin-block-start: 0.85rem; }
	.reading-navigation, .page-jump { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.4rem; }
	.current-mode { font-weight: 650; }
	.page-jump input { width: 4.5rem; min-height: 2rem; box-sizing: border-box; font: inherit; }
	.reader-setting-group { padding-top: 0.85rem; border-top: 1px solid var(--border); }
	.reader-setting-group h3 { margin: 0 0 0.55rem; font-size: 0.96rem; }
	.reader-setting-group p { margin-bottom: 0; }
	aside small { display: block; }
	.position-error {
		position: fixed;
		z-index: 3;
		inset: auto 0 0;
		margin: 0;
		padding: 0.75rem 1rem;
		border-top: 1px solid var(--border);
		background: var(--surface);
	}
</style>

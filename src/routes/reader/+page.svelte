<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import Icon from '$lib/ui/Icon.svelte';
	import QuickSettings from '$lib/reader/QuickSettings.svelte';
	import { scheduleAppearance } from '$lib/reader/appearance-updates';
	import { DEFAULT_READER_PREFERENCES, effectiveBatchSize, paintReaderAppearance, readReaderPreferences, saveReaderPreferences, type Appearance, type BatchSizes } from '$lib/reader/preferences';
	import { openReaderSource, type ReaderSource } from '$lib/collections/reader-source';
	import { BLOCKED_STORAGE, CLOSED_STORAGE, storageError } from '$lib/collections/database';
	import { BATCH_SIZE, isMode, type Mode } from '$lib/prototype/fixtures';

	let textRegion: HTMLElement;
	let controlsButton: HTMLButtonElement;
	let chrome: HTMLElement;
	let settingsButton = $state<HTMLButtonElement>();
	let jumpButton = $state<HTMLButtonElement>();
	let pageInput: HTMLInputElement;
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
	let pageCount = $derived(Math.ceil(counts[mode] / batchSize));
	let collectionId = $state<string | null>(null);
	let collectionTitle = $state('');
	let loading = $state(true);
	let ready = $state(false);
	let controlsOpen = $state(false);
	let focusMode = $state(false);
	let settingsOpen = $state(false);
	let jumpOpen = $state(false);
	let targetPage = $state<number>();
	let loadError = $state('');
	let storageNotice = $state('');
	let positionError = $state(false);
	let appearanceError = $state(false);
	let appearance = $state<Appearance>(DEFAULT_READER_PREFERENCES.appearance);
	let batchPreferences = $state<BatchSizes>(DEFAULT_READER_PREFERENCES.batchSizes);
	let draftBatchSizes = $state<BatchSizes>({ ...DEFAULT_READER_PREFERENCES.batchSizes });
	let batchNotice = $state('');

	function readerUrl(targetMode: Mode, targetPage?: number) {
		const params = new URLSearchParams({ mode: targetMode });
		if (collectionId !== null) params.set('id', collectionId);
		if (targetPage !== undefined) params.set('page', String(targetPage));
		return `${base}/reader/?${params}`;
	}

	const appearanceUpdates = scheduleAppearance((patch) => {
		captureAnchor();
		const current = anchor;
		appearance = { ...appearance, ...patch };
		paintReaderAppearance(appearance);
		restoreEntry(current);
	}, (success) => { appearanceError = !success; });

	function anchorLine() {
		const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--reader-anchor-gap'));
		const clearance = parseFloat(getComputedStyle(chrome).getPropertyValue('--reader-top-clearance'));
		return clearance + gap;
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
		appearanceUpdates.flush();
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

	async function changeChrome(change: () => void) {
		captureAnchor();
		change();
		await tick();
		restoreEntry(anchor);
	}

	function toggleControls() {
		if (settingsOpen) appearanceUpdates.flush();
		void changeChrome(() => {
			if (focusMode) focusMode = false;
			else controlsOpen = !controlsOpen;
			settingsOpen = false;
			jumpOpen = false;
		});
	}

	function enterFocus() {
		if (settingsOpen) appearanceUpdates.flush();
		void changeChrome(() => {
			controlsOpen = settingsOpen = jumpOpen = false;
			focusMode = true;
		});
		void tick().then(() => controlsButton.focus({ preventScroll: true }));
	}

	function openSettings() {
		void changeChrome(() => {
			jumpOpen = false;
			settingsOpen = true;
		});
	}

	async function closeSettings() {
		appearanceUpdates.flush();
		await changeChrome(() => { settingsOpen = false; });
		settingsButton?.focus({ preventScroll: true });
	}

	async function toggleJump() {
		if (jumpOpen) {
			jumpOpen = false;
			jumpButton?.focus({ preventScroll: true });
			return;
		}
		if (settingsOpen) await closeSettings();
		targetPage = page;
		jumpOpen = true;
		await tick();
		pageInput.focus({ preventScroll: true });
		pageInput.select();
	}

	async function applyBatchSizes() {
		if (!ready || collectionId === null || navigating) return;
		appearanceUpdates.flush();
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
			if (document.visibilityState !== 'hidden') return;
			appearanceUpdates.flush();
			flushPosition();
		}

		function onPageShow(event: PageTransitionEvent) {
			if (event.persisted) navigating = false;
		}

		function closeControlsWithEscape(event: KeyboardEvent) {
			if (event.key !== 'Escape' || event.defaultPrevented || !(event.target instanceof Element) ||
				!chrome.contains(event.target)) return;
			if (settingsOpen && event.target.closest('#quick-settings')) {
				void closeSettings();
			} else if (jumpOpen && event.target.closest('#page-jump')) {
				void toggleJump();
			} else if (controlsOpen && event.target.closest('[data-reader-controls]')) {
				toggleControls();
				controlsButton.focus({ preventScroll: true });
			}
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
				performance.measure('ttsun:reader-ready', { start: 0 });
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
		window.addEventListener('pagehide', appearanceUpdates.flush);
		document.addEventListener('visibilitychange', onVisibilityChange);

		return () => {
			active = false;
			appearanceUpdates.flush();
			appearanceUpdates.discard();
			flushPosition();
			source?.close();
			window.removeEventListener('scroll', onScroll);
			window.removeEventListener('resize', onResize);
			window.removeEventListener('keydown', closeControlsWithEscape);
			window.removeEventListener('pageshow', onPageShow);
			window.removeEventListener('pagehide', appearanceUpdates.flush);
			document.removeEventListener('visibilitychange', onVisibilityChange);
			history.scrollRestoration = previousScrollRestoration;
		};
	});
</script>

<svelte:head>
	<title>{collectionTitle || 'Reader'} · Ttsun</title>
</svelte:head>

<div class="reader-chrome" class:docked={settingsOpen} bind:this={chrome}>
	<div class="reader-controls-shell" class:expanded={controlsOpen}>
	<header class="reader-actions" data-reader-controls>
		{#if !focusMode}
			<a class="control reader-home" href="{base}/" aria-label="Library" title="Back to library" data-sveltekit-reload onclick={(event) => navigate(event, true)}>
				<Icon name="back" size={17} />
				<span>Library</span>
			</a>
		{/if}
		{#if controlsOpen}
			<h1 dir="auto" title={collectionTitle}>{collectionTitle}</h1>
			<div class="header-actions" data-reader-controls>
				<button class="icon-button" bind:this={settingsButton} type="button" aria-label="Quick settings" title="Quick settings"
					aria-expanded={settingsOpen} aria-controls={settingsOpen ? 'quick-settings' : undefined} onclick={() => settingsOpen ? closeSettings() : openSettings()}>
					<Icon name="settings" />
				</button>
				<button class="icon-button" type="button" aria-label="Enter focus mode" title="Enter focus mode" onclick={enterFocus}>
					<Icon name="focus" />
				</button>
			</div>
		{/if}
		<button class="icon-button" bind:this={controlsButton} type="button" aria-controls="reader-controls" aria-expanded={controlsOpen}
			aria-label={focusMode ? 'Exit focus mode' : controlsOpen ? 'Hide reader controls' : 'Show reader controls'}
			title={focusMode ? 'Exit focus mode' : controlsOpen ? 'Hide reader controls' : 'Show reader controls'}
			disabled={!ready} onclick={toggleControls}>
			<Icon name={focusMode ? 'focus' : controlsOpen ? 'close' : 'controls'} />
		</button>
	</header>

	<footer id="reader-controls" aria-label="Reader controls" hidden={!controlsOpen} data-reader-controls>
		<nav class="mode-navigation" aria-label="Reader mode" data-sveltekit-reload>
			{#if mode === 'sentence'}
				<span class="control" aria-current="true">Sentences</span>
				<a class="control quiet" href={readerUrl('vocabulary')} onclick={navigate}>Vocabulary</a>
			{:else}
				{#if counts.sentence > 0}
					<a class="control quiet" href={readerUrl('sentence')} onclick={navigate}>Sentences</a>
				{:else}
					<span class="muted unavailable">Sentences unavailable</span>
				{/if}
				<span class="control" aria-current="true">Vocabulary</span>
			{/if}
		</nav>
		<p class="saved-position muted" aria-label="Reading position">
			<span>Entry {anchor + 1} of {counts[mode]}</span>
			<progress aria-label="Reading position" value={anchor + 1} max={counts[mode] || 1}></progress>
		</p>
		<nav class="batch-navigation" aria-label="Batch navigation" data-sveltekit-reload>
			{#if page > 1}
				<a class="control icon-button" aria-label="Previous" title="Previous" href={readerUrl(mode, page - 1)} onclick={navigate}>
					<Icon name="previous" size={17} />
				</a>
			{/if}
			{#if pageCount > 1}
				<button bind:this={jumpButton} type="button" aria-expanded={jumpOpen} aria-controls="page-jump" onclick={toggleJump}>
					Page {page} of {pageCount}<Icon name="chevron" size={14} />
				</button>
			{:else}
				<span>Page {page} of {pageCount}</span>
			{/if}
			{#if page < pageCount}
				<a class="control icon-button" aria-label="Next" title="Next" href={readerUrl(mode, page + 1)} onclick={navigate}>
					<Icon name="next" size={17} />
				</a>
			{/if}
		</nav>
		<form id="page-jump" class="notice page-jump" aria-label="Jump to page" hidden={!jumpOpen} onsubmit={(event) => {
			event.preventDefault();
			if (targetPage && targetPage !== page && Number.isInteger(targetPage) && targetPage >= 1 && targetPage <= pageCount) {
				void navigateTo(readerUrl(mode, targetPage));
			}
		}}>
			<label for="target-page">Page number</label>
			<div>
				<input id="target-page" type="number" min="1" max={pageCount} bind:this={pageInput} bind:value={targetPage} disabled={navigating} required />
				<button class="primary" type="submit" disabled={navigating}>Go to page</button>
				<button type="button" onclick={toggleJump}>Cancel</button>
			</div>
		</form>
	</footer>
	</div>

	{#if settingsOpen}
		<QuickSettings {appearance} {appearanceError} draft={draftBatchSizes} committed={batchPreferences}
			activeMode={collectionId === null ? undefined : mode} disabled={navigating} {batchNotice}
			onAppearance={appearanceUpdates.update} onCommit={appearanceUpdates.flush}
			onBatchChange={(mode, size) => (draftBatchSizes[mode] = size)} onApply={applyBatchSizes} onClose={closeSettings} />
	{/if}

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

</div>

<style>
	.reader-chrome { --quick-width: 360px; --dock: 0px; --reader-top-clearance: 56px; --reader-bottom-space: 76px; }
	.reader-chrome:has(.reader-controls-shell.expanded) { --reader-bottom-space: 136px; }
	.reader-controls-shell {
		position: fixed; z-index: 1; inset: auto var(--dock) 0 0;
		pointer-events: none; font-size: 0.875rem;
	}
	.reader-actions {
		display: flex; align-items: center; justify-content: space-between; gap: 8px;
		padding: 12px 24px max(16px, env(safe-area-inset-bottom));
	}
	.reader-actions > :is(a, button, .header-actions) { pointer-events: auto; }
	.reader-actions > button:last-child { margin-inline-start: auto; }
	.reader-actions :is(.control, button) { min-height: 44px; min-width: 44px; border-radius: 8px; color: var(--link); }
	.reader-actions .reader-home { min-width: 112px; flex: none; font-size: 13px; }
	.header-actions { display: flex; gap: 8px; }
	.expanded .reader-actions {
		display: grid; grid-template-columns: minmax(112px, 1fr) minmax(0, 2fr) auto auto;
		min-height: 56px; box-sizing: border-box; padding: 6px 24px;
		border-block-start: 1px solid var(--border); background: var(--surface); pointer-events: auto;
	}
	.expanded .reader-home { justify-self: start; }
	.reader-actions h1 {
		min-width: 0; margin: 0; text-align: center;
		overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
		font: 500 1.125rem / 1.25 var(--serif);
	}
	footer {
		position: relative; pointer-events: auto;
		display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
		align-items: center; gap: 8px; min-height: 64px; box-sizing: border-box;
		padding: 10px var(--gutter) max(10px, env(safe-area-inset-bottom));
		border-block-start: 1px solid var(--border); background: var(--surface); font-size: 0.8125rem;
	}
	.mode-navigation, .batch-navigation { display: flex; align-items: center; gap: 8px; }
	.mode-navigation { justify-self: start; gap: 2px; padding: 3px; border-radius: 8px; background: var(--track); }
	.mode-navigation .control { min-height: 34px; border: 0; flex: 1; font-weight: 500; white-space: nowrap; color: var(--link); }
	.mode-navigation span[aria-current] { background: var(--link); color: var(--on-accent); cursor: default; }
	.mode-navigation .unavailable { max-width: 9ch; padding-inline: 4px; }
	.batch-navigation { grid-column: 2; grid-row: 1; justify-content: center; }
	.batch-navigation :is(button, a) { min-height: 40px; white-space: nowrap; }
	.saved-position { grid-column: 3; grid-row: 1; justify-self: end; display: grid; gap: 8px; margin: 0; width: min(198px, 100%); font-size: 12px; font-variant-numeric: tabular-nums; }
	.saved-position progress { width: 100%; height: 4px; }
	.page-jump { position: absolute; inset: auto 50% calc(100% + 64px) auto; transform: translateX(50%); display: grid; gap: 0.45rem; width: min(300px, calc(100vw - 32px)); box-sizing: border-box; }
	.page-jump div { display: flex; flex-wrap: wrap; gap: 0.4rem; }
	.page-jump input { width: 5rem; }
	.reader-chrome .reader-text { padding-top: calc(var(--reader-top-clearance) + var(--reader-anchor-gap)); padding-bottom: max(var(--reader-bottom-space), calc(100dvh - var(--reader-top-clearance) - var(--reader-anchor-gap) - 1lh)); }
	.position-error { position: sticky; z-index: 1; top: var(--reader-top-clearance); margin: 0; padding: 0.65rem var(--gutter); border-block: 1px solid var(--border); background: var(--surface); }
	@media (min-width: 56rem) {
		.docked { --dock: var(--quick-width); }
		.docked .reader-text { margin-inline-end: max(var(--dock), calc((100% + var(--dock) - var(--reader-width) - 4rem) / 2)); }
	}
	@media (min-width: 56rem) and (max-width: 80rem) {
		.docked footer { display: flex; flex-wrap: wrap; justify-content: space-between; }
		.docked .saved-position { order: 1; width: 100%; }
		.docked:has(.reader-controls-shell.expanded) { --reader-bottom-space: 180px; }
	}
	@media (width < 56rem) {
		.docked .reader-controls-shell { visibility: hidden; }
	}
	@media (max-width: 52rem) {
		.expanded .reader-actions { grid-template-columns: minmax(0, 1fr) auto auto; padding-inline: 16px; gap: 4px; }
		.expanded .reader-actions h1 { grid-column: 1 / -1; grid-row: 1; text-align: start; font-size: 1rem; }
		.expanded .reader-home { grid-row: 2; }
		.header-actions { gap: 4px; }
		.reader-actions { padding-inline: 16px; }
		footer { display: flex; flex-wrap: wrap; justify-content: space-between; padding-inline: 16px; }
		.saved-position { order: 1; width: 100%; }
		.reader-chrome:has(.reader-controls-shell.expanded) { --reader-bottom-space: 225px; }
	}
	@media (max-width: 25rem) {
		footer { gap: 6px; }
		.batch-navigation { gap: 4px; }
		.mode-navigation .control { font-size: 12px; padding-inline: 6px; min-height: 38px; }
		.page-jump { inset-block-end: calc(100% + 88px); }
	}
</style>

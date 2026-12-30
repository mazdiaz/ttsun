<script lang="ts">
	import { readKnownWords, unknownVocabulary, normalizeKnownWord } from '$lib/reader/known-words';
	import { onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import { goto, pushState, replaceState } from '$app/navigation';
	import Icon from '$lib/ui/Icon.svelte';
	import QuickSettings from '$lib/reader/QuickSettings.svelte';
	import CollectionSearch from '$lib/reader/CollectionSearch.svelte';
	import Bookmarks from '$lib/reader/Bookmarks.svelte';
	import type { Bookmark } from '$lib/collections/database';
	import type { SearchResult } from '$lib/reader/search';
	import { markSearchEntry } from '$lib/reader/search-highlight';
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
	let searchSource = $state.raw<ReaderSource | undefined>(undefined);
	let searchPanel: ReturnType<typeof CollectionSearch>;
	let searchButton: HTMLButtonElement;
	let searchOpen = $state(false);
	let bookmarksOpen = $state(false);
	let bookmarksPanel: ReturnType<typeof Bookmarks>;
	let bookmarksButton: HTMLButtonElement;
	let bookmarkKeys = new Set<string>();
	let hoveredBookmark: HTMLParagraphElement | undefined;
	let bookmarkSaving = false;
	let bookmarkFeedback = $state('');
	let bookmarkError = $state('');
	let bookmarkErrorTimer: number | undefined;
	let clearSearchTarget: (() => void) | undefined;
	const SEARCH_HANDOFF = 'ttsun:search-handoff-v1';
	let paragraphs: HTMLParagraphElement[] = [];
	let anchor = $state(0);
	let anchorActivityAt: number | undefined;
	let observedScrollY = 0;
	let observedScrollX = 0;
	let saveTimer: number | undefined;
	let navigating = $state(false);
	let pageNavigationError = $state('');
	let pendingHistoryPage: number | undefined;

	let mode = $state<Mode>('sentence');
	let page = $state(1);
	let counts = $state<Record<Mode, number>>({ sentence: 0, vocabulary: 0 });
	let batchSize = $state(1);
	let knownCount = $state(0);
	let unknown = $state.raw<{ index: number; text: string }[]>();
	let visibleCount = $derived(unknown?.length ?? counts[mode]);
	let pageCount = $derived(Math.max(1, Math.ceil(visibleCount / batchSize)));
	let visibleNumber = $derived(unknown ? offsetOf(anchor) + 1 : anchor + 1);

	function offsetOf(index: number) {
		if (!unknown) return index;
		let low = 0, high = unknown.length;
		while (low < high) {
			const mid = Math.floor((low + high) / 2);
			if (unknown[mid].index < index) low = mid + 1;
			else high = mid;
		}
		return low;
	}

	function filterKnown(checked: boolean) {
		void navigateTo(readerUrl(mode, undefined, checked));
	}
	let collectionId = $state<string | null>(null);
	let collectionTitle = $state('');
	let loading = $state(true);
	let ready = $state(false);
	let controlsOpen = $state(true);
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

	function readerUrl(targetMode: Mode, targetPage?: number, filtered = !!unknown) {
		const params = new URLSearchParams({ mode: targetMode });
		if (collectionId !== null) params.set('id', collectionId);
		if (filtered) params.set('unknown', '1');
		if (targetPage !== undefined) params.set('page', String(targetPage));
		return `${base}/reader/?${params}`;
	}

	const appearanceUpdates = scheduleAppearance(() => {
		captureAnchor();
		const current = anchor;
		clearBookmarkHover();
		paintReaderAppearance(appearance);
		restoreEntry(current);
	}, (success) => { appearanceError = !success; });

	function updateAppearance(patch: Partial<Appearance>) {
		// Update control values immediately; only the expensive reader paint is coalesced.
		appearance = { ...appearance, ...patch };
		appearanceUpdates.update(patch);
	}

	function anchorLine() {
		const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--reader-anchor-gap'));
		const clearance = parseFloat(getComputedStyle(chrome).getPropertyValue('--reader-top-clearance'));
		return clearance + gap;
	}

	// Read the painted orientation rather than the pending reactive preference:
	// anchor capture must happen in the old layout before switching writing mode.
	function verticalReading() {
		return document.documentElement.dataset.readerOrientation === 'vertical';
	}

	function verticalAnchorLine() {
		return textRegion.getBoundingClientRect().right - parseFloat(getComputedStyle(textRegion).paddingRight);
	}

	function firstVisibleEntry() {
		const vertical = verticalReading();
		const line = vertical ? verticalAnchorLine() - 0.5 : anchorLine() + 0.5;
		let start = 0;
		let end = paragraphs.length;
		while (start < end) {
			const middle = Math.floor((start + end) / 2);
			const rect = paragraphs[middle].getBoundingClientRect();
			if (vertical ? rect.left < line : rect.bottom > line) end = middle;
			else start = middle + 1;
		}
		return start < paragraphs.length ? Number(paragraphs[start].dataset.entryIndex) : anchor;
	}

	function restoreEntry(index: number) {
		const entry = paragraphs[offsetOf(index) - (page - 1) * batchSize];
		if (!entry) return;
		anchor = index;
		if (verticalReading()) {
			// Native vertical-rl scroll positions decrease as reading advances left.
			textRegion.scrollLeft += entry.getBoundingClientRect().right - verticalAnchorLine();
			observedScrollX = textRegion.scrollLeft;
		} else {
			window.scrollTo(0, window.scrollY + entry.getBoundingClientRect().top - anchorLine());
			observedScrollY = window.scrollY;
		}
	}

	async function savePosition(index: number) {
		if (unknown && !unknown.length) return true;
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
		if (verticalReading()) {
			const scrollX = textRegion.scrollLeft;
			if (scrollX === observedScrollX) return false;
			observedScrollX = scrollX;
		} else {
			const scrollY = window.scrollY;
			if (scrollY === observedScrollY) return false;
			observedScrollY = scrollY;
		}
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

	function onVerticalWheel(event: WheelEvent) {
		if (!verticalReading() || !ready || navigating || searchOpen || bookmarksOpen || settingsOpen || jumpOpen ||
			event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
			!event.deltaY || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
		if (document.querySelector('dialog[open]')) return;
		// Keep genuine horizontal trackpad gestures native; translate ordinary
		// vertical wheel motion into the right-to-left reading axis.
		event.preventDefault();
		const scale = event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? textRegion.clientWidth : 1;
		textRegion.scrollLeft -= event.deltaY * scale;
	}

	function pageFromUrl(destination: string) {
		const url = new URL(destination, window.location.href);
		if (url.origin !== window.location.origin || url.pathname !== window.location.pathname ||
			url.searchParams.get('id') !== collectionId || (url.searchParams.get('mode') ?? mode) !== mode ||
			(url.searchParams.get('unknown') === '1') !== !!unknown) return;
		const target = Number(url.searchParams.get('page'));
		return Number.isInteger(target) && target >= 1 && target <= pageCount ? target : undefined;
	}

	function buildBatch(entries: { index: number; text: string }[], entryMode: Mode) {
		const fragment = document.createDocumentFragment();
		const nodes = entries.map((entry) => {
			const paragraph = document.createElement('p');
			paragraph.id = `${entryMode}-${entry.index}`;
			paragraph.dataset.entryIndex = String(entry.index);
			paragraph.dataset.entryNumber = String(entry.index + 1);
			if (bookmarkKeys.has(entryMode + ':' + entry.index)) paragraph.dataset.bookmarked = 'true';
			paragraph.textContent = entry.text;
			fragment.append(paragraph);
			return paragraph;
		});
		return { fragment, nodes };
	}

	// Experimental: page turns replace only the native Japanese batch. Migaku
	// may retain stale document statistics; a manual browser reload resets it.
	async function changePage(target: number, fromHistory = false, targetEntry?: number): Promise<boolean> {
		if (!ready || !source || target < 1 || target > pageCount || !Number.isInteger(target)) return false;
		if (navigating) {
			if (fromHistory) pendingHistoryPage = target;
			return false;
		}
		if (target === page && targetEntry === undefined) return true;
		const connection = source;
		const previousPage = page;
		navigating = true;
		pageNavigationError = '';
		try {
			appearanceUpdates.flush();
			window.clearTimeout(saveTimer);
			saveTimer = undefined;
			captureAnchor();
			if (!(await savePosition(anchor))) throw new Error('Could not save the current reading position.');
			const start = (target - 1) * batchSize;
			const end = Math.min(start + batchSize, visibleCount);
			const destination = targetEntry !== undefined && Number.isInteger(targetEntry) && offsetOf(targetEntry) >= start && offsetOf(targetEntry) < end ? targetEntry : unknown?.[start]?.index ?? start;
			if (target === previousPage) {
				const activityAt = performance.timeOrigin + performance.now();
				await connection.savePosition(mode, destination, activityAt);
				if (source !== connection) return false;
				anchorActivityAt = activityAt;
				restoreEntry(destination);
				positionError = false;
				return true;
			}
			const entries = unknown ? unknown.slice(start, end) : await connection.readBatch(mode, start, end);
			if (source !== connection) return false;
			if (!entries.length || entries.length !== end - start) throw new Error('Incomplete reader batch');
			const { fragment, nodes } = buildBatch(entries, mode);
			// Persist the destination before publishing it so F5 resumes this page.
			const activityAt = performance.timeOrigin + performance.now();
			await connection.savePosition(mode, destination, activityAt);
			if (source !== connection) return false;
			if (!fromHistory && pendingHistoryPage === undefined) {
				// Canonicalize the current entry before adding a shallow history entry.
				replaceState(readerUrl(mode, previousPage), {});
				pushState(readerUrl(mode, target), {});
			}
			clearSearchTarget?.();
			clearSearchTarget = undefined;
			clearBookmarkHover();
			page = target;
			targetPage = target;
			jumpOpen = false;
			paragraphs = nodes;
			textRegion.replaceChildren(fragment);
			anchorActivityAt = activityAt;
			restoreEntry(destination);
			positionError = false;
			return true;
		} catch (cause) {
			if (source !== connection) return false;
			pageNavigationError = storageError(cause, 'Could not change page. Try again or refresh.');
			if (fromHistory && pendingHistoryPage === undefined) replaceState(readerUrl(mode, page), {});
			return false;
		} finally {
			navigating = false;
			const queued = pendingHistoryPage;
			pendingHistoryPage = undefined;
			if (queued !== undefined && source === connection) void changePage(queued, true);
		}
	}

	// The number is a CSS pseudo-element; its hit events target the paragraph.
	// Only the gutter activates bookmarks. Never intercept Japanese text clicks.
	function numberAt(event: MouseEvent): HTMLParagraphElement | undefined {
		if (!ready || navigating || focusMode || settingsOpen || searchOpen || bookmarksOpen || jumpOpen || !source?.setBookmark) return;
		const entry = event.target;
		if (!(entry instanceof HTMLParagraphElement) || entry.parentElement !== textRegion || !entry.dataset.entryNumber) return;
		const rect = entry.getBoundingClientRect();
		if (verticalReading()) {
			if (event.clientY >= rect.top - 2 || event.clientY < rect.top - 32) return;
		} else if (event.clientX >= rect.left - 4 || event.clientX < rect.left - 52) return;
		return entry;
	}

	function clearBookmarkHover() {
		if (hoveredBookmark) delete hoveredBookmark.dataset.bookmarkHover;
		hoveredBookmark = undefined;
	}

	function onBookmarkHover(event: PointerEvent) {
		const entry = numberAt(event);
		if (entry === hoveredBookmark) return;
		clearBookmarkHover();
		if (entry) {
			hoveredBookmark = entry;
			entry.dataset.bookmarkHover = 'true';
		}
	}

	async function onBookmarkClick(event: MouseEvent) {
		if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
		const entry = numberAt(event);
		const connection = source;
		if (!entry || !connection?.setBookmark) return;
		event.preventDefault();
		event.stopPropagation();
		if (bookmarkSaving) return;
		const index = Number(entry.dataset.entryIndex);
		const entryMode = mode;
		const saved = !bookmarkKeys.has(entryMode + ':' + index);
		bookmarkSaving = true;
		bookmarkFeedback = '';
		bookmarkError = '';
		window.clearTimeout(bookmarkErrorTimer);
		try {
			const items = await connection.setBookmark(entryMode, index, saved);
			if (source !== connection) return;
			updateBookmarks(items);
			bookmarkFeedback = saved ? 'Bookmark saved for entry ' + (index + 1) : 'Bookmark removed for entry ' + (index + 1);
		} catch (cause) {
			if (source !== connection) return;
			bookmarkError = cause instanceof Error && cause.message.includes('bookmark limit')
				? cause.message : 'Could not change bookmark. Try again.';
			bookmarkErrorTimer = window.setTimeout(() => { bookmarkError = ''; }, 5000);
		} finally { bookmarkSaving = false; }
	}

	function updateBookmarks(items: Bookmark[]) {
		bookmarkKeys = new Set(items.map(item => item.mode + ':' + item.index));
		for (const entry of paragraphs) {
			if (bookmarkKeys.has(mode + ':' + entry.dataset.entryIndex)) entry.dataset.bookmarked = 'true';
			else delete entry.dataset.bookmarked;
		}
	}

	async function openBookmarks() {
		if (!ready || navigating || bookmarkSaving || !source?.readBookmarks) return;
		clearBookmarkHover();
		if (settingsOpen) await closeSettings();
		captureAnchor();
		jumpOpen = false;
		bookmarksOpen = true;
		await tick();
		await bookmarksPanel.open();
	}

	async function openSearch() {
		if (!ready || navigating || !source) return;
		if (settingsOpen) await closeSettings();
		jumpOpen = false;
		searchOpen = true;
		await searchPanel.open();
	}

	function showSearchTarget(index: number, text: string, query: string) {
		clearSearchTarget?.();
		const entry = paragraphs[offsetOf(index) - (page - 1) * batchSize];
		clearSearchTarget = entry ? markSearchEntry(entry, text, query) : undefined;
	}

	async function jumpToSearchResult(result: SearchResult, query: string) {
		if (!source || !ready || navigating || result.index < 0 || result.index >= counts[result.mode]) return false;
		const size = collectionId === null ? BATCH_SIZE : effectiveBatchSize(batchPreferences[result.mode], counts[result.mode]);
		const offset = result.mode === mode ? offsetOf(result.index) : result.index;
		const hidden = result.mode === mode && unknown && unknown[offset]?.index !== result.index;
		const target = Math.floor((hidden ? result.index : offset) / size) + 1;
		if (result.mode === mode && !hidden) {
			const ok = await changePage(target, false, result.index);
			if (ok) showSearchTarget(result.index, result.text, query);
			return ok;
		}
		// Persist the precise destination before using the existing full-document mode switch.
		navigating = true;
		try {
			appearanceUpdates.flush();
			captureAnchor();
			window.clearTimeout(saveTimer);
			saveTimer = undefined;
			if (!(await savePosition(anchor))) return false;
			await source.savePosition(result.mode, result.index, performance.timeOrigin + performance.now());
			// One-shot local handoff; the query never enters the hosted URL.
			try {
				sessionStorage.setItem(SEARCH_HANDOFF, JSON.stringify({ collectionId, mode: result.mode, page: target, index: result.index, query }));
			} catch { /* Navigation remains usable if session storage is unavailable. */ }
			window.location.assign(readerUrl(result.mode, target, false));
			return true;
		} catch {
			return false;
		} finally { navigating = false; }
	}

	async function navigateTo(destination: string, allowUnsaved = false) {
		if (!ready || navigating) return;
		const target = pageFromUrl(destination);
		if (target !== undefined) {
			await changePage(target);
			return;
		}
		appearanceUpdates.flush();
		navigating = true;
		window.clearTimeout(saveTimer);
		saveTimer = undefined;
		captureAnchor();
		if (!(await savePosition(anchor)) && !allowUnsaved) { navigating = false; return; }
		const url = new URL(destination, window.location.href);
		// Leaving the reader for the library need not restart Migaku's document.
		// Entering another reading mode deliberately retains a fresh document.
		if (url.origin === window.location.origin && url.pathname === base + '/') {
			try { await goto(url); }
			catch { pageNavigationError = 'Could not open the library. Try again.'; navigating = false; }
		} else window.location.assign(destination);
	}

	function navigate(event: MouseEvent & { currentTarget: HTMLAnchorElement }, allowUnsaved = false) {
		if (!ready || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		if (navigating) return;
		void navigateTo(event.currentTarget.href, allowUnsaved);
	}

	async function refreshPage() {
		if (!ready || navigating) return;
		appearanceUpdates.flush();
		navigating = true;
		pageNavigationError = '';
		window.clearTimeout(saveTimer);
		saveTimer = undefined;
		captureAnchor();
		// Explicit refresh is a deliberate reading action. Save the currently
		// displayed entry before reloading, even if the reader hasn't scrolled.
		anchorActivityAt = performance.timeOrigin + performance.now();
		if (!(await savePosition(anchor))) {
			navigating = false;
			return;
		}
		try {
			replaceState(readerUrl(mode, page), {});
			window.location.reload();
		} catch (cause) {
			pageNavigationError = storageError(cause, 'Could not refresh this page. Try again.');
			navigating = false;
		}
	}

	// Chrome is a fixed overlay. Showing it must not measure, reflow or scroll
	// the native reading region, especially after an extension has annotated it.
	function toggleControls() {
		if (settingsOpen) appearanceUpdates.flush();
		if (focusMode) {
			focusMode = false;
			controlsOpen = true;
		} else controlsOpen = !controlsOpen;
		settingsOpen = false;
		jumpOpen = false;
	}

	function exitFocus() {
		if (!focusMode) return;
		toggleControls();
		void tick().then(() => controlsButton?.focus({ preventScroll: true }));
	}

	function enterFocus() {
		clearBookmarkHover();
		if (settingsOpen) appearanceUpdates.flush();
		controlsOpen = settingsOpen = jumpOpen = false;
		focusMode = true;
		void tick().then(() => controlsButton.focus({ preventScroll: true }));
	}

	function openSettings() {
		clearBookmarkHover();
		jumpOpen = false;
		settingsOpen = true;
	}

	async function closeSettings() {
		appearanceUpdates.flush();
		settingsOpen = false;
		await tick();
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
				window.location.assign(readerUrl(mode, Math.floor(offsetOf(retainedAnchor) / nextSize) + 1));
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

		function onHistoryPage() {
			const target = pageFromUrl(window.location.href);
			if (target !== undefined) void changePage(target, true);
		}

		function onPageShow(event: PageTransitionEvent) {
			if (event.persisted) navigating = false;
		}

		function closeControlsWithEscape(event: KeyboardEvent) {
			if (searchOpen || bookmarksOpen || event.key !== 'Escape' || event.defaultPrevented || !(event.target instanceof Element)) return;
			if (focusMode && (event.target === document.body || event.target === document.documentElement || chrome.contains(event.target))) {
				if (event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"]')) return;
				exitFocus();
				return;
			}
			if (!chrome.contains(event.target)) return;
			if (settingsOpen && event.target.closest('#quick-settings')) {
				void closeSettings();
			} else if (jumpOpen && event.target.closest('#page-jump')) {
				void toggleJump();
			} else if (controlsOpen && event.target.closest('[data-reader-controls]')) {
				toggleControls();
				controlsButton.focus({ preventScroll: true });
			}
		}

		function navigateWithArrows(event: KeyboardEvent) {
			if (!ready || navigating || settingsOpen || jumpOpen || event.defaultPrevented || event.isComposing ||
				event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
				(event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
			const path = event.composedPath();
			const target = path[0];
			if (!(target instanceof Element)) return;
			const panel = document.getElementById('quick-settings');
			const focused = document.activeElement;
			// Also check actual panel visibility and focus, not just component state.
			// This keeps paging disabled even when focus moves back to the text.
			if (panel && (!panel.hidden || path.includes(panel) || panel.contains(focused))) return;
			const interactive = 'input, textarea, select, a, [contenteditable]:not([contenteditable="false"]), [role="slider"], [role="tab"], [role="tablist"], [role="dialog"], [role="listbox"], [role="menu"]';
			if (path.some(node => node instanceof Element && node.matches(interactive)) ||
				(focused instanceof Element && focused.closest(interactive))) return;
			// Never capture arrows from form controls, popups, extension UI or selected text.
			if (target !== document.body && target !== document.documentElement &&
				!textRegion.contains(target) && target !== controlsButton && target !== bookmarksButton && target !== searchButton) return;
			if (target.closest(interactive)) return;
			if (document.querySelector('dialog[open]')) return;
			// Native dialog close events are asynchronous. A selected value in the
			// now-hidden number/search input is not a selection of reading text.
			const selection = document.getSelection();
			if (selection && !selection.isCollapsed && selection.toString() &&
				Array.from({ length: selection.rangeCount }, (_, i) => selection.getRangeAt(i))
					.some(range => range.intersectsNode(textRegion))) return;
			const forward = verticalReading() ? event.key === 'ArrowLeft' : event.key === 'ArrowRight';
			const destination = page + (forward ? 1 : -1);
			if (destination < 1 || destination > pageCount) return;
			event.preventDefault();
			void navigateTo(readerUrl(mode, destination));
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
				searchSource = connection;
				bookmarkKeys = new Set((connection.initialBookmarks ?? []).map(item => item.mode + ':' + item.index));
				collectionTitle = connection.title;
				counts = connection.counts;
				const preferredMode = isMode(requestedMode) ? requestedMode : connection.lastMode;
				mode = counts[preferredMode] > 0 ? preferredMode : 'vocabulary';
				batchSize = collectionId === null ? BATCH_SIZE : effectiveBatchSize(batchPreferences[mode], counts[mode]);
				if (collectionId) {
					try {
						const known = await readKnownWords();
						knownCount = known.size;
						if (knownCount && params.get('unknown') === '1') {
							unknown = mode === 'sentence'
								? await connection.readUnknownSentences?.(word => known.has(normalizeKnownWord(word)))
								: await unknownVocabulary(connection, known);
						}
					} catch { storageNotice = 'Could not load known words. Showing all words.'; }
				}
				const original = await connection.readPosition(mode);
				const saved = unknown && original !== undefined ? (unknown[offsetOf(original)] ?? unknown.at(-1))?.index : original;
				const resumePage = saved === undefined ? 1 : Math.floor(offsetOf(saved) / batchSize) + 1;
				const requestedPage = Number(params.get('page'));
				const validPage = (value: number) => Number.isInteger(value) && value >= 1 && value <= pageCount;
				page = validPage(requestedPage) ? requestedPage : validPage(resumePage) ? resumePage : 1;
				targetPage = page;
				const start = (page - 1) * batchSize;
				const end = Math.min(start + batchSize, visibleCount);
				const entries = unknown ? unknown.slice(start, end) : await connection.readBatch(mode, start, end);
				performance.measure('ttsun:indexeddb', { start: indexedDBStart });
				if (!active) return;
				if (entries.length !== end - start) {
					throw new Error('Incomplete reader batch');
				}
				loading = false;
				await tick();
				if (!active) return;

				const mountStart = performance.now();
				const batch = buildBatch(entries, mode);
				paragraphs = batch.nodes;
				// The route owns the container. Svelte never manages its descendants.
				textRegion.append(batch.fragment);
				performance.measure('ttsun:mount', { start: mountStart });
				const first = entries[0]?.index ?? 0;
				const canResume = saved !== undefined && Number.isInteger(saved) && entries.some(entry => entry.index === saved);
				restoreEntry(canResume ? saved : first);
				try {
					const raw = sessionStorage.getItem(SEARCH_HANDOFF);
					sessionStorage.removeItem(SEARCH_HANDOFF);
					if (raw) {
						const match = JSON.parse(raw);
						if (match.collectionId === collectionId && match.mode === mode && match.page === page &&
							Number.isInteger(match.index) && match.index === anchor && typeof match.query === 'string' && match.query.length <= 256) {
							const entry = entries.find(item => item.index === match.index);
							if (entry) showSearchTarget(entry.index, entry.text, match.query);
						}
					}
				} catch { /* Ignore malformed or unavailable transient state. */ }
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
		textRegion.addEventListener('scroll', onScroll, { passive: true });
		textRegion.addEventListener('wheel', onVerticalWheel, { passive: false });
		textRegion.addEventListener('pointermove', onBookmarkHover, { passive: true });
		textRegion.addEventListener('pointerleave', clearBookmarkHover);
		textRegion.addEventListener('click', onBookmarkClick, true);
		window.addEventListener('scroll', onScroll, { passive: true });
		window.addEventListener('resize', onResize);
		window.addEventListener('keydown', closeControlsWithEscape);
		window.addEventListener('keydown', navigateWithArrows);
		window.addEventListener('pageshow', onPageShow);
		window.addEventListener('popstate', onHistoryPage);
		window.addEventListener('pagehide', appearanceUpdates.flush);
		document.addEventListener('visibilitychange', onVisibilityChange);

		return () => {
			active = false;
			appearanceUpdates.flush();
			appearanceUpdates.discard();
			textRegion.removeEventListener('scroll', onScroll);
			textRegion.removeEventListener('wheel', onVerticalWheel);
			textRegion.removeEventListener('pointermove', onBookmarkHover);
			textRegion.removeEventListener('pointerleave', clearBookmarkHover);
			textRegion.removeEventListener('click', onBookmarkClick, true);
			clearBookmarkHover();
			window.clearTimeout(bookmarkErrorTimer);
			clearSearchTarget?.();
			clearSearchTarget = undefined;
			flushPosition();
			source?.close();
			source = undefined;
			searchSource = undefined;
			window.removeEventListener('scroll', onScroll);
			window.removeEventListener('resize', onResize);
			window.removeEventListener('keydown', closeControlsWithEscape);
			window.removeEventListener('keydown', navigateWithArrows);
			window.removeEventListener('pageshow', onPageShow);
			window.removeEventListener('popstate', onHistoryPage);
			window.removeEventListener('pagehide', appearanceUpdates.flush);
			document.removeEventListener('visibilitychange', onVisibilityChange);
			history.scrollRestoration = previousScrollRestoration;
		};
	});
</script>

<svelte:head>
	<title>{collectionTitle || 'Reader'} · Ttsun</title>
</svelte:head>

<div class="reader-chrome" bind:this={chrome}>
	<div class="reader-controls-shell" class:expanded={controlsOpen} class:docked={settingsOpen}>
	<header class="reader-actions toolbar-actions" data-reader-controls>
			<a hidden={focusMode} class="control reader-home" href="{base}/" aria-label="Library" title="Back to library" onclick={(event) => navigate(event, true)}>
				<Icon name="back" size={17} />
				<span>Library</span>
			</a>
			<h1 hidden={!controlsOpen} dir="auto" title={collectionTitle}>{collectionTitle}</h1>
			<div class="header-actions" hidden={!controlsOpen} data-reader-controls>
				<button class="icon-button" bind:this={searchButton} type="button" aria-label="Search collection" title="Search collection" disabled={!ready || navigating} onclick={openSearch}><Icon name="search" /></button>
				<button class="icon-button" bind:this={bookmarksButton} type="button" aria-label="Bookmarks" title="Bookmarks" hidden={collectionId === null} disabled={!ready || navigating} onclick={openBookmarks}><Icon name="bookmark" /></button>
				{#if collectionId && knownCount}
					<button class="icon-button known-toggle" type="button" aria-label="Hide known words"
						aria-pressed={!!unknown} title={unknown ? 'Show all entries' : 'Hide known words'}
						disabled={!ready || navigating} onclick={() => filterKnown(!unknown)}><Icon name="filter"/></button>
				{/if}
				<button class="icon-button" bind:this={settingsButton} type="button" aria-label="Quick settings" title="Quick settings"
					aria-expanded={settingsOpen} aria-controls={settingsOpen ? 'quick-settings' : undefined} onclick={() => settingsOpen ? closeSettings() : openSettings()}>
					<Icon name="settings" />
				</button>
				<button class="icon-button" type="button" aria-label="Enter focus mode" title="Enter focus mode" onclick={enterFocus}>
					<Icon name="focus" />
				</button>
			</div>
		<button class="icon-button" bind:this={controlsButton} type="button" aria-controls="reader-controls" aria-expanded={controlsOpen}
			aria-label={focusMode ? 'Exit focus mode' : controlsOpen ? 'Hide reader controls' : 'Show reader controls'}
			title={focusMode ? 'Exit focus mode' : controlsOpen ? 'Hide reader controls' : 'Show reader controls'}
			disabled={!ready} onclick={toggleControls}>
			<Icon name={focusMode ? 'focus' : controlsOpen ? 'close' : 'controls'} />
		</button>
	</header>

	<footer id="reader-controls" aria-label="Reader controls" hidden={!controlsOpen} data-reader-controls>
		<nav class="ttsun-mode-switch reader-mode-tabs" class:with-study={collectionId !== null} aria-label="Reader mode" data-sveltekit-reload>
			{#if mode === 'sentence'}
				<a class="ttsun-mode-tab" aria-current="page" aria-label="Sentences" data-label="Sentences" href={readerUrl('sentence', page)} onclick={(event) => event.preventDefault()}></a>
			{:else if counts.sentence > 0}
				<a class="ttsun-mode-tab" aria-label="Sentences" data-label="Sentences" href={readerUrl('sentence')} onclick={navigate}></a>
			{:else}
				<span class="ttsun-mode-tab" role="link" aria-disabled="true" aria-label="Sentences unavailable" data-label="Sentences unavailable"></span>
			{/if}
			{#if mode === 'vocabulary'}
				<a class="ttsun-mode-tab" aria-current="page" aria-label="Vocabulary" data-label="Vocabulary" href={readerUrl('vocabulary', page)} onclick={(event) => event.preventDefault()}></a>
			{:else}
				<a class="ttsun-mode-tab" aria-label="Vocabulary" data-label="Vocabulary" href={readerUrl('vocabulary')} onclick={navigate}></a>
			{/if}
			{#if collectionId !== null}
				<a class="ttsun-mode-tab" aria-label="Study" data-label="Study" href="{base}/study/?{new URLSearchParams({id:collectionId})}" onclick={navigate}></a>
			{/if}
		</nav>
		<p class="saved-position reader-position muted" aria-label="Reading position">
			<span class="reader-counter" data-counter={`Entry ${visibleCount ? visibleNumber : 0} of ${visibleCount}${unknown ? " · filtered" : ""}`} role="group" aria-label={`Entry ${visibleCount ? visibleNumber : 0} of ${visibleCount}${unknown ? " · filtered" : ""}`}></span>
			<progress aria-label="Reading position" value={visibleCount ? visibleNumber : 0} max={visibleCount || 1}></progress>
		</p>
		<nav class="batch-navigation reader-pager" class:vertical-navigation={appearance.orientation === 'vertical'} aria-label="Batch navigation" data-sveltekit-reload>
			{#if page > 1}
				<a class="control icon-button" aria-disabled={navigating} aria-label="Previous" title={appearance.orientation === 'vertical' ? 'Previous (→)' : 'Previous (←)'} href={readerUrl(mode, page - 1)} onclick={navigate}>
					<Icon name={appearance.orientation === 'vertical' ? 'next' : 'previous'} size={17} />
				</a>
			{/if}
			{#if pageCount > 1}
				<button bind:this={jumpButton} type="button" class="reader-counter" data-counter={`Page ${page} of ${pageCount}`} aria-label={`Page ${page} of ${pageCount}`} aria-expanded={jumpOpen} aria-controls="page-jump" disabled={navigating} onclick={toggleJump}>
					<Icon name="chevron" size={14} />
				</button>
			{:else}
				<span class="reader-counter" data-counter={`Page ${page} of ${pageCount}`} role="group" aria-label={`Page ${page} of ${pageCount}`}></span>
			{/if}
			{#if page < pageCount}
				<a class="control icon-button" aria-disabled={navigating} aria-label="Next" title={appearance.orientation === 'vertical' ? 'Next (←)' : 'Next (→)'} href={readerUrl(mode, page + 1)} onclick={navigate}>
					<Icon name={appearance.orientation === 'vertical' ? 'previous' : 'next'} size={17} />
				</a>
			{/if}
			<button class="icon-button reader-refresh" type="button" aria-label="Refresh page" title="Refresh page for fresh Migaku analysis" disabled={!ready || navigating} onclick={refreshPage}>
				<Icon name="refresh" size={17} />
			</button>
		</nav>
	</footer>
		<form id="page-jump" class="notice page-jump" aria-label="Jump to page" hidden={!controlsOpen || !jumpOpen} onsubmit={(event) => {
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
	</div>

		<CollectionSearch bind:this={searchPanel} source={searchSource} currentMode={mode} onJump={jumpToSearchResult} onClose={() => {
			searchOpen = false;
			searchButton?.focus({ preventScroll: true });
		}} />

		<Bookmarks bind:this={bookmarksPanel} source={searchSource} currentMode={mode} currentEntry={anchor} onChanged={updateBookmarks}
			onJump={jumpToSearchResult} onClose={() => {
				bookmarksOpen = false;
				bookmarksButton?.focus({ preventScroll: true });
			}} />

		<QuickSettings {knownCount} hideKnown={!!unknown} onKnownChange={filterKnown} open={settingsOpen} {appearance} {appearanceError} draft={draftBatchSizes} committed={batchPreferences}
			activeMode={collectionId === null ? undefined : mode} disabled={navigating} {batchNotice}
			onAppearance={updateAppearance} onCommit={appearanceUpdates.flush}
			onBatchChange={(mode, size) => (draftBatchSizes[mode] = size)} onApply={applyBatchSizes} onClose={closeSettings} />

{#if ready && unknown && !visibleCount}
	<p class="reader-message" role="status">{mode === 'sentence' ? 'All sentence targets are known.' : 'All words in this collection are known.'} <button onclick={() => filterKnown(false)}>{mode === 'sentence' ? 'Show all sentences' : 'Show all words'}</button></p>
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
	<p class="position-error" role="alert">The reading position could not be saved. Try again or return to Ttsun.
		{#if pageNavigationError}<button type="button" onclick={refreshPage}>Refresh</button>{/if}
	</p>
{:else if pageNavigationError}
	<p class="position-error" role="alert">{pageNavigationError} <button type="button" onclick={refreshPage}>Refresh</button></p>
{/if}

<p class="visually-hidden" aria-live="polite">{bookmarkFeedback}</p>
{#if bookmarkError}<p class="bookmark-error notice" role="alert">{bookmarkError}</p>{/if}
<main class="reader-text" class:focusMode data-reader-text data-reader-mode={mode} data-resumable data-entry-numbers data-quick-bookmarks={collectionId !== null ? 'true' : undefined} lang="ja" bind:this={textRegion}></main>

</div>

<style>
	.reader-chrome { --quick-width: 360px; --reader-top-clearance: 56px; --reader-bottom-space: calc(136px + env(safe-area-inset-bottom)); }
	/* Keep end-of-document scroll room identical in all chrome states. */
	.reader-controls-shell { --dock: 0px; }
	.reader-controls-shell :is(button, a) { transition: none; }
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
	.reader-actions .reader-home { min-width: 112px; flex: none; font-size: 13px; }
	.known-toggle[aria-pressed=true] { color: var(--link); background: var(--selected); border-color: var(--link); }
	@media (min-width: 52.01rem) {
		.reader-actions:has(.known-toggle) h1 { width: calc(100% - 680px); }
	}
	.header-actions { display: flex; gap: 8px; }
	.expanded .reader-actions {
		position: relative; display: flex; justify-content: flex-start;
		min-height: 56px; box-sizing: border-box; padding: 6px 24px;
		border-block-start: 1px solid var(--border); background: var(--surface); pointer-events: auto;
	}
	.expanded .reader-home { flex: none; }
	.expanded .header-actions { margin-inline-start: auto; }
	.expanded .reader-actions > button:last-child { margin-inline-start: 0; }
	.reader-actions h1 {
		position: absolute; inset-inline-start: 50%; transform: translateX(-50%); width: min(56%, calc(100% - 520px)); min-width: 0; margin: 0; text-align: center;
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
	.batch-navigation { display: flex; align-items: center; gap: 8px; }
	/* Generated chrome labels are not text nodes for an external parser to split or move. */
	.ttsun-mode-switch { grid-column: 1; grid-row: 1; display: flex; flex-direction: row; flex-wrap: nowrap; justify-self: start; align-items: stretch; gap: 3px; box-sizing: border-box; width: min(226px, 100%); padding: 3px; border-radius: 8px; background: var(--track); }
	.ttsun-mode-switch.with-study { width: min(312px, 100%); }

	.batch-navigation { grid-column: 2; grid-row: 1; justify-content: center; }
	.batch-navigation.vertical-navigation { flex-direction: row; }
	.batch-navigation.vertical-navigation a[aria-label='Next'] { order: -2; }
	.batch-navigation.vertical-navigation a[aria-label='Previous'] { order: 1; }
	.batch-navigation.vertical-navigation .reader-refresh { order: 2; }
	.batch-navigation :is(button, a) { min-height: var(--touch-target); white-space: nowrap; }
	.batch-navigation a[aria-disabled='true'] { opacity: .6; cursor: default; }
	.reader-refresh { color: var(--link); flex-shrink: 0; }
	@media (pointer: coarse) { .batch-navigation .reader-refresh { min-width: 44px; min-height: 44px; } }
	.saved-position { grid-column: 3; grid-row: 1; justify-self: end; display: grid; gap: 8px; margin: 0; width: min(198px, 100%); font-size: 12px; font-variant-numeric: tabular-nums; }
	.saved-position progress { width: 100%; height: 4px; }
	.page-jump { position: absolute; inset: auto 50% calc(100% + 8px) auto; transform: translateX(50%); pointer-events: auto; display: grid; gap: 0.45rem; width: min(300px, calc(100% - 32px)); box-sizing: border-box; }
	.page-jump div { display: flex; flex-wrap: wrap; gap: 0.4rem; }
	.page-jump input { width: 5rem; }
	.reader-chrome .reader-text { padding-top: calc(var(--reader-top-clearance) + var(--reader-anchor-gap)); padding-bottom: max(var(--reader-bottom-space), calc(100dvh - var(--reader-top-clearance) - var(--reader-anchor-gap) - 1lh)); }
	/* Same main element and native paragraphs, only the scroll axis changes.
	   Reserve the toolbar space in every chrome state to preserve the anchor. */
	:global(html[data-reader-orientation='vertical']) .reader-chrome .reader-text {
		position: fixed;
		inset: calc(var(--reader-top-clearance) + var(--reader-anchor-gap)) 0 var(--reader-bottom-space) 0;
		box-sizing: border-box;
		max-width: none;
		margin: 0;
		padding: 32px 24px max(12px, calc(100dvh - var(--reader-top-clearance) - var(--reader-anchor-gap) - var(--reader-bottom-space) - 32px - var(--reader-width))) 24px;
		writing-mode: vertical-rl;
		text-orientation: mixed;
		direction: ltr;
		overflow-x: auto;
		overflow-y: hidden;
		overscroll-behavior-x: contain;
		overflow-anchor: none;
		scrollbar-width: thin;
	}
	:global(html[data-reader-orientation='vertical']) .reader-chrome .reader-text::after {
		content: '';
		display: block;
		grid-column: 1 / -1;
		block-size: max(0px, calc(100vw - 48px - 1lh));
		inline-size: 1px;
		pointer-events: none;
	}
	.bookmark-error { position: fixed; z-index: 2; inset: auto 16px calc(var(--reader-bottom-space) + 12px); width: fit-content; max-width: calc(100% - 32px); margin-inline: auto; box-sizing: border-box; }
	.position-error { position: sticky; z-index: 1; top: var(--reader-top-clearance); margin: 0; padding: 0.65rem var(--gutter); border-block: 1px solid var(--border); background: var(--surface); }
	@media (min-width: 56rem) {
		.reader-controls-shell.docked { --dock: var(--quick-width); }
	}
	@media (min-width: 56rem) and (max-width: 80rem) {
		.reader-chrome:has(.docked) { --reader-bottom-space: calc(250px + env(safe-area-inset-bottom)); }
		.docked.expanded .reader-actions { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; padding: 8px 16px 6px; gap: 6px 4px; }
		.docked.expanded .reader-actions h1 { position: static; transform: none; width: 100%; grid-column: 1 / -1; grid-row: 1; text-align: center; font-size: 1rem; }
		.docked.expanded .reader-home { grid-row: 2; justify-self: start; }
		.docked footer { display: flex; flex-wrap: wrap; justify-content: space-between; }
		.docked .ttsun-mode-switch { flex-shrink: 0; }
		.docked .saved-position { order: 1; width: 100%; }
	}
	@media (width < 56rem) {
		.reader-controls-shell.docked { visibility: hidden; }
	}
	@media (max-width: 62rem) {
		footer:has(.with-study) { display: flex; flex-wrap: wrap; justify-content: space-between; }
		footer:has(.with-study) .saved-position { order: 1; width: 100%; }
	}
	@media (max-width: 52rem) {
		.expanded .reader-actions { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; padding: 8px 16px 6px; gap: 6px 4px; }
		.expanded .reader-actions h1 { position: static; transform: none; width: 100%; grid-column: 1 / -1; grid-row: 1; text-align: center; font-size: 1rem; }
		.expanded .reader-home { grid-row: 2; justify-self: start; }
		.header-actions { gap: 4px; }
		.reader-actions { padding-inline: 16px; }
		footer { display: flex; flex-wrap: wrap; justify-content: space-between; padding-inline: 16px; }
		.saved-position { order: 1; width: 100%; }
		.reader-chrome { --reader-bottom-space: calc(235px + env(safe-area-inset-bottom)); }
	}
	@media (max-width: 25rem) {
		.expanded .reader-actions { padding-inline: 10px; }
		.reader-actions .reader-home { min-width: var(--touch-target); }
		.expanded .reader-home span { display: none; }
		footer { gap: 6px; }
		.batch-navigation { gap: 4px; }
		.ttsun-mode-switch { width: min(226px, 100%); flex-shrink: 0; }
		.ttsun-mode-switch.with-study { width: min(312px, 100%); }
		.ttsun-mode-switch > .ttsun-mode-tab { font-size: 12px; padding-inline: 6px; min-height: 38px; }
	}
	@media (max-width: 28rem) {
		.expanded .reader-actions:has(.known-toggle) .reader-home { min-width: 44px; }
		.expanded .reader-actions:has(.known-toggle) .reader-home span { display: none; }
	}
	@media (max-width: 22rem) {
		.expanded .reader-actions:has(.known-toggle) { padding-inline: 4px; gap: 0; }
		.header-actions:has(.known-toggle) { gap: 0; }
	}
</style>

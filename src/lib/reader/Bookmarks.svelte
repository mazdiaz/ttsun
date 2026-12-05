<script lang="ts">
	import { tick, onDestroy } from 'svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import { MAX_BOOKMARKS, type Bookmark } from '$lib/collections/database';
	import type { ReaderSource } from '$lib/collections/reader-source';
	import type { Mode } from '$lib/prototype/fixtures';
	import type { SearchResult } from './search';

	let { source, currentMode, currentEntry, onChanged, onJump, onClose }: {
		source: ReaderSource | undefined;
		currentMode: Mode;
		currentEntry: number;
		onChanged: (items: Bookmark[]) => void;
		onJump: (result: SearchResult, query: string) => Promise<boolean>;
		onClose: () => void;
	} = $props();
	const PAGE_SIZE = 50;
	let dialog: HTMLDialogElement;
	let numberInput: HTMLInputElement;
	let items = $state.raw<Bookmark[]>([]);
	let previews = $state.raw<(Bookmark & { text: string })[]>([]);
	let entryNumber = $state<number | undefined>(1);
	let busy = $state(false);
	let saving = $state(false);
	let listPage = $state(1);
	let error = $state('');
	let message = $state('');
	let generation = 0;
	let active = true;
	let pageCount = $derived(Math.max(1, Math.ceil(items.length / PAGE_SIZE)));
	let alreadySaved = $derived(items.some(item => item.mode === currentMode && item.index === (entryNumber ?? 0) - 1));
	onDestroy(() => { active = false; generation++; });

	async function loadPage(target = 1) {
		if (!source) return;
		const connection = source;
		const job = ++generation;
		busy = true;
		error = '';
		try {
			const marks = await connection.readBookmarks?.() ?? [];
			if (!active || generation !== job) return;
			items = [...marks].sort((a, b) => b.createdAt - a.createdAt || a.mode.localeCompare(b.mode) || a.index - b.index);
			onChanged(marks);
			listPage = Math.min(Math.max(1, target), Math.max(1, Math.ceil(items.length / PAGE_SIZE)));
			const selected = items.slice((listPage - 1) * PAGE_SIZE, listPage * PAGE_SIZE);
			const next = await Promise.all(selected.map(async mark => {
				const entry = (await connection.readBatch(mark.mode, mark.index, mark.index + 1))[0];
				if (!entry) throw new Error('Bookmarked entry is unavailable.');
				return { ...mark, text: entry.text };
			}));
			if (active && generation === job) previews = next;
		} catch {
			if (active && generation === job) error = 'Could not load bookmarks. Reopen the panel to retry.';
		} finally { if (active && generation === job) busy = false; }
	}

	export async function open() {
		if (dialog.open) return;
		entryNumber = currentEntry + 1;
		message = ''; error = ''; previews = [];
		dialog.showModal();
		await tick();
		numberInput.focus();
		numberInput.select();
		void loadPage();
	}
	function closed() {
		generation++;
		busy = false; saving = false;
		onClose();
	}
	async function save() {
		if (busy || saving || !source?.setBookmark || entryNumber === undefined ||
			!Number.isInteger(entryNumber) || entryNumber < 1 || entryNumber > source.counts[currentMode]) return;
		saving = true; error = ''; message = '';
		try {
			const updated = await source.setBookmark(currentMode, entryNumber - 1, true);
			if (!active) return;
			items = updated;
			onChanged(updated);
			message = 'Bookmark saved.';
			await loadPage(1);
		} catch (cause) { if (active) error = cause instanceof Error ? cause.message : 'Could not save bookmark.'; }
		finally { if (active) saving = false; }
	}
	async function remove(mark: Bookmark) {
		if (busy || saving || !source?.setBookmark) return;
		saving = true; error = ''; message = '';
		try {
			const updated = await source.setBookmark(mark.mode, mark.index, false);
			if (!active) return;
			items = updated;
			onChanged(updated);
			message = 'Bookmark removed.';
			await loadPage(listPage);
		} catch { if (active) error = 'Could not remove bookmark.'; }
		finally { if (active) saving = false; }
	}
	async function jump(mark: Bookmark & { text: string }) {
		if (busy || saving) return;
		saving = true; error = '';
		try {
			const ok = await onJump(mark, '');
			if (!active) return;
			if (ok) dialog.close();
			else error = 'Could not open this bookmark.';
		} catch { if (active) error = 'Could not open this bookmark.'; }
		finally { if (active) saving = false; }
	}
</script>

<dialog bind:this={dialog} aria-labelledby="bookmarks-title" class="bookmark-panel" onclose={closed}
	oncancel={event => { if (saving) event.preventDefault(); }}>
	<div class="heading-row">
		<h2 class="section-heading" id="bookmarks-title">Bookmarks</h2>
		<button class="icon-button" type="button" aria-label="Close bookmarks" disabled={saving} onclick={() => dialog.close()}><Icon name="close" /></button>
	</div>
	<p class="muted">Save a sentence or word to return to later. The entry number starts at your current reading position.</p>
	<form onsubmit={event => { event.preventDefault(); void save(); }}>
		<label for="bookmark-entry">{currentMode === 'sentence' ? 'Sentence' : 'Vocabulary'} entry number</label>
		<div class="save-row">
			<input id="bookmark-entry" bind:this={numberInput} type="number" min="1" max={source?.counts[currentMode] ?? 1} step="1" bind:value={entryNumber} disabled={saving} required />
			<button type="submit" class="primary" disabled={busy || saving || alreadySaved || items.length >= MAX_BOOKMARKS || !entryNumber}>{alreadySaved ? 'Already bookmarked' : 'Save bookmark'}</button>
		</div>
	</form>
	{#if busy}<p role="status">Loading bookmarks…</p>{/if}
	{#if error}<p role="alert">{error}</p>{/if}
	{#if message}<p role="status">{message}</p>{/if}
	{#if !busy && !error}
		<p class="muted">{items.length === 0 ? 'No bookmarks yet.' : `${items.length} saved · newest first`}</p>
		{#if previews.length}
			<div class="bookmark-list">
				{#each previews as mark (mark.mode + '-' + mark.index)}
					<div class="bookmark-row">
						<button type="button" class="bookmark-link" disabled={saving} onclick={() => jump(mark)}
							aria-label={`Open ${mark.mode === 'sentence' ? 'sentence' : 'vocabulary'} bookmark ${mark.index + 1}`}>
							<span class="preview" lang="ja" data-preview={mark.text.length > 240 ? mark.text.slice(0,240) + '…' : mark.text}></span>
							<small>{mark.mode === 'sentence' ? 'Sentence' : 'Vocabulary'} · Entry {mark.index + 1}</small>
						</button>
						<button type="button" class="icon-button" aria-label={`Remove ${mark.mode === 'sentence' ? 'sentence' : 'vocabulary'} bookmark ${mark.index + 1}`} title="Remove bookmark" disabled={saving} onclick={() => remove(mark)}><Icon name="close" size={16}/></button>
					</div>
				{/each}
			</div>
			{#if pageCount > 1}
				<div class="heading-row">
					<button type="button" disabled={listPage === 1 || saving} onclick={() => loadPage(listPage - 1)}>Previous</button>
					<small>Page {listPage} of {pageCount}</small>
					<button type="button" disabled={listPage === pageCount || saving} onclick={() => loadPage(listPage + 1)}>Next</button>
				</div>
			{/if}
		{/if}
	{/if}
</dialog>

<style>
	.bookmark-panel { width: min(calc(100% - 32px), 560px); max-height: min(80dvh, 680px); overflow: auto; padding: 24px; }
	.heading-row, .save-row { display: flex; align-items: center; gap: 8px; justify-content: space-between; }
	.heading-row h2 { margin: 0; }
	p { font-size: 14px; line-height: 1.5; }
	form { display: grid; gap: 8px; }
	form label { font-size: 13px; font-weight: 500; }
	.save-row { flex-wrap: wrap; justify-content: start; }
	.save-row input { width: 7rem; }
	.bookmark-list { display: grid; gap: 8px; }
	.bookmark-row { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: center; gap: 8px; }
	.bookmark-link { display: grid; justify-items: start; text-align: start; gap: 6px; padding: 12px; min-width: 0; white-space: normal; }
	.preview { font: 16px/1.6 var(--reader-font); overflow-wrap: anywhere; }
	.preview::before { content: attr(data-preview); }
	.bookmark-list + .heading-row { margin-top: 12px; }
	@media (max-width: 25rem) { .bookmark-panel { padding: 16px; } }
</style>

<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import { searchCollection, resultPreview, RESULT_LIMIT, type SearchResult, type SearchScope } from './search';
	import type { ReaderSource } from '$lib/collections/reader-source';
	import type { Mode } from '$lib/prototype/fixtures';
	let { source, currentMode, onJump, onClose }: {
		source: ReaderSource | undefined;
		currentMode: Mode;
		onJump: (result: SearchResult, query: string) => Promise<boolean>;
		onClose: () => void;
	} = $props();
	let dialog: HTMLDialogElement;
	let input: HTMLInputElement;
	let query = $state('');
	let scope = $state<SearchScope>('both');
	let results = $state.raw<SearchResult[]>([]);
	let total = $state(0);
	let searched = $state(false);
	let busy = $state(false);
	let jumping = $state(false);
	let error = $state('');
	let generation = 0;
	let active = true;
	onDestroy(() => { active = false; generation++; });

	export async function open() {
		if (dialog.open) return;
		dialog.showModal();
		await tick();
		input.focus();
		input.select();
	}
	// Chromium's search input consumes Escape to clear its value instead of
	// issuing the dialog's native cancel event. Close on the first Escape,
	// except when Japanese IME composition or a committed jump is active.
	function handleSearchKey(event: KeyboardEvent) {
		if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
		event.preventDefault();
		event.stopPropagation();
		if (!jumping) dialog.close();
	}
	function closed() {
		generation++;
		busy = false;
		jumping = false;
		onClose();
	}
	function invalidate() {
		generation++;
		busy = false;
		searched = false;
		results = [];
		total = 0;
		error = '';
	}
	async function submit() {
		if (!source || !query.trim() || jumping) return;
		const job = ++generation;
		busy = true; searched = false; error = ''; results = []; total = 0;
		try {
			const found = await searchCollection(source, query, scope, () => job !== generation || !active);
			if (!found || job !== generation || !active) return;
			results = found.results; total = found.total; searched = true;
		} catch {
			if (job === generation && active) error = 'Could not search this collection. Try again.';
		} finally { if (job === generation && active) busy = false; }
	}
	async function jump(result: SearchResult) {
		if (jumping) return;
		jumping = true; error = '';
		try {
			const ok = await onJump(result, query);
			if (!active) return;
			if (ok) dialog.close();
			else error = 'Could not open this entry. Your previous reading position is unchanged.';
		} finally { if (active) jumping = false; }
	}
</script>

<dialog bind:this={dialog} class="collection-search" aria-labelledby="search-title" onclose={closed}
	oncancel={event => { if (jumping) event.preventDefault(); }}>
	<div class="heading-row">
		<h2 class="section-heading" id="search-title">Search collection</h2>
		<button type="button" class="icon-button" aria-label="Close search" disabled={jumping} onclick={() => dialog.close()}><Icon name="close" /></button>
	</div>
	<form onsubmit={event => { event.preventDefault(); void submit(); }}>
		<label for="collection-query">Find a word or sentence</label>
		<div class="query-row">
			<input id="collection-query" bind:this={input} type="search" bind:value={query} oninput={invalidate} onkeydown={handleSearchKey} maxlength="256" placeholder="Search Japanese text…" disabled={jumping} />
			<button type="submit" class="primary" disabled={!query.trim() || busy || jumping}>Search</button>
		</div>
		<label for="search-scope">Search in</label>
		<select id="search-scope" bind:value={scope} onchange={invalidate} disabled={jumping}>
			<option value="both">Sentences and vocabulary</option>
			<option value="sentence">Sentences{currentMode === 'sentence' ? ' (current mode)' : ''}</option>
			<option value="vocabulary">Vocabulary{currentMode === 'vocabulary' ? ' (current mode)' : ''}</option>
		</select>
	</form>
	{#if busy}<p role="status">Searching collection…</p>{/if}
	{#if error}<p role="alert">{error}</p>{/if}
	{#if searched}
		<p role="status">{total === 0 ? 'No matches found.' : total > RESULT_LIMIT ? `${total} matches · showing first ${RESULT_LIMIT}. Refine your search for more specific results.` : `${total} matches`}</p>
		{#if results.length}
			<div class="results" aria-label="Search results">
				{#each results as result (result.mode + '-' + result.index)}
					<button type="button" class="result" disabled={jumping} onclick={() => jump(result)}
						aria-label={`Open ${result.mode === 'sentence' ? 'sentence' : 'vocabulary'} entry ${result.index + 1}: ${result.text}`}>
						<span class="result-text" lang="ja">{#each resultPreview(result.text, query) as part}<span class:match={part.match} data-preview={part.text}></span>{/each}</span>
						<small>{result.mode === 'sentence' ? 'Sentence' : 'Vocabulary'} · Entry {result.index + 1}</small>
					</button>
				{/each}
			</div>
		{/if}
	{/if}
</dialog>
<style>
	.collection-search { width: min(100% - 32px, 560px); max-height: min(80dvh, 680px); overflow: auto; padding: 24px; }
	.heading-row, .query-row { display: flex; align-items: center; gap: 8px; }
	.heading-row { justify-content: space-between; margin-bottom: 16px; }
	h2 { margin: 0; }
	form { display: grid; gap: 8px; }
	form label { font-size: 13px; font-weight: 500; }
	.query-row input { flex: 1; min-width: 0; width: 100%; }
	.results { display: grid; gap: 6px; }
	.result { display: grid; justify-items: start; text-align: start; gap: 6px; padding: 12px; min-width: 0; white-space: normal; }
	.result-text { font-family: var(--reader-font); font-size: 16px; overflow-wrap: anywhere; }
	.result-text > span::before { content: attr(data-preview); }
	.result-text .match { background: var(--search-match-background); text-decoration: underline; text-decoration-color: var(--search-match-underline); }
	small { color: var(--muted); }
	p { line-height: 1.5; }
	@media (max-width: 25rem) { .collection-search { padding: 16px; } }
</style>

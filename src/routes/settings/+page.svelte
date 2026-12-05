<script lang="ts">
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import StorageStatus from '$lib/collections/StorageStatus.svelte';
	import { DEFAULT_LIBRARY_PREFERENCES, readLibraryPreferences, saveLibraryPreferences, SORT_OPTIONS } from '$lib/collections/library';
	import AppearanceFields from '$lib/reader/AppearanceFields.svelte';
	import BatchSizeFields from '$lib/reader/BatchSizeFields.svelte';
	import { DEFAULT_READER_PREFERENCES, paintReaderAppearance, readReaderPreferences, saveReaderPreferences, type Appearance, type BatchSizes } from '$lib/reader/preferences';

	let reader = $state(DEFAULT_READER_PREFERENCES);
	let draftBatchSizes = $state<BatchSizes>({ ...DEFAULT_READER_PREFERENCES.batchSizes });
	let library = $state(DEFAULT_LIBRARY_PREFERENCES);
	let ready = $state(false);
	let message = $state('');
	let failure = $state(false);

	onMount(() => {
		reader = readReaderPreferences();
		draftBatchSizes = { ...reader.batchSizes };
		library = readLibraryPreferences();
		ready = true;
	});

	function changeAppearance(patch: Partial<Appearance>) {
		try {
			reader = saveReaderPreferences(patch);
			paintReaderAppearance(reader.appearance);
			message = 'Appearance saved.';
			failure = false;
		} catch {
			message = 'Appearance preferences could not be saved.';
			failure = true;
		}
	}

	function applyBatchSizes() {
		const patch: Partial<BatchSizes> = {};
		if (draftBatchSizes.sentence !== reader.batchSizes.sentence) patch.sentence = draftBatchSizes.sentence;
		if (draftBatchSizes.vocabulary !== reader.batchSizes.vocabulary) patch.vocabulary = draftBatchSizes.vocabulary;
		try {
			reader = saveReaderPreferences({}, patch);
			draftBatchSizes = { ...reader.batchSizes };
			message = 'Batch sizes saved.';
			failure = false;
		} catch {
			message = 'Batch sizes could not be saved.';
			failure = true;
		}
	}

	function changeLibrary(patch: Partial<typeof library>) {
		const next = { ...readLibraryPreferences(), ...patch };
		failure = !saveLibraryPreferences(next);
		if (!failure) library = next;
		message = failure ? 'Library preferences could not be saved.' : 'Library preferences saved.';
	}

	function resetSettings() {
		try {
			reader = saveReaderPreferences(DEFAULT_READER_PREFERENCES.appearance, DEFAULT_READER_PREFERENCES.batchSizes);
			draftBatchSizes = { ...reader.batchSizes };
			paintReaderAppearance(reader.appearance);
			if (!saveLibraryPreferences(DEFAULT_LIBRARY_PREFERENCES)) throw new Error('Library preferences unavailable');
			library = { ...DEFAULT_LIBRARY_PREFERENCES };
			message = 'Default settings restored.';
			failure = false;
		} catch {
			message = 'Some settings could not be reset.';
			failure = true;
		}
	}
</script>

<svelte:head><title>Settings · Ttsun</title></svelte:head>

<header class="reader-bar"><a href="{base}/" data-sveltekit-reload>Ttsun</a></header>

<main>
	<h1>Settings</h1>
	{#if ready}
		<section aria-labelledby="appearance-title">
			<h2 id="appearance-title">Appearance</h2>
			<AppearanceFields value={reader.appearance} onChange={changeAppearance} />
			<p class="preview" lang="ja">星の光が静かな水面に映った。</p>
		</section>

		<section aria-labelledby="batch-title">
			<h2 id="batch-title">Batch sizes</h2>
			<BatchSizeFields value={draftBatchSizes} committed={reader.batchSizes}
				onChange={(mode, size) => (draftBatchSizes[mode] = size)} onApply={applyBatchSizes} />
		</section>

		<section aria-labelledby="library-title">
			<h2 id="library-title">Library</h2>
			<label>
				<span>Library view</span>
				<select value={library.view} onchange={(event) => changeLibrary({ view: event.currentTarget.value === 'list' ? 'list' : 'grid' })}>
					<option value="grid">Grid</option>
					<option value="list">List</option>
				</select>
			</label>
			<label>
				<span>Library sort</span>
				<select value={library.sort} onchange={(event) => {
					const sort = SORT_OPTIONS.find(([option]) => option === event.currentTarget.value)?.[0];
					if (sort) changeLibrary({ sort });
				}}>
					{#each SORT_OPTIONS as [option, text]}<option value={option}>{text}</option>{/each}
				</select>
			</label>
		</section>

		<div class="reset">
			<button type="button" onclick={resetSettings}>Reset settings</button>
			{#if message}<p role={failure ? 'alert' : 'status'}>{message}</p>{/if}
		</div>
		<StorageStatus />
	{/if}
</main>

<style>
	main { max-width: 39rem; margin-inline: auto; padding: 1.7rem 1rem 3rem; }
	h1 { margin: 0 0 1.3rem; font: 600 1.8rem / 1.2 Georgia, 'Times New Roman', serif; }
	section { border-top: 1px solid var(--border); padding-block: 1rem; }
	h2 { margin: 0 0 0.75rem; font-size: 1.02rem; }
	section > label, .reset { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.6rem; }
	section > label + label { margin-top: 0.6rem; }
	.preview {
		margin: 1rem 0 0;
		padding: 0.8rem;
		border: 1px solid var(--border);
		border-radius: 4px;
		background: var(--surface);
		font: var(--reader-font-weight) var(--reader-font-size) / var(--reader-line-height) var(--reader-font);
	}
	.reset { justify-content: start; border-block: 1px solid var(--border); padding-block: 0.9rem; margin-bottom: 0.8rem; }
	.reset p { margin: 0; font-size: 0.86rem; }
</style>

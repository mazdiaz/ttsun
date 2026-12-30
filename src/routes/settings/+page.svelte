<script lang="ts">
	import KnownWords from '$lib/reader/KnownWords.svelte';
	import DictionarySettings from '$lib/dictionary/DictionarySettings.svelte';
	import { onMount } from 'svelte';
	import { version } from '../../../package.json';
	import Brand from '$lib/ui/Brand.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import { scheduleAppearance } from '$lib/reader/appearance-updates';
	import { base } from '$app/paths';
	import StorageStatus from '$lib/collections/StorageStatus.svelte';
	import BackupPanel from '$lib/collections/BackupPanel.svelte';
	import SyncPanel from '$lib/collections/SyncPanel.svelte';
	import { DEFAULT_LIBRARY_PREFERENCES, readLibraryPreferences, saveLibraryPreferences, SORT_OPTIONS } from '$lib/collections/library';
	import AppearanceFields from '$lib/reader/AppearanceFields.svelte';
	import BatchSizeFields from '$lib/reader/BatchSizeFields.svelte';
	import AiSettings from '$lib/ai/AiSettings.svelte';
	import { DEFAULT_READER_PREFERENCES, paintReaderAppearance, readReaderPreferences, saveReaderPreferences, type Appearance, type BatchSizes } from '$lib/reader/preferences';

	let reader = $state(DEFAULT_READER_PREFERENCES);
	let draftBatchSizes = $state<BatchSizes>({ ...DEFAULT_READER_PREFERENCES.batchSizes });
	let library = $state(DEFAULT_LIBRARY_PREFERENCES);
	let ready = $state(false);
	let message = $state('');
	let failure = $state(false);
	const categories = ['Appearance', 'Mining', 'Known words', 'Dictionary', 'Library', 'Data & storage', 'Sync', 'AI Assistance', 'About'] as const;
	let category = $state<(typeof categories)[number]>('Appearance');
	let resetDialog: HTMLDialogElement;
	let resetButton = $state<HTMLButtonElement>();

	onMount(() => {
		if (new URLSearchParams(location.search).get('section') === 'ai') category = 'AI Assistance';
		if (new URLSearchParams(location.search).get('section') === 'known') category = 'Known words';
		if (new URLSearchParams(location.search).get('section') === 'dictionary') category = 'Dictionary';
		reader = readReaderPreferences();
		paintReaderAppearance(reader.appearance);
		draftBatchSizes = { ...reader.batchSizes };
		library = readLibraryPreferences();
		ready = true;
		window.addEventListener('pagehide', appearanceUpdates.flush);
		return () => {
			window.removeEventListener('pagehide', appearanceUpdates.flush);
			appearanceUpdates.flush();
			appearanceUpdates.discard();
		};
	});

	const appearanceUpdates = scheduleAppearance(() => {
		paintReaderAppearance(reader.appearance);
	}, (success) => {
		message = success ? 'Appearance saved.' : 'Appearance preferences could not be saved.';
		failure = !success;
	});

	function updateAppearance(patch: Partial<Appearance>) {
		reader.appearance = { ...reader.appearance, ...patch };
		appearanceUpdates.update(patch);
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
		appearanceUpdates.discard();
		resetDialog.close();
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

<header class="reader-bar settings-header">
	<a class="control quiet" href="{base}/" aria-label="Library" title="Back to library">
		<Icon name="back" size={20} /> Library
	</a>
	<span class="settings-wordmark"><Brand /></span>
</header>

<main>
	<h1 class="heading">Settings</h1>
	{#if ready}
		<div class="settings-layout">
			<div class="category-column">
			<nav aria-label="Settings categories">
				{#each categories as item (item)}
					<button class="quiet" type="button" aria-pressed={category === item} onclick={() => {
						appearanceUpdates.flush();
						category = item;
					}}>{item}</button>
				{/each}
			</nav>
				<label class="category-picker"><span class="visually-hidden">Settings category</span><select value={category} onchange={(event) => {
					appearanceUpdates.flush();
					const next = categories.find(item => item === event.currentTarget.value);
					if (next) category = next;
				}}>{#each categories as item}<option value={item}>{item}</option>{/each}</select></label>
			</div>
			<div class="settings-content">
				{#if category === 'Appearance'}
					<section aria-labelledby="appearance-title">
						<h2 class="section-heading" id="appearance-title">Appearance</h2>
								<p class="muted">Make your reading space feel like your own.</p>
						<AppearanceFields section="theme" value={reader.appearance} onChange={updateAppearance} onCommit={appearanceUpdates.flush} />
						<div class="typography-heading">Typography</div>
						<div class="typography-layout">
						<div class="typography-controls"><AppearanceFields section="typography" value={reader.appearance} onChange={updateAppearance} onCommit={appearanceUpdates.flush} /></div>
						<div class="preview">
							<h3>Live preview</h3>
							<div class="sample" class:vertical={reader.appearance.orientation === 'vertical'} lang="ja" style:width={reader.appearance.orientation === 'vertical' ? '100%' : `${reader.appearance.width / 1600 * 100}%`} style:height={reader.appearance.orientation === 'vertical' ? `${Math.round(120 + reader.appearance.width / 1600 * 220)}px` : undefined}>
								<p>朝の空気は少し冷たかった。</p>
								<p>窓を開けると、風が入ってきた。</p>
								<p>彼女は静かに本を閉じた。</p>
								<p>今日は何をしようか。</p>
								<p>遠くから鳥の声が聞こえる。</p>
							</div>
							<small>Scaled {reader.appearance.orientation === 'vertical' ? 'column height' : 'width'} preview · {reader.appearance.width} px in the reader, limited by available screen space.</small>
						</div>
						</div>
					</section>
				{:else if category === 'Known words'}
					<section aria-labelledby="known-title">
						<h2 class="section-heading" id="known-title">Known words</h2>
						<KnownWords />
					</section>
				{:else if category === 'Dictionary'}
					<section aria-labelledby="dictionary-title">
						<h2 class="section-heading" id="dictionary-title">Dictionary</h2>
						<DictionarySettings />
					</section>
				{:else if category === 'Mining'}
					<section aria-labelledby="batch-title">
						<h2 class="section-heading" id="batch-title">Batch sizes</h2>
						<p class="muted">Set how many entries the reader loads at a time in each mode.</p>
						<BatchSizeFields value={draftBatchSizes} committed={reader.batchSizes}
							onChange={(mode, size) => (draftBatchSizes[mode] = size)} onApply={applyBatchSizes} />
					</section>
				{:else if category === 'Library'}
						<section aria-labelledby="library-title">
							<h2 class="section-heading" id="library-title">Library</h2>
							<p class="muted">Choose how your collections are displayed.</p>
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

				{:else if category === 'AI Assistance'}
					<section aria-labelledby="ai-title">
						<h2 class="section-heading" id="ai-title">AI Assistance</h2>
						<AiSettings />
					</section>
				{:else if category === 'Sync'}
					<section aria-labelledby="sync-title">
						<h2 class="section-heading" id="sync-title">Synchronization</h2>
						<SyncPanel />
					</section>
				{:else if category === 'Data & storage'}
					<section aria-labelledby="storage-title">
						<h2 class="section-heading" id="storage-title">Data &amp; storage</h2>
						<p class="muted">Your collections are stored in this browser profile, on this site only.</p>
						<StorageStatus expanded />
						<BackupPanel onRestored={() => {
							reader = readReaderPreferences();
							draftBatchSizes = { ...reader.batchSizes };
							library = readLibraryPreferences();
							paintReaderAppearance(reader.appearance);
						}} />
						<p class="storage-reminder muted">Clearing site data may remove your library. Persistent storage is not a backup.</p>
					</section>
				{:else}
					<section aria-labelledby="about-title">
						<h2 class="section-heading" id="about-title">About</h2>
						<Brand />
						<p class="muted">Version {version}</p>
						<p>A quieter place to read.</p>
						<p class="muted">An independent Japanese mining reader.</p>
						<ul>
							<li><a href="https://github.com/mazdiaz/ttsun">Source code</a></li>
							<li><a href="{base}/LICENSE.txt">MIT License</a></li>
							<li><a href="{base}/NOTICES.txt">Upstream notices</a></li>
						</ul>
					</section>
				{/if}
				<div class="reset">
					<button type="button" bind:this={resetButton} onclick={() => resetDialog.showModal()}>Reset settings</button>
					{#if message}<p role={failure ? 'alert' : 'status'}>{message}</p>{/if}
				</div>
			</div>
		</div>
	{/if}
</main>

<dialog bind:this={resetDialog} aria-labelledby="reset-title" aria-describedby="reset-description"
	onclose={() => resetButton?.focus({ preventScroll: true })}>
	<h2 class="section-heading" id="reset-title">Reset settings?</h2>
	<p id="reset-description">Restore default appearance, mining, and library preferences. Collections, covers, and reading positions are kept.</p>
	<form method="dialog">
		<!-- svelte-ignore a11y_autofocus (Safe default action in a confirmation dialog.) -->
		<button type="submit" autofocus>Cancel</button>
		<button class="primary" type="button" onclick={resetSettings}>Restore defaults</button>
	</form>
</dialog>

<style>
	.settings-header { position: relative; min-height: 64px; }
	.settings-wordmark { position: absolute; left: 50%; transform: translateX(-50%); display: inline-flex; align-items: center; }
	main { box-sizing: border-box; max-width: 75rem; margin-inline: auto; padding: 48px var(--gutter) 3rem; }
	h1 { margin-bottom: 32px; }
	.settings-layout { display: grid; grid-template-columns: minmax(10rem, 14rem) minmax(0, 1fr); gap: 32px; align-items: start; }
	nav { display: grid; gap: 8px; }
	nav button { justify-content: start; text-align: start; min-height: var(--touch-target); gap: 12px; }
	.category-picker { display:none; }
	.category-picker select { width:100%; min-height:var(--touch-target); }
	.storage-reminder { margin-top:16px !important; font-size:12px !important; }
	.reset button, section > label select { min-height:var(--touch-target); }
	nav button[aria-pressed='true'] { border-color: transparent; background: var(--selected); color: var(--link); }
	.settings-content { min-width: 0; border-inline-start: 1px solid var(--border); padding-inline-start: 32px; }
	section { box-sizing: border-box; min-width: 0; }
	section h2 { font-size: 24px; font-weight: 500; margin-bottom: 12px; }
	section > .muted { font-size: 14px; margin: 0 0 24px; }
	section > label, .reset, dialog form { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.6rem; }
	section > label + label { margin-top: 0.6rem; }
	section ul { display: grid; gap: 0.6rem; padding-inline-start: 1.2rem; }
	.typography-heading { margin: 28px 0 20px; padding-top: 24px; border-top: 1px solid var(--border); font:500 1.4rem/1.25 var(--serif); }
	.typography-layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: 24px; align-items: start; }
	.typography-controls { min-width: 0; }
	.preview { padding: 24px; border: 1px solid var(--border); border-radius: var(--panel-radius); background: var(--surface); min-width: 0; }
	.preview h3 { margin: 0 0 24px; font-size: 11px; letter-spacing: .05em; text-transform: uppercase; color: var(--muted); }
	.sample { max-width: 100%; min-width: 0; box-sizing: border-box; margin: 0.6rem auto 24px; font-family: var(--reader-font); font-size: var(--reader-font-size); font-weight: var(--reader-font-weight); line-height: var(--reader-line-height); overflow-wrap: anywhere; }
	.sample p { line-height: var(--reader-line-height); }
	.sample p { margin: 0; }
	.sample p + p { margin-top: var(--reader-entry-spacing); }
	.sample.vertical { writing-mode: vertical-rl; text-orientation: mixed; overflow: auto; }
	.sample.vertical p + p { margin-top: 0; margin-right: 0; margin-left: var(--reader-entry-spacing); }
	.sample.vertical p { margin-left: var(--reader-entry-spacing); }
	.reset { justify-content: start; margin-top: 1.25rem; }
	.reset p { margin: 0; font-size: 0.86rem; }
	dialog p { line-height: 1.5; }
	dialog form { justify-content: end; }
	@media (min-width: 72rem) { .typography-layout { grid-template-columns: minmax(0, 320px) minmax(0, 1fr); gap: 48px; } }
	@media (max-width: 42rem) {
		main { padding-block-start: 24px; }
		.settings-layout { grid-template-columns: minmax(0, 1fr); gap: 24px; }
		.settings-content { border: 0; padding: 0; }
		nav { display:none; }
		.category-picker { display:block; }
		h1 { margin-bottom:20px; }
		section > label { display:grid; }
		section > label select { width:100%; }
	}
</style>

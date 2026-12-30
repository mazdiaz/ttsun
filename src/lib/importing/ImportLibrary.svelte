<script lang="ts">
	import Brand from '$lib/ui/Brand.svelte';
	import ActionMenu from '$lib/ui/ActionMenu.svelte';
	import { createCsvImport } from './csv-import.svelte';
	import { isTxtFile } from './csv';
	import Icon from '$lib/ui/Icon.svelte';
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { goto } from '$app/navigation';
	import { BLOCKED_STORAGE, CLOSED_STORAGE, openCollections, storageError, type Collection, type CollectionsDatabase } from '$lib/collections/database';
	import CollectionList from '$lib/collections/CollectionList.svelte';
	import StorageStatus from '$lib/collections/StorageStatus.svelte';
	import { readLibrary, type LibraryCollection } from '$lib/collections/library';
	let database = $state.raw<CollectionsDatabase>();
	let channel: BroadcastChannel | undefined;
	let refreshSequence = 0;
	let collections = $state<LibraryCollection[]>([]);
	let lastImportedId = $state<string>();
	let picker: HTMLInputElement;
	let txtPicker: HTMLInputElement;
	let dropActive = $state(false);
	let available = $state(false);
	let storageNotice = $state('');
	const importer = createCsvImport(() => database && available ? database : undefined, (saved) => {
		collections = [{ ...saved, position: 0 }, ...collections.filter(collection => collection.id !== saved.id)];
		lastImportedId = saved.id;
		void collectionsChanged();
	});
	let phase = $derived(importer.phase);

	function readerUrl(collection: Collection) {
		return `${base}/reader/?${new URLSearchParams({ id: collection.id })}`;
	}

	async function refreshLibrary() {
		const connection = database;
		if (!connection) return;
		const sequence = ++refreshSequence;
		try {
			const records = await readLibrary(connection);
			if (connection !== database || sequence !== refreshSequence) return;
			collections = records;
			importer.syncDuplicate(records);
			storageNotice = '';
			available = true;
		} catch (cause) {
			if (connection === database && sequence === refreshSequence) {
				storageNotice = storageError(cause, 'Could not read browser storage. Reload Ttsun and retry.');
			}
		}
	}

	function collectionsChanged() {
		channel?.postMessage('collections-changed');
		return refreshLibrary();
	}

	function collectionsDeleted(ids:string[]) {
		const removed=new Set(ids);
		collections=collections.filter(collection=>!removed.has(collection.id));
		void collectionsChanged();
	}
	function collectionManaged(id: string, saved?: Collection) {
		collections = saved
			? collections.map((collection) => collection.id === id
				? { ...saved, position: saved.lastMode === collection.lastMode ? collection.position : undefined }
				: collection)
			: collections.filter((collection) => collection.id !== id);
		void collectionsChanged();
	}

	function beginImport(files: File[]) {
		importer.begin(files.map(file => ({ file })));
	}

	async function openExisting(event: MouseEvent) {
		if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		const existing = await importer.openExisting();
		if (existing) window.location.assign(readerUrl(existing));
	}

	function allowDrop(event: DragEvent) {
		if (!event.dataTransfer?.types.includes('Files')) return;
		event.preventDefault();
		event.dataTransfer.dropEffect = available && !phase ? 'copy' : 'none';
		if (available && !phase) dropActive = true;
	}

	function leaveDrop(event: DragEvent & { currentTarget: HTMLElement }) {
		if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) dropActive = false;
	}

	function dropCsv(event: DragEvent) {
		event.preventDefault();
		dropActive = false;
		if (!available || phase) return;
		const files = event.dataTransfer?.files;
		if (files?.length) beginImport(Array.from(files));
	}

	onMount(() => {
		let active = true;
		try {
			channel = new BroadcastChannel('ttsun-collections');
			channel.onmessage = ({ data }) => { if (data === 'collections-changed') void refreshLibrary(); };
		} catch { /* Focus and history navigation still refresh the library. */ }
		window.addEventListener('focus', refreshLibrary);
		window.addEventListener('pageshow', refreshLibrary);
		void (async () => {
			try {
				const connection = await openCollections({
					blocked() { if (active) storageNotice = BLOCKED_STORAGE; },
					closed() {
						if (!active) return;
						database = undefined;
						available = false;
						importer.disconnect();
						storageNotice = CLOSED_STORAGE;
					}
				});
				if (!active) {
					connection.close();
					return;
				}
				database = connection;
				await refreshLibrary();
			} catch (cause) {
				if (active) storageNotice = storageError(cause, 'Could not open browser storage. Reload Ttsun and retry.');
			}
		})();
		return () => {
			active = false;
			importer.dispose();
			database?.close();
			database = undefined;
			channel?.close();
			channel = undefined;
			window.removeEventListener('focus', refreshLibrary);
			window.removeEventListener('pageshow', refreshLibrary);
		};
	});
</script>


<header class="library-bar">
	<div class="library-bar-inner">
		<h1><Brand /></h1>
		<div class="library-actions">
			<a class="control quiet settings-link" aria-label="Settings" href="{base}/settings/"><Icon name="settings" /> <span>Settings</span></a>
			<div role="group" aria-label="Import collections" ondragover={allowDrop} ondragleave={leaveDrop} ondrop={dropCsv}>
			<ActionMenu id="library-import" label="Import" primary disabled={!available || phase !== undefined} items={[
				{ label: 'Import from Jiten', description: 'Search titles or paste a URL', action: () => { void goto(base + '/import/jiten/'); } },
				{ label: 'Import word list (TXT)', description: 'One word per line, vocabulary only', action: () => txtPicker.click() },
				{ label: 'Import CSV', description: 'Choose one or more local files', action: () => picker.click() }
			]} />
			<input
				class="visually-hidden"
				aria-label="Word list TXT file"
				tabindex="-1"
				type="file"
				accept=".txt,text/plain"
				multiple
				bind:this={txtPicker}
				disabled={!available || phase !== undefined}
				onchange={(event) => {
					const files = Array.from(event.currentTarget.files ?? []);
					event.currentTarget.value = '';
					beginImport(files);
				}}
			/>
			<input
				class="visually-hidden"
				aria-label="Jiten CSV file"
				tabindex="-1"
				type="file"
				accept=".csv,.txt,text/csv,text/plain"
				multiple
				bind:this={picker}
				disabled={!available || phase !== undefined}
				onchange={(event) => {
					const files = Array.from(event.currentTarget.files ?? []);
					event.currentTarget.value = '';
					beginImport(files);
				}}
			/>
			</div>
		</div>
	</div>
</header>

<section class="library" class:drop-active={dropActive} aria-labelledby="library-heading" ondragover={allowDrop} ondragleave={leaveDrop} ondrop={dropCsv}>
	{#snippet feedback()}
	{#if importer.bulkTotal}<p class="muted bulk-progress">File {(importer.index + 1)} of {importer.bulkTotal} · {importer.activeFilename}</p>{/if}
	{#if phase === 'duplicate'}
		{#if importer.duplicate}
			<p>This file is already in the library as <strong>{importer.duplicate.title}</strong>.</p>
		{:else}
			<p>The existing collection was removed. You can still import the selected file.</p>
		{/if}
		<div class="actions">
			{#if importer.duplicate}
				{#if importer.bulkTotal}<button type="button" onclick={importer.skipDuplicate}>Skip duplicate</button>{:else}<a href={readerUrl(importer.duplicate)} data-sveltekit-reload onclick={openExisting}>Open existing</a>{/if}
				<button type="button" onclick={() => importer.continueImport(true)}>Import independent copy</button>
			{:else}
				<button type="button" onclick={() => importer.continueImport(false)}>Continue import</button>
			{/if}
			<button type="button" onclick={() => importer.cancel()}>Cancel import</button>
		</div>
	{:else if phase}
		<div class="actions notice import-feedback">
			<span role="status">{phase === 'checking' ? 'Checking the file…' : phase === 'processing' ? (isTxtFile({ name: importer.activeFilename, type: '' }) ? 'Processing word list…' : 'Processing CSV…') : 'Saving the collection…'}</span>
			{#if phase !== 'saving'}<button type="button" onclick={() => importer.cancel()}>Cancel import</button>{/if}
		</div>
	{:else if importer.notice}
		<p class="notice import-feedback" role="status">{importer.notice}</p>
	{/if}
	{#if importer.error}<p class="notice" role="alert">{importer.error}</p>{/if}
	{#if importer.bulkErrors.length}<div class="notice" role="alert"><strong>Files that could not be imported</strong><ul>{#each importer.bulkErrors as message}<li>{message}</li>{/each}</ul></div>{/if}
	{#if storageNotice}<p role="status">{storageNotice}</p>{/if}
	{/snippet}

	{#if !available || !collections.length}
		<div class="library-heading">
			<h2 class="heading" id="library-heading">Your library</h2>
			{#if available}<small>0 collections</small>{/if}
		</div>
		{@render feedback()}
	{/if}
	{#if database && available}<CollectionList {database} {collections} {lastImportedId} {feedback} onChange={collectionManaged} onBatchDelete={collectionsDeleted} />{/if}
	{#if available && !collections.length}
		<div class="empty-library">
			<Brand markOnly size={40} />
			<h3 class="section-heading">Your next reading journey</h3>
			<p>Import one or more Jiten vocabulary exports to start building your Japanese reading library.</p>
			<button class="primary" type="button" aria-label="Choose a Jiten CSV" disabled={phase !== undefined} onclick={() => picker.click()}>
				<Icon name="plus" size={18} /> Import CSV
			</button>
			<small>or drop CSV or word-list TXT files here</small>
		</div>
	{:else if !available && !storageNotice}
		<p role="status">Opening the library…</p>
	{/if}
	{#if available}<div class="storage"><StorageStatus /></div>{/if}
</section>

<style>
	.library-bar { border-bottom: 1px solid var(--border); background: var(--surface); }
	.library-bar-inner, .library { box-sizing: border-box; max-width: calc(var(--content-width) + var(--gutter) * 2); margin-inline: auto; padding-inline: var(--gutter); }
	.library-bar-inner { min-height: 64px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.4rem; padding-block: 6px; }
	.library-bar h1 { display: flex; margin: 0; }
	.library-actions { display: flex; align-items: center; gap: 0.5rem; font-size: 0.875rem; }
	.settings-link { min-height: var(--touch-target); min-width: var(--touch-target); }
	.library { padding-block: clamp(1.5rem, 4vw, 3.5rem) 0; }
	.library:has(:global(.series-heading)) { padding-block-start: clamp(1rem, 1.5vw, 1.5rem); }
	.library-heading { display: grid; gap: 8px; margin-bottom: 28px; }
	.import-feedback { margin-block: 12px 20px; }
	.library-heading small { font-size: 0.83rem; }
	.library.drop-active { outline: 2px dashed var(--link); outline-offset: -0.55rem; }
	.empty-library {
		display: grid;
		justify-items: center;
		align-content: center;
		gap: 0.75rem;
		min-height: 14rem;
		padding: 1.5rem;
		border: 1px dashed var(--control-border);
		border-radius: 12px;
		background: var(--surface);
		text-align: center;
	}
	.empty-library p { max-width: 32ch; margin: 0 0 0.25rem; color: var(--muted); font-size: 0.9rem; line-height: 1.5; }
	.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.65rem; margin-block: 0.75rem; }
	.storage { border-top: 1px solid var(--border); padding-top: 1rem; margin-top: 2rem; color: var(--muted); font-size: 0.82rem; }
	@media (max-width: 40rem) { .settings-link span { display: none; } }
</style>

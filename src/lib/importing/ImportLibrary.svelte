<script lang="ts">
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { BLOCKED_STORAGE, CLOSED_STORAGE, commitImport, findDuplicate, openCollections, storageError, type Collection, type CollectionsDatabase } from '$lib/collections/database';
	import CollectionList from '$lib/collections/CollectionList.svelte';
	import StorageStatus from '$lib/collections/StorageStatus.svelte';
	import { readLibrary, type LibraryCollection } from '$lib/collections/library';
	import type { ParsedImport } from './csv';
	import type { ImportRequest, ImportResult } from './protocol';

	type Phase = 'checking' | 'processing' | 'duplicate' | 'saving';
	interface Job {
		filename: string;
		worker: Worker;
		fingerprint?: string;
		parsed?: ParsedImport;
		allowCopy: boolean;
	}

	let database = $state.raw<CollectionsDatabase>();
	let channel: BroadcastChannel | undefined;
	let refreshSequence = 0;
	let job: Job | undefined;
	let collections = $state<LibraryCollection[]>([]);
	let lastImportedId = $state<string>();
	let picker: HTMLInputElement;
	let dropActive = $state(false);
	let available = $state(false);
	let phase = $state<Phase>();
	let duplicate = $state<Collection>();
	let error = $state('');
	let notice = $state('');
	let storageNotice = $state('');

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
			if (job && phase === 'duplicate') {
				const previousId = duplicate?.id;
				duplicate = records.find((record) => record.id === previousId) ??
					records.find((record) => record.fingerprint === job?.fingerprint);
			}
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

	function collectionManaged(id: string, saved?: Collection) {
		collections = saved
			? collections.map((collection) => collection.id === id
				? { ...saved, position: saved.lastMode === collection.lastMode ? collection.position : undefined }
				: collection)
			: collections.filter((collection) => collection.id !== id);
		void collectionsChanged();
	}

	function finish(current: Job) {
		if (job !== current) return;
		current.worker.terminate();
		job = undefined;
		phase = undefined;
		duplicate = undefined;
	}

	function fail(current: Job, message: string) {
		if (job !== current) return;
		finish(current);
		error = message;
	}

	function showDuplicate(collection: Collection) {
		phase = 'duplicate';
		duplicate = collection;
	}

	function requestParse(current: Job) {
		phase = 'processing';
		duplicate = undefined;
		current.worker.postMessage({ type: 'parse' } satisfies ImportRequest);
	}

	async function save(current: Job) {
		if (!database || !current.parsed || !current.fingerprint || job !== current) return;
		phase = 'saving';
		duplicate = undefined;
		const data = current.parsed;
		try {
			const result = await commitImport(database, data, current.filename, current.fingerprint, current.allowCopy);
			if (job !== current) return;
			if (result.type === 'duplicate') {
				showDuplicate(result.collection);
				return;
			}
			collections = [{ ...result.collection, position: 0 }, ...collections.filter((collection) => collection.id !== result.collection.id)];
			lastImportedId = result.collection.id;
			notice = `Imported ${result.collection.title}.`;
			if (data.unmatchedMarkers > 0) {
				notice += ` Unmatched Jiten markers were kept in ${data.unmatchedMarkers} source record(s).`;
			}
			await collectionsChanged();
			finish(current);
		} catch (cause) {
			fail(current, storageError(cause, 'Could not save the collection to browser storage. Try the import again.'));
		}
	}

	function continueImport(allowCopy: boolean) {
		if (!job) return;
		job.allowCopy = allowCopy;
		if (job.parsed) void save(job);
		else requestParse(job);
	}

	async function openExisting(event: MouseEvent) {
		if (!database || !job?.fingerprint || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		const current = job;
		try {
			const existing = await findDuplicate(database, job.fingerprint);
			if (job !== current || phase !== 'duplicate') return;
			if (existing) window.location.assign(readerUrl(existing));
			else duplicate = undefined;
		} catch (cause) {
			error = storageError(cause, 'Could not open the existing collection.');
		}
	}

	function cancel() {
		if (!job || phase === 'saving') return;
		finish(job);
		notice = 'Import cancelled.';
	}

	function start(file: File) {
		if (!database || job) return;
		const connection = database;
		error = '';
		notice = '';
		let worker: Worker;
		try {
			worker = new Worker(new URL('./import.worker.ts', import.meta.url), { type: 'module' });
		} catch {
			error = 'The CSV worker could not start. Reload Ttsun and retry.';
			return;
		}
		const current: Job = { filename: file.name, worker, allowCopy: false };
		job = current;
		phase = 'checking';
		worker.onerror = (event) => {
			event.preventDefault();
			fail(current, 'The CSV worker stopped. Try the import again.');
		};
		worker.onmessage = async ({ data }: MessageEvent<ImportResult>) => {
			if (job !== current) return;
			if (data.type === 'error') {
				fail(current, data.message);
			} else if (data.type === 'checked') {
				current.fingerprint = data.fingerprint;
				try {
					const existing = await findDuplicate(connection, data.fingerprint);
					if (job !== current) return;
					if (existing) showDuplicate(existing);
					else requestParse(current);
				} catch {
					fail(current, 'Could not check existing collections in browser storage.');
				}
			} else {
				current.parsed = data.data;
				worker.terminate();
				await save(current);
			}
		};
		worker.postMessage({ type: 'check', file } satisfies ImportRequest);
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
		if (files?.length === 1) start(files[0]);
		else if (files?.length) {
			notice = '';
			error = 'Choose one CSV at a time.';
		}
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
						if (job) finish(job);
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
			if (job) finish(job);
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
		<h1>Ttsun</h1>
		<div class="library-actions">
		<a class="settings-link" href="{base}/settings/" data-sveltekit-reload>Settings</a>
		<div role="group" aria-label="Import Jiten CSV" ondragover={allowDrop} ondragleave={leaveDrop} ondrop={dropCsv}>
			<button id="import-jiten-csv" class="import-button" type="button" disabled={!available || phase !== undefined} onclick={() => picker.click()}>
				<span aria-hidden="true">＋</span> Import CSV
			</button>
			<input
				class="visually-hidden"
				aria-label="Jiten CSV file"
				tabindex="-1"
				type="file"
				accept=".csv,text/csv"
				bind:this={picker}
				disabled={!available || phase !== undefined}
				onchange={(event) => {
					const file = event.currentTarget.files?.[0];
					event.currentTarget.value = '';
					if (file) start(file);
				}}
			/>
		</div>
		</div>
	</div>
</header>

<section class="library" class:drop-active={dropActive} aria-labelledby="library-heading" ondragover={allowDrop} ondragleave={leaveDrop} ondrop={dropCsv}>
	<div class="library-heading">
		<h2 id="library-heading">Library</h2>
		{#if collections.length}<span>{collections.length} {collections.length === 1 ? 'collection' : 'collections'}</span>{/if}
	</div>
	{#if phase === 'duplicate'}
		{#if duplicate}
			<p>This file is already in the library as <strong>{duplicate.title}</strong>.</p>
		{:else}
			<p>The existing collection was removed. You can still import the selected file.</p>
		{/if}
		<div class="actions">
			{#if duplicate}
				<a href={readerUrl(duplicate)} data-sveltekit-reload onclick={openExisting}>Open existing</a>
				<button type="button" onclick={() => continueImport(true)}>Import independent copy</button>
			{:else}
				<button type="button" onclick={() => continueImport(false)}>Continue import</button>
			{/if}
			<button type="button" onclick={cancel}>Cancel import</button>
		</div>
	{:else if phase}
		<div class="actions">
			<span role="status">{phase === 'checking' ? 'Checking the file…' : phase === 'processing' ? 'Processing CSV…' : 'Saving the collection…'}</span>
			{#if phase !== 'saving'}<button type="button" onclick={cancel}>Cancel import</button>{/if}
		</div>
	{:else if notice}
		<p role="status">{notice}</p>
	{/if}
	{#if error}<p role="alert">{error}</p>{/if}
	{#if storageNotice}<p role="status">{storageNotice}</p>{/if}

	{#if database && available}<CollectionList {database} {collections} {lastImportedId} onChange={collectionManaged} />{/if}
	{#if available && !collections.length}
		<div class="empty-library">
			<strong>No collections yet</strong>
			<p>Drop a Jiten CSV here or use Import CSV.</p>
		</div>
	{:else if !available && !storageNotice}
		<p role="status">Opening the library…</p>
	{/if}
	{#if available}<div class="storage"><StorageStatus /></div>{/if}
</section>

<style>
	.library-bar { border-bottom: 1px solid var(--library-line); background: var(--library-surface); }
	.library-bar-inner, .library { max-width: 72rem; margin-inline: auto; padding-inline: clamp(1rem, 5vw, 3.1rem); }
	.library-bar-inner { min-height: 3.8rem; display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; }
	.library-bar h1 { margin: 0; color: var(--library-accent); font: 650 1.62rem / 1 Georgia, 'Times New Roman', serif; }
	.library-actions { display: flex; align-items: center; gap: clamp(0.65rem, 2.5vw, 1.15rem); }
	.settings-link { color: var(--library-accent); font-size: 0.88rem; text-decoration: none; }
	.settings-link:hover { text-decoration: underline; }
	.import-button {
		min-height: 2.15rem;
		padding: 0.35rem 0.8rem;
		border-color: var(--library-accent);
		background: var(--library-accent);
		color: var(--library-accent-text);
		font-weight: 600;
		font-size: 0.88rem;
		white-space: nowrap;
	}
	.import-button:not(:disabled):hover { filter: brightness(1.13); }
	.import-button:disabled { opacity: 0.53; }
	.import-button span { margin-inline-end: 0.2rem; }
	.library { padding-block: clamp(1.5rem, 5vw, 2.6rem) 0; }
	.library-heading { display: flex; align-items: baseline; flex-wrap: wrap; gap: 0.45rem 0.9rem; margin: 0 0 0.95rem; }
	.library-heading h2 { margin: 0; font: 600 clamp(1.5rem, 3vw, 1.95rem) / 1.1 Georgia, 'Times New Roman', serif; }
	.library-heading span { font-size: 0.83rem; color: var(--library-muted); }
	.library.drop-active { outline: 2px dashed var(--link); outline-offset: -0.55rem; }
	.empty-library {
		display: grid;
		place-content: center;
		min-height: 11rem;
		padding: 1rem;
		border: 1px dashed var(--library-line);
		border-radius: 4px;
		text-align: center;
		color: var(--library-muted);
	}
	.empty-library strong { color: var(--text); font-weight: 600; }
	.empty-library p { margin: 0.4rem 0 0; font-size: 0.9rem; }
	.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.65rem; margin-block: 0.75rem; }
	.storage { border-top: 1px solid var(--library-line); padding-top: 0.8rem; margin-top: 2rem; color: var(--library-muted); font-size: 0.82rem; }
	.storage :global(summary) { cursor: pointer; }
</style>

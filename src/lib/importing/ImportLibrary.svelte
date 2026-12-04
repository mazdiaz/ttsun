<script lang="ts">
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { commitImport, findDuplicate, openCollections, type Collection, type CollectionsDatabase } from '$lib/collections/database';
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

	let database: CollectionsDatabase | undefined;
	let job: Job | undefined;
	let collections = $state<Collection[]>([]);
	let available = $state(false);
	let phase = $state<Phase>();
	let duplicate = $state<Collection>();
	let error = $state('');
	let notice = $state('');

	function readerUrl(collection: Collection) {
		return `${base}/reader/?${new URLSearchParams({ id: collection.id })}`;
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
			collections = [result.collection, ...collections];
			notice = `Imported ${result.collection.title}.`;
			if (data.unmatchedMarkers > 0) {
				notice += ` Unmatched Jiten markers were kept in ${data.unmatchedMarkers} source record(s).`;
			}
			finish(current);
		} catch {
			fail(current, 'Could not save the collection to browser storage. Try the import again.');
		}
	}

	function copy() {
		if (!job) return;
		job.allowCopy = true;
		if (job.parsed) void save(job);
		else requestParse(job);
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

	onMount(() => {
		let active = true;
		void (async () => {
			try {
				const connection = await openCollections();
				if (!active) {
					connection.close();
					return;
				}
				database = connection;
				const records = await connection.getAll('collections');
				if (!active) return;
				collections = records.sort((a, b) => b.importedAt - a.importedAt);
				available = true;
			} catch {
				if (active) error = 'Could not open browser storage. Reload Ttsun and retry.';
			}
		})();
		return () => {
			active = false;
			if (job) finish(job);
			database?.close();
		};
	});
</script>

<section aria-labelledby="library-heading">
	<h2 id="library-heading">Library</h2>
	<div
		class="import-area"
		role="group"
		aria-label="Import Jiten CSV"
		ondragover={(event) => event.preventDefault()}
		ondrop={(event) => {
			event.preventDefault();
			if (!available || phase) return;
			const files = event.dataTransfer?.files;
			if (files?.length === 1) start(files[0]);
			else if (files?.length) {
				notice = '';
				error = 'Choose one CSV at a time.';
			}
		}}
	>
		<label for="jiten-csv">Jiten CSV file</label>
		<input
			id="jiten-csv"
			type="file"
			accept=".csv,text/csv"
			disabled={!available || phase !== undefined}
			onchange={(event) => {
				const file = event.currentTarget.files?.[0];
				event.currentTarget.value = '';
				if (file) start(file);
			}}
		/>
		<small>Choose or drop a CSV up to 10 MiB. Files stay on this device.</small>
	</div>

	{#if duplicate}
		<p>This file is already in the library as <strong>{duplicate.title}</strong>.</p>
		<div class="actions">
			<a href={readerUrl(duplicate)} data-sveltekit-reload>Open existing</a>
			<button type="button" onclick={copy}>Import independent copy</button>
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

	{#if collections.length}
		<ul class="collections" data-sveltekit-reload>
			{#each collections as collection (collection.id)}
				<li>
					<a href={readerUrl(collection)}>{collection.title}</a>
					<small>{collection.counts.sentence} sentences · {collection.counts.vocabulary} words</small>
				</li>
			{/each}
		</ul>
	{:else if available}
		<p>No collections yet.</p>
	{/if}
</section>

<style>
	.import-area {
		display: grid;
		gap: 0.5rem;
		padding: 0.8rem;
		border: 1px solid var(--border);
		border-radius: 4px;
	}
	.import-area input { max-width: 100%; }
	.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.65rem; margin-block: 0.75rem; }
	.collections { padding: 0; list-style: none; }
	.collections li { display: flex; align-items: baseline; flex-wrap: wrap; gap: 0.35rem 1rem; padding-block: 0.45rem; }
	.collections a { overflow-wrap: anywhere; }
</style>

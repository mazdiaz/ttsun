<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { clearDictionary, lookupDictionary, readDictionaryInfo, type DictionaryMatch } from './database';
	import type { DictionaryInfo } from './parser';
	import type { DictionaryWorkerRequest, DictionaryWorkerResponse } from './import.worker';

	let info = $state<DictionaryInfo>();
	let loading = $state(true);
	let importing = $state(false);
	let status = $state('');
	let message = $state('');
	let error = $state('');
	let picker: HTMLInputElement;
	let confirmDialog: HTMLDialogElement;
	let pendingFile = $state<File>();
	let pendingAction = $state<'replace' | 'clear'>();
	let worker: Worker | undefined;
	let testQuery = $state('');
	let testResult = $state<{ word: string; match: DictionaryMatch | null }>();

	const formatLabel = (format: DictionaryInfo['format']) =>
		format === 'yomitan' ? 'Yomitan / Yomichan' : format === 'jmdict-simplified' ? 'JMdict Simplified' : 'JSON dictionary';

	onMount(() => {
		readDictionaryInfo()
			.then((saved) => { info = saved; })
			.catch(() => { error = 'Could not read the local dictionary status.'; })
			.finally(() => { loading = false; });
	});

	onDestroy(() => {
		worker?.terminate();
		worker = undefined;
	});

	function selectFile() {
		const file = picker.files?.[0];
		picker.value = '';
		if (!file || importing) return;
		error = message = '';
		if (info) {
			pendingFile = file;
			pendingAction = 'replace';
			confirmDialog.showModal();
			return;
		}
		startImport(file);
	}

	function startImport(file: File) {
		worker?.terminate();
		importing = true;
		error = message = '';
		testResult = undefined;
		status = 'Starting dictionary import…';

		let current: Worker;
		try {
			current = new Worker(new URL('./import.worker.ts', import.meta.url), { type: 'module' });
		} catch {
			importing = false;
			status = '';
			error = 'Could not start the dictionary worker. Reload Ttsun and try again.';
			return;
		}
		worker = current;
		current.onerror = (event) => {
			event.preventDefault();
			if (worker !== current) return;
			worker = undefined;
			current.terminate();
			importing = false;
			status = '';
			error = 'The dictionary import stopped unexpectedly. Try again.';
		};
		current.onmessage = ({ data }: MessageEvent<DictionaryWorkerResponse>) => {
			if (worker !== current) return;
			if (data.type === 'status') {
				status = data.message;
			} else if (data.type === 'done') {
				worker = undefined;
				current.terminate();
				info = data.info;
				importing = false;
				status = '';
				message = `Imported ${data.info.name} (${data.info.termCount.toLocaleString()} terms). Open Study to use it as a fallback for missing definitions.`;
			} else {
				worker = undefined;
				current.terminate();
				importing = false;
				status = '';
				error = data.message;
			}
		};
		current.postMessage({ type: 'import', file } satisfies DictionaryWorkerRequest);
	}

	function cancelImport() {
		if (!worker) return;
		worker.terminate();
		worker = undefined;
		importing = false;
		status = '';
		message = 'Dictionary import cancelled.';
		void readDictionaryInfo().then((saved) => { info = saved; }).catch(() => {});
	}

	function requestClear() {
		if (importing || !info) return;
		pendingAction = 'clear';
		confirmDialog.showModal();
	}

	async function confirmAction() {
		const action = pendingAction;
		const file = pendingFile;
		pendingAction = undefined;
		pendingFile = undefined;
		if (confirmDialog.open) confirmDialog.close();
		if (action === 'replace' && file) {
			startImport(file);
		} else if (action === 'clear') {
			loading = true;
			error = message = '';
			testResult = undefined;
			try {
				await clearDictionary();
				info = undefined;
				message = 'Dictionary removed.';
			} catch {
				error = 'Could not remove the dictionary. Try again.';
			} finally {
				loading = false;
			}
		}
	}

	async function runLookup(event: SubmitEvent) {
		event.preventDefault();
		const word = testQuery.trim();
		if (!word || !info) return;
		error = '';
		try {
			const results = await lookupDictionary([{ key: word, word }]);
			testResult = { word, match: results.get(word) ?? null };
		} catch {
			error = 'Could not query the local dictionary.';
		}
	}
</script>

<div class="dictionary">
	{#if loading}
		<p class="muted" role="status">Checking installed dictionary…</p>
	{:else if info}
		<div class="status-card">
			<strong>{info.name}</strong>
			<p class="muted">{formatLabel(info.format)} · {info.termCount.toLocaleString()} {info.termCount === 1 ? 'term' : 'terms'}</p>
		</div>
	{:else}
		<strong>No dictionary imported</strong>
	{/if}

	<p class="muted">
		Import a local JMdict dictionary to use as a fallback in Study whenever an entry has no definition (such as word-list TXT imports or CSVs without a meaning column). Supports Yomitan/Yomichan <code>.zip</code> archives (for example <code>JMdict_english.zip</code>), JMdict Simplified <code>.json</code>, or simple word-to-definition <code>.json</code> files.
	</p>

	<div class="actions">
		<label class="picker control" class:disabled={loading || importing}>
			Dictionary file
			<input
				class="visually-hidden"
				type="file"
				accept=".zip,.json,application/zip,application/json"
				bind:this={picker}
				onchange={selectFile}
				disabled={loading || importing}
			/>
		</label>
		{#if importing}
			<button type="button" onclick={cancelImport}>Cancel import</button>
		{:else if info}
			<button type="button" class="quiet danger" disabled={loading} onclick={requestClear}>Remove dictionary</button>
		{/if}
	</div>

	{#if status}<p role="status">{status}</p>{/if}
	{#if error}<p role="alert">{error}</p>{/if}
	{#if message}<p role="status">{message}</p>{/if}

	{#if info && !importing}
		<form class="lookup" onsubmit={runLookup}>
			<label for="dict-test-query">Test lookup</label>
			<div class="lookup-row">
				<input id="dict-test-query" type="search" bind:value={testQuery} placeholder="Enter a Japanese word…" />
				<button type="submit" disabled={!testQuery.trim()}>Look up</button>
			</div>
			{#if testResult}
				{#if testResult.match}
					<div class="lookup-result">
						{#if testResult.match.reading && testResult.match.reading !== testResult.word}
							<small class="muted" lang="ja">{testResult.match.reading}</small>
						{/if}
						<p>{testResult.match.definition}</p>
					</div>
				{:else}
					<p class="muted" role="status">No entry found for “{testResult.word}”.</p>
				{/if}
			{/if}
		</form>
	{/if}

	<p class="muted note">Your dictionary stays in this browser profile and is kept separate from collection backups and sync.</p>

	<dialog
		bind:this={confirmDialog}
		aria-labelledby="dict-confirm-title"
		onclose={() => { pendingAction = undefined; pendingFile = undefined; }}
	>
		<h3 class="section-heading" id="dict-confirm-title">
			{pendingAction === 'clear' ? 'Remove local dictionary?' : 'Replace local dictionary?'}
		</h3>
		<p>
			{pendingAction === 'clear'
				? 'The saved dictionary will be removed from this browser. Your collections and reading progress are kept.'
				: 'Your existing local dictionary will be replaced with the selected file.'}
		</p>
		<form method="dialog" class="dialog-actions">
			<!-- svelte-ignore a11y_autofocus (Safe default action in a confirmation dialog.) -->
			<button type="submit" autofocus>Cancel</button>
			<button type="button" class={pendingAction === 'clear' ? 'danger' : 'primary'} onclick={confirmAction}>
				{pendingAction === 'clear' ? 'Remove dictionary' : 'Replace dictionary'}
			</button>
		</form>
	</dialog>
</div>

<style>
	.dictionary, .lookup { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); }
	.dictionary { max-width: 38rem; font-size: 14px; line-height: 1.55; overflow-wrap: anywhere; }
	p { margin: 0; }
	code { font-size: 0.9em; }
	.status-card { display: grid; gap: 2px; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--notice-radius); background: var(--surface); }
	.picker { position: relative; min-height: var(--touch-target); font-size: 14px; }
	.picker:focus-within { outline: var(--focus-ring); outline-offset: var(--focus-offset); }
	.picker.disabled { opacity: 0.58; cursor: default; pointer-events: none; }
	button { min-height: var(--touch-target); }
	.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
	.lookup { padding-top: 12px; border-top: 1px solid var(--border); }
	.lookup label { font-size: 13px; font-weight: 500; }
	.lookup-row { display: flex; flex-wrap: wrap; gap: 8px; }
	.lookup-row input { flex: 1 1 12rem; min-width: 0; min-height: var(--touch-target); }
	.lookup-result { display: grid; gap: 4px; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--notice-radius); background: var(--surface); }
	.lookup-result p { white-space: pre-wrap; }
	.note { font-size: 12px; }
	dialog h3 { margin: 0 0 10px; }
	dialog p { margin: 0 0 18px; line-height: 1.5; }
	.dialog-actions { display: flex; flex-wrap: wrap; justify-content: end; gap: 8px; }
</style>

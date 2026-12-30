<script lang="ts">
	import { onMount } from 'svelte';
	import { extractWords, parseKnownFile, readKnownWords, updateKnownWords } from './known-words';

	let count = $state(0);
	let rows = $state.raw<string[][]>([]);
	let column = $state(0);
	let columns = $derived(rows.reduce((max, row) => Math.max(max, row.length), 0));
	let words = $derived(extractWords(rows, column));
	let busy = $state(true);
	let message = $state('');
	let error = $state('');
	let picker: HTMLInputElement;
	let confirmDialog: HTMLDialogElement;
	let pendingAction = $state<'replace' | 'clear'>();

	onMount(() => {
		readKnownWords().then(list => { count = list.size; })
			.catch(() => { error = 'Could not read the local word list.'; })
			.finally(() => { busy = false; });
	});

	async function selectFile() {
		const file = picker.files?.[0];
		if (!file) return;
		busy = true;
		error = message = '';
		rows = [];
		column = 0;
		try { rows = await parseKnownFile(file); }
		catch (cause) {
			error = cause instanceof TypeError ? 'Choose a UTF-8 text file.' : cause instanceof Error ? cause.message : 'Could not read the file.';
			picker.value = '';
		} finally { busy = false; }
	}

	function requestSave(action: 'add' | 'replace' | 'clear') {
		if (busy || (action !== 'clear' && !words.size)) return;
		if (count && action !== 'add') {
			pendingAction = action;
			confirmDialog.showModal();
			return;
		}
		void save(action);
	}

	async function save(action: 'add' | 'replace' | 'clear') {
		if (busy || (action !== 'clear' && !words.size)) return;
		if (confirmDialog.open) confirmDialog.close();
		pendingAction = undefined;
		busy = true;
		error = message = '';
		try {
			count = await updateKnownWords(action === 'clear' ? new Set() : words, action !== 'add');
			message = action === 'clear' ? 'Known words cleared.' : 'Word list saved. Refresh open readers to apply changes.';
			rows = [];
			picker.value = '';
		} catch { error = 'Could not save the word list. Try again.'; }
		finally { busy = false; }
	}
</script>

<div class="known">
	<strong>{count.toLocaleString()} known {count === 1 ? 'word' : 'words'}</strong>
	<p class="muted">Import a UTF-8 TXT file from Migaku or Anki with one word per line or tab-separated fields. Lines starting with # are skipped.</p>
	<label class="picker control" class:disabled={busy}>
		Known words TXT file
		<input class="visually-hidden" type="file" accept=".txt,text/plain" bind:this={picker} onchange={selectFile} disabled={busy}/>
	</label>
	{#if rows.length}
		{#if columns > 1}
			<label class="field">Word column
				<select bind:value={column} disabled={busy}>
					{#each Array(columns) as _, i}<option value={i}>Column {i + 1} — {rows[0][i]?.slice(0, 36) ?? ''}</option>{/each}
				</select>
			</label>
		{/if}
		<p>{words.size.toLocaleString()} unique words · {Array.from(words).slice(0, 6).join('、')}</p>
		<div class="actions">
			<button type="button" class="primary" disabled={busy || !words.size} onclick={() => requestSave('add')}>Add words</button>
			{#if count}<button type="button" disabled={busy || !words.size} onclick={() => requestSave('replace')}>Replace list</button>{/if}
		</div>
	{:else if count}
		<button type="button" class="quiet danger" disabled={busy} onclick={() => requestSave('clear')}>Clear known words</button>
	{/if}
	{#if error}<p role="alert">{error}</p>{/if}
	{#if message}<p role="status">{message}</p>{/if}
	<p class="muted">This list stays in this browser and applies across collections. Turn on Hide known words in Sentences or Vocabulary → Quick settings → Mining or Study → Quick settings. Matching uses the written word, including its kana.</p>
	<dialog bind:this={confirmDialog} aria-labelledby="known-confirm-title" onclose={() => { pendingAction = undefined; }}>
		<h3 class="section-heading" id="known-confirm-title">{pendingAction === 'clear' ? 'Clear all known words?' : 'Replace known word list?'}</h3>
		<p>{pendingAction === 'clear' ? 'All saved known words will be removed from this browser.' : 'Your existing known word list will be replaced with the selected file.'}</p>
		<form method="dialog" class="dialog-actions">
			<!-- svelte-ignore a11y_autofocus (Safe default action in a confirmation dialog.) -->
			<button type="submit" autofocus>Cancel</button>
			<button type="button" class="danger" onclick={() => pendingAction && save(pendingAction)}>
				{pendingAction === 'clear' ? 'Clear known words' : 'Replace list'}
			</button>
		</form>
	</dialog>
</div>

<style>
	.known, label.field { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); }
	.known { max-width: 36rem; font-size: 14px; line-height: 1.55; overflow-wrap: anywhere; }
	p { margin: 0; }
	select { max-width: 100%; min-width: 0; min-height: var(--touch-target); }
	.picker { position: relative; justify-self: start; min-height: var(--touch-target); font-size: 14px; }
	.picker:focus-within { outline: var(--focus-ring); outline-offset: var(--focus-offset); }
	.picker.disabled { opacity: 0.58; cursor: default; pointer-events: none; }
	button { justify-self: start; min-height: var(--touch-target); }
	.actions { display: flex; flex-wrap: wrap; gap: 8px; }
	dialog h3 { margin: 0 0 10px; }
	dialog p { margin: 0 0 18px; line-height: 1.5; }
	.dialog-actions { display: flex; flex-wrap: wrap; justify-content: end; gap: 8px; }
</style>


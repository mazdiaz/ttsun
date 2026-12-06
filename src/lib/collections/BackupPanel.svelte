<script lang="ts">
	import { tick } from 'svelte';
	import { exportBackup, readBackup, restoreBackup, type Backup } from './backup';
	import { storageError } from './database';
	let { onRestored }: { onRestored: () => void } = $props();
	// Validated backup records must remain plain objects for IndexedDB structured cloning.
	let pending = $state.raw<Backup | undefined>(undefined);
	let busy = $state(false);
	let restorePreferences = $state(false);
	let message = $state('');
	let error = $state(false);
	let filename = $state('');
	let confirmation: HTMLDialogElement;
	let fileInput: HTMLInputElement;
	function cancelRestore() { if (busy) return; pending = undefined; confirmation.close(); }
	function onConfirmationClose() { if (!busy) { pending = undefined; fileInput?.focus({preventScroll:true}); } }
	async function download() {
		if (busy) return;
		busy = true; message = ''; error = false;
		try {
			const blob = await exportBackup();
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url; a.download = 'ttsun-backup-' + new Date().toISOString().slice(0,10) + '.json';
			a.click();
			window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
			message = 'Backup file created. Keep it somewhere safe.';
		} catch (cause) {
			error = true; message = cause instanceof Error ? cause.message : 'Could not create backup.';
		} finally { busy = false; }
	}
	async function choose(file?: File) {
		if (!file || busy) return;
		busy = true; pending = undefined; message = ''; error = false; restorePreferences = false;
		try { pending = await readBackup(file); filename = file.name; }
		catch (cause) { error = true; message = cause instanceof Error ? cause.message : 'Could not read backup.'; }
		finally { busy = false; }
		if (pending) { await tick(); if (confirmation?.isConnected) confirmation.showModal(); }
	}
	async function restore() {
		if (busy || !pending) return;
		busy = true; error = false; message = '';
		try {
			const result = await restoreBackup(pending, restorePreferences);
			pending = undefined;
			confirmation.close();
			onRestored();
			message = `Restored ${result.restored} collection(s). Skipped ${result.skipped} existing collection(s).`;
			if (!result.preferencesSaved) { error = true; message += ' Some preferences could not be saved.'; }
		} catch (cause) {
			error = true;
			console.warn('Ttsun backup restore failed:', cause instanceof Error ? cause.name : 'UnknownError');
			message = storageError(cause, 'Could not restore backup. No collections were changed.');
		}
		finally { busy = false; if (!pending) { await tick(); fileInput?.focus({preventScroll:true}); } }
	}
</script>

<div class="backup">
	<h3>Backup &amp; restore</h3>
	<p class="muted">Save your collections, original CSV data, covers, bookmarks, reading and study progress, and preferences to a local file.</p>
	<p class="privacy-note">Backups may contain your imported reading material. Keep them private.</p>
	<div class="backup-actions">
		<button class="primary" type="button" disabled={busy || !!pending} onclick={download}>Export backup</button>
		<label class="picker control" class:disabled={busy || !!pending}>Restore backup file
			<input class="visually-hidden" bind:this={fileInput} type="file" accept=".json,application/json" disabled={busy || !!pending} onchange={event => {
				const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; void choose(file);
			}} />
		</label>
	</div>
	<small>Version 1 JSON backup · maximum 128 MiB · no uploads or accounts.</small>
	{#if busy && !pending}<p role="status" class="notice">Working with your local backup…</p>{/if}
	{#if message && !pending}<p role={error ? 'alert' : 'status'} class="notice">{message}</p>{/if}
	<dialog bind:this={confirmation} aria-labelledby="restore-title" oncancel={event=>{event.preventDefault();cancelRestore();}} onclose={onConfirmationClose}>
		{#if pending}
			<div class="confirm">
				<h3 id="restore-title">Restore backup?</h3>
				<p>{filename} · {pending.collections.length} collection(s)</p>
				<p class="muted">Existing collection IDs will be skipped; nothing will be deleted or overwritten.</p>
				<label class="restore-preferences"><input type="checkbox" bind:checked={restorePreferences} disabled={busy} /> Restore appearance, mining and library preferences too</label>
				{#if busy}<p role="status">Working with your local backup…</p>{/if}
				{#if message}<p role={error ? 'alert' : 'status'}>{message}</p>{/if}
				<div class="actions">
					<!-- svelte-ignore a11y_autofocus (Safe default in the confirmation dialog.) -->
					<button type="button" autofocus disabled={busy} onclick={cancelRestore}>Cancel</button>
					<button type="button" class="primary" disabled={busy} onclick={restore}>Restore collections</button>
				</div>
			</div>
		{/if}
	</dialog>
</div>
<style>
	.backup { display:grid; gap:16px; max-width:820px; box-sizing:border-box; padding:16px; margin-top:24px; border:1px solid var(--border); border-radius:var(--panel-radius); background:var(--surface); }
	h3,p { margin:0; }
	h3 { font:500 1.4rem/1.25 var(--serif); }
	p { line-height:1.5; overflow-wrap:anywhere; font-size:14px; }
	.privacy-note { font-weight:500; }
	.backup-actions { display:flex; flex-wrap:wrap; gap:12px; }
	.backup-actions :is(button,.picker), .actions button { min-height:var(--touch-target); }
	.picker { position:relative; font-size:14px; }
	.picker:focus-within { outline:var(--focus-ring); outline-offset:var(--focus-offset); }
	.picker.disabled { opacity:.58; cursor:default; pointer-events:none; }
	dialog { width:min(calc(100% - 24px),540px); }
	.confirm { display:grid; gap:20px; }
	.restore-preferences { display:flex; align-items:flex-start; gap:10px; font-size:14px; }
	.restore-preferences input { flex:none; width:18px; height:18px; }
	.actions { display:flex; flex-wrap:wrap; gap:8px; justify-content:end; }
	@media (max-width:42rem) { .backup-actions { display:grid; } .backup-actions :is(button,.picker) { width:100%; } }
</style>

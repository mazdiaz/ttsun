<script lang="ts">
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
	}
	async function restore() {
		if (busy || !pending) return;
		busy = true; error = false; message = '';
		try {
			const result = await restoreBackup(pending, restorePreferences);
			pending = undefined;
			onRestored();
			message = `Restored ${result.restored} collection(s). Skipped ${result.skipped} existing collection(s).`;
			if (!result.preferencesSaved) { error = true; message += ' Some preferences could not be saved.'; }
		} catch (cause) {
			error = true;
			console.warn('Ttsun backup restore failed:', cause instanceof Error ? cause.name : 'UnknownError');
			message = storageError(cause, 'Could not restore backup. No collections were changed.');
		}
		finally { busy = false; }
	}
</script>

<div class="backup">
	<h3>Backup &amp; restore</h3>
	<p class="muted">Save your collections, original CSV data, covers, bookmarks, reading and study progress, and preferences to a local file. Backups may contain your imported reading material. Keep them private.</p>
	<button class="primary" type="button" disabled={busy} onclick={download}>Export backup</button>
	<label class="picker">Restore backup file
		<input type="file" accept=".json,application/json" disabled={busy} onchange={event => {
			const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; void choose(file);
		}} />
	</label>
	{#if pending}
		<div class="notice confirm">
			<strong>Restore {filename}?</strong>
			<p>{pending.collections.length} collection(s) in this backup. Existing collection IDs will be skipped; nothing will be deleted or overwritten.</p>
			<label><input type="checkbox" bind:checked={restorePreferences} disabled={busy} /> Restore appearance, mining and library preferences too</label>
			<div class="actions">
				<button type="button" disabled={busy} onclick={() => { pending = undefined; }}>Cancel</button>
				<button type="button" class="primary" disabled={busy} onclick={restore}>Restore collections</button>
			</div>
		</div>
	{/if}
	{#if busy}<p role="status">Working with your local backup…</p>{/if}
	{#if message}<p role={error ? 'alert' : 'status'}>{message}</p>{/if}
	<small>Version 1 JSON backup · maximum 128 MiB · no uploads or accounts.</small>
</div>
<style>
	.backup { display: grid; gap: 12px; padding-top: 24px; margin-top: 24px; border-top: 1px solid var(--border); }
	h3, p { margin: 0; }
	p { line-height: 1.5; overflow-wrap: anywhere; }
	.backup > button { justify-self: start; }
	.picker { display: grid; gap: 8px; font-size: 14px; min-width: 0; }
	input[type=file] { max-width: 100%; }
	.confirm { display: grid; gap: 12px; }
	.actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: end; }
</style>

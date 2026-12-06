<script lang="ts">
	import { onMount } from 'svelte';
	let { expanded = false }: { expanded?: boolean } = $props();
	onMount(() => { if (expanded) void refresh(); });
	let persistent = $state<boolean>();
	let estimate = $state<StorageEstimate>();
	let notice = $state('');
	let requesting = $state(false);
	let loading = $state(true);
	let supported = $state(false);
	let validEstimate = $derived(estimate?.usage !== undefined && estimate.quota !== undefined && Number.isFinite(estimate.usage) && Number.isFinite(estimate.quota) && estimate.usage >= 0 && estimate.quota > 0);
	async function refresh() {
		loading = true;
		supported = typeof navigator.storage?.persist === 'function';
		try { persistent = await navigator.storage?.persisted?.(); } catch { persistent = undefined; }
		try { estimate = await navigator.storage?.estimate?.(); } catch { estimate = undefined; }
		loading = false;
	}
	async function requestPersistence() {
		requesting = true;
		try {
			if (!supported) throw new Error('Unavailable');
			persistent = await navigator.storage.persist();
			notice = persistent ? 'Persistent storage is enabled.' : 'The browser did not grant persistent storage.';
		} catch { notice = 'Persistent storage is unavailable in this browser.'; }
		finally { requesting = false; }
	}
	function mebibytes(bytes: number) {
		return `${(bytes / (1024 * 1024)).toLocaleString(undefined, { maximumFractionDigits: 1 })} MiB`;
	}
</script>

{#snippet storageInformation()}
	{#if !expanded}<p>Collections are stored in this browser profile and on this site only. Keep the original CSV files if you need to reimport them.</p>{/if}
	{#if loading}<p class="muted">Checking browser storage…</p>
	{:else if validEstimate && estimate?.usage !== undefined && estimate.quota !== undefined}
		<div class="estimate"><strong>{mebibytes(estimate.usage)} used</strong><small>of an estimated {mebibytes(estimate.quota)} browser allowance</small>
			<progress aria-label="Estimated browser storage usage" value={Math.min(estimate.usage,estimate.quota)} max={estimate.quota}></progress>
		</div>
	{:else}<p class="muted">Storage estimate unavailable. Your browser did not provide a usage or quota estimate.</p>{/if}
	{#if persistent}
		<p>Persistent storage is enabled.</p>
	{:else if !loading}
		{#if !notice}<p class="muted">{supported ? 'Persistent storage is not enabled.' : 'Persistent storage is unavailable in this browser.'}</p>{/if}
		{#if supported}<button type="button" disabled={requesting} onclick={requestPersistence}>{requesting ? 'Requesting…' : 'Request persistent storage'}</button>{/if}
	{/if}
	{#if notice && !persistent}<p role="status">{notice}</p>{/if}
{/snippet}

{#if expanded}
	<section class="storage-card" aria-label="Browser storage">
		<h3>Browser storage</h3>
		{@render storageInformation()}
	</section>
{:else}
	<details ontoggle={(event) => { if (event.currentTarget.open) void refresh(); }}>
		<summary>Browser storage</summary>
		{@render storageInformation()}
	</details>
{/if}
<style>
	summary { width: fit-content; cursor: pointer; }
	p { line-height: 1.5; }
	.storage-card { display:grid; gap:12px; max-width:820px; box-sizing:border-box; padding:16px; border:1px solid var(--border); border-radius:var(--panel-radius); background:var(--surface); }
	.storage-card h3, .storage-card p { margin:0; }
	.storage-card h3 { font-size:16px; }
	.storage-card button { justify-self:start; min-height:var(--touch-target); }
	.estimate { display:grid; gap:6px; min-width:0; }
	.estimate strong { font-size:22px; font-variant-numeric:tabular-nums; }
	.estimate progress { width:100%; height:6px; }
</style>

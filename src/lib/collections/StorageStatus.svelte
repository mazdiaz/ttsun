<script lang="ts">
	let persistent = $state<boolean>();
	let estimate = $state<StorageEstimate>();
	let notice = $state('');
	let requesting = $state(false);

	async function refresh() {
		try {
			[persistent, estimate] = await Promise.all([navigator.storage?.persisted(), navigator.storage?.estimate()]);
		} catch {
			persistent = undefined;
			estimate = undefined;
		}
	}

	async function requestPersistence() {
		requesting = true;
		try {
			persistent = await navigator.storage?.persist();
			notice = persistent ? 'Persistent storage is enabled.' : 'The browser did not grant persistent storage.';
		} catch {
			notice = 'Persistent storage is unavailable in this browser.';
		} finally { requesting = false; }
	}

	function mebibytes(bytes: number) {
		return `${(bytes / (1024 * 1024)).toLocaleString(undefined, { maximumFractionDigits: 1 })} MiB`;
	}
</script>

<details ontoggle={(event) => { if (event.currentTarget.open) void refresh(); }}>
	<summary>Browser storage</summary>
	<p>Collections are stored in this browser profile. Keep the original CSV files if you need to reimport them.</p>
	{#if estimate?.usage !== undefined && estimate.quota !== undefined}
		<p>This site uses about {mebibytes(estimate.usage)} of an estimated {mebibytes(estimate.quota)} browser allowance.</p>
	{/if}
	{#if persistent}
		<p>Persistent storage is enabled.</p>
	{:else}
		<button type="button" disabled={requesting} onclick={requestPersistence}>Request persistent storage</button>
	{/if}
	{#if notice && !persistent}<p role="status">{notice}</p>{/if}
</details>

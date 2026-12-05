<script lang="ts">
	import { base } from '$app/paths';

	let { markOnly = false, size = 32 }: { markOnly?: boolean; size?: number } = $props();
</script>

<span class="brand">
	<img src="{base}/favicon.svg" alt="" width={size} height={size} />
	{#if !markOnly}<span>Ttsun</span>{/if}
</span>

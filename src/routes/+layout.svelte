<script lang="ts">
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { paintReaderAppearance, readReaderPreferences } from '$lib/reader/preferences';
	import './app.css';

	let { children } = $props();
	onMount(() => paintReaderAppearance(readReaderPreferences().appearance));
</script>

<svelte:head><link rel="icon" href="{base}/favicon.svg" type="image/svg+xml" /></svelte:head>

{@render children()}

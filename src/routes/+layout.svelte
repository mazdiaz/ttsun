<script lang="ts">
	import { onMount } from 'svelte';
	import { paintReaderAppearance, readReaderPreferences } from '$lib/reader/preferences';
	import './app.css';

	let { children } = $props();
	onMount(() => paintReaderAppearance(readReaderPreferences().appearance));
</script>

{@render children()}

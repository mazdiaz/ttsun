<script lang="ts">
	import { base } from '$app/paths';
	import ImportLibrary from '$lib/importing/ImportLibrary.svelte';
</script>

<svelte:head>
	<title>Ttsun</title>
</svelte:head>

<main class="library-page">
	<ImportLibrary />
	<details class="fixtures">
		<summary>Compatibility fixtures</summary>
		<p><a href="{base}/reader/" data-sveltekit-reload>Open the IndexedDB reader</a></p>
		<ul data-sveltekit-reload>
			<li>Sentences · <a href="{base}/control/sentence/1/">Page 1</a> · <a href="{base}/control/sentence/2/">Page 2</a></li>
			<li>Vocabulary · <a href="{base}/control/vocabulary/1/">Page 1</a> · <a href="{base}/control/vocabulary/2/">Page 2</a></li>
		</ul>
	</details>
</main>

<style>
	.library-page { min-height: 100dvh; }
	.fixtures {
		box-sizing: border-box;
		max-width: calc(var(--content-width) + var(--gutter) * 2);
		margin: 1rem auto 0;
		padding: 0 var(--gutter) 2rem;
		font-size: 0.82rem;
		color: var(--muted);
	}
	.fixtures summary { width: fit-content; cursor: pointer; }
	.fixtures ul { padding-inline-start: 1.1rem; }
</style>

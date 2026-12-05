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
	.library-page {
		--library-surface: light-dark(#fffdfa, #242629);
		--library-line: light-dark(#d7d0c3, #4b4e52);
		--library-muted: light-dark(#655f55, #bfc1c4);
		--library-selected: light-dark(#dce7e8, #30454c);
		--library-selected-text: light-dark(#223e46, #ecf7f8);
		--library-accent: light-dark(#2e4f59, #c2d7db);
		--library-accent-text: light-dark(#fff, #172b31);
		box-sizing: border-box;
		min-height: 100vh;
		padding-bottom: 2rem;
		background: light-dark(#f8f6f0, #1b1d1f);
	}
	.fixtures {
		max-width: 72rem;
		margin: 0.7rem auto 0;
		padding-inline: clamp(1rem, 5vw, 3.1rem);
		font-size: 0.82rem;
		color: var(--library-muted);
	}
	.fixtures summary { cursor: pointer; }
	.fixtures ul { padding-left: 1.1rem; }
</style>

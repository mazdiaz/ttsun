<script lang="ts">
	import { base } from '$app/paths';
</script>

<svelte:head>
	<title>Ttsun</title>
</svelte:head>

<main class="home">
	<h1>Ttsun</h1>
	<p><a href="{base}/reader/" data-sveltekit-reload>Open the IndexedDB reader</a></p>
	<h2>Static controls</h2>
	<ul data-sveltekit-reload>
		<li>Sentences · <a href="{base}/control/sentence/1/">Page 1</a> · <a href="{base}/control/sentence/2/">Page 2</a></li>
		<li>Vocabulary · <a href="{base}/control/vocabulary/1/">Page 1</a> · <a href="{base}/control/vocabulary/2/">Page 2</a></li>
	</ul>
</main>

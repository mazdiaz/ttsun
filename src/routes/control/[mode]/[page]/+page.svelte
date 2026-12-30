<script lang="ts">
	import { base } from '$app/paths';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Static control · Ttsun</title>
</svelte:head>

<header class="reader-bar">
	<a href="{base}/">Ttsun</a>
	<span>Static control · {data.mode} · page {data.page}</span>
</header>

<main class="reader-text" data-reader-text data-reader-mode={data.mode} lang="ja">
	{#each data.texts as text, offset}
		<p id="{data.mode}-{data.start + offset}" data-entry-index={data.start + offset}>{text}</p>
	{/each}
</main>

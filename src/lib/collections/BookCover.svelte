<script lang="ts">
	import { onMount } from 'svelte';
	import type { Collection, CollectionsDatabase } from './database';

	let { database, collection, localCover, generatedTitle }: {
		database: CollectionsDatabase;
		collection: Collection;
		// Display-only override for parts within a series. Never changes saved art.
		generatedTitle?: string;
		localCover?: { id: string; revision: number | undefined; blob: Blob };
	} = $props();

	const palettes = [
		['#52695e', '#f5f3ee'], ['#b7a48b', '#38352d'], ['#65758a', '#f4f0e4'], ['#8a6261', '#f6e9dc']
	];
	let frame: HTMLElement;
	let visible = $state(false);
	let url = $state('');
	let coverId = $derived(generatedTitle === undefined && collection.hasCover ? collection.id : undefined);
	let revision = $derived(collection.coverRevision);
	let palette = $derived(palettes[paletteIndex(collection.id)]);

	function paletteIndex(key: string) {
		let hash = 0;
		for (const character of key) hash = (Math.imul(31, hash) + character.charCodeAt(0)) >>> 0;
		return hash % palettes.length;
	}

	onMount(() => {
		if (!('IntersectionObserver' in window)) {
			visible = true;
			return;
		}
		const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
		observer.observe(frame);
		return () => observer.disconnect();
	});

	$effect(() => {
		const id = coverId;
		const version = revision;
		const cached = localCover;
		const connection = database;
		url = '';
		if (!visible || !id) return;
		let active = true;
		let objectUrl: string | undefined;
		function show(blob: Blob) {
			if (!active) return;
			objectUrl = URL.createObjectURL(blob);
			url = objectUrl;
		}
		if (cached?.id === id && cached.revision === version) show(cached.blob);
		else void connection.get('covers', id).then((record) => {
			if (record) show(record.blob);
		}).catch(() => { /* The generated cover remains available. */ });
		return () => {
			active = false;
			if (objectUrl) URL.revokeObjectURL(objectUrl);
		};
	});
</script>

<div
	class="book-cover"
	aria-hidden="true"
	data-cover={url && generatedTitle === undefined ? 'custom' : 'generated'}
	style:--book-color={palette[0]}
	style:--book-trim={palette[1]}
	bind:this={frame}
>
	{#if url && generatedTitle === undefined}
		<img src={url} alt="" decoding="async" />
	{:else}
		<div class="binding"><span class="cover-label">COLLECTION</span><span class="cover-rule"></span><span class="cover-title" dir="auto">{generatedTitle ?? collection.title}</span><span class="cover-rule"></span><span class="cover-brand">Ttsun</span></div>
	{/if}
</div>

<style>
	.book-cover { position: relative; aspect-ratio: 2 / 3; overflow: hidden; border-radius: 3px 5px 5px 3px; background: var(--book-color); box-shadow: 0 2px 4px #17100d1a; color: var(--book-trim); container-type: inline-size; }
	.book-cover[data-cover='generated']::after { position: absolute; inset: 0 auto 0 0; width: 4.5%; background: #0002; pointer-events: none; content: ''; }
	.book-cover > img { display: block; width: 100%; height: 100%; object-fit: cover; }
	.binding { position: absolute; inset: 7.5% 9% 7.5% 11%; display: grid; grid-template-rows: auto auto minmax(0,1fr) auto auto; justify-items: center; align-items: center; gap: 5cqw; padding: 11cqw 5cqw 6cqw; border: 1px solid color-mix(in srgb, var(--book-trim) 62%, transparent); text-align: center; }
	.cover-label { font: 500 5.1cqw / 1.2 system-ui, sans-serif; letter-spacing: .07em; }
	.cover-rule { display: block; width: 35%; height: 1px; background: currentColor; opacity: .65; }
	.cover-title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 5; line-clamp: 5; overflow: hidden; overflow-wrap: anywhere; font: 500 clamp(5px, 11.3cqw, 22px) / 1.25 Georgia, 'Yu Mincho', 'Hiragino Mincho ProN', serif; text-wrap: balance; }
	.cover-brand { font: 500 7cqw / 1.2 var(--serif); }
</style>

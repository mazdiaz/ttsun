<script lang="ts">
	import { onMount } from 'svelte';
	import type { Collection, CollectionsDatabase } from './database';

	let { database, collection, localCover }: {
		database: CollectionsDatabase;
		collection: Collection;
		localCover?: { id: string; revision: number | undefined; blob: Blob };
	} = $props();

	const palettes = [
		['#3e5268', '#d6b782'], ['#655263', '#eac0a7'], ['#385c51', '#dac59a'],
		['#73513e', '#dec08d'], ['#575f42', '#dbcb92'], ['#703f45', '#e5b7a1'],
		['#3e5765', '#bed1c8'], ['#655739', '#e3c595']
	];
	let frame: HTMLElement;
	let visible = $state(false);
	let url = $state('');
	let coverId = $derived(collection.hasCover ? collection.id : undefined);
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
	data-cover={url ? 'custom' : 'generated'}
	style:--book-color={palette[0]}
	style:--book-trim={palette[1]}
	bind:this={frame}
>
	{#if url}
		<img src={url} alt="" decoding="async" />
	{:else}
		<div class="binding"><span dir="auto">{collection.title}</span></div>
	{/if}
</div>

<style>
	.book-cover {
		position: relative;
		aspect-ratio: 2 / 3;
		overflow: hidden;
		border-radius: 2px 5px 5px 2px;
		background: var(--book-color);
		box-shadow: 0 2px 6px #17100d26;
		color: #fff9e9;
	}
	.book-cover::after {
		position: absolute;
		inset: 0 auto 0 0;
		width: 6%;
		background: linear-gradient(90deg, #150c144f, #ffffff1b 65%, #10060840);
		pointer-events: none;
		content: '';
	}
	.book-cover > img { display: block; width: 100%; height: 100%; object-fit: cover; }
	.binding {
		position: absolute;
		inset: 7% 8% 7% 12%;
		display: grid;
		align-items: center;
		padding: 11% 8%;
		border: 1px solid color-mix(in srgb, var(--book-trim) 68%, transparent);
		text-align: center;
		background: repeating-linear-gradient(145deg, #ffffff08 0 1px, transparent 1px 5px);
	}
	.binding span {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 5;
		line-clamp: 5;
		overflow: hidden;
		overflow-wrap: anywhere;
		font: 600 var(--cover-title-size, 1.03rem) / 1.32 Georgia, 'Yu Mincho', 'Hiragino Mincho ProN', serif;
		text-wrap: balance;
	}
</style>

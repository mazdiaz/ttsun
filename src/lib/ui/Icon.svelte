<script lang="ts">
	let { name, size = 20 }: {
		name: 'filter' | 'plus' | 'settings' | 'grid' | 'list' | 'more' | 'back' | 'controls' | 'focus' | 'close' | 'previous' | 'next' | 'check' | 'chevron' | 'refresh' | 'search' | 'bookmark';
		size?: number;
	} = $props();

	const paths = {
		filter: 'M3 5h18l-7 8v5l-4 2v-7z',
		plus: 'M12 5v14M5 12h14',
		settings: 'M4 7h6m4 0h6M4 17h10m4 0h2M10 4v6m8 4v6',
		grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
		list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
		more: 'M5 12h.01M12 12h.01M19 12h.01',
		back: 'm11 5-7 7 7 7m-7-7h16',
		controls: 'M4 6h16M4 12h16M4 18h16',
		focus: 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',
		close: 'm6 6 12 12M18 6 6 18',
		previous: 'm15 5-7 7 7 7',
		next: 'm9 5 7 7-7 7',
		check: 'm5 12 4 4L19 6',
		chevron: 'm6 9 6 6 6-6',
		refresh: 'M20 7v5h-5M4 17v-5h5M5.6 8a7 7 0 0 1 11.6-2.4L20 9M4 15l2.8 3.4A7 7 0 0 0 18.4 16',
		search: 'M16 16l4 4M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0z',
		bookmark: 'M6 4h12v16l-6-4-6 4z'
	};
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
	<path d={paths[name]} />
</svg>

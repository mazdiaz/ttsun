<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import AppearanceFields from './AppearanceFields.svelte';
	import BatchSizeFields from './BatchSizeFields.svelte';
	import type { Appearance, BatchSizes, BatchSize } from './preferences';
	import type { Mode } from '$lib/prototype/fixtures';

	let { appearance, appearanceError, draft, committed, activeMode, disabled, batchNotice, onAppearance, onCommit,
		onBatchChange, onApply, onClose }: {
		appearance: Appearance;
		appearanceError: boolean;
		draft: BatchSizes;
		committed: BatchSizes;
		activeMode: Mode | undefined;
		disabled: boolean;
		batchNotice: string;
		onAppearance: (patch: Partial<Appearance>) => void;
		onCommit: () => void;
		onBatchChange: (mode: Mode, size: BatchSize) => void;
		onApply: () => void;
		onClose: () => void;
	} = $props();

	const tabs = ['Appearance', 'Mining'] as const;
	let selected = $state<(typeof tabs)[number]>('Appearance');
	const buttons: HTMLButtonElement[] = [];
	const id = $props.id();

	onMount(() => buttons[0].focus({ preventScroll: true }));

	function navigateTabs(event: KeyboardEvent, index: number) {
		const next = { ArrowLeft: 1 - index, ArrowRight: 1 - index, Home: 0, End: 1 }[event.key];
		if (next === undefined) return;
		event.preventDefault();
		selected = tabs[next];
		buttons[next].focus();
	}
</script>

<aside id="quick-settings" aria-label="Quick settings">
	<div class="panel-heading">
		<h2 class="section-heading">Quick settings</h2>
		<button class="quiet icon-button" type="button" aria-label="Close quick settings" title="Close quick settings" onclick={onClose}>
			<Icon name="close" />
		</button>
	</div>
	<div class="tabs" role="tablist" aria-label="Quick settings sections">
		{#each tabs as tab, index (tab)}
			<button bind:this={buttons[index]} id={id + '-tab-' + tab} role="tab" type="button" aria-selected={selected === tab}
				aria-controls={id + '-panel-' + tab} tabindex={selected === tab ? 0 : -1}
				onclick={() => selected = tab} onkeydown={(event) => navigateTabs(event, index)}>{tab}</button>
		{/each}
	</div>
	<div id={id + '-panel-Appearance'} role="tabpanel" aria-labelledby={id + '-tab-Appearance'} hidden={selected !== 'Appearance'}>
		<AppearanceFields value={appearance} onChange={onAppearance} {onCommit} />
		{#if appearanceError}<p class="notice" role="status">Appearance preferences could not be saved.</p>{/if}
	</div>
	<div id={id + '-panel-Mining'} role="tabpanel" aria-labelledby={id + '-tab-Mining'} hidden={selected !== 'Mining'}>
		{#if activeMode}
			<p class="muted">Changing the active batch size reloads the reader at your current entry.</p>
			<BatchSizeFields value={draft} {committed} {disabled} onChange={onBatchChange} {onApply} />
			{#if batchNotice}<p role="status">{batchNotice}</p>{/if}
		{:else}
			<p>Batch sizes are available for imported collections.</p>
		{/if}
	</div>
</aside>

<style>
	aside {
		position: fixed;
		z-index: 3;
		inset: var(--reader-bar-height) 0 0 auto;
		box-sizing: border-box;
		width: min(100%, var(--quick-width));
		overflow: auto;
		overscroll-behavior: contain;
		padding: 0.75rem 1rem max(1rem, env(safe-area-inset-bottom));
		border-inline-start: 1px solid var(--border);
		background: var(--surface);
		font-size: 0.875rem;
	}
	.panel-heading { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }
	.tabs { display: flex; gap: 0.4rem; margin: 0.5rem 0 1rem; }
	.tabs button { flex: 1; }
	p { line-height: 1.5; }
	@media (max-width: 40rem) {
		aside { width: 100%; border-inline-start: 0; border-block-start: 1px solid var(--border); }
	}
</style>

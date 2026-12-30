<script lang="ts">
	import { base } from '$app/paths';
	import Icon from '$lib/ui/Icon.svelte';
	import AppearanceFields from './AppearanceFields.svelte';
	import BatchSizeFields from './BatchSizeFields.svelte';
	import type { Appearance, BatchSizes, BatchSize } from './preferences';
	import type { Mode } from '$lib/prototype/fixtures';

	let { knownCount, hideKnown, onKnownChange, open, appearance, appearanceError, draft, committed, activeMode, disabled, batchNotice, onAppearance, onCommit,
		onBatchChange, onApply, onClose }: {
		knownCount: number;
		hideKnown: boolean;
		onKnownChange: (checked: boolean) => void;
		open: boolean;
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

	// Keep the panel mounted; focus only when its visibility changes.
	$effect(() => {
		if (open) {
			selected = 'Appearance';
			buttons[0]?.focus({ preventScroll: true });
		}
	});

	function navigateTabs(event: KeyboardEvent, index: number) {
		const next = { ArrowLeft: 1 - index, ArrowRight: 1 - index, Home: 0, End: 1 }[event.key];
		if (next === undefined) return;
		event.preventDefault();
		selected = tabs[next];
		buttons[next].focus();
	}
</script>

<aside id="quick-settings" aria-label="Quick settings" hidden={!open}>
	<div class="panel-body">
	<div class="panel-heading">
		<h2 class="section-heading">Reader settings</h2>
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
			<div class="known-setting">
				<label><input type="checkbox" checked={hideKnown} disabled={disabled || !knownCount} onchange={event => onKnownChange(event.currentTarget.checked)}/> Hide known words</label>
				<a href="{base}/settings/?section=known">{knownCount ? 'Manage known words' : 'Import known words'}</a>
				{#if activeMode === 'sentence'}<p class="muted">Hide sentences when all their target words are known.</p>{/if}
			</div>
			<p class="muted">Changing the active batch size reloads the reader at your current entry.</p>
			<BatchSizeFields value={draft} {committed} {disabled} onChange={onBatchChange} {onApply} />
			{#if batchNotice}<p role="status">{batchNotice}</p>{/if}
		{:else}
			<p>Batch sizes are available for imported collections.</p>
		{/if}
	</div>
	</div>
	<div class="panel-footer">
		{#if !appearanceError}<small>{selected === 'Mining' ? 'Apply to save batch changes' : 'Appearance changes save automatically'}</small>{:else}<small>Preferences not saved</small>{/if}
		<button class="icon-button" type="button" aria-label="Close quick settings" title="Close quick settings" onclick={onClose}><Icon name="close" /></button>
	</div>
</aside>

<style>
	aside { position: fixed; z-index: 3; inset: var(--reader-top-clearance) 0 0 auto; box-sizing: border-box; width: min(100%, var(--quick-width)); display: flex; flex-direction: column; overflow: hidden; border-block-start: 1px solid var(--border); border-inline-start: 1px solid var(--border); background: var(--surface); font-size: 0.8125rem; }
	aside :global(button) { transition: none; }
	.panel-body { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 20px; }
	.panel-heading { display: flex; align-items: center; margin-bottom: 16px; padding-bottom: 12px; border-block-end: 1px solid var(--border); }
	.known-setting { display: grid; gap: 6px; padding-bottom: 16px; margin-bottom: 16px; border-block-end: 1px solid var(--border); }
	.known-setting label { display: flex; align-items: center; gap: 8px; min-height: 36px; font-size: 14px; }
	.known-setting input[type='checkbox'] { width: 18px; height: 18px; }
	.known-setting p { margin: 0; font-size: 13px; }
	.panel-heading h2 { font:500 1.5rem/1.2 var(--serif); }
	.tabs button { min-height:var(--touch-target); }
	aside :global(select) { min-height:var(--touch-target); }
	.tabs { display: flex; gap: 2px; margin: 0 0 24px; padding: 3px; border-radius: 8px; background: var(--track); }
	.tabs button { flex: 1; min-width: 0; border: 0; background: transparent; color: var(--link); font-size: 13px; }
	.tabs button[aria-selected='true'] { background: var(--link); color: var(--on-accent); }
	.panel-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px max(12px, env(safe-area-inset-bottom)); border-block-start: 1px solid var(--border); }
	.panel-footer button { min-width: 44px; min-height: 44px; color: var(--link); }
	p { line-height: 1.5; }
	@media (width < 56rem) { aside { width: 100%; border-inline-start: 0; } }
</style>

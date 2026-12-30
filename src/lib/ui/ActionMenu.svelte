<script lang="ts">
	import { tick } from 'svelte';
	import Icon from './Icon.svelte';

	interface Item {
		label: string;
		description: string;
		checked?: boolean;
		action: () => void;
	}

	let { id, label, items, accessibleLabel = label, primary = false, disabled = false }: {
		id: string;
		label: string;
		items: Item[];
		accessibleLabel?: string;
		primary?: boolean;
		disabled?: boolean;
	} = $props();

	let open = $state(false);
	let placeAbove = $state(false);
	let heightLimit = $state<number>();
	let root: HTMLDivElement;
	let trigger: HTMLButtonElement;
	let menu = $state<HTMLDivElement>();

	function close(restoreFocus = false) {
		open = false;
		if (restoreFocus) trigger.focus();
	}

	function options() {
		return Array.from(menu?.querySelectorAll('button') ?? []);
	}

	function fitMenu() {
		if (!menu) return;
		const { top, bottom } = trigger.getBoundingClientRect();
		const spaceBelow = window.innerHeight - bottom - 12;
		const spaceAbove = top - 12;
		placeAbove = spaceBelow < menu.scrollHeight + 2 && spaceAbove > spaceBelow;
		heightLimit = Math.max(0, placeAbove ? spaceAbove : spaceBelow);
	}

	async function show(last = false) {
		open = true;
		await tick();
		fitMenu();
		await tick();
		if (open && !disabled) options().at(last ? -1 : 0)?.focus();
	}

	function triggerKey(event: KeyboardEvent) {
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		event.preventDefault();
		void show(event.key === 'ArrowUp');
	}

	function menuKey(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			close(true);
			return;
		}
		if (event.key === 'Tab') {
			close(true);
			return;
		}
		if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
		event.preventDefault();
		const buttons = options();
		const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
		const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
			(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
		buttons[next]?.focus();
	}
</script>

<svelte:window onresize={fitMenu} onpointerdown={(event) => { if (open && event.target instanceof Node && !root.contains(event.target)) close(); }} />

<div class="action-menu" class:import-menu={primary} bind:this={root}
	onfocusout={(event) => { if (open && event.relatedTarget instanceof Node && !root.contains(event.relatedTarget)) close(); }}>
	<button id={id} type="button" class="trigger" class:primary bind:this={trigger} {disabled}
		aria-label={accessibleLabel}
		aria-haspopup="menu" aria-expanded={open && !disabled} aria-controls={open && !disabled ? id + '-menu' : undefined}
		onclick={() => open ? close(true) : show()} onkeydown={triggerKey}>
		{#if label}{label} <Icon name="chevron" size={16} />{:else}<Icon name="more" size={18}/>{/if}
	</button>
	{#if open && !disabled}
		<div class="menu" class:above={placeAbove} id={id + '-menu'} role="menu" aria-labelledby={id} tabindex="-1"
			style:max-height={heightLimit === undefined ? undefined : heightLimit + 'px'} bind:this={menu} onkeydown={menuKey}>
			{#each items as item, index (item.label)}
				<button type="button" role={item.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.checked}
					aria-label={item.label} aria-describedby={id + '-description-' + index} tabindex="-1" onclick={() => { close(true); item.action(); }}>
					<span>{item.label}<small id={id + '-description-' + index}>{item.description}</small></span>
					{#if item.checked}<Icon name="check" size={16} />{/if}
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	.action-menu { position: relative; min-width: 0; }
	.trigger { width: 100%; min-height: var(--touch-target); justify-content: space-between; gap: 8px; text-align: start; white-space: nowrap; }
	.trigger:not(.primary) { border-color: var(--border); }
	.import-menu .trigger { min-width: clamp(7.25rem, 13vw, 9.5rem); }
	.menu { position: absolute; z-index: 3; inset-block-start: calc(100% + 6px); inset-inline-end: 0; box-sizing: border-box; width: min(16.25rem, calc(100vw - 2rem)); padding: 5px; overflow: auto; overscroll-behavior: contain; border: 1px solid var(--border); border-radius: var(--notice-radius); background: var(--surface); }
	.menu.above { inset-block: auto calc(100% + 6px); }
	.menu button { display: flex; width: 100%; min-height: var(--touch-target); justify-content: space-between; gap: 6px; padding: 5px 8px; border-color: transparent; text-align: start; }
	.menu button[aria-checked='true'] { background: var(--selected); }
	.menu button:focus-visible { outline-offset: -2px; }
	.menu small { display: block; font-size: 0.75rem; }
	@media (max-width: 40rem) {
		.action-menu:not(.import-menu) .menu { inset-inline: auto; left: 50%; width: min(15rem, calc(100vw - 2rem)); transform: translateX(-50%); }
	}
</style>

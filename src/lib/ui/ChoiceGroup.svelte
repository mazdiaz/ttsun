<script lang="ts">
	import Icon from '$lib/ui/Icon.svelte';

	let { label, name, selected, options, onSelect }: {
		label: string;
		name: string;
		selected: string | number;
		options: readonly (readonly [string | number, string])[];
		onSelect: (value: string | number) => void;
	} = $props();
</script>

<fieldset>
	<legend>{label}</legend>
	<div class="choices" class:themes={name === 'theme'} class:fonts={name === 'font'} class:weights={name === 'fontWeight'}>
		{#each options as [value, text] (value)}
			<label>
				<input class="visually-hidden" type="radio" {name} {value} checked={value === selected}
					onchange={() => onSelect(value)} />
				<span class="tile" class:system={value === 'system'} class:light={value === 'light'} class:dark={value === 'dark'} class:sepia={value === 'sepia'} class:mincho={value === 'mincho'}>
					{#if name === 'theme' || name === 'font'}<span class="font-preview" aria-hidden="true">Aa</span>{/if}
					<span>{text}</span>
					{#if name === 'theme' && value === selected}<span class="selection-mark" aria-hidden="true"><Icon name="check" size={11} /></span>{/if}
				</span>
			</label>
		{/each}
	</div>
</fieldset>

<style>
	fieldset { container-type: inline-size; margin: 0; padding: 0; min-inline-size: 0; border: 0; }
	legend { padding: 0; margin-bottom: 10px; font-size: 13px; font-weight: 600; }
	.choices { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; }
	.choices.themes { grid-auto-flow: row; grid-template-columns: repeat(4, minmax(0, 1fr)); max-width: 352px; gap: 6px; }
	@container (max-width: 235px) { .choices.themes { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
	label { position: relative; min-width: 0; }
	.tile { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; box-sizing: border-box; min-height: 44px; padding: 6px 3px; border: 1px solid var(--control-border); border-radius: 8px; background: var(--surface); color: var(--text); cursor: pointer; font-size: 12px; }
	.tile:hover { box-shadow: inset 0 0 0 1px var(--link); }
	input:checked + .tile { background: var(--selected); border-color: var(--link); font-weight: 600; }
	input:focus-visible + .tile { outline: var(--focus-ring); outline-offset: var(--focus-offset); }
	.themes .tile, .themes input:checked + .tile { min-height: 64px; background: var(--preview-bg); color: var(--preview-ink); font-size: 11px; border-color: var(--control-border); }
	.themes input:checked + .tile { outline: 2px solid var(--link); outline-offset: 2px; }
	.themes input:focus-visible + .tile { outline-offset: 4px; }
	.system { --preview-bg: #dcd8cf; --preview-ink: #292d2a; }
	.light { --preview-bg: #f5f3ee; --preview-ink: #292d2a; }
	.dark { --preview-bg: #1c1e1d; --preview-ink: #e3e5e0; }
	.sepia { --preview-bg: #ede3d0; --preview-ink: #514638; }
	.font-preview { font: 500 23px / 1.15 var(--serif); }
	.fonts .tile { min-height: 66px; color: var(--link); }
	.fonts .font-preview { font: 400 25px / 1.2 system-ui, sans-serif; color: var(--text); }
	.fonts .mincho .font-preview { font-family: var(--serif); }
	.selection-mark { position: absolute; top: 3px; right: 3px; display: grid; place-items: center; width: 14px; height: 14px; border-radius: 50%; background: var(--link); color: var(--on-accent); }
	.weights { gap: 2px; padding: 3px; border-radius: 8px; background: var(--track); }
	.weights .tile { min-height: 32px; border: 0; border-radius: var(--control-radius); background: transparent; color: var(--link); }
	.weights input:checked + .tile { background: var(--link); color: var(--on-accent); }
</style>

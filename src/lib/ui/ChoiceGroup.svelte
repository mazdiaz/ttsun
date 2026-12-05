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
	<div class="choices" class:themes={name === 'theme'}>
		{#each options as [value, text] (value)}
			<label>
				<input class="visually-hidden" type="radio" {name} {value} checked={value === selected}
					onchange={() => onSelect(value)} />
				<span class="tile">
					{#if name === 'theme'}<span class="swatch {value}" aria-hidden="true"></span>{/if}
					{text}
					{#if value === selected}<Icon name="check" size={14} />{/if}
				</span>
			</label>
		{/each}
	</div>
</fieldset>

<style>
	fieldset { container-type: inline-size; margin: 0; padding: 0; min-inline-size: 0; border: 0; }
	legend { padding: 0; margin-bottom: 0.4rem; font-weight: 600; }
	.choices { display: flex; flex-wrap: wrap; gap: 0.4rem; }
	.choices.themes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
	@container (min-width: 31rem) {
		.choices.themes { grid-template-columns: repeat(4, minmax(0, 1fr)); }
	}
	label { position: relative; }
	.tile {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		box-sizing: border-box;
		min-height: var(--control-height);
		padding: 0.35rem 0.5rem;
		border: 1px solid var(--control-border);
		border-radius: var(--control-radius);
		background: var(--surface);
		cursor: pointer;
	}
	.tile:hover { background: var(--hover); }
	input:checked + .tile { background: var(--selected); border-color: var(--link); font-weight: 650; }
	input:focus-visible + .tile { outline: 2px solid var(--link); outline-offset: 2px; }
	.swatch { flex: none; width: 1rem; height: 1rem; border: 1px solid var(--control-border); border-radius: 4px; }
	.system { background: linear-gradient(135deg, var(--light-paper) 50%, var(--dark-paper) 50%); }
	.light { background: var(--light-paper); }
	.dark { background: var(--dark-paper); }
	.sepia { background: var(--sepia-paper); }
</style>

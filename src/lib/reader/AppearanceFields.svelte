<script lang="ts">
	import ChoiceGroup from '$lib/ui/ChoiceGroup.svelte';
	import RangeField from '$lib/ui/RangeField.svelte';
	import { ENTRY_SPACINGS, FONT_SIZES, FONT_WEIGHTS, JAPANESE_FONTS, LINE_HEIGHTS, READER_WIDTHS, THEMES, type Appearance } from './preferences';

	let { value, onChange, onCommit }: {
		value: Appearance;
		onChange: (patch: Partial<Appearance>) => void;
		onCommit: () => void;
	} = $props();

	const choices = [
		{ key: 'theme', label: 'Theme', options: THEMES.map((theme) => [theme, theme[0].toUpperCase() + theme.slice(1)] as const) },
		{ key: 'font', label: 'Japanese font', options: JAPANESE_FONTS.map((font) => [font, font === 'gothic' ? 'Gothic' : 'Mincho'] as const) },
		{ key: 'fontWeight', label: 'Font weight', options: FONT_WEIGHTS.map((weight) => [weight, String(weight)] as const) }
	] as const;

	const ranges = [
		{ key: 'fontSize', label: 'Font size', options: FONT_SIZES, step: 1, display: (n: number) => n + ' px' },
		{ key: 'lineHeight', label: 'Line height', options: LINE_HEIGHTS, step: 0.1, display: (n: number) => n.toFixed(1) },
		{ key: 'entrySpacing', label: 'Entry spacing', options: ENTRY_SPACINGS, step: 2, display: (n: number) => n + ' px' },
		{ key: 'width', label: 'Reader width', options: READER_WIDTHS, step: 100, display: (n: number) => n + ' px' }
	] as const;
</script>

<div class="appearance-fields">
	{#each choices as { key, label, options } (key)}
		<ChoiceGroup {label} name={key} selected={value[key]} {options} onSelect={(option) => {
			if (options.some(([allowed]) => allowed === option)) {
				onChange({ [key]: option });
				onCommit();
			}
		}} />
	{/each}
	{#each ranges as { key, label, options, step, display } (key)}
		<RangeField {label} value={value[key]} min={options[0]} max={options[options.length - 1]} {step}
			display={display(value[key])} onInput={(number) => {
				if (options.includes(number)) onChange({ [key]: number });
			}} />
	{/each}
</div>

<style>
	.appearance-fields { display: grid; gap: 0.9rem; }
</style>

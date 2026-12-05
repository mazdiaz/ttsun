<script lang="ts">
	import { ENTRY_SPACINGS, FONT_SIZES, FONT_WEIGHTS, JAPANESE_FONTS, LINE_HEIGHTS, READER_WIDTHS, THEMES, type Appearance } from './preferences';

	let { value, onChange }: { value: Appearance; onChange: (patch: Partial<Appearance>) => void } = $props();

	const fields = [
		{ key: 'theme', label: 'Theme', options: THEMES.map((theme) => [theme, theme[0].toUpperCase() + theme.slice(1)] as const) },
		{ key: 'font', label: 'Japanese font', options: JAPANESE_FONTS.map((font) => [font, font === 'gothic' ? 'Gothic' : 'Mincho'] as const) },
		{ key: 'fontSize', label: 'Font size', options: FONT_SIZES.map((size) => [size, `${size} px`] as const) },
		{ key: 'fontWeight', label: 'Font weight', options: FONT_WEIGHTS.map((weight, index) => [weight, ['Regular', 'Medium', 'Semibold'][index]] as const) },
		{ key: 'lineHeight', label: 'Line height', options: LINE_HEIGHTS.map((height) => [height, height.toFixed(1)] as const) },
		{ key: 'entrySpacing', label: 'Entry spacing', options: ENTRY_SPACINGS.map((spacing) => [spacing, `${spacing} px`] as const) },
		{ key: 'width', label: 'Reader width', options: READER_WIDTHS.map((width) => [width, `${width} px`] as const) }
	] as const;
</script>

<div class="appearance-fields">
	{#each fields as { key, label, options } (key)}
		<label>
			<span>{label}</span>
			<select value={value[key]} onchange={(event) => {
				const option = options.find(([option]) => String(option) === event.currentTarget.value);
				if (option) onChange({ [key]: option[0] });
			}}>
				{#each options as [option, text]}<option value={option}>{text}</option>{/each}
			</select>
		</label>
	{/each}
</div>

<style>
	.appearance-fields { display: grid; gap: 0.6rem; }
	label { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.45rem; }
	select { min-width: min(100%, 7rem); }
</style>

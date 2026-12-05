<script lang="ts">
	let { label, value, min, max, step, display, onInput, onCommit }: {
		label: string;
		value: number;
		min: number;
		max: number;
		step: number;
		display: string;
		onInput: (value: number) => void;
		onCommit: () => void;
	} = $props();

	const id = $props.id();
</script>

<div class="range">
	<label for={id}>{label}</label>
	<!-- Use a generated numeric label, not a text node that a parser can wrap. -->
	<span class="range-value" data-value={display} aria-hidden="true"></span>
	<input {id} type="range" {min} {max} {step} {value} aria-valuetext={display} style:--filled={((value - min) / (max - min) * 100) + '%'}
		oninput={(event) => onInput(event.currentTarget.valueAsNumber)} onchange={(event) => {
			const finalValue = event.currentTarget.valueAsNumber;
			if (finalValue !== value) onInput(finalValue);
			onCommit();
		}} />
</div>

<style>
	.range { display: grid; grid-template-columns: 1fr auto; align-items: center; column-gap: 1rem; font-size: 13px; }
	label { font-weight: 500; }
	.range-value { color: var(--muted); font-variant-numeric: tabular-nums; }
	.range-value::before { content: attr(data-value); }
	input { grid-column: 1 / -1; appearance: none; width: 100%; height: 36px; margin: 0; background: transparent; cursor: pointer; touch-action: pan-y; }
	input::-webkit-slider-runnable-track { height: 4px; border-radius: 4px; background: linear-gradient(to right, var(--link) var(--filled), var(--track) var(--filled)); }
	input::-webkit-slider-thumb { appearance: none; width: 18px; height: 18px; margin-top: -7px; border: 2px solid var(--surface); border-radius: 50%; background: var(--link); }
	input::-moz-range-track { height: 4px; border-radius: 4px; background: var(--track); }
	input::-moz-range-progress { height: 4px; border-radius: 4px; background: var(--link); }
	input::-moz-range-thumb { width: 14px; height: 14px; border: 2px solid var(--surface); border-radius: 50%; background: var(--link); }
	@media (pointer: coarse) { input { height: 44px; } }
</style>

<script lang="ts">
	let { label, value, min, max, step, display, onInput }: {
		label: string;
		value: number;
		min: number;
		max: number;
		step: number;
		display: string;
		onInput: (value: number) => void;
	} = $props();

	const id = $props.id();
</script>

<div class="range">
	<label for={id}>{label}</label>
	<span aria-hidden="true">{display}</span>
	<input {id} type="range" {min} {max} {step} {value} aria-valuetext={display}
		oninput={(event) => onInput(event.currentTarget.valueAsNumber)} />
</div>

<style>
	.range { display: grid; grid-template-columns: 1fr auto; align-items: center; column-gap: 1rem; }
	label { font-weight: 600; }
	span { color: var(--muted); font-variant-numeric: tabular-nums; }
	input { grid-column: 1 / -1; width: 100%; min-height: var(--control-height); margin: 0; cursor: pointer; touch-action: pan-y; }
</style>

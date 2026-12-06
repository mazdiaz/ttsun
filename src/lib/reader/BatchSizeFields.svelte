<script lang="ts">
	import { BATCH_OPTIONS, type BatchSizes, type BatchSize } from './preferences';
	import type { Mode } from '$lib/prototype/fixtures';

	let { value, committed, disabled = false, onChange, onApply }: {
		value: BatchSizes;
		committed: BatchSizes;
		disabled?: boolean;
		onChange: (mode: Mode, size: BatchSize) => void;
		onApply: () => void;
	} = $props();
	const fields = [['sentence', 'Sentence batch size'], ['vocabulary', 'Vocabulary batch size']] as const;
	let pending = $derived(value.sentence !== committed.sentence || value.vocabulary !== committed.vocabulary);
</script>

<form onsubmit={(event) => { event.preventDefault(); if (pending && !disabled) onApply(); }}>
	{#each fields as [mode, label] (mode)}
		<label>
			<span>{label}</span>
			<select value={value[mode]} {disabled} onchange={(event) => {
				const size = BATCH_OPTIONS.find((option) => String(option) === event.currentTarget.value);
				if (size) onChange(mode, size);
			}}>
				{#each BATCH_OPTIONS as option}<option value={option}>{option === 'all' ? 'All entries' : option}</option>{/each}
			</select>
		</label>
	{/each}
	{#if value.sentence === 'all' || value.vocabulary === 'all'}
		<p class="notice">Displaying all entries can make the browser and Migaku slower for large collections.</p>
	{/if}
	<button class="primary" type="submit" disabled={disabled || !pending}>Apply batch sizes</button>
</form>

<style>
	form { display: grid; gap: 0.6rem; }
	label { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.45rem; }
	select { min-width: min(100%, 7rem); }
	button { justify-self: start; }
	p { margin: 0; font-size: 0.85em; }
	form :is(select,button) { min-height:var(--touch-target); }
	form .notice { background:var(--selected); }
	@media (max-width:42rem) { label { display:grid; } select, button { width:100%; } }
</style>

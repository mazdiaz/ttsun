<script lang="ts">
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import Icon from '$lib/ui/Icon.svelte';
	import ActionMenu from '$lib/ui/ActionMenu.svelte';
	import { AiRequestError, cachedAnswer, generateAnswer, pendingAnswer, type AiPreferences } from './client';
	import type { Answer, StudyInput } from './protocol';

	let { word, sentence, preferences }: { word: string; sentence: string; preferences: AiPreferences } = $props();
	type AnnotationFeature = 'translation' | 'explanation';
	const id = $props.id();
	const labels: Record<AnnotationFeature, string> = { translation: 'Translation', explanation: 'Explanation' };

	class Annotation {
		answer = $state<Answer>();
		expanded = $state(false);
		busy = $state(false);
		checking = $state(true);
		error = $state('');
		retryAt = $state(0);
		unsaved = $state(false);
		input: StudyInput & { feature: AnnotationFeature };

		constructor(feature: AnnotationFeature) {
			this.input = { feature, model: preferences.model, sentence, ...(feature === 'explanation' ? { word } : {}) };
		}

		async restore() {
			const running = pendingAnswer(this.input);
			if (running) {
				this.expanded = true;
				this.checking = false;
				await this.load(running);
				return;
			}
			try { this.answer = await cachedAnswer(this.input); }
			catch { /* Generation remains available without browser storage. */ }
			finally { this.checking = false; }
		}

		toggle() {
			if (this.checking || this.busy || (!this.answer && this.retryAt > Date.now())) return;
			this.expanded = !this.expanded;
			if (this.expanded && !this.answer) void this.load(generateAnswer(this.input));
		}

		async load(job: ReturnType<typeof generateAnswer>) {
			this.busy = true;
			this.error = '';
			try {
				const result = await job;
				this.answer = result.answer;
				this.unsaved = !result.saved;
			} catch (cause) {
				if (!this.answer) this.expanded = false;
				this.retryAt = cause instanceof AiRequestError ? cause.retryAt : 0;
				this.error = cause instanceof AiRequestError ? cause.message : 'Generation failed. Try again.';
			} finally { this.busy = false; }
		}
	}

	const features: AnnotationFeature[] = ['translation', 'explanation'];
	let notes = $state<Annotation[]>([]);
	let now = $state(Date.now());
	onMount(() => {
		notes = features.filter(feature => preferences[feature]).map(feature => new Annotation(feature));
		for (const note of notes) void note.restore();
	});

	$effect(() => {
		const next = Math.min(...notes.map(note => note.retryAt).filter(time => time > now));
		if (!Number.isFinite(next)) return;
		const timer = window.setTimeout(() => { now = Date.now(); }, Math.min(next - Date.now(), 2147483647));
		return () => window.clearTimeout(timer);
	});

	let items = $derived(notes.filter(note => note.answer && note.expanded && !note.busy && note.retryAt <= now).map(note => ({
		label: 'Regenerate ' + note.input.feature,
		description: '',
		action: () => { void note.load(generateAnswer(note.input)); }
	})));
</script>

<div class="annotations">
	{#each notes as note}
		{@const answer = note.answer}
		{@const feature = note.input.feature}
		<div id={id + feature} aria-live="polite">
			{#if note.expanded && answer}
				{#if 'translation' in answer}
					<p class="translation" lang="en" data-study-text={answer.translation}></p>
				{:else}
					<div class="explanation" lang="en">
						<h3>In this context</h3>
						<p class="meaning" data-study-text={answer.meaning}></p>
						<p data-study-text={answer.usage + ' ' + answer.nuance}></p>
					</div>
				{/if}
				{#if note.unsaved}<small>Could not save this answer locally.</small>{/if}
			{/if}
			{#if note.busy}<small role="status">Generating…</small>{/if}
			{#if note.error}
				<p role="alert">{labels[feature]} · {note.error}
					{#if note.retryAt > now}Try again after {new Date(note.retryAt).toLocaleTimeString()}.
					{:else if note.error.startsWith('Add a Groq API key')}<a href="{base}/settings/?section=ai">Open AI settings</a>{/if}
				</p>
			{/if}
		</div>
	{/each}
	<div class="actions">
		{#each notes as note}
			{@const feature = note.input.feature}
			<button type="button" class="quiet" aria-controls={id + feature} aria-expanded={note.expanded}
				title={note.answer ? undefined : 'Generate ' + feature + ' with Groq'}
				aria-disabled={note.checking || note.busy || (!note.answer && note.retryAt > now)}
				onclick={() => note.toggle()}>
				<Icon name="chevron" size={14}/> {labels[feature]}
			</button>
		{/each}
		{#if items.length}
			<ActionMenu id={id + '-more'} label="" accessibleLabel="More AI actions" {items}/>
		{/if}
	</div>
</div>

<style>
	.annotations { font-size: 14px; line-height: 1.55; overflow-wrap: anywhere; }
	[data-study-text]::before { content: attr(data-study-text); }
	p { margin: 0; }
	.translation { color: var(--muted); margin-top: 4px; font-size: 15px; }
	.explanation { margin: 14px 0 6px; border-left: 2px solid var(--link); padding-left: 14px; }
	h3 { margin: 0 0 4px; font-size: 13px; font-weight: 600; color: var(--link); }
	.meaning { font-weight: 500; margin-bottom: 3px; }
	.actions { display: flex; align-items: center; flex-wrap: wrap; gap: 0 12px; margin: 4px 0 -6px; }
	.actions button { font-size: 13px; gap: 4px; padding: 2px 0; color: var(--link); min-height: 36px; }
	button[aria-expanded='false'] :global(svg) { transform: rotate(-90deg); }
	button[aria-disabled='true'] { opacity: .65; cursor: default; }
	.actions :global(.action-menu) { margin-left: auto; }
	.actions :global(.action-menu .menu) { inset-inline: auto 0; transform: none; width: min(230px, 90cqi); }
	.actions :global(.action-menu .trigger) { border-color: transparent; background: transparent; min-height: 36px; padding: 4px 8px; color: var(--link); }
	@media (pointer: coarse) { .actions button, .actions :global(.action-menu .trigger) { min-height: var(--touch-target); } }
</style>

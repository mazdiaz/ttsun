<script lang="ts">
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import Icon from '$lib/ui/Icon.svelte';
	import ActionMenu from '$lib/ui/ActionMenu.svelte';
	import { studyExample } from '$lib/reader/study-highlight';
	import { AiRequestError, cachedAnswer, generateAnswer, pendingAnswer, type AiPreferences } from './client';
	import type { Answer, StudyInput } from './protocol';

	let { word, meaning, preferences }: { word: string; meaning?: string; preferences: AiPreferences } = $props();
	const id = $props.id();

	let answer = $state<{ sentence: string; translation: string }>();
	let expanded = $state(false);
	let busy = $state(false);
	let checking = $state(true);
	let error = $state('');
	let retryAt = $state(0);
	let unsaved = $state(false);
	let now = $state(Date.now());

	const input = $derived<StudyInput>({
		feature: 'example',
		model: preferences.model,
		sentence: '',
		word,
		...(meaning?.trim() ? { meaning: meaning.trim().slice(0, 500) } : {})
	});

	function asExample(value: Answer | undefined) {
		return value && 'sentence' in value ? value : undefined;
	}

	async function load(job: ReturnType<typeof generateAnswer>) {
		busy = true;
		error = '';
		try {
			const result = await job;
			answer = asExample(result.answer);
			unsaved = !result.saved;
			if (answer) expanded = true;
		} catch (cause) {
			if (!answer) expanded = false;
			retryAt = cause instanceof AiRequestError ? cause.retryAt : 0;
			error = cause instanceof AiRequestError ? cause.message : 'Generation failed. Try again.';
		} finally {
			busy = false;
		}
	}

	function toggle() {
		if (checking || busy || (!answer && retryAt > Date.now())) return;
		expanded = !expanded;
		if (expanded && !answer) void load(generateAnswer(input));
	}

	onMount(async () => {
		const running = pendingAnswer(input);
		if (running) {
			expanded = true;
			checking = false;
			await load(running);
			return;
		}
		try {
			const saved = asExample(await cachedAnswer(input));
			if (saved) {
				answer = saved;
				expanded = true;
			}
		} catch {
			/* Generation remains available without browser storage. */
		} finally {
			checking = false;
		}
	});

	$effect(() => {
		if (retryAt <= now) return;
		const timer = window.setTimeout(() => { now = Date.now(); }, Math.min(retryAt - now, 2147483647));
		return () => window.clearTimeout(timer);
	});

	let menuItems = $derived(answer && expanded && !busy && retryAt <= now ? [{
		label: 'Regenerate example',
		description: '',
		action: () => { void load(generateAnswer(input)); }
	}] : []);
</script>

<div class="example-generator">
	<div id={id} aria-live="polite">
		{#if expanded && answer}
			<p class="example" lang="ja" use:studyExample={{ sentence: answer.sentence, word }}></p>
			<p class="translation" lang="en" data-study-text={answer.translation}></p>
			<small class="ai-label">AI-generated example</small>
			{#if unsaved}<small>Could not save this example locally.</small>{/if}
		{/if}
		{#if busy}<small role="status">Generating example sentence…</small>{/if}
		{#if error}
			<p role="alert">Example sentence · {error}
				{#if retryAt > now}Try again after {new Date(retryAt).toLocaleTimeString()}.
				{:else if error.startsWith('Add a Groq API key')}<a href="{base}/settings/?section=ai">Open AI settings</a>{/if}
			</p>
		{/if}
	</div>
	<div class="actions">
		<button type="button" class="quiet" aria-controls={id} aria-expanded={expanded}
			title={answer ? undefined : 'Generate an example sentence with Groq'}
			aria-disabled={checking || busy || (!answer && retryAt > now)}
			onclick={toggle}>
			<Icon name="chevron" size={14} /> {answer ? 'Example sentence' : 'Generate example sentence'}
		</button>
		{#if menuItems.length}
			<ActionMenu id={id + '-more'} label="" accessibleLabel="More example sentence actions" items={menuItems} />
		{/if}
	</div>
</div>

<style>
	.example-generator { font-size: 14px; line-height: 1.55; overflow-wrap: anywhere; margin-top: 8px; }
	[data-study-text]::before { content: attr(data-study-text); }
	p { margin: 0; }
	.example { border-top: 1px solid var(--border); margin: 10px 0 0; padding-top: 10px; font: var(--reader-font-weight) var(--reader-font-size) / var(--reader-line-height) var(--reader-font); white-space: pre-wrap; }
	.translation { color: var(--muted); margin-top: 4px; font-size: 15px; }
	.ai-label { display: inline-block; margin-top: 4px; font-size: 11px; color: var(--muted); }
	.actions { display: flex; align-items: center; flex-wrap: wrap; gap: 0 12px; margin: 4px 0 -6px; }
	.actions button { font-size: 13px; gap: 4px; padding: 2px 0; color: var(--link); min-height: 36px; }
	button[aria-expanded='false'] :global(svg) { transform: rotate(-90deg); }
	button[aria-disabled='true'] { opacity: .65; cursor: default; }
	.actions :global(.action-menu) { margin-left: auto; }
	.actions :global(.action-menu .menu) { inset-inline: auto 0; transform: none; width: min(230px, 90cqi); }
	.actions :global(.action-menu .trigger) { border-color: transparent; background: transparent; min-height: 36px; padding: 4px 8px; color: var(--link); }
	@media (pointer: coarse) { .actions button, .actions :global(.action-menu .trigger) { min-height: var(--touch-target); } }
</style>

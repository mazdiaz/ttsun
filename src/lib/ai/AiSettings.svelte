<script lang="ts">
	import { onMount } from 'svelte';
	import { AiRequestError, clearAnswers, countAnswers, localAiRequest, readAiPreferences, saveAiPreferences, type AiPreferences } from './client';
	import { isModel, MODELS } from './protocol';

	let preferences = $state(readAiPreferences());
	let configured = $state(false);
	let available = $state(false);
	let busy = $state(true);
	let key = $state('');
	let count = $state<number>();
	let connectionMessage = $state('');
	let connectionError = $state(false);
	let preferenceError = $state('');
	let cacheMessage = $state('');
	let clearing = $state(false);
	let dialog: HTMLDialogElement;
	let clearButton: HTMLButtonElement;

	onMount(() => {
		void connection({ action: 'status' });
		void countAnswers().then(value => { count = value; }).catch(() => { cacheMessage = 'Could not read the local AI cache.'; });
	});

	function change(patch: Partial<AiPreferences>) {
		try { preferences = saveAiPreferences(patch); preferenceError = ''; }
		catch { preferenceError = 'AI preferences could not be saved.'; }
	}

	async function connection(request: { action: 'status' | 'key' | 'test'; key?: string; model?: AiPreferences['model'] }) {
		busy = true;
		connectionMessage = '';
		connectionError = false;
		try {
			const result = await localAiRequest(request);
			available = true;
			if (typeof result.configured === 'boolean') configured = result.configured;
			if (request.action === 'key') {
				key = '';
				connectionMessage = configured ? 'Groq API key saved for this session.' : 'Groq API key removed.';
			}
			if (request.action === 'test') {
				if (result.connected !== true) throw new Error('The connection could not be confirmed.');
				connectionMessage = 'Connected to Groq. The selected model is available.';
			}
		} catch (cause) {
			connectionError = true;
			connectionMessage = cause instanceof AiRequestError && cause.retryAt > Date.now()
				? `${cause.message} Try again after ${new Date(cause.retryAt).toLocaleTimeString()}.`
				: cause instanceof Error ? cause.message : 'Could not reach Groq.';
		} finally { busy = false; }
	}

	async function clearCache() {
		if (clearing) return;
		dialog.close();
		clearButton.focus();
		clearing = true;
		try { await clearAnswers(); count = 0; cacheMessage = 'AI cache cleared.'; }
		catch { cacheMessage = 'The AI cache could not be cleared.'; }
		finally { clearing = false; }
	}
</script>

<div class="ai-settings">
	<p class="muted">Provider · Groq</p>
	<label><input type="checkbox" checked={preferences.enabled} onchange={event => change({ enabled: event.currentTarget.checked })}/> Enable AI assistance in Study Mode</label>
	<label><input type="checkbox" checked={preferences.explanation} onchange={event => change({ explanation: event.currentTarget.checked })}/> Contextual word explanations</label>
	<label><input type="checkbox" checked={preferences.translation} onchange={event => change({ translation: event.currentTarget.checked })}/> Sentence translations</label>
	<label class="field">
		<span>Study annotation layout</span>
		<select value={preferences.layout} onchange={event => change({ layout: event.currentTarget.value === 'editorial' ? 'editorial' : 'compact' })}>
			<option value="compact">Compact</option>
			<option value="editorial">Editorial</option>
		</select>
	</label>
	{#if preferenceError}<p role="alert">{preferenceError}</p>{/if}

	<div class="group">
		<label class="field">
			<span>Groq model</span>
			<select value={preferences.model} onchange={event => {
				if (isModel(event.currentTarget.value)) change({ model: event.currentTarget.value });
				connectionMessage = '';
			}} disabled={busy}>
				{#each MODELS as model}<option value={model}>{model}{model === MODELS[0] ? ' (recommended)' : ''}</option>{/each}
			</select>
		</label>
		<form onsubmit={event => { event.preventDefault(); if (!busy && available && key.trim()) void connection({ action: 'key', key: key.trim() }); }}>
			<label class="field">
				<span>Groq API key</span>
				<input type="password" bind:value={key} autocomplete="off" maxlength="256" spellcheck="false"
					placeholder={configured ? 'Key saved for this session' : 'Enter a Groq API key'} disabled={busy || !available}/>
			</label>
			<div class="actions">
				<button type="submit" disabled={busy || !available || !key.trim()}>Save key</button>
				<button type="button" disabled={busy || !configured} onclick={() => connection({ action: 'test', model: preferences.model } as const)}>Test connection</button>
				{#if configured}<button type="button" class="quiet" disabled={busy} onclick={() => connection({ action: 'key', key: '' })}>Remove key</button>{/if}
			</div>
		</form>
		{#if busy}<p role="status" class="muted">Checking local AI service…</p>{/if}
		{#if connectionMessage}<p role={connectionError ? 'alert' : 'status'}>{connectionMessage}</p>{/if}
		<p class="muted privacy">Generation sends the selected sentence to Groq and includes the target word for explanations. The API key stays in local development server memory between requests. Restarting the server clears it. Cached answers stay in this browser and are excluded from exports and sync.</p>
	</div>
	<div class="group">
		<div class="actions">
			<span>{count === undefined ? 'AI cache' : `${count.toLocaleString()} cached ${count === 1 ? 'result' : 'results'}`}</span>
			<button type="button" bind:this={clearButton} disabled={clearing || count === 0} onclick={() => dialog.showModal()}>Clear AI cache</button>
		</div>
		{#if cacheMessage}<p role="status">{cacheMessage}</p>{/if}
	</div>
	<dialog bind:this={dialog} aria-labelledby="ai-clear-title">
		<h2 class="section-heading" id="ai-clear-title">Clear AI cache?</h2>
		<p>All saved explanations and translations in this browser will be removed.</p>
		<form method="dialog" class="actions dialog-actions">
			<!-- svelte-ignore a11y_autofocus (Safe default action in a confirmation dialog.) -->
			<button type="submit" autofocus>Cancel</button>
			<button type="button" class="danger" onclick={clearCache}>Clear cached results</button>
		</form>
	</dialog>
</div>

<style>
	.ai-settings, .group, form { display: grid; gap: 12px; max-width: 36rem; }
	.ai-settings { font-size: 14px; }
	.group { border-top: 1px solid var(--border); padding-block-start: 16px; margin-block-start: 4px; }
	p { margin: 0; }
	.privacy { line-height: 1.55; }
	label { display: flex; align-items: center; gap: 8px; min-height: 30px; }
	label.field { display: grid; gap: 6px; }
	select, button, input[type='password'] { min-height: var(--touch-target); }
	select, input[type='password'] { box-sizing: border-box; width: 100%; min-width: 0; }
	.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
	dialog h2 { margin: 0 0 10px; }
	dialog p { margin: 0 0 18px; line-height: 1.5; }
	.dialog-actions { justify-content: end; }
</style>

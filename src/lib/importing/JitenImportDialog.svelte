<script lang="ts">
	import { onDestroy } from 'svelte';
	import { downloadJitenCsv, jitenUrl, loadJitenDeck, parseJitenId, type JitenDeck, type JitenOptions } from './jiten';
	let { disabled, onImport }: {disabled:boolean;onImport:(file:File,deckId:number)=>void} = $props();
	let dialog = $state<HTMLDialogElement>();
	let url = $state('');
	let deck = $state.raw<JitenDeck>();
	let error = $state('');
	let status = $state('');
	let busy = $state(false);
	let order = $state<JitenOptions['order']>(3);
	let minimum = $state<JitenOptions['minimum']>(0);
	let excludeKana = $state(false);
	let controller:AbortController|undefined;
	let timeout:ReturnType<typeof setTimeout>|undefined;
	let fallbackId = $state<number>();
	function cancelRequest() {
		controller?.abort(); controller=undefined;
		clearTimeout(timeout); timeout=undefined; busy=false; status='';
	}
	function begin(message:string) {
		cancelRequest();
		const request=new AbortController();
		controller=request; busy=true; status=message; error='';
		timeout=setTimeout(()=>request.abort(),120000);
		return request;
	}
	function finish(request:AbortController) {
		if (controller!==request) return;
		controller=undefined; clearTimeout(timeout); timeout=undefined; busy=false; status='';
	}
	function open() {
		if (disabled) return;
		error=''; status=''; dialog?.showModal();
	}
	function edit() {
		cancelRequest(); deck=undefined; fallbackId=undefined; error='';
	}
	async function lookup() {
		if (busy || disabled) return;
		deck=undefined;
		let id:number;
		try { id=parseJitenId(url); fallbackId=id; }
		catch(cause) { error=cause instanceof Error?cause.message:'Invalid Jiten URL.'; return; }
		const request=begin('Loading title…');
		try {
			const result=await loadJitenDeck(id,request.signal);
			if (controller===request && !disabled) deck=result;
		} catch(cause) {
			if (controller===request) error=request.signal.aborted?'The request timed out. Try again or use the manual export.':cause instanceof Error?cause.message:'Could not load the title.';
		} finally { finish(request); }
	}
	async function importDeck() {
		if (busy || disabled || !deck) return;
		const selected=deck;
		const request=begin('Downloading vocabulary CSV…');
		try {
			const file=await downloadJitenCsv(selected,{order,excludeKana,minimum},request.signal);
			if (controller!==request || disabled) return;
			finish(request);
			dialog?.close();
			onImport(file,selected.id);
		} catch(cause) {
			if (controller===request) error=request.signal.aborted?'The download timed out. Try a smaller export or download manually.':cause instanceof Error?cause.message:'Could not download CSV.';
		} finally { finish(request); }
	}
	onDestroy(cancelRequest);
</script>

<button type="button" class="jiten-button" disabled={disabled} onclick={open}>Import from Jiten</button>
<dialog bind:this={dialog} aria-labelledby="jiten-import-heading" onclose={cancelRequest}>
	<div class="heading">
		<h2 id="jiten-import-heading" class="section-heading">Import from Jiten</h2>
		<button type="button" aria-label="Close Jiten import" onclick={()=>{cancelRequest();dialog?.close();}}>Close</button>
	</div>
	<p class="muted">Import a single title’s vocabulary and example sentences. The original media is not downloaded.</p>
	<form onsubmit={event=>{event.preventDefault();void lookup();}}>
		<label for="jiten-url">Jiten media URL or deck ID</label>
		<input id="jiten-url" type="text" bind:value={url} oninput={edit} required maxlength="2048" placeholder="https://jiten.moe/decks/media/123/detail" disabled={busy}/>
		<button type="submit" disabled={busy || disabled || !url.trim()}>Find title</button>
	</form>
	{#if deck}
		<div class="deck-preview">
			<strong dir="auto">{deck.title}</strong>
			{#if deck.uniqueWords!==undefined}<small class="muted">{deck.uniqueWords.toLocaleString()} unique words before filtering</small>{/if}
			<a href={jitenUrl(deck.id)} target="_blank" rel="noopener noreferrer">View on Jiten</a>
		</div>
		<form onsubmit={event=>{event.preventDefault();void importDeck();}}>
			<label for="jiten-order">Vocabulary order</label>
			<select id="jiten-order" bind:value={order} disabled={busy}>
				<option value={3}>Title occurrences</option><option value={2}>General frequency</option><option value={1}>Chronological</option>
			</select>
			<label for="jiten-minimum">Minimum occurrences</label>
			<select id="jiten-minimum" bind:value={minimum} disabled={busy}>
				<option value={0}>All words</option><option value={2}>2 or more</option><option value={5}>5 or more</option><option value={10}>10 or more</option>
			</select>
			<label class="check"><input type="checkbox" bind:checked={excludeKana} disabled={busy}/> Exclude kana-only words</label>
			<button class="primary" type="submit" disabled={busy || disabled}>Import to library</button>
		</form>
	{/if}
	{#if busy}<p role="status">{status}</p><button type="button" onclick={cancelRequest}>Cancel request</button>{/if}
	{#if error}<p role="alert">{error}</p>{/if}
	{#if fallbackId!==undefined}<p class="muted"><a href={jitenUrl(fallbackId)} target="_blank" rel="noopener noreferrer">Open Jiten to download manually</a>, then use Import CSV.</p>{/if}
	<p class="muted attribution">Data from <a href="https://jiten.moe/" target="_blank" rel="noopener noreferrer">Jiten</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>. Direct browser access depends on Jiten’s allowed origins; localhost is supported by its published configuration.</p>
</dialog>
<style>
	.jiten-button { white-space:nowrap; }
	dialog { box-sizing:border-box; width:min(480px,calc(100% - 24px)); max-height:calc(100dvh - 24px); overflow:auto; padding:20px; border:1px solid var(--border); border-radius:12px; background:var(--surface); color:var(--text); }
	.heading { display:flex; align-items:center; justify-content:space-between; gap:8px; }
	.heading h2 { margin:0; }
	form,.deck-preview { display:grid; gap:8px; margin:12px 0; min-width:0; }
	input,select { min-width:0; max-width:100%; width:100%; box-sizing:border-box; }
	.deck-preview { padding:12px; border:1px solid var(--border); border-radius:8px; overflow-wrap:anywhere; }
	.check { display:flex; align-items:center; gap:8px; min-height:40px; }
	.check input { width:auto; }
	.attribution { font-size:12px; line-height:1.5; }
</style>

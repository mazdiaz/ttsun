<script lang="ts">
	import { onDestroy } from 'svelte';
	import { downloadJitenCsv, jitenUrl, loadJitenDeck, parseJitenId, searchJiten, JITEN_MEDIA_TYPES, mediaTypeLabel, type JitenDeck, type JitenOptions, type JitenSearchPage } from './jiten';
	let { disabled, onImport }: {disabled:boolean;onImport:(file:File,deckId:number)=>void} = $props();
	let dialog = $state<HTMLDialogElement>();
	let url = $state('');
	let mode = $state<'search'|'url'>('search');
	let titleQuery = $state('');
	let mediaType = $state(0);
	let result = $state.raw<JitenSearchPage>();
	let submittedQuery = $state('');
	let submittedType = $state(0);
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
		resetSearch(); url=''; titleQuery=''; mode='search'; error=''; status=''; dialog?.showModal();
	}
	function edit() {
		cancelRequest(); deck=undefined; fallbackId=undefined; error='';
	}
	function resetSearch() {
		edit(); result=undefined; submittedQuery=''; submittedType=0;
	}
	function switchMode(next:'search'|'url') {
		if (mode===next) return;
		resetSearch(); mode=next;
	}
	async function search(offset=0) {
		if (busy || disabled || !titleQuery.trim()) return;
		const term=titleQuery.trim(), type=mediaType;
		deck=undefined; fallbackId=undefined; result=undefined;
		const request=begin('Searching Jiten…');
		try {
			const found=await searchJiten(term,type,offset,request.signal);
			if (controller===request && !disabled) {
				result=found; submittedQuery=term; submittedType=type;
			}
		} catch(cause) {
			if (controller===request) error=request.signal.aborted?'The search timed out. Try again.':cause instanceof Error?cause.message:'Could not search Jiten.';
		} finally { finish(request); }
	}
	function selectDeck(selected:JitenDeck) {
		if (busy || disabled) return;
		deck=selected; fallbackId=selected.id; error='';
	}
	function backToResults() {
		edit();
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
	<div class="import-mode" role="group" aria-label="Find a Jiten title">
		<button type="button" aria-pressed={mode==='search'} onclick={()=>switchMode('search')}>Search titles</button>
		<button type="button" aria-pressed={mode==='url'} onclick={()=>switchMode('url')}>Paste URL</button>
	</div>
	{#if mode==='url'}
		<form onsubmit={event=>{event.preventDefault();void lookup();}}>
			<label for="jiten-url">Jiten media URL or deck ID</label>
			<input id="jiten-url" type="text" bind:value={url} oninput={edit} required maxlength="2048" placeholder="https://jiten.moe/decks/media/123/detail" disabled={busy}/>
			<button type="submit" disabled={busy || disabled || !url.trim()}>Find title</button>
		</form>
	{:else if !deck}
		<form onsubmit={event=>{event.preventDefault();void search();}}>
			<label for="jiten-title-query">Search Jiten titles</label>
			<input id="jiten-title-query" type="search" bind:value={titleQuery} oninput={resetSearch} required maxlength="200" placeholder="Japanese, romaji or English title" disabled={busy}/>
			<label for="jiten-media-type">Media type</label>
			<select id="jiten-media-type" bind:value={mediaType} onchange={resetSearch} disabled={busy}>
				{#each JITEN_MEDIA_TYPES as type}<option value={type.value}>{type.label}</option>{/each}
			</select>
			<button type="submit" disabled={busy || disabled || !titleQuery.trim()}>Search Jiten</button>
		</form>
		{#if result}
			<p class="muted results-count" role="status">{result.total.toLocaleString()} matching titles</p>
			{#if result.decks.length}
				<ul class="results" aria-label="Jiten search results">
					{#each result.decks as item (item.id)}
						<li>
							<button type="button" class="result" disabled={busy || disabled} onclick={()=>selectDeck(item)}>
								<strong dir="auto">{item.title}</strong>
								{#if item.alternativeTitle}<small dir="auto">{item.alternativeTitle}</small>{/if}
								<small class="muted">{[mediaTypeLabel(item.mediaType),item.uniqueWords!==undefined?item.uniqueWords.toLocaleString()+' unique words':undefined].filter(Boolean).join(' · ')}</small>
							</button>
						</li>
					{/each}
				</ul>
			{:else}<p>No matching titles. Try a different spelling or media type.</p>{/if}
			<div class="result-pages">
				<button type="button" disabled={busy || result.offset===0 || submittedQuery!==titleQuery.trim() || submittedType!==mediaType} onclick={()=>void search(Math.max(0,(result?.offset??0)-20))}>Previous results</button>
				<button type="button" disabled={busy || result.nextOffset===undefined || submittedQuery!==titleQuery.trim() || submittedType!==mediaType} onclick={()=>{if(result?.nextOffset!==undefined) void search(result.nextOffset);}}>Next results</button>
			</div>
		{/if}
	{/if}
	{#if deck}
		{#if mode==='search'}<button type="button" disabled={busy} onclick={backToResults}>Back to results</button>{/if}
		<div class="deck-preview">
			<strong dir="auto">{deck.title}</strong>
			{#if deck.alternativeTitle}<small dir="auto">{deck.alternativeTitle}</small>{/if}
			{#if mediaTypeLabel(deck.mediaType)}<small class="muted">{mediaTypeLabel(deck.mediaType)}</small>{/if}
			{#if deck.childCount}<small class="muted">{deck.childCount} subdecks · To import a particular episode or volume, open its Jiten URL.</small>{/if}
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
	.import-mode,.result-pages { display:flex; flex-wrap:wrap; gap:6px; }
	.import-mode button { flex:1; }
	.import-mode button[aria-pressed=true] { background:var(--selected); color:var(--text); }
	.results-count { font-size:13px; }
	.results { display:grid; gap:6px; padding:0; margin:0 0 12px; list-style:none; }
	.result { width:100%; min-width:0; display:grid; gap:4px; text-align:start; padding:10px 12px; overflow-wrap:anywhere; }
	.result small { font-size:12px; }
	.result-pages { justify-content:space-between; }
	.attribution { font-size:12px; line-height:1.5; }
</style>

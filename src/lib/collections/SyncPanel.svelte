<script lang="ts">
	import { onMount } from 'svelte';
	import { openCollections, type Collection } from './database';
	import type { Backup } from './backup';
	import { prepareCollectionTransfer, readCollectionTransfer, restoreCollectionTransfer } from './transfer';
	import { SYNC_HOST, SYNC_LOCAL, connectLocal, directConnection, inventory, upload, getManifest, getChunk, type SyncConnection, type CloudInventory, type CloudItem } from './sync-transport';
	let local=$state.raw<Collection[]>([]);
	let cloud=$state.raw<CloudInventory>();
	let connection:SyncConnection|undefined;
	let connected=$state(false), busy=$state(false), message=$state(''), error=$state(false), supported=$state(false);
	let pendingUpload=$state.raw<Awaited<ReturnType<typeof prepareCollectionTransfer>>>();
	let pendingTitle=$state('');
	let pendingDownload=$state.raw<Backup>();
	let duplicate=$state(false), allowCopy=$state(false);
	let controller=$state.raw<AbortController|undefined>();
	let mounted=true;
	let ready=$state(false);
	const format=(n:number)=>n<1024*1024?(n/1024).toFixed(1)+' KiB':(n/(1024*1024)).toFixed(1)+' MiB';
	async function refreshLocal(){
		const db=await openCollections();
		try{const data=await db.getAll('collections');if(mounted)local=data.sort((a,b)=>a.title.localeCompare(b.title,undefined,{numeric:true}));}finally{db.close();}
	}
	onMount(()=>{
		supported=location.origin===SYNC_HOST||location.origin===SYNC_LOCAL;
		void refreshLocal().then(()=>{ready=true;}).catch(()=>{message='Could not open local library.';error=true;});
		return()=>{mounted=false;controller?.abort();connection?.close();};
	});
	function notice(text:string,failed=false){if(mounted){message=text;error=failed;}}
	function clearReview(){pendingUpload=undefined;pendingDownload=undefined;pendingTitle='';duplicate=false;allowCopy=false;}
	function disconnect(){
		controller?.abort();const prior=connection;connection=undefined;connected=false;cloud=undefined;clearReview();prior?.close();
		notice('Disconnected. Your local collections are unchanged.');
	}
	async function refreshCloud(){
		if(!connection)throw new Error('Connect first.');
		const current=connection, value=await inventory(current);
		if(mounted && connection===current)cloud=value;
	}
	async function connect(){
		if(busy||connected||!supported)return;
		busy=true;notice('Connecting…');
		try{
			const next=location.origin===SYNC_HOST?directConnection():await connectLocal(()=>{if(mounted){controller?.abort();connection=undefined;connected=false;cloud=undefined;clearReview();notice('Connection closed. Reconnect to continue.');}});
			if(!mounted){next.close();return;}
			connection=next;
			await refreshCloud();
			if(connection!==next)throw new Error('Connection closed.');
			connected=true;notice('Connected. Choose a collection to transfer.');
		}catch(e){disconnect();notice(e instanceof Error?e.message:'Could not connect.',true);}
		finally{busy=false;}
	}
	async function run(task:(signal:AbortSignal)=>Promise<void>){
		if(busy||!connection||!connected)return;
		busy=true;const active=new AbortController();controller=active;
		try{await task(active.signal);}
		catch(e){notice(active.signal.aborted?'Transfer stopped. Retry the same collection to resume.':e instanceof Error?e.message:'Transfer failed.',true);}
		finally{controller=undefined;busy=false;}
	}
	async function chooseUpload(collection:Collection){
		await run(async signal=>{
			clearReview();notice('Preparing selected collection…');
			const prepared=await prepareCollectionTransfer(collection.id);
			signal.throwIfAborted();pendingUpload=prepared;pendingTitle=collection.title;notice('Review before uploading.');
		});
	}
	async function confirmUpload(){
		const prepared=pendingUpload, conn=connection;
		if(!prepared||!conn)return;
		await run(async signal=>{
			notice('Uploading collection…');
			await upload(conn,prepared,(done,total)=>notice('Uploading · '+done+' of '+total+' chunks'),signal);
			clearReview();await refreshCloud();notice('Collection uploaded. Available on your connected devices.');
		});
	}
	async function chooseDownload(item:CloudItem){
		const conn=connection;if(!conn)return;
		await run(async signal=>{
			clearReview();notice('Checking collection…');
			const manifest=await getManifest(conn,item.id);
			signal.throwIfAborted();
			const data=await readCollectionTransfer(manifest,async index=>{
				signal.throwIfAborted();notice('Checking · '+(index+1)+' of '+manifest.hashes.length+' chunks');
				const bytes=await getChunk(conn,item.id,index);signal.throwIfAborted();return bytes;
			});
			await refreshLocal();signal.throwIfAborted();
			duplicate=local.some(c=>c.id!==item.id&&c.fingerprint===data.collections[0].fingerprint);
			pendingDownload=data;notice('Review before adding this collection.');
		});
	}
	async function confirmDownload(){
		const data=pendingDownload;if(!data||duplicate&&!allowCopy)return;
		await run(async signal=>{
			signal.throwIfAborted();
			const result=await restoreCollectionTransfer(data,allowCopy);
			clearReview();await refreshLocal();
			notice(result.restored?'Collection added to your library.':'Collection already exists. Nothing was overwritten.');
		});
	}
</script>
<div class="sync-panel">
	<p class="muted">Transfer selected collections, vocabulary, sentences, series and covers between devices. Reading progress, bookmarks and appearance remain local for now. Cloud copies are private, not end-to-end encrypted.</p>
	<div class="panel">
		<div class="row"><div><h3>Connection</h3><p class="muted">{connected?'Connected':'Disconnected'}</p></div>
			{#if connected}<button type="button" onclick={disconnect}>Disconnect</button>
			{:else}<button class="primary" type="button" disabled={!ready||!supported||busy} onclick={connect}>Connect device</button>{/if}
		</div>
		{#if ready&&!supported}<p>Use the private hosted website or http://localhost:5173/ to connect.</p>{/if}
		{#if cloud}<p class="muted">{format(cloud.usage.live)} / 256 MiB · {cloud.collections.length} cloud collections</p>{/if}
		{#if busy&&connected}<button type="button" onclick={()=>controller?.abort()} disabled={!controller}>Stop transfer</button>{/if}
		{#if message}{#key message}<p role={error?'alert':'status'}>{message}</p>{/key}{/if}
	</div>
	{#if pendingUpload}
		<div class="panel review" aria-label="Review upload">
			<h3>Upload this collection?</h3>
			<p dir="auto">{pendingTitle}</p><p>{format(pendingUpload.manifest.bytes)} · Cloud copy will persist. No cloud delete or replacement in this version.</p>
			<div class="actions"><button type="button" disabled={busy} onclick={clearReview}>Cancel</button><button class="primary" type="button" disabled={busy} onclick={confirmUpload}>Confirm upload</button></div>
		</div>
	{:else if pendingDownload}
		<div class="panel review" aria-label="Review download">
			<h3>Add to library?</h3><p dir="auto">{pendingDownload.collections[0].title}</p>
			<p>{pendingDownload.collections[0].counts.vocabulary} vocabulary entries · {pendingDownload.collections[0].counts.sentence} sentences</p>
			{#if duplicate}<label class="check"><input type="checkbox" bind:checked={allowCopy} disabled={busy}/> A matching collection exists. Keep an independent copy.</label>{/if}
			<div class="actions"><button type="button" disabled={busy} onclick={clearReview}>Cancel</button><button class="primary" type="button" disabled={busy||duplicate&&!allowCopy} onclick={confirmDownload}>Add collection</button></div>
		</div>
	{/if}
	<div class="lists">
		<section class="panel" aria-label="Local collections"><h3>On this device</h3>
			{#if ready && !local.length}<p class="muted">No collections yet.</p>{/if}
			{#each local as c (c.id)}
				<div class="item"><div><strong dir="auto">{c.title}</strong><small>{c.counts.vocabulary} words</small></div>
					{#if cloud?.collections.some(item=>item.id===c.id)}<small>In cloud</small>
					{:else}<button type="button" disabled={!connected||busy||!!pendingUpload||!!pendingDownload} onclick={()=>chooseUpload(c)}>Upload</button>{/if}
				</div>
			{/each}
		</section>
		<section class="panel" aria-label="Cloud collections"><div class="row"><h3>Cloud library</h3><button type="button" disabled={!connected||busy||!!pendingUpload||!!pendingDownload} onclick={()=>run(async()=>{await refreshCloud();notice('Cloud library refreshed.');})}>Refresh</button></div>
			{#if !connected}<p class="muted">Connect to see available collections.</p>
			{:else if !cloud?.collections.length}<p class="muted">No cloud collections yet.</p>{/if}
			{#each cloud?.collections??[] as c (c.id)}
				{@const existing=local.find(item=>item.id===c.id)}
				<div class="item"><div><strong dir="auto">{existing?.title??'Collection '+c.id.slice(0,8)}</strong><small>{format(c.bytes)}{existing?' · On this device':''}</small></div>
					{#if !existing}<button type="button" disabled={busy||!!pendingUpload||!!pendingDownload} onclick={()=>chooseDownload(c)}>Review</button>{/if}
				</div>
			{/each}
			<p class="muted">Review a cloud-only collection to see its verified title before adding it.</p>
		</section>
	</div>
</div>
<style>
	.sync-panel,.panel,.lists{display:grid;gap:16px;min-width:0}
	.panel{border:1px solid var(--border);border-radius:var(--panel-radius);background:var(--surface);padding:16px;align-content:start}
	h3{font:500 1.3rem/1.3 var(--serif);margin:0}
	p,small{margin:0;line-height:1.5;overflow-wrap:anywhere}
	.row,.item,.actions{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
	.item{border-top:1px solid var(--border);padding-top:12px}
	.item>div{flex:1;min-width:0;display:grid;gap:4px;overflow-wrap:anywhere}
	.item strong{font-weight:500}
	button{min-height:var(--touch-target)}
	.actions{justify-content:end}
	.check{display:flex;align-items:center;gap:8px}
	.check input{flex:none}
	@media(min-width:72rem){.lists{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>

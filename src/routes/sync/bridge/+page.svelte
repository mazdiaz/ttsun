<script lang="ts">
	import { onMount } from 'svelte';
	import Brand from '$lib/ui/Brand.svelte';
	import { SYNC_HOST, SYNC_LOCAL, executeSync, validCommand } from '$lib/collections/sync-transport';
	let eligible = $state(false);
	let approved = $state(false);
	let message = $state('Open this page using Connect device in local Ttsun.');
	let approve: () => void = () => {};
	let disconnect: () => void = () => {};
	onMount(()=>{
		const opener=window.opener,nonce=location.hash.slice(1);
		if(location.origin!==SYNC_HOST||!opener||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(nonce))return;
		const controller=new AbortController();
		let seq=0,busy=false,closed=false;
		const timer=setTimeout(()=>end('Connection expired. Open a new connection.'),30*60*1000);
		eligible=true;message='Approve only a connection you started in local Ttsun.';
		function end(text:string){
			if(closed)return;
			closed=true;approved=false;eligible=false;message=text;clearTimeout(timer);controller.abort();
			opener.postMessage({version:1,nonce,type:'closed'},SYNC_LOCAL);
		}
		approve=()=>{
			if(closed||approved||!eligible)return;
			approved=true;message='Connected. Return to local Ttsun and keep this window open.';
			opener.postMessage({version:1,nonce,type:'ready'},SYNC_LOCAL);
		};
		disconnect=()=>end('Disconnected.');
		async function receive(event:MessageEvent){
			const v=event.data;
			if(closed||!approved||busy||event.source!==opener||event.origin!==SYNC_LOCAL||!v||v.version!==1||v.nonce!==nonce||v.type!=='request'||v.seq!==seq+1||!validCommand(v.command))return;
			seq=v.seq;busy=true;
			let result:Record<string,unknown>={version:1,nonce,type:'result',seq,ok:false};
			try { result={...result,ok:true,value:await executeSync(v.command,controller.signal)}; }
			catch(e){result.error=e instanceof Error ? e.message.slice(0,240) : 'Cloud request failed.';}
			finally{busy=false;if(!closed)opener.postMessage(result,SYNC_LOCAL);}
		}
		function leave(){end('Disconnected.');}
		window.addEventListener('message',receive);window.addEventListener('pagehide',leave);
		return()=>{window.removeEventListener('message',receive);window.removeEventListener('pagehide',leave);leave();};
	});
</script>
<svelte:head><title>Connect device · Ttsun</title></svelte:head>
<main>
	<Brand />
	<h1 class="heading">Connect your device</h1>
	<p class="muted">This connection allows local Ttsun to read your private cloud library and upload only collections you explicitly choose. No login tokens are transferred. Close this window to disconnect.</p>
	{#key message}<p role="status">{message}</p>{/key}
	{#if eligible && !approved}<button class="primary" type="button" onclick={()=>approve()}>Approve connection</button>{/if}
	{#if approved}<button type="button" onclick={()=>disconnect()}>Disconnect</button>{/if}
</main>
<style>
	main{max-width:36rem;margin:3rem auto;padding:0 var(--gutter);display:grid;gap:24px}
	p{margin:0;line-height:1.6}
	button{min-height:var(--touch-target);justify-self:start}
</style>

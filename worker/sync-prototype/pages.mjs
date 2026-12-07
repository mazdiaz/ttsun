import { HOST, LOCAL, PATH, FIXTURE, validId, validMessage } from './protocol.mjs';

// Each document has a fresh CSP nonce. No inline event handlers, external
// scripts, embedded frames, storage reads, Jiten requests or library access.
function page(title, markup, run, connect) {
	const nonce=crypto.randomUUID();
	const script='const HOST='+JSON.stringify(HOST)+', LOCAL='+JSON.stringify(LOCAL)+', PATH='+JSON.stringify(PATH)+', FIXTURE='+JSON.stringify(FIXTURE)+';\nconst validId='+validId.toString()+';\nconst validMessage='+validMessage.toString()+';\n('+run.toString()+')();';
	return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+title+'</title><style nonce="'+nonce+'">body{font:16px system-ui;background:#F5F3EE;color:#292D2A;max-width:640px;margin:48px auto;padding:0 20px}h1{font:500 28px Georgia,serif}button{font:inherit;min-height:44px;padding:8px 16px;margin:4px 4px 4px 0;color:inherit;background:#FDFCF9;border:1px solid #DCD8CF;border-radius:8px}button:disabled{opacity:.5}pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:16px;background:#FDFCF9;border:1px solid #DCD8CF;border-radius:8px}</style><main><h1>'+title+'</h1>'+markup+'</main><script nonce="'+nonce+'">'+script+'</script></html>',{
		headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src "+connect+"; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}
	});
}
function localRun() {
	const connect=document.getElementById('connect'), send=document.getElementById('send'), status=document.getElementById('status');
	if(location.origin!==LOCAL) {connect.disabled=true;status.textContent='Wrong local origin.';return;}
	let popup=null, nonce=null, phase='idle', timer;
	function finish(message) {clearTimeout(timer);phase='finished';send.disabled=true;connect.disabled=false;status.textContent=message;popup=null;nonce=null;}
	connect.addEventListener('click',()=>{
		if(phase==='waiting'||phase==='ready'||phase==='sent') return;
		nonce=crypto.randomUUID();
		popup=window.open(HOST+'/#'+nonce,'_blank');
		if(!popup){finish('Popup blocked. Allow the popup, then try again.');return;}
		phase='waiting';connect.disabled=true;send.disabled=true;status.textContent='Approve the connection in the protected window.';
		timer=setTimeout(()=>finish('Connection expired. Open a new connection.'),120000);
	});
	window.addEventListener('message',event=>{
		if(phase==='waiting' && validMessage(event,popup,HOST,nonce,'ready')){
			phase='ready';send.disabled=false;status.textContent='Connected. Send the fixed sample when ready.';
		} else if(phase==='sent' && validMessage(event,popup,HOST,nonce,'result')){
			const r=event.data;
			if(r.ok===true && Number.isSafeInteger(r.revision) && r.revision>=1 && r.revision<=32) finish('Sample stored. Cloud revision '+r.revision+'.');
			else finish('Sample not stored. Check the protected window for details.');
		}
	});
	send.addEventListener('click',()=>{
		if(phase!=='ready'||!popup||popup.closed){finish('Connection closed. Reconnect.');return;}
		phase='sent';send.disabled=true;
		popup.postMessage({version:1,nonce,type:'sample',fixture:FIXTURE},HOST);
		status.textContent='Sending fixed sample…';
	});
}
function hostedRun() {
	const approve=document.getElementById('approve'), read=document.getElementById('read'), status=document.getElementById('status');
	if(location.origin!==HOST){approve.disabled=true;read.disabled=true;status.textContent='Wrong hosted origin.';return;}
	const nonce=location.hash.slice(1), opener=window.opener;
	let phase='waiting', timer;
	const eligible=!!opener && validId(nonce);
	approve.disabled=!eligible;
	if(!eligible) status.textContent='Open from the localhost diagnostic to connect. You can still check the stored sample here.';
	const get=async()=>{
		const r=await fetch(PATH,{headers:{'X-Ttsun-Sync':'prototype-v1'},credentials:'same-origin',redirect:'error',cache:'no-store'});
		if(!r.ok) throw Error('Could not read sample ('+r.status+').');
		const v=await r.json();
		if(!Number.isSafeInteger(v.revision)||v.revision<0||v.revision>32||v.fixture!==(v.revision?FIXTURE:null)) throw Error('Invalid sample response.');
		return v;
	};
	read.addEventListener('click',async()=>{
		try {const v=await get();status.textContent=v.fixture?'Fixed sample available. Cloud revision '+v.revision+'.':'No sample stored yet.';}
		catch {status.textContent='Could not read sample. Check your login.';}
	});
	approve.addEventListener('click',()=>{
		if(!eligible||phase!=='waiting') return;
		phase='ready';approve.disabled=true;
		opener.postMessage({version:1,nonce,type:'ready'},LOCAL);
		status.textContent='Approved. Return to localhost and send the fixed sample.';
		timer=setTimeout(()=>{if(phase==='ready'){phase='finished';status.textContent='Connection expired. Reopen from localhost.';}},120000);
	});
	window.addEventListener('message',async event=>{
		if(phase!=='ready'||!validMessage(event,opener,LOCAL,nonce,'sample')||
			event.data.fixture!==FIXTURE||Object.keys(event.data).length!==4) return;
		phase='sending';clearTimeout(timer);
		let result={version:1,nonce,type:'result',ok:false};
		try {
			const current=await get();
			const r=await fetch(PATH,{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',headers:{'X-Ttsun-Sync':'prototype-v1','Content-Type':'application/json'},body:JSON.stringify({revision:current.revision,operationId:nonce,fixture:FIXTURE})});
			if(!r.ok){status.textContent='Sample write rejected ('+r.status+').';}
			else {
				const v=await r.json();
				if(!Number.isSafeInteger(v.revision)||v.revision<1||v.revision>32||v.fixture!==FIXTURE) throw Error('Invalid sample response.');
				result={...result,ok:true,revision:v.revision};
				status.textContent='Sample stored. Cloud revision '+v.revision+'. Open this URL on another authenticated device to check it.';
			}
		} catch {status.textContent='Sample request failed. Check login or connection.';}
		finally {phase='finished';opener.postMessage(result,LOCAL);}
	});
}
export const localPage=()=>page('Ttsun sync diagnostic — localhost','<p>Synthetic sample only. This page never reads your local library.</p><button id="connect">Connect to protected preview</button><button id="send" disabled>Send sample</button><pre id="status" role="status">Not connected.</pre>',localRun,"'none'");
export const hostedPage=()=>page('Ttsun sync diagnostic — protected preview','<p>Approve only a connection you started yourself. Only the fixed test sample is accepted. No personal data or tokens cross this connection.</p><button id="approve" disabled>Approve connection</button><button id="read">Check stored sample</button><pre id="status" role="status">Waiting for approval.</pre>',hostedRun,"'self'");

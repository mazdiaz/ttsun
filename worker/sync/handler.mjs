import { checkAccess } from '../access.mjs';
import { CHUNK_BYTES, uuid, validManifest } from './protocol.mjs';
const HOST='https://phase8-acceptance-ttsun.mazdiaz.workers.dev';
const PREFIX='/api/sync/v1';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const reply=(status,data)=>Response.json(data,{status,headers});
async function bounded(request,max){
	if(!request.body||Number(request.headers.get('Content-Length'))>max)throw Error('size');
	const reader=request.body.getReader();
	const buffer=new Uint8Array(max);
	let size=0;
	try {
		for(;;){
			const {done,value}=await reader.read();
			if(done)break;
			if(size+value.byteLength>max)throw Error('size');
			buffer.set(value,size);size+=value.byteLength;
		}
		return buffer.buffer.slice(0,size);
	}catch(error){await reader.cancel().catch(()=>{});throw error;}
	finally{reader.releaseLock();}
}
export async function handleLibrarySync(request,env,ctx,keyFetch=fetch){
	const url=new URL(request.url);
	// Intentionally unavailable until the reviewed private preview is enabled.
	if(url.origin!==HOST||url.search)return reply(404,{code:'not-found'});
	if(env.LIBRARY_SYNC_ENABLED!=='collection-transfer-v1')return reply(404,{code:'sync-disabled'});
	if(await checkAccess(request,env,ctx,keyFetch)!=='ok')return reply(403,{code:'access-required'});
	if(request.headers.get('X-Ttsun-Sync')!=='collection-v1'||
		(request.headers.has('Origin')&&request.headers.get('Origin')!==HOST)||
		(request.headers.has('Sec-Fetch-Site')&&request.headers.get('Sec-Fetch-Site')!=='same-origin'))return reply(403,{code:'same-origin-required'});
	const method=request.method;
	const parts=url.pathname.startsWith(PREFIX+'/')?url.pathname.slice(PREFIX.length+1).split('/'):[];
	let action,args=[];
	if(parts.length===1&&parts[0]==='collections'&&method==='GET')action='list';
	else if(parts.length===1&&parts[0]==='begin'&&method==='POST'){
		let manifest;
		try {
			if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')??''))throw Error('type');
			manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(request,8192)));
		}catch{return reply(400,{code:'invalid-manifest'});}
		if(!validManifest(manifest))return reply(400,{code:'invalid-manifest'});
		action='begin';args=[manifest];
	}else if(parts.length===2&&uuid(parts[0])){
		if(parts[1]==='manifest'&&method==='GET'){action='manifest';args=[parts[0]];}
		else if(parts[1]==='commit'&&method==='POST'){
			// Workers may expose a zero-length POST as a non-null stream.
			// Accept only zero actual bytes, including an empty stream.
			try{if(request.body)await bounded(request,0);}
			catch{return reply(400,{code:'invalid-commit-body'});}
			action='commit';args=[parts[0]];
		}
	}else if(parts.length===3&&uuid(parts[0])&&parts[1]==='chunks'&&/^(0|[1-9][0-9]?)$/.test(parts[2])){
		const index=Number(parts[2]);
		if(index>=64)return reply(404,{code:'not-found'});
		if(method==='GET'){action='get';args=[parts[0],index];}
		else if(method==='PUT'){
			let bytes;
			try{
				if(request.headers.get('Content-Type')!=='application/octet-stream')throw Error('type');
				bytes=await bounded(request,CHUNK_BYTES);
			}catch{return reply(400,{code:'invalid-chunk'});}
			action='put';args=[parts[0],index,bytes];
		}
	}
	if(!action)return reply(404,{code:'not-found'});
	try {
		const store=env.LIBRARY_SYNC.getByName('private-library-v1');
		const {status,...value}=await store[action](...args);
		if(action==='get'&&status===200)return new Response(value.bytes,{status,headers:{...headers,'Content-Type':'application/octet-stream'}});
		return reply(status,value);
	}catch{return reply(503,{code:'sync-unavailable'});}
}

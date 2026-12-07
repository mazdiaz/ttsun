import { TRANSFER_CHUNK_BYTES, MAX_TRANSFER_BYTES, type TransferManifest } from './transfer';

export const SYNC_HOST = 'https://phase8-acceptance-ttsun.mazdiaz.workers.dev';
export const SYNC_LOCAL = 'http://localhost:5173';
export const SYNC_BRIDGE = '/sync/bridge/';
const API = '/api/sync/v1/';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export type CloudItem = { id: string; bytes: number };
export type CloudInventory = { collections: CloudItem[]; usage: { live: number; total: number; count: number; staged: number } };
type Command =
	| { kind: 'list' }
	| { kind: 'begin'; manifest: TransferManifest }
	| { kind: 'commit' | 'manifest'; id: string }
	| { kind: 'get'; id: string; index: number }
	| { kind: 'put'; id: string; index: number; bytes: ArrayBuffer };

function record(v: unknown): v is Record<string, unknown> { return !!v && typeof v === 'object' && !Array.isArray(v); }
function integer(v: unknown, min: number, max: number): v is number { return typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max; }
function id(v: unknown): v is string { return typeof v === 'string' && UUID.test(v); }
function manifest(v: unknown): v is TransferManifest {
	return record(v) && Object.keys(v).length === 4 && v.version === 1 && id(v.id) && integer(v.bytes,1,MAX_TRANSFER_BYTES) &&
		Array.isArray(v.hashes) && v.hashes.length === Math.ceil(v.bytes / TRANSFER_CHUNK_BYTES) &&
		v.hashes.every(h => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h));
}
export function validCommand(v: unknown): v is Command {
	if (!record(v)) return false;
	switch (v.kind) {
		case 'list': return Object.keys(v).length === 1;
		case 'begin': return Object.keys(v).length === 2 && manifest(v.manifest);
		case 'commit': case 'manifest': return Object.keys(v).length === 2 && id(v.id);
		case 'get': return Object.keys(v).length === 3 && id(v.id) && integer(v.index,0,63);
		case 'put': return Object.keys(v).length === 4 && id(v.id) && integer(v.index,0,63) &&
			v.bytes instanceof ArrayBuffer && integer(v.bytes.byteLength,1,TRANSFER_CHUNK_BYTES);
		default: return false;
	}
}
const messages: Record<string, string> = {
	'sync-disabled': 'Cloud sync is not enabled on this site yet.',
	'not-found': 'The cloud sync endpoint or collection was not found.',
	'missing-upload': 'The upload stage is missing. Retry the same collection.',
	'invalid-commit-body': 'The cloud rejected the upload completion request.',
	'access-required': 'Sign in to the private Ttsun website again.',
	'same-origin-required': 'The connection could not be authorized.',
	'collection-conflict': 'A different snapshot of this collection already exists in the cloud. Nothing was overwritten.',
	'storage-limit': 'The cloud storage limit was reached.',
	'upload-expired': 'The incomplete upload expired. Start again.',
	'sync-unavailable': 'Cloud sync is temporarily unavailable.',
	'incomplete-upload': 'The upload is incomplete. Try uploading the same collection again.'
};
async function readBounded(response: Response, max: number) {
	if (!response.body || Number(response.headers.get('Content-Length')) > max) throw new Error('Invalid sync response.');
	const reader = response.body.getReader(), bytes = new Uint8Array(max);
	let size = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return bytes.buffer.slice(0, size);
			if (size + value.byteLength > max) throw new Error('Invalid sync response.');
			bytes.set(value,size); size += value.byteLength;
		}
	} catch (e) { await reader.cancel().catch(() => {}); throw e; }
	finally { reader.releaseLock(); }
}
export async function executeSync(command: Command, signal?: AbortSignal): Promise<unknown> {
	if (!validCommand(command) || location.origin !== SYNC_HOST) throw new Error('Invalid sync connection.');
	const headers: Record<string,string> = { 'X-Ttsun-Sync':'collection-v1' };
	let path: string, method = 'GET', body: BodyInit | undefined;
	switch (command.kind) {
		case 'list': path = 'collections'; break;
		case 'begin': path = 'begin'; method = 'POST'; headers['Content-Type'] = 'application/json'; body = JSON.stringify(command.manifest); break;
		case 'commit': path = command.id + '/commit'; method = 'POST'; break;
		case 'manifest': path = command.id + '/manifest'; break;
		case 'get': path = command.id + '/chunks/' + command.index; break;
		case 'put': path = command.id + '/chunks/' + command.index; method = 'PUT'; headers['Content-Type'] = 'application/octet-stream'; body = command.bytes; break;
	}
	const timeout = AbortSignal.timeout(45000);
	let response: Response;
	try { response = await fetch(API + path, { method, body, headers, credentials:'same-origin', redirect:'error', cache:'no-store', signal: signal ? AbortSignal.any([signal,timeout]) : timeout }); }
	catch { throw new Error('Connection interrupted. Check your network and private-site login.'); }
	if (!response.ok) {
		let code: unknown;
		try { code = JSON.parse(new TextDecoder().decode(await readBounded(response,8192))).code; } catch { /* Never expose raw response. */ }
		throw new Error(typeof code === 'string' && Object.hasOwn(messages,code) ? messages[code] + ' (' + command.kind + ')' : 'Cloud request failed (' + command.kind + ', ' + response.status + ').');
	}
	if (command.kind === 'get') {
		if (response.headers.get('Content-Type') !== 'application/octet-stream') throw new Error('Invalid chunk response.');
		return readBounded(response,TRANSFER_CHUNK_BYTES);
	}
	if (!response.headers.get('Content-Type')?.startsWith('application/json')) throw new Error('Invalid sync response.');
	return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readBounded(response,256*1024)));
}

export interface SyncConnection {
	request(command: Command): Promise<unknown>;
	close(): void;
}
export function directConnection(): SyncConnection {
	const controller = new AbortController();
	return { request: command => executeSync(command,controller.signal), close: () => controller.abort() };
}
export function connectLocal(onClosed: () => void): Promise<SyncConnection> {
	if (location.origin !== SYNC_LOCAL) return Promise.reject(new Error('Use http://localhost:5173/ for local sync.'));
	const nonce = crypto.randomUUID();
	const opened = window.open(SYNC_HOST + SYNC_BRIDGE + '#' + nonce,'_blank');
	if (!opened) return Promise.reject(new Error('Popup blocked. Allow the popup and reconnect.'));
	const popup: Window = opened;
	return new Promise((resolve,reject) => {
		let ready = false, closed = false, sequence = 0;
		let pending: { seq:number; resolve:(v:unknown)=>void; reject:(e:Error)=>void; timer:ReturnType<typeof setTimeout> } | undefined;
		const startup = setTimeout(() => shutdown('Connection approval expired.'),120000);
		const poll = setInterval(() => { if (popup.closed) shutdown('The protected connection was closed.'); },1000);
		function shutdown(reason:string) {
			if(closed) return;
			closed = true; clearTimeout(startup); clearInterval(poll);
			window.removeEventListener('message',receive);
			window.removeEventListener('pagehide',leave);
			if(pending){ clearTimeout(pending.timer); pending.reject(new Error(reason)); pending=undefined; }
			if(!popup.closed) popup.close();
			if(!ready) reject(new Error(reason)); else onClosed();
		}
		function leave(){shutdown('Disconnected.');}
		const connection:SyncConnection = {
			close: leave,
			request(command) {
				if(closed || !ready || popup.closed || pending || !validCommand(command)) return Promise.reject(new Error('Reconnect before trying again.'));
				return new Promise((resolve,reject)=>{
					const seq=++sequence;
					pending={seq,resolve,reject,timer:setTimeout(()=>shutdown('Sync request timed out.'),60000)};
					try { popup.postMessage({version:1,nonce,type:'request',seq,command},SYNC_HOST); }
					catch { shutdown('Could not send the sync request.'); }
				});
			}
		};
		function receive(event:MessageEvent) {
			const v=event.data;
			if(event.source!==popup || event.origin!==SYNC_HOST || !record(v) || v.version!==1 || v.nonce!==nonce) return;
			if(!ready && v.type==='ready') { ready=true; clearTimeout(startup); resolve(connection); return; }
			if(v.type==='closed'){shutdown('The protected connection was closed.');return;}
			if(!ready || v.type!=='result' || !pending || v.seq!==pending.seq) return;
			const current=pending; pending=undefined; clearTimeout(current.timer);
			if(v.ok===true) current.resolve(v.value);
			else current.reject(new Error(typeof v.error==='string' && v.error.length<=240 ? v.error : 'Cloud request failed.'));
		}
		window.addEventListener('message',receive);
		window.addEventListener('pagehide',leave,{once:true});
	});
}
export async function inventory(connection:SyncConnection):Promise<CloudInventory>{
	const v=await connection.request({kind:'list'});
	if(!record(v)||!Array.isArray(v.collections)||v.collections.length>1024||!v.collections.every(c=>record(c)&&id(c.id)&&integer(c.bytes,1,MAX_TRANSFER_BYTES))||
		!record(v.usage)||!integer(v.usage.live,0,256*1024*1024)||!integer(v.usage.total,0,512*1024*1024)||!integer(v.usage.count,0,1024)||!integer(v.usage.staged,0,16))throw new Error('Invalid cloud inventory.');
	return v as CloudInventory;
}
export async function upload(connection:SyncConnection, prepared:Awaited<ReturnType<typeof import('./transfer').prepareCollectionTransfer>>, progress:(done:number,total:number)=>void, signal:AbortSignal){
	const m=prepared.manifest;
	signal.throwIfAborted();
	const start=await connection.request({kind:'begin',manifest:m});
	if(!record(start)||typeof start.committed!=='boolean'||!Array.isArray(start.received)||!start.received.every(i=>integer(i,0,m.hashes.length-1)))throw new Error('Invalid upload receipt.');
	if(start.committed){progress(m.hashes.length,m.hashes.length);return;}
	const received=new Set(start.received);
	progress(received.size,m.hashes.length);
	for(let i=0;i<m.hashes.length;i++){
		signal.throwIfAborted();
		if(received.has(i))continue;
		const bytes=await prepared.chunk(i);
		signal.throwIfAborted();
		await connection.request({kind:'put',id:m.id,index:i,bytes});
		received.add(i);progress(received.size,m.hashes.length);
	}
	signal.throwIfAborted();
	const result=await connection.request({kind:'commit',id:m.id});
	if(!record(result)||result.committed!==true)throw new Error('Upload not confirmed.');
}
export async function getManifest(connection:SyncConnection,collectionId:string){
	const result=await connection.request({kind:'manifest',id:collectionId});
	if(!record(result)||!manifest(result.manifest)||result.manifest.id!==collectionId)throw new Error('Invalid cloud manifest.');
	return result.manifest;
}
export async function getChunk(connection:SyncConnection,collectionId:string,index:number){
	const value=await connection.request({kind:'get',id:collectionId,index});
	if(!(value instanceof ArrayBuffer)||value.byteLength>TRANSFER_CHUNK_BYTES)throw new Error('Invalid cloud chunk.');
	return value;
}

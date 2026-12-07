// Version 1 immutable collection transfer. No remote deletion or update.
export const CHUNK_BYTES=256*1024;
export const MAX_COLLECTION_BYTES=16*1024*1024;
export const MAX_LIVE_BYTES=256*1024*1024;
export const MAX_TOTAL_BYTES=512*1024*1024;
export const MAX_COLLECTIONS=1024;
export const MAX_STAGED=16;
export const STAGE_TTL=24*60*60*1000;
export const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
export const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
export function validManifest(v){
	return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===4&&
		v.version===1&&uuid(v.id)&&Number.isSafeInteger(v.bytes)&&v.bytes>0&&v.bytes<=MAX_COLLECTION_BYTES&&
		Array.isArray(v.hashes)&&v.hashes.length===Math.ceil(v.bytes/CHUNK_BYTES)&&v.hashes.every(digest);
}
export function chunkSize(manifest,index){
	return Number.isSafeInteger(index)&&index>=0&&index<manifest.hashes.length
		? Math.min(CHUNK_BYTES,manifest.bytes-index*CHUNK_BYTES):0;
}
export async function sha256(bytes){
	const digest=await crypto.subtle.digest('SHA-256',bytes);
	return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
export function canonicalManifest(v){
	return JSON.stringify({version:1,id:v.id,bytes:v.bytes,hashes:v.hashes});
}

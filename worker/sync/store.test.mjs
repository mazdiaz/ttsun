import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { LibraryStore } from './store.mjs';
import { CHUNK_BYTES, STAGE_TTL, sha256 } from './protocol.mjs';
import { handleLibrarySync } from './handler.mjs';
function setup(limits){
	const db=new DatabaseSync(':memory:');
	const sql={exec(query,...params){
		const stmt=db.prepare(query);
		const bound=params.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);
		if(/^\s*SELECT/i.test(query)){
			const rows=stmt.all(...bound).map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,v instanceof Uint8Array?v.buffer.slice(v.byteOffset,v.byteOffset+v.byteLength):v])));
			return {one:()=>rows[0],toArray:()=>rows};
		}
		stmt.run(...bound);
	}};
	let now=1000;
	const store=new LibraryStore(sql,fn=>{db.exec('BEGIN');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}},()=>now,limits);
	return {db,store,advance:()=>{now+=STAGE_TTL+1;}};
}
async function sample(chunks,id=crypto.randomUUID()){
	return {version:1,id,bytes:chunks.reduce((n,c)=>n+c.byteLength,0),hashes:await Promise.all(chunks.map(sha256))};
}
const bytes=text=>new TextEncoder().encode(text).buffer;
test('incomplete collections are hidden, chunks verified, commits immutable and retries idempotent',async()=>{
	const {db,store}=setup();
	try{
		const chunks=[new Uint8Array(CHUNK_BYTES).buffer,bytes('日本語')],m=await sample(chunks);
		assert.equal(store.begin(m).status,200);
		assert.equal(store.list().collections.length,0);
		assert.equal(store.manifest(m.id).status,404);
		assert.equal(store.get(m.id,0).status,404);
		assert.equal(store.commit(m.id).code,'incomplete-upload');
		assert.equal((await store.put(m.id,1,bytes('wrong'))).code,'chunk-mismatch');
		assert.equal((await store.put(m.id,1,chunks[1])).status,200);
		assert.deepEqual(store.begin(m).received,[1]);
		assert.equal((await store.put(m.id,1,chunks[1])).replay,true);
		assert.equal((await store.put(m.id,0,chunks[0])).status,200);
		assert.equal(store.commit(m.id).status,200);
		assert.equal(store.commit(m.id).replay,true);
		assert.equal(store.begin(m).committed,true);
		assert.equal(store.list().collections.length,1);
		assert.deepEqual(store.manifest(m.id).manifest,m);
		assert.deepEqual(new Uint8Array(store.get(m.id,1).bytes),new Uint8Array(chunks[1]));
		assert.equal(store.begin(await sample([bytes('different')],m.id)).code,'collection-conflict');
	}finally{db.close();}
});
test('storage quotas reserve staged bytes and expire only incomplete uploads',async()=>{
	const {db,store,advance}=setup({live:12,total:16,count:2,staged:2});
	try{
		const a=bytes('12345678'),m=await sample([a]);
		const b=bytes('abcdefgh'),n=await sample([b]);
		assert.equal(store.begin(m).status,200);
		assert.equal(store.begin(n).status,200);
		assert.equal(store.begin(await sample([bytes('x')])).status,507);
		await store.put(m.id,0,a);
		await store.put(n.id,0,b);
		assert.equal(store.commit(m.id).status,200);
		assert.equal(store.commit(n.id).status,507);
		advance();
		assert.equal(store.begin(await sample([bytes('x')])).status,200);
		assert.equal(store.manifest(m.id).status,200);
		assert.equal(store.commit(n.id).status,404);
		assert.equal(store.usage().live,8);
	}finally{db.close();}
});
test('private transfer API is disabled by default, bounded and rejects unauthorized requests before storage',async()=>{
	const {db,store}=setup();let calls=0;
	const env={LIBRARY_SYNC_ENABLED:'collection-transfer-v1',POLICY_AUD:'test-aud',LIBRARY_SYNC:{getByName(){calls++;return store;}}};
	const ctx={access:{aud:'test-aud',getIdentity:async()=>({email:'fixture@example.test'})}};
	const host='https://phase8-acceptance-ttsun.mazdiaz.workers.dev';
	const req=(path,method='GET',body,extra={})=>new Request(host+'/api/sync/v1/'+path,{method,body,headers:{'X-Ttsun-Sync':'collection-v1',...extra}});
	const a=bytes('日本語'),m=await sample([a]),json={'Content-Type':'application/json'};
	try{
		const disabled=await handleLibrarySync(req('collections'),{},ctx);
		assert.equal(disabled.status,404);
		assert.equal((await disabled.json()).code,'sync-disabled');
		assert.equal((await handleLibrarySync(req('collections'),env,{})).status,403);
		assert.equal((await handleLibrarySync(req('collections?x=1'),env,ctx)).status,404);
		assert.equal((await handleLibrarySync(req('collections','GET',undefined,{Origin:'http://localhost:5173'}),env,ctx)).status,403);
		assert.equal((await handleLibrarySync(req('begin','POST','x'.repeat(8193),json),env,ctx)).status,400);
		assert.equal((await handleLibrarySync(req('begin','POST',JSON.stringify({...m,extra:true}),json),env,ctx)).status,400);
		assert.equal((await handleLibrarySync(req(m.id+'/chunks/0','PUT',new Uint8Array(CHUNK_BYTES+1),{'Content-Type':'application/octet-stream'}),env,ctx)).status,400);
		assert.equal(calls,0);
		assert.equal((await handleLibrarySync(req('begin','POST',JSON.stringify(m),json),env,ctx)).status,200);
		assert.equal((await handleLibrarySync(req(m.id+'/chunks/0','PUT',a,{'Content-Type':'application/octet-stream'}),env,ctx)).status,200);
		const nonempty=await handleLibrarySync(req(m.id+'/commit','POST','x'),env,ctx);
		assert.equal(nonempty.status,400);
		assert.equal((await nonempty.json()).code,'invalid-commit-body');
		assert.equal(store.list().collections.length,0);
		const empty=req(m.id+'/commit','POST',new Uint8Array(0));
		assert.ok(empty.body);
		assert.equal((await handleLibrarySync(empty,env,ctx)).status,200);
		assert.equal((await handleLibrarySync(req(m.id+'/commit','POST'),env,ctx)).status,200);
		const response=await handleLibrarySync(req(m.id+'/chunks/0'),env,ctx);
		assert.equal(response.status,200);
		assert.equal(response.headers.get('Cache-Control'),'no-store');
		assert.equal(response.headers.get('Access-Control-Allow-Origin'),null);
		assert.deepEqual(new Uint8Array(await response.arrayBuffer()),new Uint8Array(a));
	}finally{db.close();}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { HOST, LOCAL, PATH, FIXTURE, validMessage, MAX_OPERATIONS } from './protocol.mjs';
import { SampleStore } from './store.mjs';
import { handleSample } from './handler.mjs';
import { localPage,hostedPage } from './pages.mjs';
function setup(){
	const db=new DatabaseSync(':memory:');
	const sql={exec(query,...params){
		const stmt=db.prepare(query);
		if(/^\s*SELECT/i.test(query)) return {one:()=>stmt.get(...params),toArray:()=>stmt.all(...params)};
		stmt.run(...params);
	}};
	const store=new SampleStore(sql,fn=>{db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}});
	return {db,store};
}
const op=(revision=0)=>({revision,operationId:crypto.randomUUID(),fixture:FIXTURE});
test('fixed sample storage is persistent, bounded, atomic and revision checked',()=>{
	const {db,store}=setup();
	try {
		assert.deepEqual(store.read(),{revision:0,fixture:null});
		const first=op();
		assert.equal(store.write(first).revision,1);
		assert.equal(store.write(first).replay,true);
		assert.equal(store.write(op()).code,'stale-revision');
		assert.equal(store.write({...first,revision:1}).code,'operation-conflict');
		assert.equal(store.write({...op(1),title:'private'}).status,400);
		for(let i=1;i<MAX_OPERATIONS;i++) assert.equal(store.write(op(i)).revision,i+1);
		assert.equal(store.write(op(MAX_OPERATIONS)).status,507);
		assert.equal(store.read().revision,MAX_OPERATIONS);
		assert.equal(db.prepare('SELECT COUNT(*) AS n FROM receipts').get().n,MAX_OPERATIONS);
	} finally {db.close();}
});
test('prototype is off by default and rejects unauthorized, cross-origin and arbitrary data',async()=>{
	const {db,store}=setup();
	let routed=0;
	const env={SYNC_PROTOTYPE:'synthetic-only-v1',POLICY_AUD:'test-aud',SYNC_SAMPLE:{getByName(name){assert.equal(name,'isolated-synthetic-v1');routed++;return store;}}};
	const ctx={access:{aud:'test-aud',getIdentity:async()=>({email:'fixture@example.test'})}};
	const request=(path=PATH,opts={})=>new Request(HOST+path,{...opts,headers:{'X-Ttsun-Sync':'prototype-v1',...opts.headers}});
	const write=(data=op(),headers={})=>request(PATH,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(data)});
	try {
		assert.equal((await handleSample(request(),{...env,SYNC_PROTOTYPE:'disabled'},ctx)).status,404);
		assert.equal((await handleSample(new Request('https://unrelated.example'+PATH),env,ctx)).status,404);
		assert.equal((await handleSample(request(),env,{})).status,403);
		assert.equal((await handleSample(request('/',{method:'POST'}),env,ctx)).status,405);
		assert.equal((await handleSample(request(PATH+'?anything=1'),env,ctx)).status,404);
		assert.equal((await handleSample(request('/?synthetic-login-query=1'),env,{})).status,403);
		const landing=await handleSample(request('/?synthetic-login-query=1'),env,ctx);
		assert.equal(landing.status,200);
		assert.match(landing.headers.get('Content-Type'),/text\/html/);
		assert.doesNotMatch(await landing.text(),/synthetic-login-query/);
		assert.equal((await handleSample(request('/?synthetic-login-query=1',{method:'POST'}),env,ctx)).status,405);
		assert.equal((await handleSample(write(op(),{Origin:LOCAL}),env,ctx)).status,403);
		assert.equal((await handleSample(write(op(),{'Sec-Fetch-Site':'cross-site'}),env,ctx)).status,403);
		assert.equal((await handleSample(new Request(HOST+PATH),env,ctx)).status,403);
		assert.equal((await handleSample(write({...op(),fixture:'other'}),env,ctx)).status,400);
		assert.equal((await handleSample(write({...op(),extra:'x'.repeat(600)}),env,ctx)).status,400);
		assert.equal(routed,0);
		const response=await handleSample(write(),env,ctx);
		assert.equal(response.status,200);
		assert.equal(response.headers.get('Access-Control-Allow-Origin'),null);
		assert.equal(response.headers.get('Cache-Control'),'no-store');
		assert.equal((await response.json()).revision,1);
		assert.equal((await (await handleSample(request(),env,ctx)).json()).fixture,FIXTURE);
	} finally{db.close();}
});
test('bridge checks exact source, origin, nonce, version and message type',()=>{
	const source={},nonce=crypto.randomUUID();
	const event={source,origin:LOCAL,data:{version:1,nonce,type:'sample',fixture:FIXTURE}};
	assert.equal(validMessage(event,source,LOCAL,nonce,'sample'),true);
	for(const invalid of [{...event,source:{}},{...event,origin:HOST},{...event,data:{...event.data,nonce:crypto.randomUUID()}},{...event,data:{...event.data,version:2}},{...event,data:{...event.data,type:'ready'}}]) assert.equal(validMessage(invalid,source,LOCAL,nonce,'sample'),false);
	assert.equal(validMessage(event,null,LOCAL,nonce,'sample'),false);
});
test('diagnostic pages are standalone, nonce-protected and contain no library access',async()=>{
	for(const page of [localPage(),hostedPage()]){
		const html=await page.text();
		assert.match(page.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/);
		assert.match(html,/Synthetic sample only|fixed test sample/);
		assert.doesNotMatch(html,/indexedDB|localStorage|CF_Authorization|JITEN_API_KEY/);
		const script=html.match(/<script nonce="[^"]+">([\s\S]+)<\/script>/)[1];
		assert.doesNotThrow(()=>new Function(script));
	}
});

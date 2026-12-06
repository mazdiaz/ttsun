import test from 'node:test';
import assert from 'node:assert/strict';
import {handleJiten} from './jiten.mjs';

const origin='https://private.example';
const ctx={access:{aud:'test-aud',getIdentity:async()=>({email:'owner@example.com'})}};
const request=(path,opts={})=>new Request(origin+'/api/jiten'+path,{...opts,headers:{'X-Ttsun-Request':'1',...opts.headers}});
const csv={format:2,downloadType:1,order:1,minFrequency:0,maxFrequency:0,excludeKana:false,excludeMatureMasteredBlacklisted:false,excludeAllTrackedWords:false,excludeExampleSentences:false,startFromKnown:false,minOccurrences:null,maxOccurrences:null,frequencySource:null};
function setup(allowed=true) {
	const calls=[], quotas=[];
	const env={POLICY_AUD:'test-aud',JITEN_QUOTA:{getByName(name){assert.equal(name,'owner');return {async reserve(heavy){quotas.push(heavy);return {allowed,retryAfter:60}}}}}};
	const mock=async(url,init)=>{calls.push({url,init});return new Response(init.method==='POST'?'Word\\n猫':'{"data":{}}',{headers:{'Content-Type':init.method==='POST'?'text/csv':'application/json','Set-Cookie':'upstream=secret'}})};
	return {calls,quotas,env,run:(r,c=ctx)=>handleJiten(r,env,c,mock)};
}
test('unauthenticated and wrong audience requests never reach quota or Jiten',async()=>{
	const s=setup();
	for(const auth of [{},{access:{aud:'other',getIdentity:ctx.access.getIdentity}},{access:{aud:'test-aud',getIdentity:async()=>null}}]) {
		const r=await s.run(request('/123/detail',{headers:{'Cf-Access-Jwt-Assertion':'forged','Cf-Access-Authenticated-User-Email':'owner@example.com'}}),auth);
		assert.equal(r.status,403);
	}
	assert.equal(s.calls.length,0);assert.equal(s.quotas.length,0);
});
test('rejects cross-origin and absent intent header',async()=>{
	const s=setup();
	for(const r of [new Request(origin+'/api/jiten/123/detail'),request('/123/detail',{headers:{Origin:'https://other.example'}}),request('/123/detail',{headers:{'Sec-Fetch-Site':'cross-site'}})]) assert.equal((await s.run(r)).status,403);
	assert.equal(s.calls.length,0);
});
test('only bounded title search and detail allowed; no arbitrary URL or query forwarding',async()=>{
	const s=setup();
	for(const path of ['/123/vocabulary','/123/detail?offset=1&offset=2','/123/detail?url=https://other.example','/0/detail','/get-media-decks?sortBy=filter&offset=0&limit=20','/get-media-decks?titleFilter=test&sortBy=filter&offset=0&limit=200']) assert.equal((await s.run(request(path))).status,400);
	assert.equal(s.calls.length,0);
	const r=await s.run(request('/get-media-decks?titleFilter=猫&sortBy=filter&offset=0&limit=20&mediaType=4'));
	assert.equal(r.status,200);assert.equal(await r.text(),'{"data":{}}');
	assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(r.headers.get('set-cookie'),null);
	assert.equal(r.headers.get('access-control-allow-origin'),null);
	assert.equal(new URL(s.calls[0].url).hostname,'api.jiten.moe');
	assert.equal(s.calls[0].init.redirect,'manual');
	assert.equal((await s.run(request('/123/detail?offset=25'))).status,200);
	assert.deepEqual(s.quotas,[false,false]);
});
test('CSV export accepts exact existing options, rejects unsupported fields and rate limits before fetch',async()=>{
	const s=setup();
	const download=(body)=>request('/123/download',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer private-token','Cookie':'private=secret'},body:JSON.stringify(body)});
	for(const bad of [{...csv,format:3},{...csv,downloadType:6,minOccurrences:99},{...csv,frequencySource:'arbitrary'},{...csv,extra:'field'},{...csv,extra:'x'.repeat(4000)}]) assert.equal((await s.run(download(bad))).status,400);
	assert.equal(s.calls.length,0);
	const r=await s.run(download({...csv,downloadType:6,minOccurrences:5}));
	assert.equal(r.status,200);assert.match(await r.text(),/猫/);assert.deepEqual(s.quotas,[true]);
	assert.equal(s.calls[0].init.headers.Authorization,undefined);assert.equal(s.calls[0].init.headers.Cookie,undefined);
	const blocked=setup(false);const denied=await blocked.run(download(csv));assert.equal(denied.status,429);assert.equal(denied.headers.get('retry-after'),'60');assert.equal(blocked.calls.length,0);
});
test('respects upstream denials, redirects, content types and size limits',async()=>{
	const s=setup();const r=request('/123/detail');
	for(const [upstream,status] of [[new Response('wait',{status:429,headers:{'Retry-After':'30'}}),429],[new Response('denied',{status:403}),403],[new Response(null,{status:302,headers:{Location:'https://other.example'}}),502],[new Response('<html>',{headers:{'Content-Type':'text/html'}}),502],[new Response('{}',{headers:{'Content-Type':'application/json','Content-Length':'3000000'}}),502]]) {
		const result=await handleJiten(r,s.env,ctx,async()=>upstream);assert.equal(result.status,status);
	}
	const oversized=await handleJiten(r,s.env,ctx,async()=>new Response(new Uint8Array(2*1024*1024+1),{headers:{'Content-Type':'application/json'}}));
	await assert.rejects(()=>oversized.arrayBuffer());
});

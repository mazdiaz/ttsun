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


test('Static Assets path verifies real RSA-signed Access assertions without ctx.access',async()=>{
	const s=setup();
	const issuer='https://test-team.cloudflareaccess.com';
	const env={...s.env,ACCESS_ISSUER:issuer};
	const keys=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
	const publicKey={...await crypto.subtle.exportKey('jwk',keys.publicKey),kid:'test-key',alg:'RS256',use:'sig'};
	const enc=(v)=>Buffer.from(JSON.stringify(v)).toString('base64url');
	const now=Math.floor(Date.now()/1000);
	const claims={iss:issuer,aud:['test-aud'],email:'owner@example.com',sub:'owner-id',iat:now-10,exp:now+300,type:'app'};
	async function sign(payload=claims,header={alg:'RS256',kid:'test-key'}) {
		const data=enc(header)+'.'+enc(payload);
		const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',keys.privateKey,new TextEncoder().encode(data));
		return data+'.'+Buffer.from(sig).toString('base64url');
	}
	const keyFetch=async(url,init)=>{
		assert.equal(url,issuer+'/cdn-cgi/access/certs');
		// Model the deployed Workers runtime, which rejects the error mode
		// unless fetch_redirect_error is enabled.
		if(init.redirect==='error') throw new TypeError('Invalid redirect value');
		assert.equal(init.redirect,'manual');
		return Response.json({keys:[publicKey]});
	};
	let fetched=0;
	const upstream=async()=>{fetched++;return Response.json({data:{}});};
	const run=(token,fetchKeys=keyFetch)=>handleJiten(request('/123/detail',{headers:{'Cf-Access-Jwt-Assertion':token,'Cf-Access-Authenticated-User-Email':'forged@example.com'}}),env,{},upstream,fetchKeys);
	const valid=await sign();
	assert.equal((await run(valid)).status,200);
	const [header,payload,signature]=valid.split('.');
	const invalid=[
		'fake.token.value',
		header+'.'+enc({...claims,sub:'tampered'})+'.'+signature,
		await sign({...claims,iss:'https://other.cloudflareaccess.com'}),
		await sign({...claims,aud:['wrong']}),
		await sign({...claims,exp:now-1}),
		await sign({...claims,nbf:now+60}),
		await sign({...claims,iat:now+100}),
		await sign({...claims,email:''}),
		await sign(claims,{alg:'none',kid:'test-key'}),
		await sign(claims,{alg:'RS256',kid:'unknown'})
	];
	for(const token of invalid) {
		const r=await run(token);assert.equal(r.status,403);assert.equal(r.headers.get('X-Ttsun-Error'),'access');
	}
	assert.equal((await run(valid,async()=>{throw new Error('key server unavailable');})).status,403);
	assert.equal((await run(valid,async()=>Response.json({keys:[]}))).status,403);
	// Even a redirect containing a valid matching key must never authorize
	// the request, and its Location must never be fetched.
	for(const status of [301,302,303,307,308]) {
		let keyRequests=0;
		const denied=await run(valid,async(url,init)=>{
			keyRequests++;
			assert.equal(url,issuer+'/cdn-cgi/access/certs');
			assert.equal(init.redirect,'manual');
			return new Response(JSON.stringify({keys:[publicKey]}),{status,headers:{Location:'https://untrusted.example/keys','Content-Type':'application/json'}});
		});
		assert.equal(denied.status,403);
		assert.equal(denied.headers.get('X-Ttsun-Access-Code'),'keys-unavailable');
		assert.equal(keyRequests,1);
	}
	// The cookie is accepted only when its own signature and claims validate.
	const cookieRun=(cookie,header)=>handleJiten(request('/123/detail',{headers:{Cookie:cookie,...(header?{'Cf-Access-Jwt-Assertion':header}:{})}}),env,{},upstream,keyFetch);
	assert.equal((await cookieRun('other=value; CF_Authorization='+valid)).status,200);
	const missing=await cookieRun('other=value');
	assert.equal(missing.headers.get('X-Ttsun-Access-Code'),'missing-token');
	assert.equal((await cookieRun('CF_Authorization='+valid+'; CF_Authorization='+valid)).status,403);
	assert.equal((await cookieRun('CF_Authorization=forged.token.value')).status,403);
	assert.equal((await cookieRun('CF_Authorization='+valid,'invalid.token.value')).status,403);
	assert.equal((await run(await sign({...claims,iss:'https://wrong.cloudflareaccess.com'}))).headers.get('X-Ttsun-Access-Code'),'issuer-mismatch');
	assert.equal((await run(await sign({...claims,aud:['wrong']}))).headers.get('X-Ttsun-Access-Code'),'audience-mismatch');
	assert.equal((await run(valid,async()=>{throw new Error('private error text');})).headers.get('X-Ttsun-Access-Code'),'keys-unavailable');
	assert.equal(fetched,2);
	assert.deepEqual(s.quotas,[false,false]);
});


test('download errors retain safe diagnostic codes without leaking upstream content',async()=>{
	const s=setup();
	const req=()=>request('/123/download',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(csv)});
	for(const [upstream,code,status] of [[new Response('private upstream error',{status:400}),'upstream-http','400'],[new Response('private upstream error',{status:500}),'upstream-http','500'],[new Response(null,{status:307,headers:{Location:'https://untrusted.example/file'}}),'upstream-redirect','307'],[new Response('<html>private content</html>',{headers:{'Content-Type':'text/html'}}),'unexpected-format','200'],[new Response(null,{headers:{'Content-Type':'text/csv'}}),'empty-response','200'],[new Response('Word',{headers:{'Content-Type':'text/csv','Content-Length':'10485761'}}),'response-too-large','200']]) {
		let calls=0;
		const result=await handleJiten(req(),s.env,ctx,async()=>{calls++;return upstream;});
		assert.equal(result.status,502);
		assert.equal(result.headers.get('X-Ttsun-Jiten-Code'),code);
		assert.equal(result.headers.get('X-Ttsun-Upstream-Status'),status);
		assert.equal(result.headers.get('Cache-Control'),'no-store');
		assert.equal(result.headers.get('Location'),null);
		assert.doesNotMatch(await result.text(),/private upstream|private content/);
		assert.equal(calls,1);
	}
	for(const [error,code] of [[new DOMException('internal details','TimeoutError'),'upstream-timeout'],[new DOMException('internal details','AbortError'),'upstream-aborted'],[new TypeError('internal details'),'upstream-connection']]) {
		const result=await handleJiten(req(),s.env,ctx,async()=>{throw error;});
		assert.equal(result.status,502);
		assert.equal(result.headers.get('X-Ttsun-Jiten-Code'),code);
		assert.doesNotMatch(await result.text(),/internal details/);
	}
});


test('optional server-only Jiten API key is confined to authenticated validated CSV exports',async()=>{
	const s=setup();
	const secret='ak_test_fixture_only';
	const env={...s.env,JITEN_API_KEY:secret};
	const req=()=>request('/123/download',{method:'POST',headers:{'Content-Type':'application/json','X-Api-Key':'caller-supplied','Authorization':'Bearer caller-token','Cookie':'caller-cookie'},body:JSON.stringify(csv)});
	const calls=[];
	const upstream=async(url,init)=>{calls.push({url,init});return new Response(init.method==='POST'?'Word\\n猫':'{"data":{}}',{headers:{'Content-Type':init.method==='POST'?'text/csv':'application/json'}});};
	const run=(r,context=ctx,configuration=env,fetcher=upstream)=>handleJiten(r,configuration,context,fetcher);
	assert.equal((await run(req(),{})).status,403);
	assert.equal((await run(request('/123/unapproved',{headers:{'X-Api-Key':'caller'}}))).status,400);
	assert.equal(calls.length,0);
	assert.equal((await run(request('/123/detail',{headers:{'X-Api-Key':'caller'}}))).status,200);
	assert.equal(calls[0].init.headers['X-Api-Key'],undefined);
	const result=await run(req());
	assert.equal(result.status,200);
	assert.doesNotMatch(await result.text(),/ak_test_fixture_only|caller-supplied/);
	assert.equal(calls[1].url,'https://api.jiten.moe/api/media-deck/123/download');
	assert.equal(calls[1].init.headers['X-Api-Key'],secret);
	assert.equal(calls[1].init.headers.Authorization,undefined);
	assert.equal(calls[1].init.headers.Cookie,undefined);
	assert.equal(calls[1].init.redirect,'manual');
	assert.equal(result.headers.get('X-Api-Key'),null);
	assert.equal((await run(req(),ctx,{...env,JITEN_API_KEY:'invalid'})).status,503);
	assert.equal(calls.length,2);
	assert.equal((await run(req(),ctx,s.env)).status,200);
	assert.equal(calls[2].init.headers['X-Api-Key'],undefined);
	for(const status of [307,418,429]) {
		let count=0;
		const rejected=await run(req(),ctx,env,async(url,init)=>{count++;assert.equal(init.headers['X-Api-Key'],secret);assert.equal(init.redirect,'manual');return new Response(secret,{status,headers:{Location:'https://untrusted.example/'}});});
		assert.equal(rejected.status,status===429?429:502);
		assert.equal(count,1);
		assert.equal(rejected.headers.get('Location'),null);
		assert.doesNotMatch(await rejected.text(),/ak_test_fixture_only/);
	}
});

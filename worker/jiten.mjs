// Only the three existing Ttsun import operations are exposed. This module
// has no generic URL forwarding, account API, external cover relay or retries.
import { checkAccess } from './access.mjs';
const PREFIX = '/api/jiten';
const UPSTREAM = 'https://api.jiten.moe/api/media-deck';
const JSON_MAX = 2 * 1024 * 1024;
const CSV_MAX = 10 * 1024 * 1024;
const BODY_MAX = 2048;
const NO_STORE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
function failure(status, message, retryAfter, code, upstreamStatus) {
	return new Response(message, {status,headers:{...NO_STORE,'Content-Type':'text/plain; charset=utf-8',...(retryAfter ? {'Retry-After':String(retryAfter)} : {}),...(code?{'X-Ttsun-Jiten-Code':code}:{}),...(upstreamStatus!==undefined?{'X-Ttsun-Upstream-Status':String(upstreamStatus)}:{})}});
}
function validInt(text, min, max) {
	return typeof text === 'string' && /^\d{1,10}$/.test(text) && Number.isSafeInteger(Number(text)) && Number(text)>=min && Number(text)<=max;
}
function allowedParams(params, allowed) {
	return [...params.keys()].every(key=>allowed.includes(key) && params.getAll(key).length===1);
}
async function readSmallJson(request) {
	if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')??'')) throw new Error('Invalid body');
	if (Number(request.headers.get('Content-Length'))>BODY_MAX || !request.body) throw new Error('Invalid body');
	const reader=request.body.getReader();
	let text='', bytes=0;
	const decoder=new TextDecoder('utf-8',{fatal:true});
	try {
		for (;;) {
			const {done,value}=await reader.read();
			if(done) break;
			bytes+=value.byteLength;
			if(bytes>BODY_MAX) throw new Error('Invalid body');
			text+=decoder.decode(value,{stream:true});
		}
		text+=decoder.decode();
		return JSON.parse(text);
	} catch(error) {
		await reader.cancel().catch(()=>{});
		throw error;
	} finally {reader.releaseLock();}
}
function csvOptions(input) {
	if (!input || typeof input!=='object' || Array.isArray(input)) return;
	const keys=['format','downloadType','order','minFrequency','maxFrequency','excludeKana','excludeMatureMasteredBlacklisted','excludeAllTrackedWords','excludeExampleSentences','startFromKnown','minOccurrences','maxOccurrences','frequencySource'];
	if(Object.keys(input).length!==keys.length || Object.keys(input).some(k=>!keys.includes(k))) return;
	if(input.format!==2 || ![1,2,3].includes(input.order) || typeof input.excludeKana!=='boolean' ||
		input.minFrequency!==0 || input.maxFrequency!==0 || input.excludeMatureMasteredBlacklisted!==false ||
		input.excludeAllTrackedWords!==false || input.excludeExampleSentences!==false || input.startFromKnown!==false ||
		input.maxOccurrences!==null || input.frequencySource!==null ||
		!((input.downloadType===1 && input.minOccurrences===null)||(input.downloadType===6 && [2,5,10].includes(input.minOccurrences)))) return;
	return {format:2,downloadType:input.downloadType,order:input.order,minFrequency:0,maxFrequency:0,excludeKana:input.excludeKana,
		excludeMatureMasteredBlacklisted:false,excludeAllTrackedWords:false,excludeExampleSentences:false,startFromKnown:false,
		minOccurrences:input.minOccurrences,maxOccurrences:null,frequencySource:null};
}
async function planRequest(request, url) {
	const path=url.pathname.slice(PREFIX.length);
	const q=url.searchParams;
	if(request.method==='GET' && path==='/get-media-decks') {
		if(!allowedParams(q,['titleFilter','sortBy','offset','limit','mediaType'])) return;
		const title=q.get('titleFilter')?.trim();
		if(!title || title.length>200 || q.get('sortBy')!=='filter' || q.get('limit')!=='20' || !validInt(q.get('offset'),0,2147483647) ||
			(q.has('mediaType') && !validInt(q.get('mediaType'),1,11))) return;
		const params=new URLSearchParams({titleFilter:title,sortBy:'filter',offset:q.get('offset'),limit:'20'});
		if(q.has('mediaType')) params.set('mediaType',q.get('mediaType'));
		return {url:UPSTREAM+'/get-media-decks?'+params,heavy:false,limit:JSON_MAX};
	}
	const match=path.match(/^\/(\d{1,10})\/(detail|download)$/);
	if(!match || !validInt(match[1],1,2147483647)) return;
	const id=Number(match[1]);
	if(request.method==='GET' && match[2]==='detail') {
		if(!allowedParams(q,['offset']) || (q.has('offset') && !validInt(q.get('offset'),0,2147483647))) return;
		return {url:UPSTREAM+'/'+id+'/detail'+(q.has('offset')?'?offset='+Number(q.get('offset')):''),heavy:false,limit:JSON_MAX};
	}
	if(request.method==='POST' && match[2]==='download' && !url.search) {
		const body=csvOptions(await readSmallJson(request));
		if(body) return {url:UPSTREAM+'/'+id+'/download',heavy:true,limit:CSV_MAX,body};
	}
}
function boundedStream(body, limit) {
	let total=0;
	return body.pipeThrough(new TransformStream({transform(chunk,controller) {
		total+=chunk.byteLength;
		if(total>limit) throw new Error('Jiten response too large');
		controller.enqueue(chunk);
	}}));
}
// Cloudflare-verified native context or a cryptographically verified Access JWT.
export async function handleJiten(request, env, ctx, upstreamFetch=fetch, keyFetch=fetch) {
	const url=new URL(request.url);
	if(!url.pathname.startsWith(PREFIX+'/')) return failure(404,'Not found');
	const access=await checkAccess(request,env,ctx,keyFetch);
	if(access!=='ok') return new Response('Private Ttsun login required.',{status:403,headers:{...NO_STORE,'Content-Type':'text/plain; charset=utf-8','X-Ttsun-Error':'access','X-Ttsun-Access-Code':access}});
	// Custom header forces cross-origin browsers to preflight; no CORS headers
	// are ever issued. Reject cross-site and mismatched Origin explicitly.
	if(request.headers.get('X-Ttsun-Request')!=='1' ||
		(request.headers.has('Origin') && request.headers.get('Origin')!==url.origin) ||
		(request.headers.has('Sec-Fetch-Site') && request.headers.get('Sec-Fetch-Site')!=='same-origin')) return failure(403,'Same-origin request required.');
	let plan;
	try {plan=await planRequest(request,url);} catch {return failure(400,'Invalid Jiten import options.');}
	if(!plan) return failure(400,'Unsupported Jiten request.');
	try {
		// One persisted quota per private deployment, across devices and locations.
		const quota=await env.JITEN_QUOTA.getByName('owner').reserve(plan.heavy);
		if(!quota.allowed) return failure(429,'Private import rate limit reached. Try again later.',quota.retryAfter);
	} catch {return failure(503,'Import rate limiter unavailable. Try again later.');}
	// Optional personal Jiten credential is a server-only preview secret.
	// Attach only to the fixed, validated CSV export operation. Never accept
	// a caller-supplied API key or forward it to other hosts or redirects.
	const apiKey=plan.heavy?env.JITEN_API_KEY:undefined;
	if(apiKey!==undefined && (typeof apiKey!=='string' || !/^ak_[\x21-\x7e]+$/.test(apiKey) || apiKey.length>1024)) return failure(503,'Private Jiten service credential is misconfigured.');
	let response;
	try {
		response=await upstreamFetch(plan.url,{
			method:plan.body?'POST':'GET',redirect:'manual',cache:'no-store',
			signal:AbortSignal.any([request.signal,AbortSignal.timeout(90000)]),
			headers:{Accept:plan.heavy?'text/csv':'application/json',...(plan.body?{'Content-Type':'application/json'}:{}),...(apiKey?{'X-Api-Key':apiKey}:{})},
			...(plan.body?{body:JSON.stringify(plan.body)}:{})
		});
	} catch(error) {
		const code=error?.name==='TimeoutError'?'upstream-timeout':error?.name==='AbortError'?'upstream-aborted':'upstream-connection';
		return failure(502,'Could not connect to Jiten. Try again or import a CSV manually.',undefined,code);
	}
	if(!response.ok) {
		await response.body?.cancel().catch(()=>{});
		if(response.status===429) {
			const retry=response.headers.get('Retry-After');
			return failure(429,'Jiten rate limit reached. Try again later.',retry && /^\d+$/.test(retry)?retry:60);
		}
		if([401,403,404].includes(response.status)) return failure(response.status,'Jiten did not allow or find this request.');
		if(response.status===418) return failure(502,'Jiten declined this download request. Contact Jiten support or use its manual CSV export.',undefined,'upstream-http',418);
		return failure(502,'Jiten returned an error. Try again or import a CSV manually.',undefined,response.status>=300&&response.status<400?'upstream-redirect':'upstream-http',response.status);
	}
	const type=response.headers.get('Content-Type')??'';
	const validType=plan.heavy?/^text\/csv(?:;|$)/i.test(type):/^application\/(?:json|[\w.+-]+\+json)(?:;|$)/i.test(type);
	const invalidResponse=!validType?'unexpected-format':!response.body?'empty-response':Number(response.headers.get('Content-Length'))>plan.limit?'response-too-large':undefined;
	if(invalidResponse) {
		await response.body?.cancel().catch(()=>{});
		return failure(502,'Unexpected or oversized Jiten response.',undefined,invalidResponse,response.status);
	}
	// Forward only a known content type, never cookies, credentials, redirects,
	// upstream cache policy, HTML or arbitrary response headers.
	return new Response(boundedStream(response.body,plan.limit),{status:200,headers:{...NO_STORE,'Content-Type':plan.heavy?'text/csv; charset=utf-8':'application/json; charset=utf-8'}});
}

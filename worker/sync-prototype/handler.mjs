import { checkAccess } from '../access.mjs';
import { HOST, PATH, validWrite } from './protocol.mjs';
import { hostedPage } from './pages.mjs';
const headers = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer'};
const json = (status, value) => Response.json(value,{status,headers});
async function smallJson(request) {
	if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')??'') ||
		Number(request.headers.get('Content-Length'))>512 || !request.body) throw Error('Invalid body');
	const reader=request.body.getReader(), decoder=new TextDecoder('utf-8',{fatal:true});
	let body='', size=0;
	try {
		for (;;) {
			const {value,done}=await reader.read();
			if(done) break;
			size+=value.byteLength;
			if(size>512) throw Error('Invalid body');
			body+=decoder.decode(value,{stream:true});
		}
		return JSON.parse(body+decoder.decode());
	} catch(error) {await reader.cancel().catch(()=>{});throw error;}
	finally {reader.releaseLock();}
}
export async function handleSample(request,env,ctx,keyFetch=fetch) {
	const url=new URL(request.url);
	// No alternate deployment URLs, no production route, no unauthenticated local bypass.
	if(url.origin!==HOST || env.SYNC_PROTOTYPE!=='synthetic-only-v1') return json(404,{code:'not-found'});
	// Access can append a query to the landing page after login. Ignore it;
	// never reflect, parse or persist its contents. API requests remain exact.
	if(!['/',PATH].includes(url.pathname) || (url.pathname===PATH && url.search)) return json(404,{code:'not-found'});
	if(await checkAccess(request,env,ctx,keyFetch)!=='ok') return json(403,{code:'access-required'});
	if(url.pathname==='/') {
		if(request.method!=='GET') return json(405,{code:'method'});
		return hostedPage();
	}
	if(!['GET','POST'].includes(request.method)) return json(405,{code:'method'});
	if(request.headers.get('X-Ttsun-Sync')!=='prototype-v1' ||
		(request.headers.has('Origin') && request.headers.get('Origin')!==HOST) ||
		(request.headers.has('Sec-Fetch-Site') && request.headers.get('Sec-Fetch-Site')!=='same-origin')) return json(403,{code:'same-origin-required'});
	let data;
	if(request.method==='POST') {
		try {data=await smallJson(request);} catch {return json(400,{code:'invalid-sample'});}
		if(!validWrite(data)) return json(400,{code:'invalid-sample'});
	}
	try {
		const store=env.SYNC_SAMPLE.getByName('isolated-synthetic-v1');
		if(request.method==='GET') return json(200,await store.read());
		const {status,...result}=await store.write(data);
		return json(status,result);
	} catch {return json(503,{code:'prototype-unavailable'});}
}

import { prepareCover } from '$lib/collections/cover-image';
import type { CoverImage, JitenSeries } from '$lib/collections/database';

// Public Jiten API, explicitly selected titles only. Local development uses
// direct requests; Cloudflare-hosted Ttsun uses its owner-authenticated handler.
// No API key, automatic retries, background fetching, or original media files.
const API = 'https://api.jiten.moe/api/media-deck';
const MAX_BYTES = 10 * 1024 * 1024;
export const JITEN_MEDIA_TYPES = [
	{value:0,label:'All media'}, {value:1,label:'Anime'}, {value:2,label:'Drama'},
	{value:3,label:'Movie'}, {value:4,label:'Novel'}, {value:5,label:'Non-fiction'},
	{value:6,label:'Video game'}, {value:7,label:'Visual novel'}, {value:8,label:'Web novel'},
	{value:9,label:'Manga'}, {value:10,label:'Audio'}, {value:11,label:'YouTube'}
] as const;
export type JitenDeck = { id:number; title:string; uniqueWords?:number; alternativeTitle?:string; mediaType?:number; childCount?:number; coverUrl?:string };
export type JitenDetail = { deck:JitenDeck; parent?:JitenDeck; children:JitenDeck[]; total:number; nextOffset?:number };
export type JitenSearchPage = { decks:JitenDeck[]; total:number; offset:number; nextOffset?:number };
const PAGE_SIZE = 20;
export function mediaTypeLabel(value:number|undefined) {
	return JITEN_MEDIA_TYPES.find(type=>type.value===value && type.value!==0)?.label;
}
export type JitenOptions = { order:1|2|3; excludeKana:boolean; minimum:0|2|5|10 };
export function jitenUrl(id:number) {
	return 'https://jiten.moe/decks/media/'+id+'/detail';
}
export function parseJitenId(input:string):number {
	const value=input.trim();
	let digits=value;
	if (!/^\d+$/.test(value)) {
		let url:URL;
		try { url=new URL(value); } catch { throw new Error('Paste a Jiten media page URL or numeric deck ID.'); }
		if (url.protocol!=='https:' || url.hostname!=='jiten.moe' || url.port || url.username || url.password) throw new Error('Use a media URL from https://jiten.moe.');
		const match=url.pathname.match(/^\/decks\/media\/(\d+)(?:\/(?:detail|vocabulary|sentences|stats|kanji|watch|history|franchise))?\/?$/);
		if (!match) throw new Error('Open a specific Jiten title and paste its media page URL.');
		digits=match[1];
	}
	const id=Number(digits);
	if (!Number.isSafeInteger(id) || id<1 || id>2147483647) throw new Error('Invalid Jiten deck ID.');
	return id;
}
async function request(path:string, signal:AbortSignal, body?:object) {
	let response:Response;
	const hosted=location.protocol==='https:' && location.hostname.endsWith('.workers.dev');
	try {
		response=await fetch((hosted?'/api/jiten':API)+path,{
			method:body?'POST':'GET', credentials:hosted?'same-origin':'omit', redirect:'error', cache:'no-store', signal,
			headers:{...(hosted?{'X-Ttsun-Request':'1'}:{}),...(body?{'Content-Type':'application/json'}:{})},
			...(body?{body:JSON.stringify(body)}:{})
		});
	} catch (error) {
		if (signal.aborted) throw error;
		throw new Error(hosted
			? 'Could not connect to Jiten. Reload private Ttsun to renew your login or download the CSV manually.'
			: 'Could not connect to Jiten. Its browser access policy may block this Ttsun address. Try localhost or download the CSV from Jiten manually.');
	}
	if (response.status===429) throw new Error('Jiten has limited downloads or requests. Respect its limit and try again later.');
	if (response.status===404) throw new Error('Jiten could not find this title.');
	if (hosted && response.status===403 && response.headers.get('X-Ttsun-Error')==='access') {
		const code=response.headers.get('X-Ttsun-Access-Code')??'unknown';
		const safeCode=/^[a-z-]{1,32}$/.test(code)?code:'unknown';
		throw new Error('Private Ttsun could not verify your login ('+safeCode+'). Sign out and sign in again. If it persists, report this code.');
	}
	if (hosted && response.status===503) throw new Error('The private Jiten service is temporarily unavailable. Try again later or download the CSV manually.');
	if (response.status===401 || response.status===403) throw new Error('Jiten did not allow this request. Download the CSV on Jiten instead.');
	if (hosted && response.status===502) {
		const code=response.headers.get('X-Ttsun-Jiten-Code');
		const status=response.headers.get('X-Ttsun-Upstream-Status');
		const upstream=status && /^\d{3}$/.test(status)?' (Jiten HTTP '+status+')':'';
		const operation=path.endsWith('/download')?'download':path.includes('/detail')?'title details':'search';
		if (status==='418') throw new Error('Jiten '+operation+': the server declined this request (HTTP 418). Do not repeatedly retry; use manual CSV export or contact Jiten support.');
		const messages:Record<string,string> = {
			'upstream-timeout':'Jiten did not respond in time.',
			'upstream-aborted':'The upstream request was interrupted.',
			'upstream-connection':'The private Worker could not connect to Jiten.',
			'upstream-redirect':'Jiten returned a redirect that Ttsun cannot follow.',
			'upstream-http':'Jiten rejected the request or encountered an upstream error.',
			'unexpected-format':'Jiten returned an unexpected response format.',
			'empty-response':'Jiten returned no response body.',
			'response-too-large':'The Jiten response exceeds Ttsun’s size limit. Select a smaller export.'
		};
		if(code && Object.hasOwn(messages,code)) throw new Error('Jiten '+operation+': '+messages[code]+upstream+' ['+code+']');
	}
	if (!response.ok) throw new Error('Jiten returned an error ('+response.status+'). Check the title or import options.');
	return response;
}
async function boundedBlob(response:Response,signal:AbortSignal,limit:number) {
	const size=Number(response.headers.get('content-length'));
	if (size>limit) {
		await response.body?.cancel();
		throw new Error('The Jiten response is too large. Choose a smaller export.');
	}
	if (!response.body) throw new Error('Jiten returned an empty response.');
	const reader=response.body.getReader();
	const chunks:Uint8Array<ArrayBuffer>[]=[];
	let total=0;
	try {
		for (;;) {
			signal.throwIfAborted();
			const {done,value}=await reader.read();
			if (done) break;
			total+=value.byteLength;
			if (total>limit) throw new Error('The Jiten response is too large. Choose a smaller export.');
			chunks.push(new Uint8Array(value));
		}
	} catch(error) {
		await reader.cancel().catch(()=>{});
		throw error;
	} finally { reader.releaseLock(); }
	if (!total) throw new Error('Jiten returned an empty response.');
	return new Blob(chunks);
}
function safeInteger(value:unknown): value is number {
	return typeof value==='number' && Number.isSafeInteger(value) && value>=0;
}
// Only Jiten's own cover CDN, not arbitrary external image hosts.
function safeCoverUrl(value:unknown):string|undefined {
	if(typeof value!=='string' || value.length>2048) return;
	try {
		const url=new URL(value);
		if(url.protocol!=='https:' || url.hostname!=='cdn.jiten.moe' || url.port || url.username || url.password || !/\.(?:jpe?g|png|webp)$/i.test(url.pathname)) return;
		url.hash=''; url.searchParams.set('width','320');
		return url.href;
	} catch { return; }
}
function parseDeck(value:unknown):JitenDeck|undefined {
	if (!value || typeof value!=='object') return;
	const deck=value as Record<string,unknown>;
	if (!safeInteger(deck.deckId) || deck.deckId===0 || deck.deckId>2147483647) return;
	const names=[deck.originalTitle,deck.englishTitle,deck.romajiTitle].filter((v):v is string=>typeof v==='string'&&!!v.trim()).map(v=>v.trim().slice(0,300));
	if (!names.length) return;
	return {id:deck.deckId,title:names[0],alternativeTitle:names.find(name=>name!==names[0]),uniqueWords:safeInteger(deck.uniqueWordCount)?deck.uniqueWordCount:undefined,mediaType:safeInteger(deck.mediaType)?deck.mediaType:undefined,childCount:safeInteger(deck.childrenDeckCount)?deck.childrenDeckCount:undefined,coverUrl:safeCoverUrl(deck.coverName)};
}
async function readJson(response:Response,signal:AbortSignal):Promise<unknown> {
	const blob=await boundedBlob(response,signal,2*1024*1024);
	try { return JSON.parse(await blob.text()); }
	catch { throw new Error('Jiten returned unrecognized title data.'); }
}
export async function loadJitenDetail(id:number,signal:AbortSignal,offset=0):Promise<JitenDetail> {
	const response=await request('/'+id+'/detail'+(offset?'?offset='+offset:''),signal);
	const data=await readJson(response,signal) as {data?:{mainDeck?:unknown;parentDeck?:unknown;subDecks?:unknown};totalItems?:unknown;currentOffset?:unknown;pageSize?:unknown}|null;
	const main=parseDeck(data?.data?.mainDeck);
	if (!main || main.id!==id) throw new Error('Jiten could not find this title.');
	const raw=data?.data?.subDecks;
	if(raw!==undefined && !Array.isArray(raw)) throw new Error('Jiten returned unrecognized subdecks.');
	const children=(Array.isArray(raw)?raw:[]).map(parseDeck).filter((item):item is JitenDeck=>!!item && item.id!==id);
	const total=safeInteger(data?.totalItems)?data.totalItems:main.childCount??children.length;
	const pageSize=safeInteger(data?.pageSize)&&data.pageSize>0&&data.pageSize<=100?data.pageSize:25;
	if(data?.currentOffset!==undefined && data.currentOffset!==offset) throw new Error('Jiten returned the wrong subdeck page.');
	const next=offset+pageSize;
	return {deck:main,parent:parseDeck(data?.data?.parentDeck),children,total,nextOffset:children.length && next<total?next:undefined};
}
export async function searchJiten(query:string,mediaType:number,offset:number,signal:AbortSignal):Promise<JitenSearchPage> {
	const title=query.trim();
	if (!title || title.length>200) throw new Error('Enter a title of 1–200 characters.');
	if (!safeInteger(offset) || !JITEN_MEDIA_TYPES.some(type=>type.value===mediaType)) throw new Error('Invalid search options.');
	const params=new URLSearchParams({titleFilter:title,sortBy:'filter',offset:String(offset),limit:String(PAGE_SIZE)});
	if (mediaType!==0) params.set('mediaType',String(mediaType));
	const response=await request('/get-media-decks?'+params,signal);
	const result=await readJson(response,signal) as {data?:unknown;totalItems?:unknown;currentOffset?:unknown;pageSize?:unknown}|null;
	if (!result || !Array.isArray(result.data) || !safeInteger(result.totalItems) ||
		result.currentOffset!==offset || !safeInteger(result.pageSize) || result.pageSize<1 || result.pageSize>50 || result.data.length>result.pageSize) {
		throw new Error('Jiten returned unrecognized search results.');
	}
	const decks=result.data.map(parseDeck).filter((deck):deck is JitenDeck=>!!deck);
	const next=offset+result.pageSize;
	return {decks,total:result.totalItems,offset,nextOffset:result.data.length && next<result.totalItems?next:undefined};
}
export async function downloadJitenCsv(deck:JitenDeck,options:JitenOptions,signal:AbortSignal):Promise<File> {
	// DeckFormat.Csv=2, DeckDownloadType.Full=1 / OccurrenceCount=6.
	// DeckOrder: Chronological=1, GlobalFrequency=2, DeckFrequency=3.
	const response=await request('/'+deck.id+'/download',signal,{
		format:2,downloadType:options.minimum?6:1,order:options.order,
		minFrequency:0,maxFrequency:0,excludeKana:options.excludeKana,
		excludeMatureMasteredBlacklisted:false,excludeAllTrackedWords:false,
		excludeExampleSentences:false,startFromKnown:false,
		minOccurrences:options.minimum||null,maxOccurrences:null,frequencySource:null
	});
	if (!/^text\/csv(?:;|$)/i.test(response.headers.get('content-type')??'')) {
		await response.body?.cancel();
		throw new Error('Jiten did not return a CSV. Use its manual CSV download instead.');
	}
	const blob=await boundedBlob(response,signal,MAX_BYTES);
	return new File([blob],deck.title+'.csv',{type:'text/csv'});
}

/** Fetch only a selected title's cover, respecting the browser CORS policy. */
export async function downloadJitenCover(deck:JitenDeck,signal:AbortSignal):Promise<CoverImage|undefined> {
	const url=safeCoverUrl(deck.coverUrl);
	if(!url) return;
	const response=await fetch(url,{credentials:'omit',redirect:'error',signal,referrerPolicy:'no-referrer'});
	if(!response.ok) throw new Error('Cover unavailable.');
	const type=(response.headers.get('content-type')??'').split(';')[0];
	if(!['image/jpeg','image/png','image/webp'].includes(type)) {
		await response.body?.cancel(); throw new Error('Unsupported cover format.');
	}
	const blob=await boundedBlob(response,signal,2*1024*1024);
	const cover=await prepareCover(new File([blob],'cover',{type}));
	signal.throwIfAborted();
	return cover;
}


export function seriesMetadata(deck:JitenDeck,parent?:JitenDeck):JitenSeries|undefined {
	if(parent && parent.id!==deck.id) return {id:parent.id,title:parent.title,partTitle:deck.title};
	if(deck.childCount) return {id:deck.id,title:deck.title};
}
export function seriesTitle(series:JitenSeries|undefined,original:string) {
	if(!series?.partTitle) return original;
	const normal=(value:string)=>value.normalize('NFKC').toLocaleLowerCase();
	return normal(original).startsWith(normal(series.title)) ? original : series.title+' — '+original;
}
/** Try each distinct permitted image once per explicit operation. Parent
 * artwork is a fallback, not a fabricated volume-specific cover. */
export async function preferredCover(deck:JitenDeck,parent:JitenDeck|undefined,signal:AbortSignal,cache=new Map<string,CoverImage|undefined>()) {
	for(const candidate of [deck,parent]) {
		if(!candidate?.coverUrl) continue;
		const key=candidate.coverUrl;
		if(!cache.has(key)) {
			try { cache.set(key,await downloadJitenCover(candidate,AbortSignal.any([signal,AbortSignal.timeout(8000)]))); }
			catch { signal.throwIfAborted(); cache.set(key,undefined); }
		}
		signal.throwIfAborted();
		const image=cache.get(key);
		if(image) return image;
	}
}

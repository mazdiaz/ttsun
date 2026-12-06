// Public Jiten API, one user-selected deck at a time. No key, relay,
// automatic retries, background fetching, or original media files.
const API = 'https://api.jiten.moe/api/media-deck';
const MAX_BYTES = 10 * 1024 * 1024;
export type JitenDeck = { id:number; title:string; uniqueWords?:number };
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
	try {
		response=await fetch(API+path,{
			method:body?'POST':'GET', credentials:'omit', redirect:'error', cache:'no-store', signal,
			...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
		});
	} catch (error) {
		if (signal.aborted) throw error;
		throw new Error('Could not connect to Jiten. Its browser access policy may block this Ttsun address. Try localhost or download the CSV from Jiten manually.');
	}
	if (response.status===429) throw new Error('Jiten has limited downloads or requests. Respect its limit and try again later.');
	if (response.status===404) throw new Error('Jiten could not find this title.');
	if (response.status===401 || response.status===403) throw new Error('Jiten did not allow this request. Download the CSV on Jiten instead.');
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
export async function loadJitenDeck(id:number,signal:AbortSignal):Promise<JitenDeck> {
	const response=await request('/'+id+'/detail',signal);
	const blob=await boundedBlob(response,signal,2*1024*1024);
	let data:unknown;
	try { data=JSON.parse(await blob.text()); } catch { throw new Error('Jiten returned unrecognized title details.'); }
	const main=(data as {data?:{mainDeck?:Record<string,unknown>}})?.data?.mainDeck;
	if (!main || main.deckId!==id) throw new Error('Jiten could not find this title.');
	const title=[main.originalTitle,main.englishTitle,main.romajiTitle].find(v=>typeof v==='string'&&v.trim()) as string|undefined;
	if (!title) throw new Error('Jiten returned a title without a name.');
	const uniqueWords=typeof main.uniqueWordCount==='number'&&Number.isSafeInteger(main.uniqueWordCount)&&main.uniqueWordCount>=0?main.uniqueWordCount:undefined;
	return {id,title:title.trim().slice(0,300),uniqueWords};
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

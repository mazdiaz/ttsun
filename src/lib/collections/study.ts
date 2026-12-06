import { finishTransaction, type Collection, type CollectionsDatabase } from './database';
import { normalize, matchOffsets } from '$lib/reader/search';

export interface StudyEntry {
	index: number;
	word: string;
	reading: string;
	meaning: string;
	sentence: string;
	occurrences: number | undefined;
	furigana: string;
	pitchPositions: string;
	frequency: number | undefined;
}
export const STUDY_PAGE_SIZE = 25;
const column = (headers: string[], names: string[]) => {
	const normalized = headers.map(h => h.trim().toLowerCase().replace(/[ _-]/g, ''));
	for (const name of names) {
		const i = normalized.indexOf(name);
		if (i >= 0) return i;
	}
	return -1;
};

export function studyColumns(headers: string[]) {
	return {
		reading: column(headers, ['readingkana', 'reading', 'kana']),
		furigana: column(headers, ['readingfurigana', 'furigana']),
		pitch: column(headers, ['pitchpositions', 'pitchposition']),
		frequency: column(headers, ['readingfrequency', 'frequencyrank']),
		meaning: column(headers, ['definitions', 'definition', 'meanings', 'meaning', 'gloss']),
		sentence: column(headers, ['examplesentence', 'sentence']),
		occurrences: column(headers, ['occurences', 'occurrences', 'occurrencecount', 'occurencecount', 'occurrence', 'occurence'])
	};
}

export function occurrenceCount(value: string | undefined): number | undefined {
	const text = value?.trim();
	// Do not turn missing, fractional or malformed data into a zero count.
	if (!text || !/^\d+$/.test(text)) return undefined;
	const count = Number(text);
	return Number.isSafeInteger(count) && count >= 0 ? count : undefined;
}

/** Resolve vocabulary entries back to their own source rows, not the deduplicated
 * sentence store. Duplicate words may have different readings and meanings. */
export function readStudyEntries(db: CollectionsDatabase, collection: Collection, indices: number[]) {
	const columns = studyColumns(collection.headers);
	const tx = db.transaction(['vocabulary', 'sourceRows']);
	return finishTransaction(tx, async () => {
		const vocabulary = tx.objectStore('vocabulary');
		const rows = tx.objectStore('sourceRows');
		const entries = await Promise.all(indices.map(index => vocabulary.get([collection.id, index])));
		return Promise.all(entries.map(async (entry) => {
			if (!entry) throw new Error('Study entry is unavailable.');
			const row = await rows.get([collection.id, entry.rowIndex]);
			if (!row) throw new Error('Original CSV row is unavailable.');
			return {
				index: entry.index, word: entry.text,
				reading: row.fields[columns.reading]?.trim() ?? '',
				meaning: row.fields[columns.meaning]?.trim() ?? '',
				sentence: row.fields[columns.sentence]?.trim() ?? '',
				occurrences: occurrenceCount(row.fields[columns.occurrences]),
				furigana: row.fields[columns.furigana]?.trim() ?? '',
				pitchPositions: row.fields[columns.pitch]?.trim() ?? '',
				frequency: occurrenceCount(row.fields[columns.frequency]) || undefined
			};
		}));
	});
}

export async function searchStudy(db: CollectionsDatabase, collection: Collection, query: string, cancelled: () => boolean) {
	const needle = normalize(query.trim());
	const indices: number[] = [];
	for (let start = 0; start < collection.counts.vocabulary; start += 250) {
		if (cancelled()) return undefined;
		const batch = await readStudyEntries(db, collection, Array.from({length:Math.min(250, collection.counts.vocabulary-start)}, (_, i) => start+i));
		if (cancelled()) return undefined;
		for (const entry of batch) {
			if ([entry.word, entry.reading, entry.meaning, entry.sentence.replace(/\*\*([\s\S]*?)\*\*/g,'$1')].some(value => normalize(value).includes(needle))) indices.push(entry.index);
		}
	}
	return indices;
}

export function sentenceParts(sentence: string, word: string) {
	const parts: { text: string; marked: boolean }[] = [];
	const explicit = [...sentence.matchAll(/\*\*([\s\S]*?)\*\*/g)];
	let cursor = 0;
	if (explicit.length) {
		for (const hit of explicit) {
			const start = hit.index!;
			if (start > cursor) parts.push({text: sentence.slice(cursor,start), marked:false});
			parts.push({text:hit[1],marked:true});
			cursor = start + hit[0].length;
		}
	} else {
		for (const hit of matchOffsets(sentence,word)) {
			if (hit.start > cursor) parts.push({text:sentence.slice(cursor,hit.start),marked:false});
			parts.push({text:sentence.slice(hit.start,hit.end),marked:true});
			cursor = hit.end;
		}
	}
	if (cursor < sentence.length) parts.push({text:sentence.slice(cursor),marked:false});
	return parts;
}

export function saveStudyPosition(db: CollectionsDatabase, id: string, index: number, updatedAt: number) {
	const tx = db.transaction('collections','readwrite');
	return finishTransaction(tx, async () => {
		const current = await tx.store.get(id);
		if (!current || !Number.isInteger(index) || index < 0 || index >= current.counts.vocabulary) throw new Error('Study entry is unavailable.');
		if (updatedAt > (current.studyPosition?.updatedAt ?? 0)) {
			current.studyPosition = {index, updatedAt};
			await tx.store.put(current);
		}
	});
}


/** Format flat gloss lists while retaining explicit sense groups.
 * Parenthetical commas are not boundaries. The source CSV is unchanged. */
export function meaningPreview(meaning: string) {
	const text = meaning.trim().replace(/,[^\S\r\n]*(?=[^\s,])/g, ', ');
	const numbered = [...text.matchAll(/(?:^|\s)(?:\d{1,3}[.)]|\(\d{1,3}\))\s+/g)];
	let cut = text.length;
	if (numbered.length >= 2 && numbered[0].index === 0) {
		if (numbered.length > 3) cut = numbered[3].index!;
	} else {
		const breaks = [...text.matchAll(/(?:\r\n|\r|\n|;)\s*/g)].filter(hit => hit.index! + hit[0].length < text.length);
		if (breaks.length >= 3) cut = breaks[2].index!;
		else if (!breaks.length) {
			let depth = 0;
			let commas = 0;
			for (let i = 0; i < text.length; i++) {
				const char = text[i];
				if ('([{（［【'.includes(char)) depth++;
				else if (')]}）］】'.includes(char)) depth = Math.max(0, depth - 1);
				else if (char === ',' && depth === 0 && ++commas === 3 && text.slice(i+1).trim()) {
					cut = i;
					break;
				}
			}
		}
	}
	let preview = text.slice(0,cut).trimEnd();
	const chars = Array.from(preview);
	if (chars.length > 180) {
		preview = chars.slice(0,180).join('');
		const boundary = preview.lastIndexOf(' ');
		if (boundary >= 130) preview = preview.slice(0,boundary);
	}
	return { text: preview, full: text, expandable: preview.length < text.length };
}


export type StudyOrder = 'original' | 'most' | 'least' | 'shuffle';
export const STUDY_ORDERS: ReadonlyArray<{value: StudyOrder; label: string}> = [
	{value:'original',label:'Original CSV order'},
	{value:'most',label:'Most frequent first'},
	{value:'least',label:'Least frequent first'},
	{value:'shuffle',label:'Shuffled'}
];
export const MINIMUM_OCCURRENCES = [0, 2, 5, 10] as const;

/** A bounded, lazy metadata scan. Cache only numeric counts, not full CSV rows. */
export async function readOccurrenceCounts(db: CollectionsDatabase, collection: Collection, cancelled: () => boolean) {
	const column = studyColumns(collection.headers).occurrences;
	const counts = new Map<number, number>();
	if (column < 0) return counts;
	for (let start = 0; start < collection.counts.vocabulary; start += 250) {
		if (cancelled()) return undefined;
		const end = Math.min(start + 250, collection.counts.vocabulary);
		const tx = db.transaction(['vocabulary', 'sourceRows']);
		await finishTransaction(tx, async () => {
			const vocabulary = await tx.objectStore('vocabulary').getAll(IDBKeyRange.bound([collection.id,start],[collection.id,end],false,true));
			const rows = tx.objectStore('sourceRows');
			await Promise.all(vocabulary.map(async entry => {
				const row = await rows.get([collection.id,entry.rowIndex]);
				if (!row) throw new Error('Original CSV row is unavailable.');
				const count = occurrenceCount(row.fields[column]);
				if (count !== undefined) counts.set(entry.index,count);
			}));
		});
		if (cancelled()) return undefined;
	}
	return counts;
}

/** Generate one permutation per Study visit so paging and filters don't reshuffle. */
export function shuffledRanks(count: number) {
	const indices = Array.from({length:count},(_,i)=>i);
	for (let i = count - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i+1));
		[indices[i],indices[j]] = [indices[j],indices[i]];
	}
	const ranks = new Uint32Array(count);
	for (let i = 0; i < count; i++) ranks[indices[i]] = i;
	return ranks;
}

export function orderStudyIndices(indices: number[], order: StudyOrder, minimum: number, counts?: Map<number, number>, ranks?: Uint32Array) {
	const result = minimum > 0 ? indices.filter(index => (counts?.get(index) ?? -1) >= minimum) : [...indices];
	if (order === 'most' || order === 'least') {
		result.sort((a,b) => {
			const x = counts?.get(a), y = counts?.get(b);
			if (x === undefined) return y === undefined ? a-b : 1;
			if (y === undefined) return -1;
			return (order === 'most' ? y-x : x-y) || a-b;
		});
	} else if (order === 'shuffle' && ranks) result.sort((a,b)=>ranks[a]-ranks[b]);
	return result;
}


/** Classify the written target, never its kana reading. NFKC also handles
 * half-width katakana. Keep mixed-script and punctuation-only entries. */
export function isKanaOnly(word: string) {
	const text = word.trim().normalize('NFKC');
	return /^[\p{Script=Hiragana}\p{Script=Katakana}\u3099\u309aー]+$/u.test(text) &&
		/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
}

/** Lazy scan of vocabulary keys/text only; no definitions or source rows. */
export async function readKanaOnlyIndices(db: CollectionsDatabase, collection: Collection, cancelled: () => boolean) {
	const indices = new Set<number>();
	for (let start = 0; start < collection.counts.vocabulary; start += 250) {
		if (cancelled()) return undefined;
		const end = Math.min(start+250,collection.counts.vocabulary);
		const entries = await db.getAll('vocabulary',IDBKeyRange.bound([collection.id,start],[collection.id,end],false,true));
		if (cancelled()) return undefined;
		for (const entry of entries) if (isKanaOnly(entry.text)) indices.add(entry.index);
	}
	return indices;
}

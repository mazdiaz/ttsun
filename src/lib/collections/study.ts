import { finishTransaction, type Collection, type CollectionsDatabase } from './database';
import { normalize, matchOffsets } from '$lib/reader/search';

export interface StudyEntry {
	index: number;
	word: string;
	reading: string;
	meaning: string;
	sentence: string;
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
		meaning: column(headers, ['definitions', 'definition', 'meanings', 'meaning', 'gloss']),
		sentence: column(headers, ['examplesentence', 'sentence'])
	};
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
				sentence: row.fields[columns.sentence]?.trim() ?? ''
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

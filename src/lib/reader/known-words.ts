import { openDB } from 'idb';
import Papa from 'papaparse';
import type { Collection, CollectionsDatabase } from '$lib/collections/database';
import type { ReaderSource } from '$lib/collections/reader-source';
import { occurrenceCount, studyColumns } from '$lib/collections/study';

export const normalizeKnownWord = (word: string) => word.trim().normalize('NFKC');

export async function parseKnownFile(file: File) {
	if (file.size > 10 * 1024 * 1024) throw new Error('Choose a TXT file up to 10 MB.');
	const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
	if (text.includes('\0')) throw new Error('Choose a UTF-8 text file.');
	const parsed = Papa.parse<string[]>(text, { delimiter: '\t', comments: '#', skipEmptyLines: 'greedy' });
	if (parsed.errors.length) throw new Error('Check the quoted fields in this file.');
	if (!parsed.data.length) throw new Error('No words found in this file.');
	return parsed.data;
}

export function extractWords(rows: string[][], column: number) {
	const words = new Set<string>();
	for (const row of rows) {
		const word = normalizeKnownWord(row[column] ?? '');
		if (word) words.add(word);
	}
	return words;
}

async function database() {
	return openDB('ttsun-known-words', 1, {
		upgrade(db) { db.createObjectStore('lists'); }
	});
}

export async function readKnownWords(): Promise<Set<string>> {
	const db = await database();
	try { return await db.get('lists', 'known') ?? new Set<string>(); }
	finally { db.close(); }
}

export async function updateKnownWords(words: Set<string>, replace: boolean) {
	const db = await database();
	try {
		const tx = db.transaction('lists', 'readwrite');
		const next: Set<string> = replace ? new Set() : await tx.store.get('known') ?? new Set();
		for (const word of words) next.add(word);
		await tx.store.put(next, 'known');
		await tx.done;
		return next.size;
	} finally { db.close(); }
}

export async function unknownVocabulary(source: ReaderSource, known: Set<string>) {
	const entries: { index: number; text: string }[] = [];
	for (let start = 0; start < source.counts.vocabulary; start += 1000) {
		const end = Math.min(start + 1000, source.counts.vocabulary);
		const batch = await source.readBatch('vocabulary', start, end);
		if (batch.length !== end - start) throw new Error('Incomplete vocabulary.');
		for (const { index, text } of batch) {
			if (!known.has(normalizeKnownWord(text))) entries.push({ index, text });
		}
	}
	return entries;
}

export interface CollectionKnownStats {
	knownListSize: number;
	totalWords: number;
	knownWords: number;
	unknownWords: number;
	uniqueCoverage: number;
	totalOccurrences?: number;
	knownOccurrences?: number;
	unknownOccurrences?: number;
	occurrenceCoverage?: number;
}

export async function computeCollectionKnownStats(
	database: CollectionsDatabase,
	collection: Collection,
	known?: Set<string>
): Promise<CollectionKnownStats> {
	const knownList = known ?? await readKnownWords();
	const range = IDBKeyRange.bound([collection.id, 0], [collection.id, Infinity]);
	const occCol = studyColumns(collection.headers).occurrences;
	const [vocab, sourceRows] = await Promise.all([
		database.getAll('vocabulary', range),
		occCol >= 0 ? database.getAll('sourceRows', range) : Promise.resolve(undefined)
	]);

	const rowFields = sourceRows
		? new Map(sourceRows.map((row) => [row.rowIndex, row.fields]))
		: undefined;

	let knownWords = 0;
	let unknownWords = 0;
	let totalOccurrences = 0;
	let knownOccurrences = 0;

	for (const entry of vocab) {
		const isKnown = knownList.has(normalizeKnownWord(entry.text));
		if (isKnown) knownWords++;
		else unknownWords++;

		if (occCol >= 0 && rowFields) {
			const count = occurrenceCount(rowFields.get(entry.rowIndex)?.[occCol]);
			if (count !== undefined) {
				totalOccurrences += count;
				if (isKnown) knownOccurrences += count;
			}
		}
	}

	const totalWords = vocab.length;
	const uniqueCoverage = totalWords ? (knownWords / totalWords) * 100 : 0;
	const hasOccurrences = occCol >= 0 && totalOccurrences > 0;

	return {
		knownListSize: knownList.size,
		totalWords,
		knownWords,
		unknownWords,
		uniqueCoverage,
		...(hasOccurrences
			? {
					totalOccurrences,
					knownOccurrences,
					unknownOccurrences: totalOccurrences - knownOccurrences,
					occurrenceCoverage: (knownOccurrences / totalOccurrences) * 100
				}
			: {})
	};
}

export async function computeCollectionsKnownStats(
	database: CollectionsDatabase,
	collections: readonly Collection[],
	known?: Set<string>
): Promise<CollectionKnownStats> {
	const knownList = known ?? await readKnownWords();
	const seenWords = new Set<string>();
	let knownWords = 0;
	let totalOccurrences = 0;
	let knownOccurrences = 0;
	let hasOccurrenceColumn = false;

	for (const collection of collections) {
		const range = IDBKeyRange.bound([collection.id, 0], [collection.id, Infinity]);
		const occCol = studyColumns(collection.headers).occurrences;
		if (occCol >= 0) hasOccurrenceColumn = true;
		const [vocab, sourceRows] = await Promise.all([
			database.getAll('vocabulary', range),
			occCol >= 0 ? database.getAll('sourceRows', range) : Promise.resolve(undefined)
		]);
		const rowFields = sourceRows
			? new Map(sourceRows.map((row) => [row.rowIndex, row.fields]))
			: undefined;

		for (const entry of vocab) {
			const normalized = normalizeKnownWord(entry.text);
			const isKnown = knownList.has(normalized);
			if (normalized && !seenWords.has(normalized)) {
				seenWords.add(normalized);
				if (isKnown) knownWords++;
			}
			if (occCol >= 0 && rowFields) {
				const count = occurrenceCount(rowFields.get(entry.rowIndex)?.[occCol]);
				if (count !== undefined) {
					totalOccurrences += count;
					if (isKnown) knownOccurrences += count;
				}
			}
		}
	}

	const totalWords = seenWords.size;
	const uniqueCoverage = totalWords ? (knownWords / totalWords) * 100 : 0;
	const hasOccurrences = hasOccurrenceColumn && totalOccurrences > 0;

	return {
		knownListSize: knownList.size,
		totalWords,
		knownWords,
		unknownWords: totalWords - knownWords,
		uniqueCoverage,
		...(hasOccurrences
			? {
					totalOccurrences,
					knownOccurrences,
					unknownOccurrences: totalOccurrences - knownOccurrences,
					occurrenceCoverage: (knownOccurrences / totalOccurrences) * 100
				}
			: {})
	};
}

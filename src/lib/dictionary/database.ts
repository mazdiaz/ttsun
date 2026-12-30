import { openDB, unwrap, type DBSchema } from 'idb';
import { normalizeTerm, type DictionaryInfo, type SenseRecord } from './parser';

export interface StoredDictionaryEntry {
	term: string;
	entries: SenseRecord[];
}

interface DictionarySchema extends DBSchema {
	meta: { key: 'info'; value: DictionaryInfo };
	entries: { key: string; value: StoredDictionaryEntry };
}

const DB_NAME = 'ttsun-dictionary';
const DB_VERSION = 1;
const CHUNK_SIZE = 5000;

export function openDictionary() {
	return openDB<DictionarySchema>(DB_NAME, DB_VERSION, {
		upgrade(db) {
			db.createObjectStore('meta');
			db.createObjectStore('entries', { keyPath: 'term' });
		}
	});
}

export async function readDictionaryInfo(): Promise<DictionaryInfo | undefined> {
	const db = await openDictionary();
	try {
		return await db.get('meta', 'info');
	} finally {
		db.close();
	}
}

export async function clearDictionary(): Promise<void> {
	const db = await openDictionary();
	try {
		const tx = db.transaction(['meta', 'entries'], 'readwrite');
		tx.objectStore('meta').delete('info');
		tx.objectStore('entries').clear();
		await tx.done;
	} finally {
		db.close();
	}
}

export async function saveDictionary(
	info: DictionaryInfo,
	terms: Map<string, SenseRecord[]>,
	onProgress?: (saved: number, total: number) => void
): Promise<void> {
	const db = await openDictionary();
	try {
		const clearTx = db.transaction(['meta', 'entries'], 'readwrite');
		clearTx.objectStore('meta').delete('info');
		clearTx.objectStore('entries').clear();
		await clearTx.done;

		const total = terms.size;
		let saved = 0;
		let batch: StoredDictionaryEntry[] = [];

		const flush = async () => {
			if (!batch.length) return;
			const tx = db.transaction('entries', 'readwrite');
			const store = unwrap(tx.objectStore('entries'));
			for (const item of batch) store.put(item);
			await tx.done;
			saved += batch.length;
			batch = [];
			onProgress?.(saved, total);
		};

		for (const [term, entries] of terms) {
			batch.push({ term, entries });
			if (batch.length >= CHUNK_SIZE) await flush();
		}
		await flush();

		await db.put('meta', info, 'info');
	} finally {
		db.close();
	}
}

export interface DictionaryMatch {
	reading: string;
	definition: string;
}

export async function lookupDictionary(
	queries: { key: string; word: string; reading?: string }[]
): Promise<Map<string, DictionaryMatch>> {
	const results = new Map<string, DictionaryMatch>();
	if (!queries.length) return results;

	const db = await openDictionary();
	try {
		const tx = db.transaction('entries', 'readonly');
		const store = tx.objectStore('entries');
		const records = await Promise.all(queries.map((q) => store.get(normalizeTerm(q.word))));
		await tx.done;

		for (let i = 0; i < queries.length; i++) {
			const record = records[i];
			if (!record?.entries.length) continue;
			const wantedReading = queries[i].reading ? normalizeTerm(queries[i].reading!) : '';
			const match = (wantedReading && record.entries.find((e) => normalizeTerm(e.r) === wantedReading)) || record.entries[0];
			results.set(queries[i].key, { reading: match.r, definition: match.d });
		}
		return results;
	} finally {
		db.close();
	}
}

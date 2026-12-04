import { openDB, unwrap, type DBSchema } from 'idb';
import type { DerivedEntry, ParsedImport } from '$lib/importing/csv';
import type { Mode } from '$lib/prototype/fixtures';

export interface Collection {
	id: string;
	title: string;
	filename: string;
	headers: string[];
	fingerprint: string;
	importedAt: number;
	processingVersion: number;
	rowCount: number;
	counts: Record<Mode, number>;
	lastMode: Mode;
}

interface StoredEntry extends DerivedEntry {
	collectionId: string;
}

interface CollectionDatabase extends DBSchema {
	collections: { key: string; value: Collection; indexes: { fingerprint: string } };
	sourceRows: {
		key: [string, number];
		value: { collectionId: string; rowIndex: number; fields: string[] };
	};
	sentences: { key: [string, number]; value: StoredEntry };
	vocabulary: { key: [string, number]; value: StoredEntry };
	positions: {
		key: [string, Mode];
		value: { collectionId: string; mode: Mode; index: number; updatedAt: number };
	};
}

export function openCollections() {
	return openDB<CollectionDatabase>('ttsun', 1, {
		upgrade(database) {
			database.createObjectStore('collections', { keyPath: 'id' }).createIndex('fingerprint', 'fingerprint');
			database.createObjectStore('sourceRows', { keyPath: ['collectionId', 'rowIndex'] });
			database.createObjectStore('sentences', { keyPath: ['collectionId', 'index'] });
			database.createObjectStore('vocabulary', { keyPath: ['collectionId', 'index'] });
			database.createObjectStore('positions', { keyPath: ['collectionId', 'mode'] });
		},
		blocking(_version, _nextVersion, event) {
			(event.target as IDBDatabase).close();
		}
	});
}

export type CollectionsDatabase = Awaited<ReturnType<typeof openCollections>>;

export function findDuplicate(database: CollectionsDatabase, fingerprint: string) {
	return database.getFromIndex('collections', 'fingerprint', fingerprint);
}

export async function commitImport(
	database: CollectionsDatabase,
	result: ParsedImport,
	filename: string,
	fingerprint: string,
	allowCopy: boolean
): Promise<{ type: 'saved' | 'duplicate'; collection: Collection }> {
	const importedAt = Date.now();
	const id = crypto.randomUUID();
	const counts = { sentence: result.sentences.length, vocabulary: result.vocabulary.length };
	const collection: Collection = {
		id,
		title: filename.replace(/\.csv$/i, '').trim() || 'Untitled collection',
		filename,
		headers: result.headers,
		fingerprint,
		importedAt,
		processingVersion: 1,
		rowCount: result.rows.length,
		counts,
		lastMode: counts.sentence > 0 ? 'sentence' : 'vocabulary'
	};

	const transaction = database.transaction(['collections', 'sourceRows', 'sentences', 'vocabulary', 'positions'], 'readwrite');
	try {
		const collections = transaction.objectStore('collections');
		// Recheck within the write transaction so simultaneous imports cannot both save silently.
		const existing = await collections.index('fingerprint').get(fingerprint);
		if (existing && !allowCopy) {
			await transaction.done;
			return { type: 'duplicate', collection: existing };
		}

		// Let request errors bubble to the transaction without allocating a promise for every row.
		unwrap(collections).add(collection);
		const rows = unwrap(transaction.objectStore('sourceRows'));
		const sentences = unwrap(transaction.objectStore('sentences'));
		const vocabulary = unwrap(transaction.objectStore('vocabulary'));
		result.rows.forEach((fields, rowIndex) => rows.add({ collectionId: id, rowIndex, fields }));
		result.sentences.forEach((entry) => sentences.add({ collectionId: id, ...entry }));
		result.vocabulary.forEach((entry) => vocabulary.add({ collectionId: id, ...entry }));
		const positions = unwrap(transaction.objectStore('positions'));
		if (counts.sentence > 0) positions.add({ collectionId: id, mode: 'sentence', index: 0, updatedAt: importedAt });
		positions.add({ collectionId: id, mode: 'vocabulary', index: 0, updatedAt: importedAt });
		await transaction.done;
		return { type: 'saved', collection };
	} catch (error) {
		// A synchronous failure while queuing requests also has to roll back earlier writes.
		try { transaction.abort(); } catch { /* The transaction has already ended. */ }
		await transaction.done.catch(() => {});
		throw error;
	}
}

import { openDB, unwrap, type DBSchema } from 'idb';
import type { DerivedEntry, ParsedImport } from '$lib/importing/csv';
import type { Mode } from '$lib/prototype/fixtures';

export interface Bookmark {
	mode: Mode;
	index: number;
	createdAt: number;
}
export const MAX_BOOKMARKS = 1000;

export interface JitenSeries { id:number; title:string; partTitle?:string; }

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
	lastOpenedAt?: number;
	lastActivityAt?: number;
	hasCover?: true;
	isVolumeCover?: true;
	coverRevision?: number;
	bookmarks?: Bookmark[];
	studyPosition?: { index: number; updatedAt: number };
	jitenDeckId?: number;
	jitenSeries?: JitenSeries;
	mediaType?: number;
}

export interface CoverImage {
	blob: Blob;
	width: number;
	height: number;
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
	covers: { key: string; value: CoverImage & { collectionId: string } };
}

export interface OpenCallbacks {
	blocked?: () => void;
	closed?: () => void;
}

export const BLOCKED_STORAGE = 'Close the other Ttsun tabs to finish updating browser storage.';
export const CLOSED_STORAGE = 'The storage connection closed. Reload Ttsun to continue.';

export function openCollections(callbacks: OpenCallbacks = {}) {
	return openDB<CollectionDatabase>('ttsun', 2, {
		upgrade(database, oldVersion) {
			if (oldVersion === 0) {
				database.createObjectStore('collections', { keyPath: 'id' }).createIndex('fingerprint', 'fingerprint');
				database.createObjectStore('sourceRows', { keyPath: ['collectionId', 'rowIndex'] });
				database.createObjectStore('sentences', { keyPath: ['collectionId', 'index'] });
				database.createObjectStore('vocabulary', { keyPath: ['collectionId', 'index'] });
				database.createObjectStore('positions', { keyPath: ['collectionId', 'mode'] });
			}
			database.createObjectStore('covers', { keyPath: 'collectionId' });
		},
		blocked: callbacks.blocked,
		blocking(_version, _nextVersion, event) {
			(event.target as IDBDatabase).close();
			callbacks.closed?.();
		},
		terminated: callbacks.closed
	});
}

export type CollectionsDatabase = Awaited<ReturnType<typeof openCollections>>;

export async function finishTransaction<T>(
	transaction: { done: Promise<unknown>; abort(): void },
	write: () => T | Promise<T>
): Promise<T> {
	try {
		const result = await write();
		await transaction.done;
		return result;
	} catch (error) {
		// Synchronous failures while queuing requests must also roll back earlier writes.
		try { transaction.abort(); } catch { /* The transaction has already ended. */ }
		await transaction.done.catch(() => {});
		throw error;
	}
}

export function storageError(error: unknown, fallback: string) {
	if (error instanceof DOMException && error.name === 'VersionError') {
		return 'This library was opened by a newer version of Ttsun. Open that version to access it.';
	}
	if (error instanceof DOMException && error.name === 'QuotaExceededError') {
		return `${fallback} The browser storage limit was reached.`;
	}
	return fallback;
}

export function findDuplicate(database: CollectionsDatabase, fingerprint: string) {
	return database.getFromIndex('collections', 'fingerprint', fingerprint);
}

export async function commitImport(
	database: CollectionsDatabase,
	result: ParsedImport,
	filename: string,
	fingerprint: string,
	allowCopy: boolean,
	jitenDeckId?: number,
	cover?: CoverImage,
	jitenSeries?: JitenSeries,
	isVolumeCover?: boolean,
	mediaType?: number
): Promise<{ type: 'saved' | 'duplicate'; collection: Collection }> {
	const importedAt = Date.now();
	const id = crypto.randomUUID();
	const counts = { sentence: result.sentences.length, vocabulary: result.vocabulary.length };
	const collection: Collection = {
		id,
		title: filename.replace(/\.(csv|txt)$/i, '').trim() || 'Untitled collection',
		filename,
		headers: result.headers,
		fingerprint,
		importedAt,
		processingVersion: 1,
		rowCount: result.rows.length,
		counts,
		lastMode: counts.sentence > 0 ? 'sentence' : 'vocabulary',
		...(jitenDeckId !== undefined ? {jitenDeckId} : {}),
		...(jitenSeries ? {jitenSeries} : {}),
		...(mediaType !== undefined ? {mediaType} : {}),
		...(cover ? {hasCover:true as const,coverRevision:importedAt,...(isVolumeCover ? {isVolumeCover:true as const} : {})} : {})
	};

	const transaction = database.transaction(['collections', 'sourceRows', 'sentences', 'vocabulary', 'positions', 'covers'], 'readwrite');
	return finishTransaction(transaction, async () => {
		const collections = transaction.objectStore('collections');
		// Recheck within the write transaction so simultaneous imports cannot both save silently.
		const existing = await collections.index('fingerprint').get(fingerprint);
		if (existing && !allowCopy) {
			return { type: 'duplicate', collection: existing };
		}

		// Let request errors bubble to the transaction without allocating a promise for every row.
		unwrap(collections).add(collection);
		if (cover) unwrap(transaction.objectStore('covers')).add({...cover,collectionId:id});
		const rows = unwrap(transaction.objectStore('sourceRows'));
		const sentences = unwrap(transaction.objectStore('sentences'));
		const vocabulary = unwrap(transaction.objectStore('vocabulary'));
		result.rows.forEach((fields, rowIndex) => rows.add({ collectionId: id, rowIndex, fields }));
		result.sentences.forEach((entry) => sentences.add({ collectionId: id, ...entry }));
		result.vocabulary.forEach((entry) => vocabulary.add({ collectionId: id, ...entry }));
		const positions = unwrap(transaction.objectStore('positions'));
		if (counts.sentence > 0) positions.add({ collectionId: id, mode: 'sentence', index: 0, updatedAt: importedAt });
		positions.add({ collectionId: id, mode: 'vocabulary', index: 0, updatedAt: importedAt });
		return { type: 'saved', collection };
	});
}

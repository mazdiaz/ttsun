import { unwrap } from 'idb';
import { finishTransaction, openCollections, MAX_BOOKMARKS, type Collection, type CollectionsDatabase } from './database';
import { readLibraryPreferences, saveLibraryPreferences, SORT_OPTIONS, DEFAULT_LIBRARY_PREFERENCES } from './library';
import { readReaderPreferences, saveReaderPreferences, DEFAULT_READER_PREFERENCES, THEMES, ORIENTATIONS, JAPANESE_FONTS, FONT_SIZES, FONT_WEIGHTS, LINE_HEIGHTS, ENTRY_SPACINGS, READER_WIDTHS, BATCH_OPTIONS, type ReaderPreferences } from '$lib/reader/preferences';
import type { DerivedEntry } from '$lib/importing/csv';
import type { Mode } from '$lib/prototype/fixtures';

const STORES = ['collections', 'sourceRows', 'sentences', 'vocabulary', 'positions', 'covers'] as const;
export const MAX_BACKUP_BYTES = 128 * 1024 * 1024;
type Row = { collectionId: string; rowIndex: number; fields: string[] };
type Entry = DerivedEntry & { collectionId: string };
type Position = { collectionId: string; mode: Mode; index: number; updatedAt: number };
type EncodedCover = { collectionId: string; width: number; height: number; type: string; base64: string };
type LibraryPreferences = ReturnType<typeof readLibraryPreferences>;
export interface Backup {
	format: 'ttsun-backup';
	version: 1;
	exportedAt: string;
	reader: ReaderPreferences;
	library: LibraryPreferences;
	collections: Collection[];
	sourceRows: Row[];
	sentences: Entry[];
	vocabulary: Entry[];
	positions: Position[];
	covers: EncodedCover[];
}

function requireValid(condition: unknown, message = 'Invalid Ttsun backup.'): asserts condition {
	if (!condition) throw new Error(message);
}
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const string = (v: unknown): v is string => typeof v === 'string';
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const timestamp = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const mode = (v: unknown): v is Mode => v === 'sentence' || v === 'vocabulary';
const choice = (values: readonly unknown[], value: unknown) => values.includes(value);
function encode(bytes: Uint8Array) {
	let value = '';
	for (let i = 0; i < bytes.length; i += 8192) value += String.fromCharCode(...bytes.subarray(i, i + 8192));
	return btoa(value);
}
function decode(value: string, type: string) {
	const raw = atob(value);
	return new Blob([Uint8Array.from(raw, char => char.charCodeAt(0))], { type });
}

export async function exportBackup(collectionId?: string): Promise<Blob> {
	const db = await openCollections();
	try {
		const tx = db.transaction([...STORES]);
		const range = collectionId === undefined ? undefined : IDBKeyRange.bound([collectionId], [collectionId, []], false, true);
		const [collections, sourceRows, sentences, vocabulary, positions, covers] = await finishTransaction(tx, () => Promise.all([
			tx.objectStore('collections').getAll(collectionId), tx.objectStore('sourceRows').getAll(range),
			tx.objectStore('sentences').getAll(range), tx.objectStore('vocabulary').getAll(range),
			tx.objectStore('positions').getAll(range), tx.objectStore('covers').getAll(collectionId)
		]));
		if (collectionId !== undefined) requireValid(collections.length === 1, 'Collection no longer exists.');
		const selected = collectionId !== undefined;
		// A transfer is content-only; ordinary backup exports keep all original data.
		const snapshot = selected ? collections.map(c => {
			const { bookmarks, studyPosition, lastOpenedAt, lastActivityAt, ...content } = c;
			return { ...content, lastMode: (c.counts.sentence ? 'sentence' : 'vocabulary') as Mode };
		}) : collections;
		const result: Backup = {
			format: 'ttsun-backup', version: 1, exportedAt: new Date(selected ? collections[0].importedAt : Date.now()).toISOString(),
			reader: selected ? DEFAULT_READER_PREFERENCES : readReaderPreferences(), library: selected ? DEFAULT_LIBRARY_PREFERENCES : readLibraryPreferences(),
			collections: snapshot, sourceRows, sentences, vocabulary, positions: selected ? [] : positions,
			covers: await Promise.all(covers.map(async ({ blob, ...cover }) => ({
				...cover, type: blob.type, base64: encode(new Uint8Array(await blob.arrayBuffer()))
			})))
		};
		const blob = new Blob([JSON.stringify(result)], { type: 'application/json' });
		requireValid(blob.size <= MAX_BACKUP_BYTES, 'This library exceeds the current 128 MiB backup limit.');
		return blob;
	} finally { db.close(); }
}

export async function readBackup(file: File): Promise<Backup> {
	requireValid(file.size <= MAX_BACKUP_BYTES, 'Choose a backup of 128 MiB or smaller.');
	let raw: unknown;
	try { raw = JSON.parse(await file.text()); } catch { throw new Error('This file is not valid backup JSON.'); }
	requireValid(object(raw) && raw.format === 'ttsun-backup' && raw.version === 1, 'Unsupported Ttsun backup format or version.');
	requireValid(string(raw.exportedAt) && Number.isFinite(Date.parse(raw.exportedAt)));
	requireValid(object(raw.reader) && object(raw.reader.appearance) && object(raw.reader.batchSizes) && object(raw.library));
	const a = raw.reader.appearance, b = raw.reader.batchSizes;
	requireValid((a.orientation === undefined || choice(ORIENTATIONS, a.orientation)) && choice(THEMES, a.theme) && choice(JAPANESE_FONTS, a.font) && choice(FONT_SIZES, a.fontSize) &&
		choice(FONT_WEIGHTS, a.fontWeight) && choice(LINE_HEIGHTS, a.lineHeight) && choice(ENTRY_SPACINGS, a.entrySpacing) &&
		choice(READER_WIDTHS, a.width) && choice(BATCH_OPTIONS, b.sentence) && choice(BATCH_OPTIONS, b.vocabulary));
	const library = raw.library;
	requireValid(SORT_OPTIONS.some(([key]) => key === library.sort));
	requireValid(raw.library.view === 'grid' || raw.library.view === 'list');
	for (const store of STORES) requireValid(Array.isArray(raw[store]), 'Backup is missing library records.');
	const data = raw as unknown as Backup;
	const collections = new Map<string, Collection>();
	for (const c of data.collections) {
		requireValid(object(c) && string(c.id) && c.id.length > 0 && !collections.has(c.id) && string(c.title) &&
			c.title.trim().length > 0 && string(c.filename) && string(c.fingerprint) && c.processingVersion === 1 &&
			integer(c.importedAt) && integer(c.rowCount) && c.rowCount <= 50000 &&
			Array.isArray(c.headers) && c.headers.every(string) && c.headers.includes('Word') &&
			c.headers.every(h => !!h.trim()) && new Set(c.headers).size === c.headers.length &&
			object(c.counts) && integer(c.counts.sentence) && integer(c.counts.vocabulary) &&
			c.counts.sentence <= c.rowCount && c.counts.vocabulary > 0 && c.counts.vocabulary <= c.rowCount &&
			mode(c.lastMode) && c.counts[c.lastMode] > 0 &&
			(c.lastOpenedAt === undefined || timestamp(c.lastOpenedAt)) &&
			(c.lastActivityAt === undefined || timestamp(c.lastActivityAt)) &&
			(c.coverRevision === undefined || integer(c.coverRevision)) && (c.hasCover === undefined || c.hasCover === true));
		if (c.jitenSeries !== undefined) requireValid(object(c.jitenSeries) && integer(c.jitenSeries.id) && c.jitenSeries.id > 0 && c.jitenSeries.id <= 2147483647 && string(c.jitenSeries.title) && c.jitenSeries.title.trim().length > 0 && c.jitenSeries.title.length <= 300 && (c.jitenSeries.partTitle === undefined || (string(c.jitenSeries.partTitle) && c.jitenSeries.partTitle.trim().length > 0 && c.jitenSeries.partTitle.length <= 300)), 'Invalid Jiten series metadata.');
		if (c.jitenDeckId !== undefined) requireValid(integer(c.jitenDeckId) && c.jitenDeckId > 0 && c.jitenDeckId <= 2147483647, 'Invalid Jiten deck ID.');
		if (c.studyPosition !== undefined) requireValid(object(c.studyPosition) && integer(c.studyPosition.index) && c.studyPosition.index < c.counts.vocabulary && timestamp(c.studyPosition.updatedAt), 'Invalid study position.');
		if (c.bookmarks !== undefined) {
			requireValid(Array.isArray(c.bookmarks) && c.bookmarks.length <= MAX_BOOKMARKS, 'Invalid collection bookmarks.');
			const keys = new Set<string>();
			for (const mark of c.bookmarks) {
				requireValid(object(mark) && mode(mark.mode) && integer(mark.index) && mark.index < c.counts[mark.mode] && timestamp(mark.createdAt), 'Invalid bookmark entry.');
				const key = JSON.stringify([mark.mode, mark.index]);
				requireValid(!keys.has(key), 'Duplicate bookmark entry.');
				keys.add(key);
			}
		}
		collections.set(c.id, c);
	}
	const rows = new Map<string, Map<number, Row>>();
	for (const row of data.sourceRows) {
		requireValid(object(row) && string(row.collectionId));
		const c = collections.get(row.collectionId);
		requireValid(c && integer(row.rowIndex) && row.rowIndex < c.rowCount && Array.isArray(row.fields) &&
			row.fields.length === c.headers.length && row.fields.every(string));
		const group = rows.get(c.id) ?? new Map<number, Row>();
		requireValid(!group.has(row.rowIndex));
		group.set(row.rowIndex, row); rows.set(c.id, group);
	}
	for (const c of collections.values()) requireValid((rows.get(c.id)?.size ?? 0) === c.rowCount, 'Backup contains incomplete source rows.');
	for (const [kind, list] of [['sentence', data.sentences], ['vocabulary', data.vocabulary]] as const) {
		const seen = new Map<string, Set<number>>();
		for (const entry of list) {
			requireValid(object(entry) && string(entry.collectionId));
			const c = collections.get(entry.collectionId);
			requireValid(c && integer(entry.index) && entry.index < c.counts[kind] && integer(entry.rowIndex) &&
				rows.get(c.id)?.has(entry.rowIndex) && string(entry.text) && entry.text.length > 0);
			const group = seen.get(c.id) ?? new Set<number>();
			requireValid(!group.has(entry.index)); group.add(entry.index); seen.set(c.id, group);
		}
		for (const c of collections.values()) requireValid((seen.get(c.id)?.size ?? 0) === c.counts[kind], 'Backup contains incomplete reader entries.');
	}
	const positions = new Set<string>();
	for (const p of data.positions) {
		requireValid(object(p) && string(p.collectionId));
		const c = collections.get(p.collectionId);
		requireValid(c && mode(p.mode) && integer(p.index) && p.index < c.counts[p.mode] && timestamp(p.updatedAt));
		const key = JSON.stringify([p.collectionId, p.mode]);
		requireValid(!positions.has(key)); positions.add(key);
	}
	const covers = new Set<string>();
	for (const c of data.covers) {
		requireValid(object(c) && string(c.collectionId) && collections.get(c.collectionId)?.hasCover &&
			!covers.has(c.collectionId) && integer(c.width) && c.width > 0 && c.width <= 320 &&
			integer(c.height) && c.height > 0 && c.height <= 480 &&
			choice(['image/webp', 'image/png', 'image/jpeg'], c.type) && string(c.base64) && c.base64.length <= 2 * 1024 * 1024);
		let image: ImageBitmap | undefined;
		try {
			image = await createImageBitmap(decode(c.base64, c.type));
			requireValid(image.width === c.width && image.height === c.height);
		} catch { throw new Error('Backup contains an invalid cover image.'); }
		finally { image?.close(); }
		covers.add(c.collectionId);
	}
	for (const c of collections.values()) requireValid(!!c.hasCover === covers.has(c.id), 'Backup is missing a cover image.');
	return data;
}

export async function restoreBackup(data: Backup, restorePreferences: boolean, transfer = false, allowIndependentCopy = false) {
	const db: CollectionsDatabase = await openCollections();
	let restored = 0;
	try {
		const tx = db.transaction([...STORES], 'readwrite');
		await finishTransaction(tx, async () => {
			const existing = new Set(await tx.objectStore('collections').getAllKeys());
			const incoming = data.collections.filter(c => !existing.has(c.id));
			if (transfer && !allowIndependentCopy) {
				for (const c of incoming) {
					if (await tx.objectStore('collections').index('fingerprint').get(c.fingerprint)) throw new Error('Matching collection already exists. Review before keeping an independent copy.');
				}
			}
			const ids = new Set(incoming.map(c => c.id));
			restored = ids.size;
			for (const c of data.collections) if (ids.has(c.id)) unwrap(tx.objectStore('collections')).add(c);
			for (const row of data.sourceRows) if (ids.has(row.collectionId)) unwrap(tx.objectStore('sourceRows')).add(row);
			for (const entry of data.sentences) if (ids.has(entry.collectionId)) unwrap(tx.objectStore('sentences')).add(entry);
			for (const entry of data.vocabulary) if (ids.has(entry.collectionId)) unwrap(tx.objectStore('vocabulary')).add(entry);
			for (const p of data.positions) if (ids.has(p.collectionId)) unwrap(tx.objectStore('positions')).add(p);
			for (const c of data.covers) if (ids.has(c.collectionId)) unwrap(tx.objectStore('covers')).add({
				collectionId: c.collectionId, width: c.width, height: c.height, blob: decode(c.base64, c.type)
			});
		});
	} finally { db.close(); }
	let preferencesSaved = !restorePreferences;
	if (restorePreferences) {
		try {
			const a = data.reader.appearance;
			saveReaderPreferences({orientation:a.orientation ?? 'horizontal',theme:a.theme,font:a.font,fontSize:a.fontSize,fontWeight:a.fontWeight,lineHeight:a.lineHeight,entrySpacing:a.entrySpacing,width:a.width},
				{sentence:data.reader.batchSizes.sentence,vocabulary:data.reader.batchSizes.vocabulary});
			preferencesSaved = saveLibraryPreferences({sort:data.library.sort,view:data.library.view});
		} catch { preferencesSaved = false; }
	}
	return { restored, skipped: data.collections.length - restored, preferencesSaved };
}

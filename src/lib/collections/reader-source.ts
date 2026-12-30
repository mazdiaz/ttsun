import { cleanExample } from '$lib/importing/csv';
import { finishTransaction, openCollections, MAX_BOOKMARKS, type Bookmark, type OpenCallbacks } from './database';
import { openPrototypeDatabase, readBatch as readPrototypeBatch } from '$lib/prototype/database';
import { BATCH_SIZE, PAGE_COUNT, type Mode } from '$lib/prototype/fixtures';

export interface ReaderSource {
	counts: Record<Mode, number>;
	title: string;
	lastMode: Mode;
	readBatch(mode: Mode, start: number, end: number): Promise<{ index: number; text: string }[]>;
	readUnknownSentences?(isKnown: (word: string) => boolean): Promise<{ index: number; text: string }[]>;
	readPosition(mode: Mode): Promise<number | undefined>;
	savePosition(mode: Mode, index: number, activityAt: number): Promise<unknown>;
	markOpened?(openedAt: number, selectedMode?: Mode): Promise<void>;
	initialBookmarks?: Bookmark[];
	readBookmarks?(): Promise<Bookmark[]>;
	setBookmark?(mode: Mode, index: number, saved: boolean): Promise<Bookmark[]>;
	close(): void;
}

export async function openReaderSource(collectionId: string | null, callbacks: OpenCallbacks): Promise<ReaderSource | undefined> {
	if (collectionId === null) {
		const database = await openPrototypeDatabase();
		return {
			counts: { sentence: BATCH_SIZE * PAGE_COUNT, vocabulary: BATCH_SIZE * PAGE_COUNT },
			title: 'Compatibility fixture',
			lastMode: 'sentence',
			readBatch: (mode, start, end) => readPrototypeBatch(database, mode, start, end),
			readPosition: (mode) => database.get('positions', mode),
			savePosition: (mode, index) => database.put('positions', index, mode),
			close: () => database.close()
		};
	}

	const database = await openCollections(callbacks);
	try {
		const collection = await database.get('collections', collectionId);
		if (!collection) {
			database.close();
			return undefined;
		}
		return {
			counts: collection.counts,
			title: collection.title,
			lastMode: collection.lastMode,
			initialBookmarks: collection.bookmarks ?? [],
			async readBookmarks() {
				const current = await database.get('collections', collectionId);
				if (!current) throw new Error('Collection not found');
				return current.bookmarks ?? [];
			},
			setBookmark(mode, index, saved) {
				const tx = database.transaction(['collections', 'sentences', 'vocabulary'], 'readwrite');
				return finishTransaction(tx, async () => {
					const store = tx.objectStore('collections');
					const current = await store.get(collectionId);
					if (!current || !Number.isInteger(index) || index < 0 || index >= current.counts[mode]) throw new Error('Entry not found');
					const existing = current.bookmarks ?? [];
					const found = existing.some(item => item.mode === mode && item.index === index);
					if (saved === found) return existing;
					if (saved) {
						if (existing.length >= MAX_BOOKMARKS) throw new Error('This collection has reached the 1,000 bookmark limit.');
						const entry = await tx.objectStore(mode === 'sentence' ? 'sentences' : 'vocabulary').get([collectionId, index]);
						if (!entry) throw new Error('Entry not found');
						current.bookmarks = [...existing, { mode, index, createdAt: Date.now() }];
					} else current.bookmarks = existing.filter(item => item.mode !== mode || item.index !== index);
					await store.put(current);
					return current.bookmarks;
				});
			},
			readBatch(mode, start, end) {
				const range = IDBKeyRange.bound([collectionId, start], [collectionId, end], false, true);
				return database.getAll(mode === 'sentence' ? 'sentences' : 'vocabulary', range);
			},
			async readUnknownSentences(this: ReaderSource, isKnown) {
				const word = collection.headers.indexOf('Word');
				const sentence = collection.headers.indexOf('ExampleSentence');
				// The importer deduplicates examples. Check all source rows for shared targets.
				const keep = new Set<string>();
				const rows = await database.getAll('sourceRows', IDBKeyRange.bound([collectionId, 0], [collectionId, Infinity]));
				for (const { fields } of rows) {
					const text = cleanExample(fields[sentence]);
					if (text && !isKnown(fields[word])) keep.add(text);
				}
				const entries = await this.readBatch('sentence', 0, collection.counts.sentence);
				return entries.filter(entry => keep.has(entry.text)).map(({ index, text }) => ({ index, text }));
			},
			async readPosition(mode) {
				return (await database.get('positions', [collectionId, mode]))?.index;
			},
			markOpened(openedAt, selectedMode) {
				const tx = database.transaction('collections', 'readwrite');
				return finishTransaction(tx, async () => {
					const current = await tx.store.get(collectionId);
					if (!current) throw new Error('Collection not found');
					const newerOpen = openedAt > (current.lastOpenedAt ?? 0);
					const newerSelection = selectedMode && openedAt > (current.lastActivityAt ?? 0);
					if (newerOpen) current.lastOpenedAt = openedAt;
					if (newerSelection) {
						current.lastMode = selectedMode;
						current.lastActivityAt = openedAt;
					}
					if (newerOpen || newerSelection) await tx.store.put(current);
				});
			},
			savePosition(mode, index, activityAt) {
				const tx = database.transaction(['collections', 'positions'], 'readwrite');
				const collections = tx.objectStore('collections');
				const positions = tx.objectStore('positions');
				return finishTransaction(tx, async () => {
					const [current, saved] = await Promise.all([
						collections.get(collectionId), positions.get([collectionId, mode])
					]);
					if (!current) throw new Error('Collection not found');
					const newerPosition = !saved || activityAt > saved.updatedAt;
					const newerActivity = activityAt > (current.lastActivityAt ?? 0);
					if (newerActivity) {
						current.lastMode = mode;
						current.lastActivityAt = activityAt;
					}
					await Promise.all([
						newerPosition && positions.put({ collectionId, mode, index, updatedAt: activityAt }),
						newerActivity && collections.put(current)
					]);
				});
			},
			close: () => database.close()
		};
	} catch (error) {
		database.close();
		throw error;
	}
}

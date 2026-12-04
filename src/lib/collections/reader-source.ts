import { openCollections } from './database';
import { openPrototypeDatabase, readBatch as readPrototypeBatch } from '$lib/prototype/database';
import { BATCH_SIZE, PAGE_COUNT, type Mode } from '$lib/prototype/fixtures';

export interface ReaderSource {
	counts: Record<Mode, number>;
	batchSizes: Record<Mode, number>;
	lastMode: Mode;
	readBatch(mode: Mode, page: number): Promise<{ index: number; text: string }[]>;
	readPosition(mode: Mode): Promise<number | undefined>;
	savePosition(mode: Mode, index: number): Promise<unknown>;
	close(): void;
}

export async function openReaderSource(collectionId: string | null): Promise<ReaderSource | undefined> {
	if (collectionId === null) {
		const database = await openPrototypeDatabase();
		return {
			counts: { sentence: BATCH_SIZE * PAGE_COUNT, vocabulary: BATCH_SIZE * PAGE_COUNT },
			batchSizes: { sentence: BATCH_SIZE, vocabulary: BATCH_SIZE },
			lastMode: 'sentence',
			readBatch: (mode, page) => readPrototypeBatch(database, mode, page),
			readPosition: (mode) => database.get('positions', mode),
			savePosition: (mode, index) => database.put('positions', index, mode),
			close: () => database.close()
		};
	}

	const database = await openCollections();
	try {
		const collection = await database.get('collections', collectionId);
		if (!collection) {
			database.close();
			return undefined;
		}
		const batchSizes = { sentence: 200, vocabulary: 500 };
		return {
			counts: collection.counts,
			batchSizes,
			lastMode: collection.lastMode,
			readBatch(mode, page) {
				const start = (page - 1) * batchSizes[mode];
				const range = IDBKeyRange.bound([collectionId, start], [collectionId, start + batchSizes[mode]], false, true);
				return database.getAll(mode === 'sentence' ? 'sentences' : 'vocabulary', range);
			},
			async readPosition(mode) {
				return (await database.get('positions', [collectionId, mode]))?.index;
			},
			async savePosition(mode, index) {
				const tx = database.transaction(['collections', 'positions'], 'readwrite');
				const collections = tx.objectStore('collections');
				try {
					const current = await collections.get(collectionId);
					if (!current) throw new Error('Collection not found');
					await Promise.all([
						tx.objectStore('positions').put({ collectionId, mode, index, updatedAt: Date.now() }),
						current.lastMode !== mode && collections.put({ ...current, lastMode: mode }),
						tx.done
					]);
				} catch (error) {
					try { tx.abort(); } catch { /* The transaction has already ended. */ }
					await tx.done.catch(() => {});
					throw error;
				}
			},
			close: () => database.close()
		};
	} catch (error) {
		database.close();
		throw error;
	}
}

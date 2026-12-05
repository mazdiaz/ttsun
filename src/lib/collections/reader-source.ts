import { finishTransaction, openCollections, type OpenCallbacks } from './database';
import { openPrototypeDatabase, readBatch as readPrototypeBatch } from '$lib/prototype/database';
import { BATCH_SIZE, PAGE_COUNT, type Mode } from '$lib/prototype/fixtures';

export interface ReaderSource {
	counts: Record<Mode, number>;
	title: string;
	lastMode: Mode;
	readBatch(mode: Mode, start: number, end: number): Promise<{ index: number; text: string }[]>;
	readPosition(mode: Mode): Promise<number | undefined>;
	savePosition(mode: Mode, index: number, activityAt: number): Promise<unknown>;
	markOpened?(openedAt: number, selectedMode?: Mode): Promise<void>;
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
			readBatch(mode, start, end) {
				const range = IDBKeyRange.bound([collectionId, start], [collectionId, end], false, true);
				return database.getAll(mode === 'sentence' ? 'sentences' : 'vocabulary', range);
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

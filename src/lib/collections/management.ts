import { unwrap } from 'idb';
import { finishTransaction, type CollectionsDatabase, type CoverImage } from './database';

export function renameCollection(database: CollectionsDatabase, id: string, title: string) {
	const trimmed = title.trim();
	if (!trimmed) throw new Error('Enter a collection title.');
	const tx = database.transaction('collections', 'readwrite');
	return finishTransaction(tx, async () => {
		const current = await tx.store.get(id);
		if (!current) throw new Error('Collection not found');
		await tx.store.put({ ...current, title: trimmed });
	});
}

export function deleteCollection(database: CollectionsDatabase, id: string) {
	const tx = database.transaction(['collections', 'sourceRows', 'sentences', 'vocabulary', 'positions', 'covers'], 'readwrite');
	return finishTransaction(tx, () => {
		// All compound keys for this collection sort between these two prefixes.
		const range = IDBKeyRange.bound([id], [id, []], false, true);
		unwrap(tx.objectStore('collections')).delete(id);
		unwrap(tx.objectStore('sourceRows')).delete(range);
		unwrap(tx.objectStore('sentences')).delete(range);
		unwrap(tx.objectStore('vocabulary')).delete(range);
		unwrap(tx.objectStore('positions')).delete(range);
		unwrap(tx.objectStore('covers')).delete(id);
	});
}

export function setCover(database: CollectionsDatabase, id: string, image?: CoverImage) {
	const tx = database.transaction(['collections', 'covers'], 'readwrite');
	return finishTransaction(tx, async () => {
		const collections = tx.objectStore('collections');
		const current = await collections.get(id);
		if (!current) throw new Error('Collection not found');
		const covers = tx.objectStore('covers');
		if (image) {
			await Promise.all([covers.put({ ...image, collectionId: id }), collections.put({ ...current, hasCover: true })]);
		} else {
			delete current.hasCover;
			await Promise.all([covers.delete(id), collections.put(current)]);
		}
	});
}

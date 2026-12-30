import { unwrap } from 'idb';
import { finishTransaction, type CollectionsDatabase, type CoverImage, type JitenSeries } from './database';

export function renameCollection(database: CollectionsDatabase, id: string, title: string) {
	const trimmed = title.trim();
	if (!trimmed) throw new Error('Enter a collection title.');
	const tx = database.transaction('collections', 'readwrite');
	return finishTransaction(tx, async () => {
		const current = await tx.store.get(id);
		if (!current) throw new Error('Collection not found');
		const updated = { ...current, title: trimmed };
		await tx.store.put(updated);
		return updated;
	});
}

export function deleteCollection(database: CollectionsDatabase, id: string) {
	return deleteCollections(database,[id]);
}

/** One transaction: either all selected collections and their associated
 * records are deleted, or none are. */
export function deleteCollections(database: CollectionsDatabase, ids: readonly string[]) {
	const unique = [...new Set(ids)];
	if (!unique.length) return Promise.resolve();
	const tx = database.transaction(['collections', 'sourceRows', 'sentences', 'vocabulary', 'positions', 'covers'], 'readwrite');
	return finishTransaction(tx, () => {
		for (const id of unique) {
			// All compound keys for this collection sort between these two prefixes.
			const range = IDBKeyRange.bound([id], [id, []], false, true);
			unwrap(tx.objectStore('collections')).delete(id);
			unwrap(tx.objectStore('sourceRows')).delete(range);
			unwrap(tx.objectStore('sentences')).delete(range);
			unwrap(tx.objectStore('vocabulary')).delete(range);
			unwrap(tx.objectStore('positions')).delete(range);
			unwrap(tx.objectStore('covers')).delete(id);
		}
	});
}

export function setCover(database: CollectionsDatabase, id: string, image?: CoverImage) {
	const tx = database.transaction(['collections', 'covers'], 'readwrite');
	return finishTransaction(tx, async () => {
		const collections = tx.objectStore('collections');
		const current = await collections.get(id);
		if (!current) throw new Error('Collection not found');
		current.coverRevision = (current.coverRevision ?? 0) + 1;
		const covers = tx.objectStore('covers');
		if (image) {
			current.hasCover = true;
			current.isVolumeCover = true;
			await Promise.all([covers.put({ ...image, collectionId: id }), collections.put(current)]);
		} else {
			delete current.hasCover;
			delete current.isVolumeCover;
			await Promise.all([covers.delete(id), collections.put(current)]);
		}
		return current;
	});
}


/** Update only source metadata, automatic title and missing cover. Preserve
 * existing user renames, covers, bookmarks and all derived text/positions. */
export function updateJitenDetails(database:CollectionsDatabase,id:string,deckId:number,sourceTitle:string,series?:JitenSeries,cover?:CoverImage,mediaType?:number) {
	const tx=database.transaction(['collections','covers'],'readwrite');
	return finishTransaction(tx,async()=>{
		const store=tx.objectStore('collections');
		const current=await store.get(id);
		if(!current || current.jitenDeckId!==deckId) throw new Error('Jiten source no longer matches this collection.');
		const oldAuto=current.filename.replace(/\.csv$/i,'').trim();
		if(current.title===oldAuto) current.title=sourceTitle;
		if(series) current.jitenSeries=series;
		else delete current.jitenSeries;
		if(mediaType!==undefined) current.mediaType=mediaType;
		if(cover && !current.hasCover) {
			current.hasCover=true;
			current.coverRevision=(current.coverRevision??0)+1;
			await tx.objectStore('covers').put({...cover,collectionId:id});
		}
		await store.put(current);
		return current;
	});
}

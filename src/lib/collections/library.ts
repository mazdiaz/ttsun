import { finishTransaction, type Collection, type CollectionsDatabase } from './database';

export interface LibraryCollection extends Collection {
	position?: number;
}

export function readLibrary(database: CollectionsDatabase) {
	const tx = database.transaction(['collections', 'positions']);
	return finishTransaction(tx, async () => {
		const records = await tx.objectStore('collections').getAll();
		const positions = tx.objectStore('positions');
		return Promise.all(records.map(async (collection): Promise<LibraryCollection> => ({
			...collection,
			position: (await positions.get([collection.id, collection.lastMode]))?.index
		})));
	});
}

export const SORT_OPTIONS = [
	['imported', 'Last imported'],
	['opened', 'Last opened'],
	['title', 'Title A–Z'],
	['words', 'Most words'],
	['sentences', 'Most sentences']
] as const;

export type LibrarySort = (typeof SORT_OPTIONS)[number][0];
export type LibraryView = 'grid' | 'list';

interface LibraryPreferences {
	sort: LibrarySort;
	view: LibraryView;
}

export const DEFAULT_LIBRARY_PREFERENCES: LibraryPreferences = { sort: 'imported', view: 'grid' };
const KEY = 'ttsun:library-view-v1';
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function readLibraryPreferences(): LibraryPreferences {
	try {
		const saved: Partial<LibraryPreferences> | null = JSON.parse(localStorage.getItem(KEY) ?? 'null');
		return {
			sort: SORT_OPTIONS.find(([value]) => value === saved?.sort)?.[0] ?? 'imported',
			view: saved?.view === 'list' ? 'list' : 'grid'
		};
	} catch {
		return { sort: 'imported', view: 'grid' };
	}
}

export function saveLibraryPreferences(preferences: LibraryPreferences) {
	try {
		localStorage.setItem(KEY, JSON.stringify(preferences));
		return true;
	} catch {
		return false;
	}
}

export function searchLibrary(collections: LibraryCollection[], search: string, includeSeries = true) {
	const query = search.trim().normalize('NFKC').toLocaleLowerCase();
	return collections.filter((collection) =>
		collection.title.normalize('NFKC').toLocaleLowerCase().includes(query) ||
		collection.filename.normalize('NFKC').toLocaleLowerCase().includes(query) ||
		(collection.jitenSeries && (includeSeries ? collection.jitenSeries.title : seriesPartLabel(collection))
			.normalize('NFKC').toLocaleLowerCase().includes(query))
	);
}

export function filterLibrary(collections: LibraryCollection[], search: string, sort: LibrarySort) {
	return searchLibrary(collections, search).sort((a, b) => {
		let order = 0;
		switch (sort) {
			case 'opened': order = (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0); break;
			case 'title': order = collator.compare(a.title, b.title); break;
			case 'words': order = b.counts.vocabulary - a.counts.vocabulary; break;
			case 'sentences': order = b.counts.sentence - a.counts.sentence; break;
		}
		return order || b.importedAt - a.importedAt || a.id.localeCompare(b.id);
	});
}

export function readingProgress(collection: LibraryCollection) {
	const { lastMode, lastOpenedAt, position } = collection;
	const count = collection.counts[lastMode];
	if (!count || position === undefined || (position === 0 && lastOpenedAt === undefined)) return undefined;
	const entry = Math.min(count, position + 1);
	return { entry, count, label: `${lastMode === 'sentence' ? 'Sentences' : 'Vocabulary'} ${entry} / ${count}` };
}


export type ShelfItem = {kind:'book';key:string;collection:LibraryCollection} | {kind:'series';key:string;id:number;title:string;members:LibraryCollection[];cover:LibraryCollection};
export function groupLibrary(collections:LibraryCollection[]):ShelfItem[] {
	const items:ShelfItem[]=[];
	const groups=new Map<number,Extract<ShelfItem,{kind:'series'}>>();
	for(const collection of collections) {
		const series=collection.jitenSeries;
		if(!series) { items.push({kind:'book',key:collection.id,collection}); continue; }
		let group=groups.get(series.id);
		if(!group) {
			group={kind:'series',key:'series:'+series.id,id:series.id,title:series.title,members:[],cover:collection};
			groups.set(series.id,group);items.push(group);
		}
		group.members.push(collection);
	}
	for(const group of groups.values()) {
		group.members.sort((a,b)=>Number(!!a.jitenSeries?.partTitle)-Number(!!b.jitenSeries?.partTitle)||collator.compare(seriesPartLabel(a),seriesPartLabel(b)));
		group.cover=group.members.find(c=>!c.jitenSeries?.partTitle && c.hasCover)??group.members.find(c=>c.hasCover)??group.members[0];
	}
	return items;
}


/** A series header already names the work. Show the actual source part,
 * never an inferred volume number based on its position on the shelf. */
export function seriesPartLabel(collection: LibraryCollection): string {
	const series = collection.jitenSeries;
	if (!series) return collection.title;
	if (!series.partTitle) return 'Whole title';
	const part = series.partTitle.trim();
	const parent = series.title.trim();
	// Some Jiten child titles already contain the parent title.
	if (parent && part.startsWith(parent)) {
		const suffix = part.slice(parent.length).replace(/^[\s:：\-–—・]+/u, '').trim();
		if (suffix) return suffix;
	}
	return part || collection.title;
}

const MEDIA_TYPE_ORDER: Array<{ value: number; label: string }> = [
	{ value: 4, label: 'Novel' },
	{ value: 8, label: 'Web novel' },
	{ value: 9, label: 'Manga' },
	{ value: 1, label: 'Anime' },
	{ value: 7, label: 'Visual novel' },
	{ value: 6, label: 'Video game' },
	{ value: 2, label: 'Drama' },
	{ value: 3, label: 'Movie' },
	{ value: 5, label: 'Non-fiction' },
	{ value: 10, label: 'Audio' },
	{ value: 11, label: 'YouTube' }
];

export type MediaTypeGroup = { key: string; label: string; items: ShelfItem[] };

export function shelfItemMediaType(item: ShelfItem): number | undefined {
	if (item.kind === 'book') return item.collection.mediaType;
	return item.members.find((m) => m.mediaType !== undefined)?.mediaType;
}

export function mediaTypeGroupLabel(value: number | undefined): string {
	return MEDIA_TYPE_ORDER.find((entry) => entry.value === value)?.label ?? 'Other';
}

export function groupByMediaType(items: ShelfItem[]): MediaTypeGroup[] {
	const buckets = new Map<string, { label: string; order: number; items: ShelfItem[] }>();
	for (const item of items) {
		const mediaType = shelfItemMediaType(item);
		const index = MEDIA_TYPE_ORDER.findIndex((entry) => entry.value === mediaType);
		const key = index >= 0 ? String(mediaType) : 'other';
		const label = index >= 0 ? MEDIA_TYPE_ORDER[index].label : 'Other';
		const order = index >= 0 ? index : MEDIA_TYPE_ORDER.length;
		let bucket = buckets.get(key);
		if (!bucket) {
			bucket = { label, order, items: [] };
			buckets.set(key, bucket);
		}
		bucket.items.push(item);
	}
	return [...buckets.entries()]
		.sort(([, a], [, b]) => a.order - b.order)
		.map(([key, bucket]) => ({ key, label: bucket.label, items: bucket.items }));
}

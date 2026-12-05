import type { ReaderSource } from '$lib/collections/reader-source';
import type { Mode } from '$lib/prototype/fixtures';

export type SearchScope = Mode | 'both';
export interface SearchResult { mode: Mode; index: number; text: string }
export const RESULT_LIMIT = 100;
const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase();

// Read bounded batches only when a user submits a query. Never touch the live DOM.
export async function searchCollection(source: ReaderSource, query: string, scope: SearchScope, cancelled: () => boolean) {
	const needle = normalize(query.trim());
	const results: SearchResult[] = [];
	let total = 0;
	if (!needle) return { results, total };
	const modes: Mode[] = scope === 'both' ? ['sentence', 'vocabulary'] : [scope];
	for (const mode of modes) {
		for (let start = 0; start < source.counts[mode]; start += 500) {
			if (cancelled()) return undefined;
			const batch = await source.readBatch(mode, start, Math.min(start + 500, source.counts[mode]));
			if (cancelled()) return undefined;
			for (const entry of batch) {
				if (!normalize(entry.text).includes(needle)) continue;
				total++;
				if (results.length < RESULT_LIMIT) results.push({ mode, index: entry.index, text: entry.text });
			}
		}
	}
	return { results, total };
}

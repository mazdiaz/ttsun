import type { ReaderSource } from '$lib/collections/reader-source';
import type { Mode } from '$lib/prototype/fixtures';

export type SearchScope = Mode | 'both';
export interface SearchResult { mode: Mode; index: number; text: string }
export const RESULT_LIMIT = 100;
export const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase();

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


// Map normalized substring offsets back to the original graphemes. Full-width
// Latin, half-width kana and combining dakuten must not shift the highlight.
export function matchOffsets(text: string, query: string): { start: number; end: number }[] {
	const needle = normalize(query.trim());
	if (!needle) return [];
	const graphemes = new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(text);
	const offsets: { start: number; end: number }[] = [];
	let normalized = '';
	for (const { segment, index } of graphemes) {
		const value = normalize(segment);
		normalized += value;
		for (let n = 0; n < value.length; n++) offsets.push({ start: index, end: index + segment.length });
	}
	// Some contextual case conversions differ when computed per grapheme.
	if (normalized !== normalize(text)) return [];
	const matches: { start: number; end: number }[] = [];
	for (let i = normalized.indexOf(needle); i >= 0; i = normalized.indexOf(needle, i + needle.length)) {
		const start = offsets[i].start;
		const end = offsets[i + needle.length - 1].end;
		const last = matches.at(-1);
		if (last && start < last.end) last.end = Math.max(last.end, end);
		else matches.push({ start, end });
	}
	return matches;
}

export function resultPreview(text: string, query: string) {
	const hits = matchOffsets(text, query);
	const start = Math.max(0, (hits[0]?.start ?? 0) - 70);
	const end = Math.min(text.length, Math.max(start + 240, hits[0]?.end ?? 0));
	const parts: { text: string; match: boolean }[] = [];
	let cursor = start;
	if (start > 0) parts.push({ text: '…', match: false });
	for (const hit of hits) {
		if (hit.start >= end) break;
		if (hit.end <= start) continue;
		if (cursor < hit.start) parts.push({ text: text.slice(cursor, hit.start), match: false });
		parts.push({ text: text.slice(Math.max(start, hit.start), Math.min(end, hit.end)), match: true });
		cursor = Math.min(end, hit.end);
	}
	if (cursor < end) parts.push({ text: text.slice(cursor, end), match: false });
	if (end < text.length) parts.push({ text: '…', match: false });
	return parts;
}

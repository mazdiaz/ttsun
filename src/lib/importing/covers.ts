import { base } from '$app/paths';
import { prepareCover } from '$lib/collections/cover-image';
import type { CoverImage } from '$lib/collections/database';

const ENDPOINT = () => `${base}/__ttsun-covers`;

export type CoverSource = 'auto' | 'ranobedb' | 'mangadex' | 'openbd';

export type VolumeCoverCandidate = {
	id: string;
	source: Exclude<CoverSource, 'auto'>;
	title: string;
	originalTitle?: string;
	volume?: number;
	releaseDate?: string;
	imageUrl: string;
};

export const COVER_SOURCE_LABELS: Record<Exclude<CoverSource, 'auto'>, string> = {
	ranobedb: 'RanobeDB',
	mangadex: 'MangaDex',
	openbd: 'NDL / openBD'
};

export async function localCoversStatus(signal?: AbortSignal): Promise<boolean> {
	try {
		const response = await fetch(ENDPOINT(), {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			credentials: 'same-origin',
			cache: 'no-store',
			signal,
			body: JSON.stringify({ action: 'status' })
		});
		if (!response.ok) return false;
		const data = (await response.json()) as { available?: unknown };
		return data.available === true;
	} catch {
		return false;
	}
}

export async function searchVolumeCovers(
	title: string,
	options: { source?: CoverSource; mediaType?: number } = {},
	signal?: AbortSignal
): Promise<{ items: VolumeCoverCandidate[]; source?: Exclude<CoverSource, 'auto'>; warning?: string }> {
	const trimmed = title.trim();
	if (!trimmed) return { items: [] };
	const response = await fetch(ENDPOINT(), {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		credentials: 'same-origin',
		cache: 'no-store',
		signal,
		body: JSON.stringify({
			action: 'search',
			title: trimmed,
			...(options.source ? { source: options.source } : {}),
			...(options.mediaType !== undefined ? { mediaType: options.mediaType } : {})
		})
	});
	const payload = (await response.json().catch(() => ({}))) as {
		items?: VolumeCoverCandidate[];
		source?: Exclude<CoverSource, 'auto'>;
		warning?: string;
		error?: string;
	};
	if (!response.ok) {
		throw new Error(payload.error || `Cover search failed (${response.status}).`);
	}
	return {
		items: Array.isArray(payload.items) ? payload.items : [],
		source: payload.source,
		warning: payload.warning
	};
}

export async function downloadVolumeCover(imageUrl: string, signal?: AbortSignal): Promise<CoverImage> {
	const response = await fetch(ENDPOINT(), {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		credentials: 'same-origin',
		cache: 'no-store',
		signal,
		body: JSON.stringify({ action: 'image', url: imageUrl })
	});
	if (!response.ok) {
		const payload = (await response.json().catch(() => ({}))) as { error?: string };
		throw new Error(payload.error || 'Could not download cover image.');
	}
	const blob = await response.blob();
	return prepareCover(new File([blob], 'cover', { type: blob.type || 'image/jpeg' }));
}

function normalizeTitle(value: string): string {
	return value
		.normalize('NFKC')
		.toLowerCase()
		.replace(/[\s　\-‐‑–—―ー:：・、。!！?？「」『』（）()【】\[\]~〜～]+/g, '');
}

/** Extract a volume number from Japanese or English book titles. */
export function extractVolumeNumber(title: string): number | undefined {
	const normalized = title.normalize('NFKC');
	const patterns = [
		/第\s*(\d{1,3})\s*巻/i,
		/(?:^|[^\d])(\d{1,3})\s*巻/,
		/(?:\bvol\.?|\bvolume|\bpart|#)\s*(\d{1,3})\b/i,
		/[（(]\s*(\d{1,3})\s*[)）]\s*$/,
		/(?:^|[\s_\-:：・])\s*(\d{1,3})\s*$/
	];
	const candidates = [
		normalized,
		normalized.replace(/\s*(?:[~〜～\-‐‑–—―:：].*)$/u, '').trim(),
		normalized.replace(/\s*(?:[~〜～].*[~〜～])\s*/gu, ' ').trim()
	];
	for (const candidate of candidates) {
		for (const pattern of patterns) {
			const match = pattern.exec(candidate);
			if (match) {
				const num = Number(match[1]);
				if (Number.isInteger(num) && num >= 1 && num <= 300) return num;
			}
		}
		// Handle Japanese title immediately followed by digits, e.g. 週に一度クラスメイトを買う話2
		const glued = /[^\d\s](\d{1,3})\s*$/.exec(candidate);
		if (glued) {
			const num = Number(glued[1]);
			if (Number.isInteger(num) && num >= 1 && num <= 300) return num;
		}
	}
	return undefined;
}

/** Pick the best cover candidate matching a Jiten deck/volume title. */
export function matchVolumeCover(
	targetTitle: string,
	candidates: readonly VolumeCoverCandidate[],
	seriesTitle?: string
): VolumeCoverCandidate | undefined {
	if (!candidates.length) return undefined;
	const targetVol = extractVolumeNumber(targetTitle);
	const normTarget = normalizeTitle(targetTitle);
	const normSeries = seriesTitle ? normalizeTitle(seriesTitle) : '';

	let best: { item: VolumeCoverCandidate; score: number } | undefined;
	for (const item of candidates) {
		const normOrig = item.originalTitle ? normalizeTitle(item.originalTitle) : '';
		const normBook = normalizeTitle(item.title);
		const bookVol = item.volume ?? extractVolumeNumber(item.originalTitle || '') ?? extractVolumeNumber(item.title);
		let score = 0;

		if (normTarget && (normOrig === normTarget || normBook === normTarget)) score += 100;
		else if (normSeries && (normOrig.startsWith(normSeries) || normBook.startsWith(normSeries))) score += 30;
		else if (normTarget && (normOrig.includes(normTarget) || normBook.includes(normTarget))) score += 20;

		if (targetVol !== undefined) {
			if (bookVol === targetVol) score += 60;
			else if (bookVol !== undefined) score -= 50;
		} else if (bookVol === 1) {
			score += 10;
		} else if (bookVol !== undefined) {
			score -= 10;
		}

		if (!best || score > best.score) best = { item, score };
	}

	if (!best) return undefined;
	if (targetVol !== undefined) {
		const matchedVol =
			best.item.volume ??
			extractVolumeNumber(best.item.originalTitle || '') ??
			extractVolumeNumber(best.item.title);
		if (matchedVol !== targetVol) return undefined;
	}
	return best.score > 0 ? best.item : undefined;
}

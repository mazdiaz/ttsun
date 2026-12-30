import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

const MAX_BODY = 16_384;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_HOSTS = new Set([
	'images.ranobedb.org',
	'uploads.mangadex.org',
	'cover.openbd.jp',
	'ndlsearch.ndl.go.jp'
]);

export type CoverSource = 'auto' | 'ranobedb' | 'mangadex' | 'openbd';

export type CoverCandidate = {
	id: string;
	source: Exclude<CoverSource, 'auto'>;
	title: string;
	originalTitle?: string;
	volume?: number;
	releaseDate?: string;
	imageUrl: string;
};

function replyJson(response: ServerResponse, status: number, body: object) {
	response.writeHead(status, {
		'Content-Type': 'application/json',
		'Cache-Control': 'no-store',
		'X-Content-Type-Options': 'nosniff'
	});
	response.end(JSON.stringify(body));
}

async function readJsonBody(request: IncomingMessage) {
	const chunks: Buffer[] = [];
	let length = 0;
	for await (const chunk of request.iterator({ destroyOnReturn: false })) {
		length += chunk.length;
		if (length > MAX_BODY) throw new Error('Request too large');
		chunks.push(chunk);
	}
	return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function safeCoverImageUrl(value: unknown): string | undefined {
	if (typeof value !== 'string' || !value || value.length > 2048) return;
	try {
		const url = new URL(value);
		if (url.protocol !== 'https:' || url.port || url.username || url.password) return;
		if (!ALLOWED_IMAGE_HOSTS.has(url.hostname)) return;
		if (url.hostname === 'ndlsearch.ndl.go.jp' && !url.pathname.startsWith('/thumbnail/')) return;
		if (!/\.(?:jpe?g|png|webp)$/i.test(url.pathname)) return;
		url.search = '';
		url.hash = '';
		return url.href;
	} catch {
		return;
	}
}

function decodeXmlEntities(text: string): string {
	return text
		.replace(/&amp;/g, '&')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'");
}

/** Strip subtitles (~...~, — ..., ― ..., : ...) and trailing volume markers for series search. */
function stripSubtitle(title: string): string {
	return title
		.normalize('NFKC')
		.replace(/\s*(?:[~〜～\-‐‑–—―ー:：].*)$/u, '')
		.replace(/\s*(?:第\s*\d{1,3}\s*巻|\d{1,3}\s*巻|vol\.?\s*\d{1,3}|volume\s*\d{1,3}|#\d{1,3}|\(\d{1,3}\)|\d{1,3})\s*$/iu, '')
		.trim();
}

function queryCandidates(query: string): string[] {
	const out: string[] = [];
	const push = (v: string) => {
		const trimmed = v.trim();
		if (trimmed && !out.includes(trimmed)) out.push(trimmed);
	};
	push(query);
	push(stripSubtitle(query));
	// Also try splitting on Japanese dash/tilde separators without stripping unrelated text
	const beforeWave = query.split(/[~〜～―—]/u)[0]?.trim();
	if (beforeWave) push(stripSubtitle(beforeWave));
	// Also try splitting on colon/full-width colon
	const beforeColon = query.split(/[:：]/u)[0]?.trim();
	if (beforeColon) push(stripSubtitle(beforeColon));
	return out;
}

function extractVolNumber(title: string): number | undefined {
	const normalized = title.normalize('NFKC');
	const patterns = [
		/第\s*(\d{1,3})\s*巻/i,
		/(?:^|[^\d])(\d{1,3})\s*巻/,
		/(?:\bvol\.?|\bvolume|\bpart|#)\s*(\d{1,3})\b/i,
		/[（(]\s*(\d{1,3})\s*[)）]\s*$/,
		/(?:^|[\s_\-:：・])\s*(\d{1,3})\s*$/
	];
	for (const candidate of [normalized, normalized.replace(/\s*(?:[~〜～\-‐‑–—―:：].*)$/u, '').trim(), normalized.replace(/\s*(?:[~〜～].*[~〜～])\s*/gu, ' ').trim()]) {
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

function normalizeMatch(value: string): string {
	return value
		.normalize('NFKC')
		.toLowerCase()
		.replace(/[\s　\-‐‑–—―ー:：・、。!！?？「」『』（）()【】\[\]~〜～]+/g, '');
}

async function fetchJson(url: string, signal: AbortSignal, upstreamFetch: typeof fetch) {
	const response = await upstreamFetch(url, {
		method: 'GET',
		redirect: 'follow',
		signal,
		headers: { Accept: 'application/json', 'User-Agent': 'Ttsun-Local/0.1' }
	});
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	return response.json();
}

async function searchRanobeDb(query: string, signal: AbortSignal, upstreamFetch: typeof fetch): Promise<CoverCandidate[]> {
	let list: Array<{ id?: number; title?: string; title_orig?: string; romaji?: string }> = [];
	let matchedQuery = query;
	for (const candidateQuery of queryCandidates(query)) {
		const search = (await fetchJson(
			`https://ranobedb.org/api/v0/series?q=${encodeURIComponent(candidateQuery)}&limit=5`,
			signal,
			upstreamFetch
		)) as { series?: Array<{ id?: number; title?: string; title_orig?: string; romaji?: string }> };
		list = Array.isArray(search?.series) ? search.series : [];
		if (list.length) {
			matchedQuery = candidateQuery;
			break;
		}
	}
	if (!list.length) return [];

	const target = normalizeMatch(matchedQuery);
	const ranked = [...list].sort((a, b) => {
		const score = (entry: { title?: string; title_orig?: string; romaji?: string }) => {
			const names = [entry.title_orig, entry.title, entry.romaji].filter((v): v is string => !!v).map(normalizeMatch);
			if (names.some((n) => n === target)) return 100;
			if (names.some((n) => n.startsWith(target) || target.startsWith(n))) return 50;
			if (names.some((n) => n.includes(target) || target.includes(n))) return 20;
			return 0;
		};
		return score(b) - score(a);
	});

	const seriesId = ranked[0]?.id;
	if (!seriesId) return [];

	const detail = (await fetchJson(
		`https://ranobedb.org/api/v0/series/${seriesId}`,
		signal,
		upstreamFetch
	)) as {
		series?: {
			books?: Array<{
				id?: number;
				title?: string;
				title_orig?: string;
				sort_order?: number;
				c_release_date?: number;
				image?: { filename?: string; nsfw?: boolean };
			}>;
		};
	};

	const books = Array.isArray(detail?.series?.books) ? detail.series.books : [];
	const items: CoverCandidate[] = [];
	for (const book of books) {
		const filename = book.image?.filename;
		if (!filename || typeof filename !== 'string') continue;
		const imageUrl = safeCoverImageUrl(`https://images.ranobedb.org/${filename.replace(/^\/+/, '')}`);
		if (!imageUrl) continue;
		const title = (book.title_orig || book.title || '').trim();
		if (!title) continue;
		const release = book.c_release_date ? String(book.c_release_date) : undefined;
		const volume = extractVolNumber(book.title_orig || '') ?? extractVolNumber(book.title || '') ?? (typeof book.sort_order === 'number' && book.sort_order > 0 ? book.sort_order : undefined);
		items.push({
			id: `ranobedb:${book.id ?? filename}`,
			source: 'ranobedb',
			title: (book.title || title).slice(0, 300),
			originalTitle: book.title_orig?.slice(0, 300),
			volume,
			releaseDate: release,
			imageUrl
		});
	}
	return items;
}

async function searchMangaDex(query: string, signal: AbortSignal, upstreamFetch: typeof fetch): Promise<CoverCandidate[]> {
	const search = (await fetchJson(
		`https://api.mangadex.org/manga?title=${encodeURIComponent(query)}&limit=5`,
		signal,
		upstreamFetch
	)) as { data?: Array<{ id?: string; attributes?: { title?: Record<string, string>; altTitles?: Array<Record<string, string>> } }> };
	const list = Array.isArray(search?.data) ? search.data : [];
	if (!list.length) return [];

	const mangaId = list[0]?.id;
	if (!mangaId) return [];
	const titleObj = list[0].attributes?.title ?? {};
	const baseTitle = titleObj.ja ?? titleObj.en ?? Object.values(titleObj)[0] ?? query;

	const coversRes = (await fetchJson(
		`https://api.mangadex.org/cover?manga[]=${encodeURIComponent(mangaId)}&locales[]=ja&order[volume]=asc&limit=100`,
		signal,
		upstreamFetch
	)) as { data?: Array<{ id?: string; attributes?: { volume?: string | null; fileName?: string; locale?: string } }> };

	let coverList = Array.isArray(coversRes?.data) ? coversRes.data : [];
	if (!coverList.length) {
		// Fallback to any locale if no Japanese-tagged covers exist.
		const fallback = (await fetchJson(
			`https://api.mangadex.org/cover?manga[]=${encodeURIComponent(mangaId)}&order[volume]=asc&limit=100`,
			signal,
			upstreamFetch
		)) as { data?: Array<{ id?: string; attributes?: { volume?: string | null; fileName?: string; locale?: string } }> };
		coverList = Array.isArray(fallback?.data) ? fallback.data : [];
	}

	const items: CoverCandidate[] = [];
	for (const cover of coverList) {
		const fileName = cover.attributes?.fileName;
		if (!fileName) continue;
		const imageUrl = safeCoverImageUrl(`https://uploads.mangadex.org/covers/${mangaId}/${fileName}.512.jpg`);
		if (!imageUrl) continue;
		const volRaw = cover.attributes?.volume;
		const volume = volRaw && /^\d+$/.test(volRaw) ? Number(volRaw) : undefined;
		items.push({
			id: `mangadex:${cover.id ?? fileName}`,
			source: 'mangadex',
			title: volume !== undefined ? `${baseTitle} Vol. ${volume}` : baseTitle,
			volume,
			imageUrl
		});
	}
	return items;
}

async function searchOpenBd(query: string, signal: AbortSignal, upstreamFetch: typeof fetch): Promise<CoverCandidate[]> {
	const xmlRes = await upstreamFetch(
		`https://ndlsearch.ndl.go.jp/api/opensearch?title=${encodeURIComponent(query)}&cnt=40`,
		{ method: 'GET', redirect: 'follow', signal, headers: { Accept: 'application/xml,text/xml' } }
	);
	if (!xmlRes.ok) throw new Error(`NDL HTTP ${xmlRes.status}`);
	const xml = await xmlRes.text();

	const entries: Array<{ title: string; isbn: string; volume?: number }> = [];
	const seenIsbn = new Set<string>();
	const itemMatches = xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi);
	for (const match of itemMatches) {
		const block = match[1];
		const titleMatch = /<title>([\s\S]*?)<\/title>/i.exec(block);
		const isbnMatch = /<dc:identifier[^>]*xsi:type=["']dcndl:ISBN["'][^>]*>([\d\-X]+)<\/dc:identifier>/i.exec(block);
		if (!titleMatch || !isbnMatch) continue;
		const isbn = isbnMatch[1].replace(/-/g, '').trim();
		if (!/^97[89]\d{10}$/.test(isbn) || seenIsbn.has(isbn)) continue;
		seenIsbn.add(isbn);
		const title = decodeXmlEntities(titleMatch[1].trim()).slice(0, 300);
		entries.push({ title, isbn, volume: extractVolNumber(title) });
		if (entries.length >= 30) break;
	}
	if (!entries.length) return [];

	const coverByIsbn = new Map<string, string>();
	try {
		const obd = (await fetchJson(
			`https://api.openbd.jp/v1/get?isbn=${entries.map((e) => e.isbn).join(',')}`,
			signal,
			upstreamFetch
		)) as Array<{ summary?: { isbn?: string; cover?: string } } | null>;
		if (Array.isArray(obd)) {
			for (const entry of obd) {
				const isbn = entry?.summary?.isbn;
				const cover = safeCoverImageUrl(entry?.summary?.cover);
				if (isbn && cover) coverByIsbn.set(isbn, cover);
			}
		}
	} catch {
		// Fall back to NDL thumbnails below if openBD is temporarily unreachable.
	}

	return entries
		.map((entry) => ({
			id: `openbd:${entry.isbn}`,
			source: 'openbd' as const,
			title: entry.title,
			volume: entry.volume,
			imageUrl: coverByIsbn.get(entry.isbn) ?? `https://ndlsearch.ndl.go.jp/thumbnail/${entry.isbn}.jpg`,
			hasVerifiedCover: coverByIsbn.has(entry.isbn)
		}))
		.filter((entry) => entry.hasVerifiedCover)
		.map(({ hasVerifiedCover: _, ...rest }) => rest);
}

export function localCovers(upstreamFetch = fetch): Plugin {
	return {
		name: 'ttsun-local-covers',
		configureServer(server) {
			const path = (server.config.base === '/' ? '' : server.config.base.replace(/\/$/, '')) + '/__ttsun-covers';
			server.middlewares.use((request, response, next) => {
				if (request.url !== path) return next();
				void handle(request, response).catch(() => {
					if (!response.headersSent) replyJson(response, 500, { error: 'Local cover request failed.' });
				});
			});
		}
	};

	async function handle(request: IncomingMessage, response: ServerResponse) {
		const host = request.headers.host ?? '';
		const port = request.socket.localPort;
		const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
		if (
			!loopback.includes(request.socket.remoteAddress ?? '') ||
			!['localhost', '127.0.0.1', '[::1]'].some((name) => host === `${name}:${port}`) ||
			request.headers.origin !== `http://${host}` ||
			(request.headers['sec-fetch-site'] && request.headers['sec-fetch-site'] !== 'same-origin') ||
			request.method !== 'POST' ||
			request.headers['content-type'] !== 'application/json'
		) {
			return replyJson(response, 403, { error: 'Volume cover search requires the local Ttsun development server.' });
		}

		let body: Record<string, unknown>;
		try {
			body = await readJsonBody(request);
		} catch {
			return replyJson(response, 400, { error: 'Invalid cover search request.' });
		}

		if (body?.action === 'status') {
			return replyJson(response, 200, { available: true });
		}

		if (body?.action === 'search') {
			const title = typeof body.title === 'string' ? body.title.trim() : '';
			if (!title || title.length > 200) {
				return replyJson(response, 400, { error: 'Enter a title of 1–200 characters.' });
			}
			const requestedSource: CoverSource =
				body.source === 'ranobedb' || body.source === 'mangadex' || body.source === 'openbd'
					? body.source
					: 'auto';
			const mediaType = typeof body.mediaType === 'number' ? body.mediaType : undefined;

			const order: Array<Exclude<CoverSource, 'auto'>> =
				requestedSource !== 'auto'
					? [requestedSource]
					: mediaType === 9
						? ['mangadex', 'openbd']
						: mediaType === 4 || mediaType === 8
							? ['ranobedb', 'openbd']
							: ['ranobedb', 'openbd', 'mangadex'];

			const cancel = new AbortController();
			response.once('close', () => { if (!response.writableEnded) cancel.abort(); });

			let lastError = '';
			for (const source of order) {
				const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(10_000)]);
				try {
					const items =
						source === 'ranobedb'
							? await searchRanobeDb(title, signal, upstreamFetch)
							: source === 'mangadex'
								? await searchMangaDex(title, signal, upstreamFetch)
								: await searchOpenBd(title, signal, upstreamFetch);
					if (items.length) {
						return replyJson(response, 200, { items, source });
					}
				} catch (error) {
					if (cancel.signal.aborted) return;
					lastError = error instanceof Error ? error.message : 'Request failed';
				}
			}

			return replyJson(response, 200, { items: [], source: order[0], ...(lastError ? { warning: lastError } : {}) });
		}

		if (body?.action === 'image') {
			const imageUrl = safeCoverImageUrl(body.url);
			if (!imageUrl) {
				return replyJson(response, 400, { error: 'Unsupported cover image URL.' });
			}
			const cancel = new AbortController();
			response.once('close', () => { if (!response.writableEnded) cancel.abort(); });
			const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(12_000)]);
			try {
				const upstream = await upstreamFetch(imageUrl, {
					method: 'GET',
					redirect: 'follow',
					signal,
					headers: { 'User-Agent': 'Ttsun-Local/0.1' }
				});
				if (!upstream.ok || !upstream.body) {
					return replyJson(response, 502, { error: 'Cover image unavailable.' });
				}
				const contentType = (upstream.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
				if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
					await upstream.body.cancel().catch(() => {});
					return replyJson(response, 502, { error: 'Unsupported cover image format.' });
				}
				const chunks: Buffer[] = [];
				let total = 0;
				const reader = upstream.body.getReader();
				try {
					for (;;) {
						const { done, value } = await reader.read();
						if (done) break;
						total += value.byteLength;
						if (total > MAX_IMAGE_BYTES) {
							await reader.cancel().catch(() => {});
							return replyJson(response, 502, { error: 'Cover image is too large.' });
						}
						chunks.push(Buffer.from(value));
					}
				} finally {
					reader.releaseLock();
				}
				response.writeHead(200, {
					'Content-Type': contentType,
					'Cache-Control': 'no-store',
					'X-Content-Type-Options': 'nosniff'
				});
				response.end(Buffer.concat(chunks));
				return;
			} catch {
				if (!cancel.signal.aborted) {
					return replyJson(response, 502, { error: 'Could not download cover image.' });
				}
				return;
			}
		}

		return replyJson(response, 400, { error: 'Unsupported cover action.' });
	}
}

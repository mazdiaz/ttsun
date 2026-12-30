import { listZipEntries, readZipEntryText } from './zip';

export type DictionaryFormat = 'yomitan' | 'jmdict-simplified' | 'json';

export interface SenseRecord {
	r: string;
	d: string;
}

export interface DictionaryInfo {
	name: string;
	format: DictionaryFormat;
	termCount: number;
	entryCount: number;
	importedAt: number;
}

export interface ParsedDictionary {
	info: DictionaryInfo;
	terms: Map<string, SenseRecord[]>;
}

const MAX_SENSES_PER_TERM = 6;
const MAX_DEF_LENGTH = 1200;

export const normalizeTerm = (text: string) => text.trim().normalize('NFKC');

function collectStructuredText(node: unknown, out: string[]): void {
	if (node === null || node === undefined || typeof node === 'boolean') return;
	if (typeof node === 'string') {
		out.push(node);
		return;
	}
	if (Array.isArray(node)) {
		for (const item of node) collectStructuredText(item, out);
		return;
	}
	if (typeof node !== 'object') return;
	const obj = node as Record<string, unknown>;
	if (obj.type === 'text' && typeof obj.text === 'string') {
		out.push(obj.text);
		return;
	}
	if (obj.type === 'image') return;
	if (obj.type === 'structured-content') {
		collectStructuredText(obj.content, out);
		return;
	}
	const tag = typeof obj.tag === 'string' ? obj.tag : '';
	if (tag === 'rt' || tag === 'rp') return;
	if (tag === 'br') {
		out.push('\n');
		return;
	}
	if (tag === 'li') {
		const parts: string[] = [];
		collectStructuredText(obj.content, parts);
		const text = parts.join('').replace(/\s+/g, ' ').trim();
		if (text) out.push(text + '\n');
		return;
	}
	collectStructuredText(obj.content, out);
}

function extractGlossaryLines(glossary: unknown): string[] {
	if (!Array.isArray(glossary)) return [];
	const lines: string[] = [];
	for (const item of glossary) {
		if (typeof item === 'string') {
			const clean = item.trim();
			if (clean) lines.push(clean);
			continue;
		}
		if (item && typeof item === 'object') {
			const obj = item as Record<string, unknown>;
			if (obj.type === 'structured-content') {
				const parts: string[] = [];
				collectStructuredText(obj.content, parts);
				for (const line of parts.join('').split(/\r?\n/)) {
					const clean = line.replace(/\s+/g, ' ').trim();
					if (clean) lines.push(clean);
				}
			} else if (obj.type === 'text' && typeof obj.text === 'string') {
				const clean = obj.text.trim();
				if (clean) lines.push(clean);
			}
		}
	}
	return lines;
}

function formatDefinition(lines: string[]): string {
	const unique: string[] = [];
	const seen = new Set<string>();
	for (const line of lines) {
		const clean = line.trim();
		if (!clean || seen.has(clean)) continue;
		seen.add(clean);
		unique.push(clean);
		if (unique.length >= 12) break;
	}
	if (!unique.length) return '';
	const joined = unique.join('; ');
	return joined.length > MAX_DEF_LENGTH ? joined.slice(0, MAX_DEF_LENGTH - 1).trimEnd() + '…' : joined;
}

function addSense(terms: Map<string, SenseRecord[]>, rawTerm: string, reading: string, definition: string) {
	const term = normalizeTerm(rawTerm);
	const def = definition.trim();
	if (!term || !def) return false;
	const cleanReading = reading.trim();
	let list = terms.get(term);
	if (!list) {
		list = [];
		terms.set(term, list);
	}
	// Merge identical reading entries so multiple Yomitan sense rows stay readable.
	const existing = list.find((item) => normalizeTerm(item.r) === normalizeTerm(cleanReading));
	if (existing) {
		if (!existing.d.includes(def) && existing.d.length < MAX_DEF_LENGTH) {
			const combined = `${existing.d}\n${def}`;
			existing.d = combined.length > MAX_DEF_LENGTH ? combined.slice(0, MAX_DEF_LENGTH - 1).trimEnd() + '…' : combined;
		}
		return false;
	}
	if (list.length >= MAX_SENSES_PER_TERM) return false;
	list.push({ r: cleanReading, d: def });
	return true;
}

function parseYomitanBank(rows: unknown, terms: Map<string, SenseRecord[]>): number {
	if (!Array.isArray(rows)) throw new Error('Invalid Yomitan term bank JSON.');
	let added = 0;
	for (const row of rows) {
		if (!Array.isArray(row) || row.length < 6) continue;
		const expression = typeof row[0] === 'string' ? row[0] : '';
		const reading = typeof row[1] === 'string' ? row[1] : '';
		const lines = extractGlossaryLines(row[5]);
		const def = formatDefinition(lines);
		if (!def) continue;
		if (addSense(terms, expression, reading || expression, def)) added++;
	}
	return added;
}

function parseJmdictSimplified(data: { words?: unknown[]; dictDate?: string }, fallbackName: string): ParsedDictionary {
	const words = data.words;
	if (!Array.isArray(words)) throw new Error('Invalid JMdict Simplified JSON file.');
	const terms = new Map<string, SenseRecord[]>();
	let entryCount = 0;

	for (const word of words) {
		if (!word || typeof word !== 'object') continue;
		const w = word as {
			kanji?: { text?: string }[];
			kana?: { text?: string }[];
			sense?: { gloss?: { text?: string; lang?: string }[] }[];
		};
		const senses: string[] = [];
		for (const sense of w.sense ?? []) {
			const glosses = (sense.gloss ?? [])
				.filter((g) => g && typeof g.text === 'string' && (!g.lang || g.lang === 'eng'))
				.map((g) => g.text!.trim())
				.filter(Boolean);
			if (glosses.length) senses.push(glosses.join(', '));
		}
		if (!senses.length) continue;
		const def = senses.slice(0, 6).map((s, i) => (senses.length > 1 ? `${i + 1}. ${s}` : s)).join('\n');
		const capped = def.length > MAX_DEF_LENGTH ? def.slice(0, MAX_DEF_LENGTH - 1).trimEnd() + '…' : def;
		const kana = (w.kana ?? []).map((k) => k?.text?.trim() ?? '').filter(Boolean);
		const kanji = (w.kanji ?? []).map((k) => k?.text?.trim() ?? '').filter(Boolean);
		const primaryReading = kana[0] ?? '';

		for (const form of kanji) {
			if (addSense(terms, form, primaryReading, capped)) entryCount++;
		}
		if (kanji.length === 0) {
			for (const form of kana) {
				if (addSense(terms, form, form, capped)) entryCount++;
			}
		} else {
			// Also allow kana-only lookup if no separate entry exists yet.
			for (const form of kana) {
				const key = normalizeTerm(form);
				if (key && !terms.has(key) && addSense(terms, form, form, capped)) entryCount++;
			}
		}
	}

	if (!terms.size) throw new Error('No usable dictionary entries were found in this file.');
	const name = data.dictDate ? `JMdict (${data.dictDate})` : fallbackName;
	return {
		info: { name, format: 'jmdict-simplified', termCount: terms.size, entryCount, importedAt: Date.now() },
		terms
	};
}

function parseSimpleJson(raw: unknown, name: string): ParsedDictionary {
	const terms = new Map<string, SenseRecord[]>();
	let entryCount = 0;

	if (Array.isArray(raw)) {
		if (raw.length > 0 && Array.isArray(raw[0])) {
			entryCount = parseYomitanBank(raw, terms);
			if (!terms.size) throw new Error('No usable dictionary entries were found in this term bank.');
			return {
				info: { name, format: 'yomitan', termCount: terms.size, entryCount, importedAt: Date.now() },
				terms
			};
		}
		for (const item of raw) {
			if (!item || typeof item !== 'object') continue;
			const obj = item as Record<string, unknown>;
			const word = typeof obj.term === 'string' ? obj.term : typeof obj.word === 'string' ? obj.word : '';
			const reading = typeof obj.reading === 'string' ? obj.reading : '';
			const defRaw = obj.definition ?? obj.definitions ?? obj.meaning ?? obj.meanings ?? obj.gloss;
			const def = Array.isArray(defRaw) ? formatDefinition(defRaw.filter((v): v is string => typeof v === 'string')) : typeof defRaw === 'string' ? defRaw.trim() : '';
			if (word && def && addSense(terms, word, reading, def)) entryCount++;
		}
	} else if (raw && typeof raw === 'object') {
		for (const [word, value] of Object.entries(raw as Record<string, unknown>)) {
			const def = typeof value === 'string' ? value.trim() : Array.isArray(value) ? formatDefinition(value.filter((v): v is string => typeof v === 'string')) : '';
			if (word && def && addSense(terms, word, '', def)) entryCount++;
		}
	}

	if (!terms.size) throw new Error('No usable dictionary entries were found. Use a Yomitan/Yomichan ZIP, JMdict Simplified JSON, or a JSON word-to-definition file.');
	return {
		info: { name, format: 'json', termCount: terms.size, entryCount, importedAt: Date.now() },
		terms
	};
}

export async function parseDictionaryFile(
	bytes: ArrayBuffer,
	filename: string,
	onStatus?: (message: string) => void
): Promise<ParsedDictionary> {
	const baseName = filename.replace(/\.(zip|json)$/i, '').trim() || 'Dictionary';
	const isZip = /\.zip$/i.test(filename) || (bytes.byteLength >= 4 && new DataView(bytes).getUint32(0, true) === 0x04034b50);

	if (isZip) {
		onStatus?.('Reading dictionary archive…');
		const entries = listZipEntries(bytes);
		const bankEntries = entries
			.filter((entry) => /(^|\/)term_bank_\d+\.json$/i.test(entry.name))
			.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
		if (!bankEntries.length) {
			throw new Error('This ZIP does not contain Yomitan/Yomichan term_bank JSON files.');
		}
		let title = baseName;
		const indexEntry = entries.find((entry) => /(^|\/)index\.json$/i.test(entry.name));
		if (indexEntry) {
			try {
				const indexData = JSON.parse(await readZipEntryText(bytes, indexEntry)) as { title?: unknown };
				if (typeof indexData.title === 'string' && indexData.title.trim()) title = indexData.title.trim();
			} catch { /* Keep filename title if index.json is unreadable. */ }
		}
		const terms = new Map<string, SenseRecord[]>();
		let entryCount = 0;
		for (let i = 0; i < bankEntries.length; i++) {
			onStatus?.(`Parsing dictionary (${i + 1} / ${bankEntries.length})…`);
			const text = await readZipEntryText(bytes, bankEntries[i]);
			let parsed: unknown;
			try {
				parsed = JSON.parse(text);
			} catch {
				throw new Error(`Could not parse "${bankEntries[i].name}" as JSON.`);
			}
			entryCount += parseYomitanBank(parsed, terms);
		}
		if (!terms.size) throw new Error('No usable dictionary entries were found in this archive.');
		return {
			info: { name: title, format: 'yomitan', termCount: terms.size, entryCount, importedAt: Date.now() },
			terms
		};
	}

	onStatus?.('Parsing dictionary JSON…');
	let text: string;
	try {
		text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		throw new Error('Save the dictionary file in UTF-8 and try again.');
	}
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		throw new Error('This file is not valid JSON.');
	}
	if (raw && typeof raw === 'object' && !Array.isArray(raw) && Array.isArray((raw as { words?: unknown }).words)) {
		return parseJmdictSimplified(raw as { words?: unknown[]; dictDate?: string }, baseName);
	}
	return parseSimpleJson(raw, baseName);
}

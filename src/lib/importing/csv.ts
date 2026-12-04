import Papa from 'papaparse';

export interface DerivedEntry {
	index: number;
	rowIndex: number;
	text: string;
}

export interface ParsedImport {
	headers: string[];
	rows: string[][];
	sentences: DerivedEntry[];
	vocabulary: DerivedEntry[];
	unmatchedMarkers: number;
}

const MALFORMED_QUOTES = 'The CSV has a malformed quoted field. Export the file again and retry.';

function prepareCsv(text: string) {
	const fieldBoundary = /[",\r\n]/g;
	const chunks: string[] = [];
	let newline: '\r' | '\n' | '\r\n' | undefined;
	let remaining = 0;
	let records = 0;
	let fields = 0;
	let cursor = 0;

	// Check record framing before Papa allocates rows. Normalize only separators outside quotes.
	while (cursor < text.length || text[cursor - 1] === ',') {
		if (++fields > 500_000) throw new Error('Choose a CSV of 500,000 fields or fewer.');
		if (text[cursor] === '"') {
			let quote = text.indexOf('"', cursor + 1);
			while (quote !== -1 && text[quote + 1] === '"') quote = text.indexOf('"', quote + 2);
			if (quote === -1) throw new Error(MALFORMED_QUOTES);
			cursor = quote + 1;
		} else {
			fieldBoundary.lastIndex = cursor;
			cursor = fieldBoundary.exec(text)?.index ?? text.length;
		}

		const separator = text[cursor];
		if (separator === ',') {
			cursor++;
			continue;
		}
		if (separator !== undefined && separator !== '\r' && separator !== '\n') throw new Error(MALFORMED_QUOTES);
		if (++records > 50_001) throw new Error('Choose a CSV of 50,000 records or fewer, plus the header.');
		if (separator === undefined) break;

		const lineEnding = separator === '\r' && text[cursor + 1] === '\n' ? '\r\n' : separator;
		newline ??= lineEnding;
		if (lineEnding !== newline) {
			chunks.push(text.slice(remaining, cursor), newline);
			remaining = cursor + lineEnding.length;
		}
		cursor += lineEnding.length;
	}

	if (chunks.length) text = chunks.join('') + text.slice(remaining);
	return { text, newline };
}

export function parseJitenCsv(bytes: ArrayBuffer): ParsedImport {
	let text: string;
	try {
		text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		throw new Error('Save the CSV in UTF-8 and try again.');
	}

	const prepared = prepareCsv(text);
	const { data, errors } = Papa.parse<string[]>(prepared.text, { delimiter: ',', newline: prepared.newline });
	if (errors.length > 0) throw new Error(MALFORMED_QUOTES);
	const [headers, ...records] = data;
	if (!headers?.includes('Word')) throw new Error('The CSV must contain a Word column.');
	if (headers.some((header) => !header.trim()) || new Set(headers).size !== headers.length) {
		throw new Error('CSV column names must be unique and nonempty.');
	}

	const wordColumn = headers.indexOf('Word');
	const sentenceColumn = headers.indexOf('ExampleSentence');
	const rows: string[][] = [];
	const sentences: DerivedEntry[] = [];
	const vocabulary: DerivedEntry[] = [];
	const seenSentences = new Set<string>();
	let unmatchedMarkers = 0;

	for (const [offset, fields] of records.entries()) {
		if (fields.length === 1 && !fields[0].trim()) continue;
		if (fields.length !== headers.length) {
			throw new Error(`CSV record ${offset + 2} has ${fields.length} fields. Expected ${headers.length}.`);
		}
		const rowIndex = rows.length;
		rows.push(fields);
		const word = fields[wordColumn].trim();
		if (word) vocabulary.push({ index: vocabulary.length, rowIndex, text: word });

		const sentence = fields[sentenceColumn]?.replace(/\*\*([\s\S]*?)\*\*/g, '$1').trim();
		if (sentence?.includes('**')) unmatchedMarkers++;
		if (sentence && !seenSentences.has(sentence)) {
			seenSentences.add(sentence);
			sentences.push({ index: sentences.length, rowIndex, text: sentence });
		}
	}

	if (vocabulary.length === 0) throw new Error('The CSV contains no usable words.');
	return { headers, rows, sentences, vocabulary, unmatchedMarkers };
}

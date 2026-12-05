// Interpret the explicit Jiten bracket format, not inferred readings.
export type RubyPart = { text: string; reading?: string };
const hiragana = (text: string) => text.normalize('NFKC').replace(/[\u30a1-\u30f6]/g, char=>String.fromCharCode(char.charCodeAt(0)-0x60));
const kanaOnly = /^[\u3041-\u3096\u30a1-\u30faー]+$/u;
export function rubyParts(word: string, annotated: string, reading: string): RubyPart[] {
	const fallback = [{text:word}];
	if (!annotated || !reading) return fallback;
	const parts: RubyPart[] = [];
	let cursor = 0;
	for (const match of annotated.matchAll(/([^\[\]]+)\[([^\[\]]+)\]/gu)) {
		if (match.index !== cursor || !kanaOnly.test(match[2])) return fallback;
		const chunk = match[1];
		// Unannotated leading kana belong to the preceding plain text; digits,
		// Latin abbreviations and ヶ can also carry explicit readings.
		const base = chunk.match(/[\p{Script=Han}々〆ヶヵ\p{Script=Latin}0-9０-９]+$/u)?.[0];
		if (!base) return fallback;
		const prefix = chunk.slice(0,chunk.length-base.length);
		if (prefix) parts.push({text:prefix});
		parts.push({text:base,reading:match[2]});
		cursor = match.index + match[0].length;
	}
	const tail = annotated.slice(cursor);
	if (/[\[\]]/.test(tail)) return fallback;
	if (tail) parts.push({text:tail});
	if (!parts.length || parts.map(part=>part.text).join('') !== word ||
		hiragana(parts.map(part=>part.reading ?? part.text).join('')) !== hiragana(reading)) return fallback;
	return parts;
}

/** One mora for a contracted kana pair, one for っ/ッ, ん/ン and ー.
 * No guessed graph for a non-kana or malformed reading. */
export function splitMora(reading: string): string[] {
	const text = reading.normalize('NFC');
	if (!text || !kanaOnly.test(text) || Array.from(text).length > 64) return [];
	const result: string[] = [];
	const small = /^[ぁぃぅぇぉゃゅょゎァィゥェォャュョヮ]$/u;
	for (const char of text) {
		if (small.test(char)) {
			if (!result.length || /[っッんンー]$/u.test(result[result.length-1]) || Array.from(result[result.length-1]).length !== 1) return [];
			result[result.length-1] += char;
		} else result.push(char);
	}
	return result;
}
export function pitchPatterns(reading: string, raw: string) {
	const mora = splitMora(reading);
	const positions: number[] = [];
	if (mora.length && raw) {
		for (const field of raw.split(',')) {
			const value = field.trim();
			if (!/^\d+$/.test(value)) continue;
			const number = Number(value);
			if (Number.isSafeInteger(number) && number >= 0 && number <= mora.length && !positions.includes(number)) positions.push(number);
		}
	}
	return {mora,positions};
}
export function highPitch(position: number, index: number): boolean {
	return position === 0 ? index > 0 : position === 1 ? index === 0 : index > 0 && index < position;
}

import type { Mode } from '$lib/prototype/fixtures';

export const THEMES = ['system', 'light', 'dark', 'sepia'] as const;
export const ORIENTATIONS = ['horizontal', 'vertical'] as const;
export const JAPANESE_FONTS = ['gothic', 'mincho'] as const;
export const FONT_SIZES = Array.from({ length: 27 }, (_, index) => index + 14);
export const FONT_WEIGHTS = [400, 500, 600] as const;
export const LINE_HEIGHTS = Array.from({ length: 19 }, (_, index) => (index + 12) / 10);
export const ENTRY_SPACINGS = Array.from({ length: 21 }, (_, index) => index * 2);
export const READER_WIDTHS = Array.from({ length: 13 }, (_, index) => 400 + index * 100);
export const BATCH_OPTIONS = [10, 25, 50, 100, 200, 500, 1000, 'all'] as const;

export type BatchSize = (typeof BATCH_OPTIONS)[number];
export type BatchSizes = Record<Mode, BatchSize>;

export interface Appearance {
	orientation: (typeof ORIENTATIONS)[number];
	theme: (typeof THEMES)[number];
	font: (typeof JAPANESE_FONTS)[number];
	fontSize: number;
	fontWeight: (typeof FONT_WEIGHTS)[number];
	lineHeight: number;
	entrySpacing: number;
	width: number;
}

export interface ReaderPreferences {
	appearance: Appearance;
	batchSizes: BatchSizes;
}

export const DEFAULT_READER_PREFERENCES: ReaderPreferences = {
	appearance: {
		orientation: 'horizontal', theme: 'system', font: 'gothic', fontSize: 22, fontWeight: 400, lineHeight: 1.8, entrySpacing: 8, width: 900
	},
	batchSizes: { sentence: 200, vocabulary: 500 }
};

const KEY = 'ttsun:reader-preferences-v1';
const LEGACY_APPEARANCE = 'ttsun-prototype:appearance';

function pick<T>(options: readonly T[], value: unknown, fallback: T) {
	return options.find((option) => option === value) ?? fallback;
}


function record(value: unknown): Record<string, unknown> | undefined {
	if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
}

function readObject(key: string): Record<string, unknown> | undefined {
	try {
		return record(JSON.parse(localStorage.getItem(key) ?? 'null'));
	} catch { /* Invalid or unavailable storage falls back to defaults. */ }
}

export function readReaderPreferences(): ReaderPreferences {
	const saved = readObject(KEY);
	const appearance = record(saved?.appearance) ?? readObject(LEGACY_APPEARANCE);
	const batches = record(saved?.batchSizes);
	const defaults = DEFAULT_READER_PREFERENCES;
	return {
		appearance: {
			orientation: pick(ORIENTATIONS, appearance?.orientation, defaults.appearance.orientation),
			theme: pick(THEMES, appearance?.theme, defaults.appearance.theme),
			font: pick(JAPANESE_FONTS, appearance?.font, defaults.appearance.font),
			fontSize: pick(FONT_SIZES, appearance?.fontSize, defaults.appearance.fontSize),
			fontWeight: pick(FONT_WEIGHTS, appearance?.fontWeight, defaults.appearance.fontWeight),
			lineHeight: pick(LINE_HEIGHTS, appearance?.lineHeight, defaults.appearance.lineHeight),
			entrySpacing: pick(ENTRY_SPACINGS, appearance?.entrySpacing, defaults.appearance.entrySpacing),
			width: pick(READER_WIDTHS, appearance?.width, defaults.appearance.width)
		},
		batchSizes: {
			sentence: pick(BATCH_OPTIONS, batches?.sentence, defaults.batchSizes.sentence),
			vocabulary: pick(BATCH_OPTIONS, batches?.vocabulary, defaults.batchSizes.vocabulary)
		}
	};
}

export function saveReaderPreferences(appearance: Partial<Appearance> = {}, batchSizes: Partial<BatchSizes> = {}) {
	const previous = readReaderPreferences();
	const next = {
		appearance: { ...previous.appearance, ...appearance },
		batchSizes: { ...previous.batchSizes, ...batchSizes }
	};
	localStorage.setItem(KEY, JSON.stringify(next));
	return next;
}

export function effectiveBatchSize(preference: BatchSize, count: number) {
	return preference === 'all' ? Math.max(1, count) : preference;
}

export function paintReaderAppearance(appearance: Appearance) {
	const root = document.documentElement;
	root.dataset.theme = appearance.theme;
	root.dataset.readerOrientation = appearance.orientation;
	root.dataset.readerFont = appearance.font;
	root.style.setProperty('--reader-font-size', `${appearance.fontSize}px`);
	root.style.setProperty('--reader-font-weight', String(appearance.fontWeight));
	root.style.setProperty('--reader-line-height', String(appearance.lineHeight));
	root.style.setProperty('--reader-entry-spacing', `${appearance.entrySpacing}px`);
	root.style.setProperty('--reader-width', `${appearance.width}px`);
}

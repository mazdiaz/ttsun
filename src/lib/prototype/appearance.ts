export const THEME_OPTIONS = ['system', 'light', 'dark', 'sepia'] as const;
export const FONT_SIZES = [18, 22, 28, 34] as const;

export interface Appearance {
	theme: (typeof THEME_OPTIONS)[number];
	fontSize: (typeof FONT_SIZES)[number];
}

const KEY = 'ttsun-prototype:appearance';
export const DEFAULT_APPEARANCE: Appearance = { theme: 'system', fontSize: 22 };

export function readAppearance(): Appearance {
	try {
		const saved: Partial<Appearance> | null = JSON.parse(localStorage.getItem(KEY) ?? 'null');
		const theme = THEME_OPTIONS.find((option) => option === saved?.theme);
		const fontSize = FONT_SIZES.find((option) => option === saved?.fontSize);
		return { theme: theme ?? DEFAULT_APPEARANCE.theme, fontSize: fontSize ?? DEFAULT_APPEARANCE.fontSize };
	} catch {
		return DEFAULT_APPEARANCE;
	}
}

export function saveAppearance(appearance: Appearance) {
	localStorage.setItem(KEY, JSON.stringify(appearance));
}

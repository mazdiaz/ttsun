import { chromium } from '@playwright/test';
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { cpus, release } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [label, origin, buildDir] = process.argv.slice(2);
if (!['baseline', 'candidate'].includes(label) || !origin || !buildDir) {
	throw new Error('Usage: node docs/phase-13-review/capture.mjs baseline|candidate <production-preview-origin> <build-dir>');
}

const output = fileURLToPath(new URL(`./${label}/`, import.meta.url));
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
try {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
		colorScheme: 'light',
		reducedMotion: 'reduce'
	});
	const shot = (name) => page.screenshot({ path: join(output, name + '.png'), animations: 'disabled' });
	const word = (index) => `星明かり${index + 1}`;
	const rows = Array.from({ length: 5000 }, (_, index) =>
		`${word(index)},ほしあかり,starlight,丘の上の観測所で${word(index)}が静かな夜を照らしていた。`);
	const addBook = async (name, entries) => {
		await page.getByLabel('Jiten CSV file').setInputFiles({
			name: name + '.csv',
			mimeType: 'text/csv',
			buffer: Buffer.from(['Word,ReadingKana,Definitions,ExampleSentence', ...entries].join('\n'))
		});
		const link = page.getByRole('link', { name, exact: true });
		await link.waitFor();
		return new URL(await link.getAttribute('href'), origin);
	};
	const goto = (path) => page.goto(new URL(path, origin).href);
	await goto('/');
	const emptyImport = page.getByRole('button', { name: 'Choose a Jiten CSV' });
	await emptyImport.waitFor();
	await shot('library-empty');
	const reader = await addBook('Observatory Notes', rows);
	await addBook('川辺の記録', ['川辺,かわべ,riverbank,川辺をゆっくり歩いた。']);
	await addBook('秋の庭', ['紅葉,こうよう,autumn leaves,紅葉が道に落ちていた。']);
	await goto('/');
	await page.getByRole('link', { name: '秋の庭', exact: true }).waitFor();
	await shot('library');
	const select = page.getByRole('button', { name: 'Select', exact: true });
	await select.click();
	await shot('library-selection');
	await page.getByRole('button', { name: 'Done selecting' }).click();
	await page.getByRole('button', { name: 'Import from Jiten', exact: true }).click();
	await page.getByRole('dialog', { name: 'Import from Jiten' }).waitFor();
	await shot('jiten-import');
	await page.keyboard.press('Escape');
	await page.setViewportSize({ width: 390, height: 844 });
	await shot('library-mobile');
	await page.setViewportSize({ width: 1440, height: 900 });

	const preferenceKey = 'ttsun:reader-preferences-v1';
	await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({
		batchSizes: { sentence: 'all', vocabulary: 'all' }
	})), preferenceKey);
	const timing = {};
	for (const mode of ['sentence', 'vocabulary']) {
		reader.searchParams.set('mode', mode);
		const samples = [];
		for (let run = 0; run < 12; run++) {
			await goto(reader);
			await page.waitForFunction(() => performance.getEntriesByName('ttsun:reader-ready').length > 0);
			const sample = await page.evaluate(() => {
				if (document.querySelectorAll('[data-reader-text] > p').length !== 5000) {
					throw new Error('Expected 5,000 native reader paragraphs');
				}
				return Object.fromEntries(['reader-ready', 'indexeddb', 'mount'].map(
					(name) => [name, performance.getEntriesByName(`ttsun:${name}`)[0].duration]
				));
			});
			if (run >= 2) samples.push(sample);
		}
		timing[mode] = samples;
		await shot(mode);
	}

	await page.getByRole('link', { name: 'Study', exact: true }).click();
	await page.getByRole('article', { name: 'Study entry 1', exact: true }).waitFor();
	await shot('study');
	await page.evaluate((key) => localStorage.removeItem(key), preferenceKey);
	await goto('/settings/');
	await page.getByRole('radio', { name: 'Light', exact: true }).waitFor();
	await shot('settings');
	for (const theme of ['Dark', 'Sepia']) {
		await page.getByRole('radio', { name: theme, exact: true }).press('Space');
		await page.locator(`html[data-theme="${theme.toLowerCase()}"]`).waitFor({ state: 'attached' });
		await shot(`settings-${theme.toLowerCase()}`);
	}
	await page.getByRole('radio', { name: 'Light', exact: true }).press('Space');
	await page.getByRole('radio', { name: 'Vertical', exact: true }).press('Space');
	reader.searchParams.set('mode', 'sentence');
	await goto(reader);
	await page.waitForFunction(() => performance.getEntriesByName('ttsun:reader-ready').length > 0);
	await shot('reader-vertical');

	const files = await readdir(buildDir, { recursive: true, withFileTypes: true });
	const sizes = await Promise.all(files.filter((file) => file.isFile()).map(async (file) => ({
		name: file.name, bytes: (await stat(join(file.parentPath, file.name))).size
	})));
	const bytes = Object.fromEntries(['total', '.js', '.css'].map((type) => [
		type, sizes.filter((file) => type === 'total' || file.name.endsWith(type))
			.reduce((total, file) => total + file.bytes, 0)
	]));
	await writeFile(join(output, 'metrics.json'), JSON.stringify({
		node: process.version, chromium: browser.version(), os: release(), cpu: cpus()[0].model, bytes, timing
	}, null, 2) + '\n');
} finally {
	await browser.close();
}

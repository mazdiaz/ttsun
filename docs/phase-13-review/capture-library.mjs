import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const origin = process.argv[2] ?? 'http://127.0.0.1:4174';
const output = new URL('./library/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
try {
	const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' });
	await page.addInitScript(() => {
		let id = 0;
		Object.defineProperty(crypto, 'randomUUID', {
			value: () => '00000000-0000-4000-8000-' + String(++id).padStart(12, '0')
		});
	});
	const shot = (name) => page.screenshot({ path: fileURLToPath(new URL(name + '.png', output)), animations: 'disabled' });
	const button = (name) => page.getByRole('button', { name, exact: true });
	const entry = (name) => page.getByRole('menuitem', { name, exact: true });
	const csv = (word, count) => Buffer.from(['Word,ExampleSentence', ...Array.from({ length: count }, (_, index) =>
		`${word}${index + 1},${word}の記録を読み直した（${index + 1}）。`)].join('\n'));
	const longTitle = '季節が移るたびに小さな町で見つけた光と、まだ誰にも語られていない物語の記録';
	const series = [
		{ id: 500, title: 'The Observatory Letters', volumes: [1, 2, 4, 7] },
		{ id: 600, title: longTitle, volumes: [1, 3] }
	];
	const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' };
	await page.route('https://api.jiten.moe/api/media-deck/**', async (route) => {
		if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
		const path = new URL(route.request().url()).pathname;
		const parent = series.find(({ id }) => path.endsWith(`/${id}/detail`));
		if (parent) {
			return route.fulfill({ headers: cors, json: {
				data: {
					mainDeck: { deckId: parent.id, originalTitle: parent.title, childrenDeckCount: parent.volumes.length },
					subDecks: parent.volumes.map((volume) => ({ deckId: parent.id + volume, originalTitle: `Volume ${volume}` }))
				},
				totalItems: parent.volumes.length, currentOffset: 0, pageSize: 25
			} });
		}
		const download = /\/(\d+)\/download$/.exec(path);
		if (download) return route.fulfill({ headers: { ...cors, 'content-type': 'text/csv' }, body: csv('星便り' + download[1], 32 + Number(download[1]) % 100) });
		return route.fulfill({ status: 404, headers: cors });
	});

	await page.goto(origin);
	await expect(button('Import')).toBeEnabled();
	await shot('empty');
	for (const [title, word, count] of [
		['Morning notes', '朝', 152], ['Poems for the river', '川', 288],
		['秋の庭', '紅葉', 83], ['Collected dialogues', '対話', 123]
	]) {
		await page.getByLabel('Jiten CSV file').setInputFiles({ name: title + '.csv', mimeType: 'text/csv', buffer: csv(word, count) });
		await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
	}
	for (const { id, title, volumes } of series) {
		await button('Import').click();
		await entry('Import from Jiten').click();
		await button('Paste URL').click();
		await page.getByLabel('Jiten media URL or deck ID').fill(String(id));
		await button('Find title').click();
		await page.getByRole('radio', { name: 'Select volumes / episodes' }).check();
		for (const volume of volumes) await page.getByRole('checkbox', { name: `Volume ${volume}`, exact: true }).check();
		await button(`Import ${volumes.length} selected`).click();
		await expect(button('Open series ' + title)).toBeVisible();
		await expect(button('Import')).toBeEnabled();
	}

	await page.reload();
	await expect(page.getByRole('list', { name: 'Collections' }).getByRole('listitem')).toHaveCount(6);
	await shot('shelf-grid');
	await button('Import').click();
	await shot('import-menu');
	await page.keyboard.press('Escape');
	await button('Grouped series').click();
	await shot('grouping-menu');
	await page.keyboard.press('Escape');
	await button('List view').click();
	await shot('shelf-list');
	await button('Grid view').click();
	await button('Open series The Observatory Letters').click();
	await shot('series-grid');
	await button('List view').click();
	await shot('series-list');
	await button('Grid view').click();
	await button('Select').click();
	await page.getByRole('checkbox', { name: 'Select The Observatory Letters — Volume 4', exact: true }).check();
	await shot('series-selection');
	await button('Back to library').click();
	await page.getByRole('checkbox', { name: 'Select Morning notes', exact: true }).check();
	await shot('shelf-selection');
	await button('Delete selected').click();
	await expect(button('Cancel deletion')).toBeFocused();
	await shot('delete-confirmation');
	await page.keyboard.press('Escape');
	await page.setViewportSize({ width: 390, height: 844 });
	await page.evaluate(() => scrollTo(0, 0));
	await shot('mobile-selection');
	await button('Done selecting').click();
	await shot('mobile-shelf');
	await button('Open series ' + longTitle).click();
	await shot('mobile-series-title');
} finally {
	await browser.close();
}

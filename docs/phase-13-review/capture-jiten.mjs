import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const origin = process.argv[2] ?? 'http://127.0.0.1:4174';
const output = new URL('./jiten/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
try {
	const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' });
	const shot = (name, fullPage = false) => page.screenshot({ path: fileURLToPath(new URL(name + '.png', output)), animations: 'disabled', fullPage });
	const button = (name) => page.getByRole('button', { name, exact: true });
	const heading = (name) => page.getByRole('heading', { name, exact: true });
	const csv = (word) => 'Word,ExampleSentence\n' + word + ',' + word + 'を見た。';
	const parent = { deckId: 700, originalTitle: 'Letters across the river', englishTitle: '川を越えた手紙', childrenDeckCount: 5, mediaType: 4, uniqueWordCount: 3252 };
	const children = Array.from({ length: 5 }, (_, i) => ({ deckId: 701 + i, originalTitle: 'Volume ' + (i + 1), uniqueWordCount: 485 + 73 * i }));
	const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' };
	let release;
	const heldDownload = new Promise(resolve => { release = resolve; });
	let releaseSearch;
	const heldSearch = new Promise(resolve => { releaseSearch = resolve; });
	await page.route('https://api.jiten.moe/api/media-deck/**', async route => {
		const url = new URL(route.request().url());
		const path = url.pathname;
		if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
		if (path.endsWith('/get-media-decks')) {
			if (url.searchParams.get('titleFilter') === 'letters') await heldSearch;
			const data = url.searchParams.get('titleFilter') === 'nothing here' ? [] : [parent, ...['Observatory records', 'Night walks', 'A riverside journal', 'Mountain letters', 'The summer post'].map(
				(originalTitle, index) => ({ deckId: 800 + index, originalTitle, uniqueWordCount: 760 + 177 * index, mediaType: [4, 9, 4, 8, 1][index] })
			)];
			return route.fulfill({ headers: cors, json: { data, totalItems: data.length, currentOffset: 0, pageSize: 20 } });
		}
		if (path.endsWith('/700/detail')) return route.fulfill({
			headers: cors, json: { data: { mainDeck: parent, subDecks: children }, totalItems: 5, currentOffset: 0, pageSize: 25 }
		});
		const match = /\/(\d+)\/download$/.exec(path);
		if (!match || match[1] === '705') return route.abort();
		if (match[1] === '702') await heldDownload;
		const body = { '701': csv('川'), '702': csv('橋'), '703': 'InvalidHeader\nexample', '704': csv('手紙') }[match[1]];
		return route.fulfill({ headers: { ...cors, 'content-type': 'text/csv' }, body });
	});

	await page.goto(origin);
	await page.getByLabel('Jiten CSV file').setInputFiles({ name: 'Existing bridge notes.csv', mimeType: 'text/csv', buffer: Buffer.from(csv('橋')) });
	await expect(page.getByRole('link', { name: 'Existing bridge notes', exact: true })).toBeVisible();
	await button('Import').click();
	await page.getByRole('menuitem', { name: 'Import from Jiten', exact: true }).click();
	const search = page.getByRole('searchbox', { name: 'Search Jiten titles' });
	await expect(heading('Find your next title')).toBeVisible();
	await shot('initial');
	await search.fill('nothing here');
	await button('Search Jiten').click();
	await expect(heading('No matching titles')).toBeVisible();
	await shot('no-matches');
	await button('Clear search').click();
	await search.fill('letters');
	await button('Search Jiten').click();
	await expect(page.getByRole('progressbar', { name: 'Jiten request progress' })).toBeVisible();
	await shot('search-loading');
	releaseSearch();
	await expect(page.getByRole('list', { name: 'Jiten search results' }).getByRole('listitem')).toHaveCount(6);
	await shot('search-results');
	await page.setViewportSize({ width: 390, height: 844 });
	await shot('mobile-search');
	await page.setViewportSize({ width: 1440, height: 900 });

	const enterTitle = async () => {
		await button('Paste URL').click();
		await page.getByLabel('Jiten media URL or deck ID').fill('https://jiten.moe/decks/media/700/detail');
	};
	const choose = async (parts) => {
		await button('Find title').click();
		await expect(heading(parent.originalTitle)).toBeVisible();
		if (parts.length) {
			await page.getByRole('radio', { name: 'Select volumes / episodes', exact: true }).check();
			for (const part of parts) await page.getByRole('checkbox', { name: 'Volume ' + part, exact: true }).check();
		}
	};
	await enterTitle();
	await shot('paste-url');
	await choose([]);
	await shot('choose-whole');
	await page.getByRole('radio', { name: 'Select volumes / episodes', exact: true }).check();
	for (const part of [1, 2, 3]) await page.getByRole('checkbox', { name: 'Volume ' + part, exact: true }).check();
	await shot('choose-parts');
	await page.setViewportSize({ width: 390, height: 844 });
	await shot('mobile-choose-parts', true);
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.evaluate(() => {
		const original = IDBObjectStore.prototype.add;
		IDBObjectStore.prototype.add = function (value, key) {
			if (this.name === 'collections') {
				IDBObjectStore.prototype.add = original;
				let hold = true;
				window.addEventListener('release-capture-transaction', () => { hold = false; }, { once: true });
				const keepActive = () => {
					if (hold) this.get('capture-transaction').onsuccess = keepActive;
				};
				keepActive();
			}
			return original.call(this, value, key);
		};
	});
	await button('Import 3 selected').click();
	await expect(page.getByRole('progressbar', { name: 'Downloads completed' })).toHaveAttribute('value', '1');
	await shot('downloading');
	release();
	await expect(button('Cancel remaining')).toBeEnabled();
	await shot('saving');
	await page.evaluate(() => window.dispatchEvent(new Event('release-capture-transaction')));
	await expect(heading('This collection already exists')).toBeVisible();
	await shot('duplicate');
	await button('Skip duplicate').click();
	await expect(heading('Import finished with issues')).toBeVisible();
	await shot('partial');

	await button('Import another').click();
	await enterTitle();
	await choose([4]);
	await button('Import 1 selected').click();
	await expect(heading('Import complete')).toBeVisible();
	await shot('complete');
	await page.setViewportSize({ width: 390, height: 844 });
	await shot('mobile-complete');
	await page.setViewportSize({ width: 1440, height: 900 });

	await button('Import another').click();
	await enterTitle();
	await choose([5]);
	await button('Import 1 selected').click();
	await expect(heading('Could not download from Jiten')).toBeVisible();
	await shot('connection-error');
} finally {
	await browser.close();
}

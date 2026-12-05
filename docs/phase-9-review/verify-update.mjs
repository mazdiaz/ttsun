import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const candidate = process.env.TTSUN_REVIEW_ORIGIN ?? 'http://127.0.0.1:4174';
const baseline = process.env.TTSUN_BASELINE_ORIGIN ?? 'http://127.0.0.1:4184';
const browser = await chromium.launch();

try {
	const page = await browser.newPage();
	page.setDefaultTimeout(7000);
	const serveBaseline = async (route) => {
		const url = new URL(route.request().url());
		await route.fulfill({ response: await route.fetch({ url: baseline + url.pathname + url.search }) });
	};
	await page.route(candidate + '/**', serveBaseline);
	await page.goto(candidate);
	const picker = page.getByLabel('Jiten CSV file');
	await picker.setInputFiles({
		name: 'Upgrade fixture.csv',
		mimeType: 'text/csv',
		buffer: Buffer.from(['Word,ExampleSentence', ...Array.from({ length: 75 }, (_, i) => `月${i},月${i}を見た。`)].join('\n'))
	});
	const collection = page.getByRole('link', { name: 'Upgrade fixture', exact: true });
	await collection.waitFor();
	const link = candidate + await collection.getAttribute('href');

	await page.getByRole('button', { name: 'Manage Upgrade fixture' }).click();
	const cover = await page.evaluate(() => {
		const canvas = document.createElement('canvas');
		canvas.width = 40;
		canvas.height = 60;
		const context = canvas.getContext('2d');
		context.fillStyle = '#385c51';
		context.fillRect(0, 0, 40, 60);
		return canvas.toDataURL().split(',')[1];
	});
	await page.getByLabel('Custom cover').setInputFiles({
		name: 'Synthetic cover.png',
		mimeType: 'image/png',
		buffer: Buffer.from(cover, 'base64')
	});
	await page.getByAltText('Custom cover preview').waitFor();
	await page.getByRole('button', { name: 'Close collection settings' }).click();

	await page.getByRole('link', { name: 'Settings', exact: true }).click();
	await page.getByRole('combobox', { name: 'Theme', exact: true }).selectOption('sepia');
	await page.getByRole('combobox', { name: 'Font size', exact: true }).selectOption('28');
	await page.getByRole('combobox', { name: 'Sentence batch size', exact: true }).selectOption('25');
	await page.getByRole('combobox', { name: 'Vocabulary batch size', exact: true }).selectOption('50');
	await page.getByRole('button', { name: 'Apply batch sizes', exact: true }).click();
	await page.getByRole('combobox', { name: 'Library view', exact: true }).selectOption('list');
	for (const [mode, index] of [['sentence', 29], ['vocabulary', 55]]) {
		await page.goto(link + '&mode=' + mode + '&page=2');
		const entry = page.locator(`#${mode}-${index}`);
		await entry.evaluate((node) => node.scrollIntoView({ block: 'start' }));
		await page.getByRole('button', { name: 'Show reader controls', exact: true }).click();
		await page.getByText(`Entry ${index + 1} of 75`, { exact: true }).waitFor();
		await page.getByRole('link', { name: 'Ttsun', exact: true }).click();
		await page.waitForURL(candidate + '/');
		await page.getByRole('progressbar', { name: 'Saved position for Upgrade fixture' }).waitFor();
	}

	await page.unroute(candidate + '/**', serveBaseline);
	await page.goto(candidate + '/');
	assert.equal(new URL(page.url()).origin, candidate);
	await collection.waitFor();
	await page.locator('.list-view [data-cover="custom"] img').waitFor();
	assert.equal(await page.locator('html').getAttribute('data-theme'), 'sepia');
	assert.equal(await page.getByRole('button', { name: 'List view' }).getAttribute('aria-pressed'), 'true');
	await collection.click();
	for (const [mode, index, length] of [['vocabulary', 55, 25], ['sentence', 29, 25]]) {
		if (mode === 'sentence') await page.goto(link + '&mode=sentence');
		const entries = page.locator('[data-reader-text] > p');
		const anchor = page.locator(`#${mode}-${index}`);
		await anchor.waitFor();
		assert.equal(await entries.count(), length);
		assert.equal(await entries.first().getAttribute('data-entry-index'), mode === 'sentence' ? '25' : '50');
		await page.getByRole('button', { name: 'Show reader controls', exact: true }).click();
		await page.getByText(`Entry ${index + 1} of 75`, { exact: true }).waitFor();
		assert.equal(await anchor.evaluate((entry) => getComputedStyle(entry).fontSize), '28px');
	}
	console.log('Same-origin update passed: cover, collection, sepia, font size, library view, batch sizes, last mode and both reading positions.');
} finally {
	await browser.close();
}

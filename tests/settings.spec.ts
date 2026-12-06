import { setRange } from './range-control';
import { expect, test, type Page } from '@playwright/test';

async function importReader(page: Page, rows: number) {
	await page.goto('/');
	const picker = page.getByLabel('Jiten CSV file');
	await expect(picker).toBeEnabled();
	const csv = ['Word,ExampleSentence', ...Array.from({ length: rows }, (_, index) => `星${index},星${index}を見た。`)].join('\n');
	await picker.setInputFiles({ name: 'Settings fixture.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
	await page.getByRole('link', { name: 'Settings fixture', exact: true }).click();
}

function showControls(page: Page) {
	return expect(page.getByRole('button', { name: 'Hide reader controls', exact: true })).toBeEnabled();
}

async function showQuickSettings(page: Page, tab: 'Appearance' | 'Mining' = 'Appearance') {
	await showControls(page);
	await page.getByRole('button', { name: 'Quick settings', exact: true }).click();
	if (tab === 'Mining') await page.getByRole('tab', { name: 'Mining', exact: true }).click();
}

test('jumps to a page in place and updates position', async ({ page }) => {
	await importReader(page, 401);
	await showControls(page);
	await page.evaluate(() => document.documentElement.dataset.testDocument = 'original');
	await page.getByRole('button', { name: 'Page 1 of 3', exact: true }).click();
	await page.getByLabel('Page number', { exact: true }).fill('3');
	await page.getByRole('button', { name: 'Go to page', exact: true }).click();
	await expect(page.locator('[data-reader-text] > p')).toHaveText(['星400を見た。']);
	await expect(page.locator('html')).toHaveAttribute('data-test-document', 'original');
	await showControls(page);
	const position = page.getByRole('group', { name: 'Entry 401 of 401', exact: true });
	await expect(position).toBeVisible();
	expect(await position.evaluate(node => getComputedStyle(node, '::before').content)).toBe('"Entry 401 of 401"');
});

test('changing batch size restores the same entry, and display-all requires an apply action', async ({ page }) => {
	await page.setViewportSize({ width: 1000, height: 560 });
	await importReader(page, 211);
	const anchor = page.locator('#sentence-125');
	await anchor.evaluate((entry) => entry.scrollIntoView({ block: 'start' }));
	await showQuickSettings(page, 'Mining');
	await page.getByRole('combobox', { name: 'Sentence batch size', exact: true }).selectOption('50');
	await page.getByRole('button', { name: 'Apply batch sizes', exact: true }).click();
	const texts = page.locator('[data-reader-text] > p');
	await expect(page).toHaveURL(/page=3/);
	await expect(texts).toHaveCount(50);
	await expect.poll(async () => Math.round((await anchor.boundingBox())?.y ?? -1)).toBe(68);
	await showControls(page);
	await page.getByRole('link', { name: 'Vocabulary', exact: true }).click();
	await expect(texts).toHaveCount(211);
	await showControls(page);
	await page.getByRole('link', { name: 'Sentences', exact: true }).click();
	await expect(texts).toHaveCount(50);
	await expect.poll(async () => Math.round((await anchor.boundingBox())?.y ?? -1)).toBe(68);
	await showQuickSettings(page, 'Mining');
	await page.getByRole('combobox', { name: 'Sentence batch size', exact: true }).selectOption('all');
	await expect(page.getByText(/slower for large collections/)).toBeVisible();
	await expect(texts).toHaveCount(50);
	await page.getByRole('button', { name: 'Apply batch sizes', exact: true }).click();
	await expect(texts).toHaveCount(211);
	await expect.poll(async () => Math.round((await anchor.boundingBox())?.y ?? -1)).toBe(68);
});

test('recovers from a batch preference save failure and reloads the same page after retry', async ({ page }) => {
	await importReader(page, 74);
	await showQuickSettings(page, 'Mining');
	const size = page.getByRole('combobox', { name: 'Sentence batch size', exact: true });
	const apply = page.getByRole('button', { name: 'Apply batch sizes', exact: true });
	const text = page.locator('[data-reader-text] > p');
	await size.selectOption('50');
	await apply.click();
	await expect(text).toHaveCount(50);
	await showQuickSettings(page, 'Mining');
	const url = page.url();
	await page.evaluate(() => {
		const write = Storage.prototype.setItem;
		Storage.prototype.setItem = function (key, value) {
			if (key === 'ttsun:reader-preferences-v1') {
				Storage.prototype.setItem = write;
				throw new DOMException('Simulated unavailable preferences', 'QuotaExceededError');
			}
			write.call(this, key, value);
		};
	});
	await size.selectOption('25');
	await apply.click();
	await expect(page.getByText('Batch sizes could not be saved.', { exact: true })).toBeVisible();
	await expect(text).toHaveCount(50);
	await expect(page).toHaveURL(url);
	await apply.click();
	await expect(text).toHaveCount(25);
	await expect(page).toHaveURL(url);
});

test('focus mode and quick typography preserve extension-inserted DOM', async ({ page }) => {
	await page.goto('/reader/');
	const first = page.locator('[data-reader-text] > p').first();
	await expect(first).toBeVisible();
	await first.evaluate((entry) => {
		const annotation = document.createElement('span');
		annotation.dataset.testAnnotation = 'true';
		annotation.append(entry.firstChild!);
		entry.append(annotation);
	});
	const node = await first.locator('[data-test-annotation]').elementHandle();
	await showQuickSettings(page);
	await page.getByRole('radio', { name: 'Mincho', exact: true }).press('Space');
	await setRange(page.getByRole('slider', { name: 'Line height', exact: true }), 2.2);
	await setRange(page.getByRole('slider', { name: 'Entry spacing', exact: true }), 16);
	await expect(first).toHaveCSS('line-height', '48.4px');
	await expect(first).toHaveCSS('margin-bottom', '16px');
	await page.getByRole('button', { name: 'Enter focus mode', exact: true }).click();
	await expect(page.getByRole('contentinfo', { name: 'Reader controls', includeHidden: true })).toBeHidden();
	await page.getByRole('button', { name: 'Exit focus mode', exact: true }).click();
	expect(await first.locator('[data-test-annotation]').evaluate((current, before) => current === before, node)).toBe(true);
});

test('keeps the same anchor during successive typography changes with zero spacing', async ({ page }) => {
	await page.setViewportSize({ width: 1000, height: 560 });
	await page.goto('/reader/');
	const anchor = page.locator('#sentence-7');
	await anchor.evaluate((entry) => entry.scrollIntoView({ block: 'start' }));
	await showQuickSettings(page);
	await setRange(page.getByRole('slider', { name: 'Entry spacing', exact: true }), 0);
	await expect.poll(async () => Math.round((await anchor.boundingBox())?.y ?? -1)).toBe(68);
	await setRange(page.getByRole('slider', { name: 'Line height', exact: true }), 2.2);
	await expect.poll(async () => Math.round((await anchor.boundingBox())?.y ?? -1)).toBe(68);
});

test('a restored document can navigate again after a full-document mode change is interrupted', async ({ page }) => {
	await page.goto('/reader/');
	const first = page.locator('#sentence-0');
	await expect(first).toBeVisible();
	const original = await first.elementHandle();
	const modeUrl = /\/reader\/\?mode=vocabulary$/;
	await page.route(modeUrl, (route) => route.fulfill({ status: 204 }));
	await showControls(page);
	await page.getByRole('button', { name: 'Page 1 of 2', exact: true }).click();
	const response = page.waitForResponse(modeUrl);
	await page.getByRole('link', { name: 'Vocabulary', exact: true }).click();
	await response;
	await expect(page.getByRole('button', { name: 'Go to page', exact: true })).toBeDisabled();
	await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
	await expect(page.getByRole('button', { name: 'Go to page', exact: true })).toBeEnabled();
	await page.getByLabel('Page number').press('Escape');
	expect(await first.evaluate((entry, previous) => entry === previous, original)).toBe(true);
	await page.unroute(modeUrl);
	await page.getByRole('link', { name: 'Next', exact: true }).click();
	await expect(page.locator('#sentence-24')).toBeVisible();
});

test('global settings migrate prior appearance, persist changes and reset without losing collections', async ({ page }) => {
	await importReader(page, 2);
	await page.getByRole('link', { name: 'Library', exact: true }).click();
	await page.evaluate(() => localStorage.setItem('ttsun-prototype:appearance', JSON.stringify({ theme: 'sepia', fontSize: 34 })));
	await page.getByRole('link', { name: 'Settings', exact: true }).click();
	await expect(page.getByRole('radio', { name: 'Sepia', exact: true })).toBeChecked();
	await expect(page.getByRole('slider', { name: 'Font size', exact: true })).toHaveValue('34');
	await setRange(page.getByRole('slider', { name: 'Reader width', exact: true }), 700);
	await page.getByRole('radio', { name: 'Semibold', exact: true }).press('Space');
	await page.getByRole('button', { name: 'Library', exact: true }).click();
	await page.getByRole('combobox', { name: 'Library view', exact: true }).selectOption('list');
	await page.reload();
	await expect(page.getByRole('slider', { name: 'Reader width', exact: true })).toHaveValue('700');
	await expect(page.getByRole('radio', { name: 'Semibold', exact: true })).toBeChecked();
	await page.getByRole('button', { name: 'Library', exact: true }).click();
	await expect(page.getByRole('combobox', { name: 'Library view', exact: true })).toHaveValue('list');
	await page.getByRole('button', { name: 'Reset settings', exact: true }).click();
	await page.getByRole('button', { name: 'Restore defaults', exact: true }).click();
	await page.getByRole('button', { name: 'Appearance', exact: true }).click();
	await expect(page.getByRole('slider', { name: 'Font size', exact: true })).toHaveValue('22');
	await page.getByRole('button', { name: 'Library', exact: true }).click();
	await expect(page.getByRole('combobox', { name: 'Library view', exact: true })).toHaveValue('grid');
	await page.getByRole('link', { name: 'Library', exact: true }).click();
	await expect(page.getByRole('link', { name: 'Settings fixture', exact: true })).toBeVisible();
});

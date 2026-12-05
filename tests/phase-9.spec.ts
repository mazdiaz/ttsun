import { expect, test, type Page } from '@playwright/test';

async function openReader(page: Page) {
	await page.goto('/reader/');
	await expect(page.getByRole('button', { name: 'Hide reader controls' })).toBeEnabled();
}

test('quick settings have keyboard tabs and restore focus to the opener', async ({ page }) => {
	await openReader(page);
	const opener = page.getByRole('button', { name: 'Quick settings', exact: true });
	await opener.click();
	const appearance = page.getByRole('tab', { name: 'Appearance' });
	await expect(appearance).toBeFocused();
	await appearance.press('ArrowRight');
	const mining = page.getByRole('tab', { name: 'Mining' });
	await expect(mining).toBeFocused();
	await expect(mining).toHaveAttribute('aria-selected', 'true');
	await mining.press('Escape');
	await expect(page.getByRole('complementary', { name: 'Quick settings' })).toBeHidden();
	await expect(opener).toBeFocused();
});

test('rapid appearance input preserves a parsed descendant and the final value', async ({ page }) => {
	await openReader(page);
	const entry = page.locator('#sentence-7');
	await entry.evaluate((node) => {
		const token = document.createElement('span');
		token.append(...node.childNodes);
		node.append(token);
		node.scrollIntoView({ block: 'start' });
	});
	const parsed = await entry.locator('span').elementHandle();
	await page.getByRole('button', { name: 'Quick settings', exact: true }).click();
	const range = page.getByRole('slider', { name: 'Font size' });
	await range.evaluate((input: HTMLInputElement) => {
		for (const value of ['24', '25', '27', '31']) {
			input.value = value;
			input.dispatchEvent(new Event('input', { bubbles: true }));
		}
	});
	await expect(entry).toHaveCSS('font-size', '31px');
	await page.setViewportSize({ width: 768, height: 650 });
	await range.press('Escape');
	await expect(page.getByText('Entry 8 of 48')).toBeVisible();
	expect(await entry.locator('span').evaluate((current, original) => current === original, parsed)).toBe(true);
	await page.reload();
	await expect(entry).toHaveCSS('font-size', '31px');
});

test('global settings retain a mining draft and confirm before resetting', async ({ page }) => {
	await page.goto('/settings/');
	await page.getByRole('button', { name: 'Mining', exact: true }).click();
	const sentence = page.getByRole('combobox', { name: 'Sentence batch size' });
	await sentence.selectOption('25');
	await page.getByRole('button', { name: 'About', exact: true }).click();
	await expect(page.getByText('Version 0.1.0')).toBeVisible();
	await page.getByRole('button', { name: 'Mining', exact: true }).click();
	await expect(sentence).toHaveValue('25');
	await page.getByRole('button', { name: 'Reset settings', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Reset settings?' });
	await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(sentence).toHaveValue('25');
	await expect(page.getByRole('button', { name: 'Reset settings', exact: true })).toBeFocused();
});

async function expectNoHorizontalOverflow(page: Page, component: string) {
	const widths = await page.evaluate(() => ({
		document: document.documentElement.scrollWidth,
		viewport: document.documentElement.clientWidth
	}));
	expect(widths.document, component).toBeLessThanOrEqual(widths.viewport);
}

for (const width of [320, 390, 768, 1024, 1440, 1920]) {
	test(`library, expanded reader and settings fit ${width} CSS px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 720 });
		await page.goto('/');
		const title = 'A very long collection title '.repeat(5).trim();
		const picker = page.getByLabel('Jiten CSV file');
		await expect(picker).toBeEnabled();
		const rows = Array.from({ length: 425 }, (_, index) => `星${index},星${index}の光を観測した。`);
		await picker.setInputFiles({
			name: title + '.csv', mimeType: 'text/csv', buffer: Buffer.from(['Word,ExampleSentence', ...rows].join('\n'))
		});
		const collection = page.getByRole('link', { name: title, exact: true });
		await expect(collection).toBeVisible();
		await expectNoHorizontalOverflow(page, 'bookshelf');
		const readerUrl = await collection.getAttribute('href');
		await page.goto(readerUrl + '&mode=sentence&page=2');
		const last = page.locator('#sentence-399');
		await last.evaluate((entry) => entry.scrollIntoView({ block: 'start' }));
		await expect(page.getByRole('button', { name: 'Hide reader controls' })).toBeEnabled();
		const nav = page.getByRole('contentinfo', { name: 'Reader controls' });
		await expect(nav.getByText('Entry 400 of 425')).toBeVisible();
		expect((await last.boundingBox())!.y + (await last.boundingBox())!.height).toBeLessThan((await nav.boundingBox())!.y);
		await expectNoHorizontalOverflow(page, 'expanded reader');
		const jump = page.getByRole('button', { name: 'Page 2 of 3', exact: true });
		await jump.click();
		await expect(page.getByLabel('Page number')).toBeFocused();
		await expectNoHorizontalOverflow(page, 'page jump');
		await page.getByLabel('Page number').press('Escape');
		await expect(jump).toBeFocused();
		await page.getByRole('button', { name: 'Quick settings', exact: true }).click();
		await expect(page.getByRole('slider', { name: 'Reader width' })).toBeVisible();
		await expectNoHorizontalOverflow(page, 'quick settings');
		await page.goto('/settings/');
		await expect(page.getByRole('slider', { name: 'Reader width' })).toBeVisible();
		await expectNoHorizontalOverflow(page, 'global settings');
	});
}

test('theme controls apply the approved palette across routes and follow system dark', async ({ page }) => {
	await page.goto('/settings/');
	const canvas = page.locator('html');
	for (const [label, color] of [
		['Light', 'rgb(245, 243, 238)'], ['Dark', 'rgb(28, 30, 29)'], ['Sepia', 'rgb(237, 227, 208)']
	]) {
		await page.getByRole('radio', { name: label, exact: true }).press('Space');
		await expect(canvas).toHaveCSS('background-color', color);
	}
	await page.goto('/');
	await expect(canvas).toHaveCSS('background-color', 'rgb(237, 227, 208)');
	await page.goto('/reader/');
	await expect(canvas).toHaveCSS('background-color', 'rgb(237, 227, 208)');
	await page.goto('/settings/');
	await page.getByRole('radio', { name: 'System', exact: true }).press('Space');
	await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
	await expect(canvas).toHaveCSS('background-color', 'rgb(28, 30, 29)');
	await expect(page.getByRole('button', { name: 'Reset settings' })).toHaveCSS('transition-duration', '0s');
	await page.emulateMedia({ colorScheme: 'light' });
	await expect(canvas).toHaveCSS('background-color', 'rgb(245, 243, 238)');
});

test('the final slider value survives a preference write failure and retry', async ({ page }) => {
	await openReader(page);
	await page.getByRole('button', { name: 'Quick settings', exact: true }).click();
	await page.evaluate(() => {
		const write = Storage.prototype.setItem;
		Storage.prototype.setItem = function (key, value) {
			if (key === 'ttsun:reader-preferences-v1') {
				Storage.prototype.setItem = write;
				throw new DOMException('Simulated preference write failure', 'QuotaExceededError');
			}
			write.call(this, key, value);
		};
	});
	await page.getByRole('slider', { name: 'Font size', exact: true }).press('ArrowRight');
	await expect(page.getByText('Appearance preferences could not be saved.')).toBeVisible();
	await expect(page.locator('#sentence-0')).toHaveCSS('font-size', '23px');
	await page.getByRole('slider', { name: 'Entry spacing', exact: true }).press('ArrowRight');
	await expect(page.getByText('Appearance preferences could not be saved.')).toBeHidden();
	await page.reload();
	await expect(page.locator('#sentence-0')).toHaveCSS('font-size', '23px');
	await expect(page.locator('#sentence-0')).toHaveCSS('margin-bottom', '10px');
});


test('floating controls remain usable under a simulated top extension toolbar', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/reader/');
	await expect(page.locator('[data-reader-text] > p').first()).toBeVisible();
	await page.evaluate(() => {
		const overlay = document.createElement('div');
		overlay.id = 'test-extension-toolbar';
		overlay.style.cssText = 'position:fixed;inset:0 0 auto;height:56px;z-index:99999;background:#333';
		document.body.append(overlay);
	});
	const back = page.getByRole('link', { name: 'Library', exact: true });
	await page.getByRole('button', { name: 'Hide reader controls' }).click();
	const show = page.getByRole('button', { name: 'Show reader controls' });
	expect((await back.boundingBox())!.y).toBeGreaterThan(800);
	expect((await show.boundingBox())!.y).toBeGreaterThan(800);
	await show.click();
	await page.getByRole('button', { name: 'Quick settings', exact: true }).click();
	const close = page.getByRole('button', { name: 'Close quick settings' });
	expect((await close.boundingBox())!.y).toBeGreaterThan(700);
	await close.click();
	await page.getByRole('button', { name: 'Hide reader controls' }).click();
	await back.click();
	await expect(page).toHaveURL(/\/$/);
});

test('settings theme preview tiles and license are usable through pointer input', async ({ page, request }) => {
	await page.goto('/settings/');
	const dark = page.getByRole('radio', { name: 'Dark', exact: true });
	await dark.locator('..').click();
	await expect(dark).toBeChecked();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
	await page.getByRole('button', { name: 'About', exact: true }).click();
	const license = page.getByRole('link', { name: 'MIT License', exact: true });
	const href = await license.getAttribute('href');
	expect(href).not.toBeNull();
	const response = await request.get(href!);
	expect(response.ok()).toBeTruthy();
	expect(await response.text()).toContain('MIT License');
});


test('normal reader starts expanded, title is centered and mode segments have equal width', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/reader/?mode=sentence&page=1');
	await expect(page.getByRole('button', { name: 'Hide reader controls' })).toBeEnabled();
	const title = page.locator('.reader-actions h1');
	const box = (await title.boundingBox())!;
	expect(Math.abs(box.x + box.width / 2 - (await page.evaluate(() => document.documentElement.clientWidth)) / 2)).toBeLessThan(3);
	const mode = page.getByRole('navigation', { name: 'Reader mode' });
	const a = (await mode.getByText('Sentences', { exact: true }).boundingBox())!;
	const b = (await mode.getByText('Vocabulary', { exact: true }).boundingBox())!;
	expect(Math.abs(a.width - b.width)).toBeLessThan(2);
	expect(a.width).toBeGreaterThan(80);
	await page.getByRole('button', { name: 'Enter focus mode' }).click();
	await expect(page.getByRole('link', { name: 'Library', exact: true })).toHaveCount(0);
	await page.getByRole('button', { name: 'Exit focus mode' }).click();
	await expect(page.getByRole('button', { name: 'Hide reader controls' })).toBeEnabled();
	await expect(page.getByRole('navigation', { name: 'Reader mode' })).toBeVisible();
	await page.getByRole('button', { name: 'Enter focus mode' }).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('button', { name: 'Hide reader controls' })).toBeEnabled();
});

test('left and right arrows navigate batches, but not while adjusting settings', async ({ page }) => {
	await page.goto('/reader/?mode=sentence&page=1');
	await expect(page.locator('#sentence-0')).toBeVisible();
	await page.keyboard.press('ArrowRight');
	await expect(page).toHaveURL(/page=2/);
	await expect(page.locator('#sentence-24')).toBeVisible();
	await page.keyboard.press('ArrowLeft');
	await expect(page).toHaveURL(/page=1/);
	await expect(page.getByRole('button', { name: 'Quick settings', exact: true })).toBeEnabled();
	await page.getByRole('button', { name: 'Quick settings', exact: true }).click();
	const slider = page.getByRole('slider', { name: 'Font size', exact: true });
	await slider.press('ArrowRight');
	await expect(slider).toHaveValue('23');
	await expect(page).toHaveURL(/page=1/);
});

test('global settings line height and scaled reader width preview update and persist', async ({ page }) => {
	await page.goto('/settings/');
	const sample = page.locator('.sample');
	const line = page.getByRole('slider', { name: 'Line height', exact: true });
	const width = page.getByRole('slider', { name: 'Reader width', exact: true });
	await expect(line).toHaveValue('1.8');
	await expect(sample.locator('p').first()).toHaveCSS('line-height', '39.6px');
	await line.press('ArrowRight');
	await expect(line).toHaveValue('1.9');
	await expect(sample.locator('p').first()).toHaveCSS('line-height', '41.8px');
	const before = (await sample.boundingBox())!.width;
	await width.press('ArrowRight');
	await expect(width).toHaveValue('1000');
	await expect.poll(async () => (await sample.boundingBox())!.width).toBeGreaterThan(before);
	await page.reload();
	await expect(line).toHaveValue('1.9');
	await expect(width).toHaveValue('1000');
});

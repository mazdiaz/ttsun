import { expect, test, type Page } from '@playwright/test';

const reader = '[data-reader-text]';

async function openControls(page: Page) {
	await page.getByRole('button', { name: 'Show reader controls' }).click();
}

const batches = [
	{ mode: 'sentence', page: 1, first: '朝の台所で、お湯を沸かした。', last: '窓を開けると、冷たい風が入った。' },
	{ mode: 'sentence', page: 2, first: '夜明け前に観測所へ向かった。', last: '観測を終えて、静かに扉を閉めた。' },
	{ mode: 'vocabulary', page: 1, first: '朝食', last: '窓辺' },
	{ mode: 'vocabulary', page: 2, first: '観測所', last: '夜明け' }
];

for (const batch of batches) {
	test(`${batch.mode} page ${batch.page} matches its static control in source order`, async ({ page, request }) => {
		const staticUrl = `/control/${batch.mode}/${batch.page}/`;
		const response = await request.get(staticUrl);
		expect(response.ok()).toBe(true);
		const html = await response.text();
		expect(html).toContain(batch.first);
		expect(html).toContain(batch.last);
		await page.goto(staticUrl);
		const entries = page.locator(`${reader} > p`);
		await expect(entries).toHaveCount(24);
		const expected = await entries.allTextContents();
		expect(expected[0]).toBe(batch.first);
		expect(expected[23]).toBe(batch.last);

		await page.goto(`/reader/?mode=${batch.mode}&page=${batch.page}`);
		await expect(entries).toHaveText(expected);
		await expect(page.locator(reader)).toHaveAttribute('lang', 'ja');
		await expect(entries.first()).toHaveAttribute('data-entry-index', String((batch.page - 1) * 24));
		await expect(entries.last()).toHaveAttribute('data-entry-index', String(batch.page * 24 - 1));
	});
}

test('markup-like input stays selectable literal text', async ({ page }) => {
	await page.goto('/reader/?mode=sentence&page=2');
	const literal = '紙に「<b>星</b> & 月」と書いた。';
	const paragraph = page.locator(`${reader} > p`).filter({ hasText: literal });
	await expect(paragraph).toHaveText(literal);
	await expect(paragraph.locator('b')).toHaveCount(0);
	await paragraph.evaluate((element) => getSelection()?.selectAllChildren(element));
	expect(await page.evaluate(() => getSelection()?.toString())).toBe(literal);
});

test('wider inline translations keep vocabulary glyphs at the row start', async ({ page }) => {
	for (const url of ['/control/vocabulary/2/', '/reader/?mode=vocabulary&page=2']) {
		await page.goto(url);
		await page.addStyleTag({ content: `
			.migaku-token { display: inline-flex; flex-direction: column; align-items: center !important; }
			.migaku-ruby, .migaku-fragment { display: flex; flex-direction: column; }
			.migaku-fragment .migaku-surface { text-align: center !important; }
		` });
		const word = page.locator('#vocabulary-26');
		await expect(word).toHaveText('赤道儀');
		const offset = await word.evaluate((entry) => {
			const token = document.createElement('span');
			token.className = 'migaku-token';
			const ruby = document.createElement('ruby');
			ruby.className = 'migaku-ruby';
			const fragment = document.createElement('span');
			fragment.className = 'migaku-fragment';
			const surface = document.createElement('span');
			surface.className = 'migaku-surface';
			surface.append(entry.firstChild!);
			const translation = document.createElement('span');
			translation.textContent = 'equatorial mount';
			fragment.append(surface);
			ruby.append(fragment);
			token.append(ruby, translation);
			entry.append(token);
			const glyphs = document.createRange();
			glyphs.selectNodeContents(surface);
			return glyphs.getBoundingClientRect().left - entry.getBoundingClientRect().left;
		});
		expect(Math.abs(offset)).toBeLessThan(1);
		await expect(word.getByText('equatorial mount', { exact: true })).toBeVisible();
	}
});

test('previous, next and mode changes start new documents', async ({ page }) => {
	await page.goto('/reader/?mode=sentence&page=1');
	for (const [label, first] of [
		['Next', '夜明け前に観測所へ向かった。'],
		['Previous', '朝の台所で、お湯を沸かした。'],
		['Vocabulary', '朝食'],
		['Next', '観測所']
	]) {
		await openControls(page);
		await page.evaluate(() => document.documentElement.setAttribute('data-test-document', 'old'));
		await page.getByRole('link', { name: label, exact: true }).click();
		await expect(page.locator(`${reader} > p`).first()).toHaveText(first);
		await expect(page.locator('html')).not.toHaveAttribute('data-test-document');
	}
});

test('mid-batch reading positions survive mode changes and refresh independently', async ({ page }) => {
	await page.setViewportSize({ width: 1000, height: 560 });
	await page.goto('/reader/?mode=sentence&page=2');
	const sentence = page.locator('#sentence-34');
	await sentence.evaluate((entry) => entry.scrollIntoView({ block: 'start' }));
	await openControls(page);
	await page.getByRole('link', { name: 'Vocabulary', exact: true }).click();
	const vocabulary = page.locator('#vocabulary-7');
	await vocabulary.evaluate((entry) => entry.scrollIntoView({ block: 'start' }));
	await openControls(page);
	await page.getByRole('link', { name: 'Sentences', exact: true }).click();
	await expect.poll(async () => Math.round((await sentence.boundingBox())?.y ?? -1)).toBe(68);

	await openControls(page);
	await page.getByRole('link', { name: 'Vocabulary', exact: true }).click();
	await expect.poll(async () => Math.round((await vocabulary.boundingBox())?.y ?? -1)).toBe(68);
	await page.reload();
	await expect.poll(async () => Math.round((await vocabulary.boundingBox())?.y ?? -1)).toBe(68);

	await page.goto('/reader/?mode=sentence&page=1');
	await expect(page.locator(`${reader} > p`).first()).toHaveText('朝の台所で、お湯を沸かした。');
});

test('appearance, scroll and menu changes preserve paragraphs and inserted nodes', async ({ page }) => {
	await page.setViewportSize({ width: 1000, height: 560 });
	await page.goto('/reader/');
	const paragraph = page.locator(`${reader} > p`).first();
	await expect(paragraph).toHaveText('朝の台所で、お湯を沸かした。');
	await paragraph.evaluate((entry) => {
		const wrapper = document.createElement('span');
		wrapper.dataset.testExtension = 'true';
		wrapper.append(entry.firstChild!);
		entry.append(wrapper);
	});
	const original = await paragraph.elementHandle();
	const injected = await paragraph.locator('[data-test-extension]').elementHandle();
	await paragraph.click();
	await expect(page.getByRole('button', { name: 'Show reader controls' })).toBeVisible();
	const anchor = page.locator('#sentence-7');
	await anchor.evaluate((entry) => entry.scrollIntoView({ block: 'start' }));
	await openControls(page);
	await page.getByLabel('Theme').selectOption('sepia');
	await page.getByLabel('Font size').selectOption('28');
	await expect(paragraph).toHaveCSS('font-size', '28px');
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'sepia');
	await expect.poll(async () => Math.round((await anchor.boundingBox())?.y ?? -1)).toBe(68);
	await page.getByRole('button', { name: 'Hide reader controls' }).click();
	await page.setViewportSize({ width: 390, height: 640 });
	await expect.poll(async () => Math.round((await anchor.boundingBox())?.y ?? -1)).toBe(68);
	await expect(paragraph).toHaveText('朝の台所で、お湯を沸かした。');
	expect(await paragraph.evaluate((entry, previous) => entry === previous, original)).toBe(true);
	expect(await paragraph.locator('[data-test-extension]').evaluate((node, previous) => node === previous, injected)).toBe(true);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
	await page.reload();
	await expect(paragraph).toHaveCSS('font-size', '28px');
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'sepia');
});

test('reader measures its asynchronous load and complete text mount', async ({ page }) => {
	await page.goto('/reader/?page=999');
	await expect(page.locator(`${reader} > p`)).toHaveCount(24);
	await expect.poll(() => page.evaluate(() => performance.getEntriesByType('measure')
		.map((entry) => entry.name).filter((name) => name.startsWith('ttsun:')))).toEqual([
		'ttsun:reader-ready', 'ttsun:indexeddb', 'ttsun:mount'
	]);
});

test('the last entry can remain the reading anchor after shrinking the font', async ({ page }) => {
	await page.setViewportSize({ width: 1000, height: 560 });
	await page.goto('/reader/?mode=vocabulary&page=2');
	const lastEntry = page.locator('#vocabulary-47');
	await lastEntry.evaluate((entry) => entry.scrollIntoView({ block: 'start' }));
	await openControls(page);
	await page.getByLabel('Font size').selectOption('18');
	await expect.poll(async () => Math.round((await lastEntry.boundingBox())?.y ?? -1)).toBe(68);
	await page.setViewportSize({ width: 1000, height: 900 });
	await expect.poll(async () => Math.round((await lastEntry.boundingBox())?.y ?? -1)).toBe(68);
	await page.getByRole('link', { name: 'Sentences', exact: true }).click();
	await openControls(page);
	await page.getByRole('link', { name: 'Vocabulary', exact: true }).click();
	await expect.poll(async () => Math.round((await lastEntry.boundingBox())?.y ?? -1)).toBe(68);
});

test('a failed position write still allows the reader to return home', async ({ page }) => {
	await page.goto('/reader/');
	await openControls(page);
	await page.evaluate(() => {
		const put = IDBObjectStore.prototype.put;
		IDBObjectStore.prototype.put = function (value, key) {
			if (this.name === 'positions') throw new DOMException('Write unavailable', 'InvalidStateError');
			return put.call(this, value, key);
		};
	});
	await page.getByRole('link', { name: 'Next' }).click();
	await expect(page.getByRole('alert')).toContainText('The reading position could not be saved');
	await expect(page).toHaveURL(/\/reader\/$/);
	await page.getByRole('link', { name: 'Ttsun' }).click();
	await expect(page.getByRole('heading', { name: 'Ttsun', exact: true })).toBeVisible();
});

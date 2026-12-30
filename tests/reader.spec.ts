import { setRange } from './range-control';
import { expect, test, type Page } from '@playwright/test';

const reader = '[data-reader-text]';
const markupSample = '紙に「<b>星</b> & 月」と書いた。';

async function openControls(page: Page) {
	await expect(page.getByRole('button', { name: 'Hide reader controls' })).toBeEnabled();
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
	const paragraph = page.locator('#sentence-32');
	await expect(paragraph).toBeVisible();
	await page.evaluate((text) => new Promise<void>((resolve, reject) => {
		const request = indexedDB.open('ttsun-prototype');
		request.onerror = () => reject(request.error);
		request.onsuccess = () => {
			const database = request.result;
			const transaction = database.transaction('entries', 'readwrite');
			transaction.objectStore('entries').put({ mode: 'sentence', index: 32, text });
			transaction.oncomplete = () => resolve();
			transaction.onabort = () => reject(transaction.error);
			database.close();
		};
	}), markupSample);
	await page.reload();
	await expect(paragraph).toHaveText(markupSample);
	await expect(paragraph.locator('b')).toHaveCount(0);
	await paragraph.evaluate((element) => getSelection()?.selectAllChildren(element));
	expect(await page.evaluate(() => getSelection()?.toString())).toBe(markupSample);
});

test('the updated sentence fixture replaces the legacy sample and keeps the saved position', async ({ page }) => {
	await page.setViewportSize({ width: 1000, height: 560 });
	await page.goto('/control/sentence/2/');
	const sentences = await page.locator(`${reader} > p`).allTextContents();
	const corrected = '観測ノートに星と月の位置を記した。';
	await expect(page.locator('#sentence-32')).toHaveText(corrected);
	await page.evaluate(({ sentences, markupSample }) => new Promise<void>((resolve, reject) => {
		const request = indexedDB.open('ttsun-prototype', 1);
		request.onupgradeneeded = () => {
			const database = request.result;
			const entries = database.createObjectStore('entries', { keyPath: ['mode', 'index'] });
			const positions = database.createObjectStore('positions');
			sentences.forEach((text, offset) => {
				const index = 24 + offset;
				entries.add({ mode: 'sentence', index, text: index === 32 ? markupSample : text });
			});
			positions.put(32, 'sentence');
		};
		request.onerror = () => reject(request.error);
		request.onsuccess = () => {
			request.result.close();
			resolve();
		};
	}), { sentences, markupSample });

	await page.goto('/reader/?mode=sentence');
	const anchor = page.locator('#sentence-32');
	await expect(anchor).toHaveText(corrected);
	await expect.poll(async () => Math.round((await anchor.boundingBox())?.y ?? -1)).toBe(68);
});

test('wider inline translations keep Japanese glyphs at the row start in both modes', async ({ page }) => {
	for (const { url, id, text } of [
		{ url: '/control/sentence/2/', id: 'sentence-24', text: '夜明け前に観測所へ向かった。' },
		{ url: '/reader/?mode=sentence&page=2', id: 'sentence-24', text: '夜明け前に観測所へ向かった。' },
		{ url: '/control/vocabulary/2/', id: 'vocabulary-26', text: '赤道儀' },
		{ url: '/reader/?mode=vocabulary&page=2', id: 'vocabulary-26', text: '赤道儀' }
	]) {
		await page.goto(url);
		await page.addStyleTag({ content: `
			.migaku-token { display: inline-flex; flex-direction: column; align-items: center !important; }
			.migaku-ruby, .migaku-fragment { display: flex; flex-direction: column; }
			.migaku-fragment .migaku-surface { text-align: center !important; }
		` });
		const word = page.locator(`#${id}`);
		await expect(word).toHaveText(text);
		const offset = await word.evaluate((entry) => {
			const token = document.createElement('span');
			token.className = 'migaku-token';
			const ruby = document.createElement('ruby');
			ruby.className = 'migaku-ruby';
			const fragment = document.createElement('span');
			fragment.className = 'migaku-fragment';
			const surface = document.createElement('span');
			surface.className = 'migaku-surface';
			const original = entry.firstChild as Text;
			const tail = original.splitText(3);
			surface.append(original);
			const translation = document.createElement('span');
			translation.textContent = 'equatorial mount';
			fragment.append(surface);
			ruby.append(fragment);
			token.append(ruby, translation);
			entry.insertBefore(token, tail);
			const glyphs = document.createRange();
			glyphs.selectNodeContents(surface);
			return glyphs.getBoundingClientRect().left - entry.getBoundingClientRect().left;
		});
		expect(Math.abs(offset)).toBeLessThan(1);
		await expect(word.getByText('equatorial mount', { exact: true })).toBeVisible();
	}
});

test('previous and next keep the document; mode changes still start a new one', async ({ page }) => {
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
		if (label === 'Vocabulary') await expect(page.locator('html')).not.toHaveAttribute('data-test-document');
		else await expect(page.locator('html')).toHaveAttribute('data-test-document', 'old');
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
	await expect(page.getByRole('button', { name: 'Hide reader controls' })).toBeVisible();
	const anchor = page.locator('#sentence-7');
	await anchor.evaluate((entry) => entry.scrollIntoView({ block: 'start' }));
	await openControls(page);
	await page.getByRole('button', { name: 'Quick settings', exact: true }).click();
	await page.getByRole('radio', { name: 'Sepia', exact: true }).press('Space');
	await setRange(page.getByRole('slider', { name: 'Font size', exact: true }), 28);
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
	await page.getByRole('button', { name: 'Quick settings', exact: true }).click();
	await setRange(page.getByRole('slider', { name: 'Font size', exact: true }), 18);
	await page.getByRole('button', { name: 'Close quick settings', exact: true }).click();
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
	await page.getByRole('link', { name: 'Library' }).click();
	await expect(page.getByRole('heading', { name: 'Ttsun', exact: true })).toBeVisible();
});


test('in-place page turns keep chrome and document, replace only the batch, and refresh correctly', async ({ page }) => {
	await page.goto('/reader/?mode=sentence&page=1');
	const region = page.locator('[data-reader-text]');
	await expect(region.locator('#sentence-0')).toBeVisible();
	const first = await region.locator('#sentence-0').elementHandle();
	const shell = await page.locator('.reader-controls-shell').elementHandle();
	await page.evaluate(() => document.documentElement.dataset.inPlace = 'yes');
	await page.getByRole('link', { name: 'Next', exact: true }).click();
	await expect(region.locator('#sentence-24')).toBeVisible();
	await expect(page).toHaveURL(/page=2/);
	await expect(page.locator('html')).toHaveAttribute('data-in-place', 'yes');
	expect(await first!.evaluate(node => node.isConnected)).toBe(false);
	expect(await page.locator('.reader-controls-shell').evaluate((node, old) => node === old, shell)).toBe(true);
	await page.goBack();
	await expect(region.locator('#sentence-0')).toBeVisible();
	await expect(page).toHaveURL(/page=1/);
	await page.goForward();
	await expect(region.locator('#sentence-24')).toBeVisible();
	await expect(page).toHaveURL(/page=2/);
	await page.reload();
	await expect(region.locator('#sentence-24')).toBeVisible();
	await expect(page.locator('html')).not.toHaveAttribute('data-in-place');
	await expect(page.getByRole('button', { name: 'Page 2 of 2', exact: true })).toBeVisible();
});

test('a failed page save keeps the existing batch and can be retried', async ({ page }) => {
	await page.goto('/reader/?mode=sentence&page=1');
	const first = page.locator('#sentence-0');
	await expect(first).toBeVisible();
	const original = await first.elementHandle();
	await page.evaluate(() => {
		const put = IDBObjectStore.prototype.put;
		IDBObjectStore.prototype.put = function (value, key) {
			if (this.name === 'positions') {
				IDBObjectStore.prototype.put = put;
				throw new DOMException('Write unavailable', 'InvalidStateError');
			}
			return put.call(this, value, key);
		};
	});
	await page.getByRole('link', { name: 'Next', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeVisible();
	await expect(page).toHaveURL(/page=1/);
	expect(await first.evaluate((node, old) => node === old, original)).toBe(true);
	await page.getByRole('link', { name: 'Next', exact: true }).click();
	await expect(page.locator('#sentence-24')).toBeVisible();
	await expect(page).toHaveURL(/page=2/);
});


test('manual refresh reloads the current page and restores the current entry', async ({ page }) => {
	await page.setViewportSize({ width: 1000, height: 560 });
	await page.goto('/reader/?mode=sentence&page=1');
	await expect(page.locator('#sentence-0')).toBeVisible();
	await page.getByRole('link', { name: 'Next', exact: true }).click();
	await expect(page.locator('#sentence-24')).toBeVisible();
	const entry = page.locator('#sentence-30');
	await entry.evaluate(node => node.scrollIntoView({ block: 'start' }));
	await expect.poll(async () => Math.round((await entry.boundingBox())?.y ?? -1)).toBe(68);
	await page.evaluate(() => document.documentElement.dataset.beforeRefresh = 'yes');
	await page.getByRole('button', { name: 'Refresh page', exact: true }).click();
	await expect(page.locator('html')).not.toHaveAttribute('data-before-refresh');
	await expect(page).toHaveURL(/mode=sentence&page=2$/);
	await expect.poll(async () => Math.round((await entry.boundingBox())?.y ?? -1)).toBe(68);
	await expect(page.getByRole('button', { name: 'Page 2 of 2', exact: true })).toBeVisible();
});

test('refresh remains usable at narrow widths', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto('/reader/?mode=vocabulary&page=2');
	const refresh = page.getByRole('button', { name: 'Refresh page', exact: true });
	await expect(refresh).toBeEnabled();
	await expect(refresh).toBeInViewport();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});


test('reader counters remain paint-only and update on in-place page turns after parser mutation', async ({page}) => {
	await page.goto('/reader/?mode=sentence&page=1');
	await expect(page.locator('#sentence-0')).toBeVisible();
	const jump = page.locator('button[aria-controls="page-jump"]');
	const position = page.locator('.saved-position .reader-counter');
	await expect(jump).toHaveAttribute('data-counter','Page 1 of 2');
	await expect(position).toHaveAttribute('data-counter',/^Entry 1 of /);
	// Simulate a parser that removes and replaces text nodes, not attributes.
	await page.evaluate(() => {
		for (const element of document.querySelectorAll('.batch-navigation button[aria-controls="page-jump"], .saved-position span')) {
			for (const node of Array.from(element.childNodes)) {
				if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
				const replacement = document.createElement('span');
				replacement.className = 'test-migaku';
				replacement.textContent = node.textContent;
				node.replaceWith(replacement);
			}
		}
	});
	await page.getByRole('link',{name:'Next',exact:true}).click();
	await expect(page.locator('#sentence-24')).toBeVisible();
	await expect(jump).toHaveAttribute('data-counter','Page 2 of 2');
	await expect(position).toHaveAttribute('data-counter',/^Entry 25 of /);
	await expect(jump).toHaveAccessibleName('Page 2 of 2');
	expect(await jump.evaluate(node=>getComputedStyle(node,'::before').content)).toBe('"Page 2 of 2"');
	expect(await position.evaluate(node=>getComputedStyle(node,'::before').content)).toMatch(/^"Entry 25 of /);
	await expect(page.locator('.batch-navigation .test-migaku, .saved-position .test-migaku')).toHaveCount(0);
	await page.getByRole('link',{name:'Previous',exact:true}).click();
	await expect(jump).toHaveAttribute('data-counter','Page 1 of 2');
	await expect(position).toHaveAttribute('data-counter',/^Entry 1 of /);
});

test('vocabulary displays multiple entries per row and keeps native paragraph nodes', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/reader/?mode=vocabulary&page=1');
	const entries = page.locator(`${reader} > p`);
	await expect(entries).toHaveCount(24);
	await expect(page.locator(reader)).toHaveAttribute('data-reader-mode', 'vocabulary');
	const rowYs = await entries.evaluateAll(nodes => nodes.slice(0, 5).map(node => Math.round(node.getBoundingClientRect().top)));
	expect(new Set(rowYs).size).toBe(1);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
});

test('reader page jump and docked title do not overlap or collapse at medium widths', async ({ page }) => {
	await page.setViewportSize({ width: 600, height: 720 });
	await page.goto('/reader/?mode=sentence&page=1');
	await page.getByRole('button', { name: 'Page 1 of 2', exact: true }).click();
	const gap = await page.evaluate(() => {
		const jump = document.getElementById('page-jump')!.getBoundingClientRect();
		const bar = document.querySelector('.reader-actions')!.getBoundingClientRect();
		return bar.top - jump.bottom;
	});
	expect(gap).toBeGreaterThanOrEqual(4);
	await page.getByLabel('Page number').press('Escape');

	await page.setViewportSize({ width: 920, height: 720 });
	await page.getByRole('button', { name: 'Quick settings', exact: true }).click();
	const titleWidth = await page.locator('.reader-actions h1').evaluate(node => node.getBoundingClientRect().width);
	expect(titleWidth).toBeGreaterThan(100);
});

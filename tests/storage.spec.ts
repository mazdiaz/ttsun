import { expect, test, type Page } from '@playwright/test';

async function pngCover(page: Page, width: number, height: number) {
	const base64 = await page.evaluate(({ width, height }) => {
		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;
		const context = canvas.getContext('2d')!;
		context.fillStyle = '#4576a2';
		context.fillRect(0, 0, width, height);
		return canvas.toDataURL('image/png').split(',')[1];
	}, { width, height });
	return { name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

async function importCollection(page: Page, title: string, word: string) {
	const input = page.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	await input.setInputFiles({
		name: `${title}.csv`, mimeType: 'text/csv',
		buffer: Buffer.from(`Word,ExampleSentence\n${word},${word}を見た。\n`)
	});
	const link = page.getByRole('link', { name: title, exact: true });
	await expect(link).toBeVisible();
	return (await link.getAttribute('href'))!;
}

function manage(page: Page, title: string) {
	return page.getByRole('button', { name: `Manage ${title}`, exact: true }).click();
}

function storedKeys(page: Page) {
	return page.evaluate(async () => {
		const database = await new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open('ttsun');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		const stores = [...database.objectStoreNames];
		try {
			const tx = database.transaction(stores);
			const pairs = await Promise.all(stores.map((name) => new Promise<[string, IDBValidKey[]]>((resolve, reject) => {
				const request = tx.objectStore(name).getAllKeys();
				request.onsuccess = () => resolve([name, request.result]);
				request.onerror = () => reject(request.error);
			})));
			return Object.fromEntries(pairs);
		} finally { database.close(); }
	});
}

function readProgress(page: Page, id: string) {
	return page.evaluate(async (id) => {
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open('ttsun');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		try {
			const tx = db.transaction(['positions', 'collections']);
			function get<T>(request: IDBRequest<T>) {
				return new Promise<T>((resolve, reject) => {
					request.onsuccess = () => resolve(request.result);
					request.onerror = () => reject(request.error);
				});
			}
			const [position, collection] = await Promise.all([
				get(tx.objectStore('positions').get([id, 'sentence'])),
				get(tx.objectStore('collections').get(id))
			]);
			return { position: position?.index, updatedAt: position?.updatedAt, lastOpenedAt: collection?.lastOpenedAt };
		} finally { db.close(); }
	}, id);
}

test('upgrades Phase 6.3 collections in place and reports a blocked upgrade', async ({ page, context }) => {
	await page.goto('/control/sentence/1/');
	await page.evaluate(() => new Promise<void>((resolve, reject) => {
		const request = indexedDB.open('ttsun', 1);
		request.onupgradeneeded = () => {
			const db = request.result;
			const collections = db.createObjectStore('collections', { keyPath: 'id' });
			collections.createIndex('fingerprint', 'fingerprint');
			collections.add({
				id: 'legacy', title: 'Legacy', filename: 'legacy.csv', headers: ['Word', 'ExampleSentence'],
				fingerprint: 'legacy-hash', importedAt: 1700000000000, rowCount: 2,
				processingVersion: 1, counts: { vocabulary: 2, sentence: 2 }, lastMode: 'sentence'
			});
			const sourceRows = db.createObjectStore('sourceRows', { keyPath: ['collectionId', 'rowIndex'] });
			const sentences = db.createObjectStore('sentences', { keyPath: ['collectionId', 'index'] });
			const vocabulary = db.createObjectStore('vocabulary', { keyPath: ['collectionId', 'index'] });
			['朝', '月'].forEach((text, index) => {
				const sentence = `${text}を見た。`;
				sourceRows.add({ collectionId: 'legacy', rowIndex: index, fields: [text, sentence] });
				sentences.add({ collectionId: 'legacy', rowIndex: index, index, text: sentence });
				vocabulary.add({ collectionId: 'legacy', rowIndex: index, index, text });
			});
			const positions = db.createObjectStore('positions', { keyPath: ['collectionId', 'mode'] });
			positions.add({ collectionId: 'legacy', mode: 'sentence', index: 1, updatedAt: 1700000000000 });
			positions.add({ collectionId: 'legacy', mode: 'vocabulary', index: 0, updatedAt: 1700000000000 });
		};
		request.onerror = () => reject(request.error);
		request.onsuccess = () => {
			window.addEventListener('release-test-storage', () => request.result.close(), { once: true });
			resolve();
		};
	}));
	const upgraded = await context.newPage();
	await upgraded.goto('/');
	await expect(upgraded.getByRole('status')).toContainText('Close the other Ttsun tabs');
	await expect(upgraded.getByLabel('Jiten CSV file')).toBeDisabled();
	await page.evaluate(() => window.dispatchEvent(new Event('release-test-storage')));
	await expect(upgraded.getByLabel('Jiten CSV file')).toBeEnabled();
	await expect(upgraded.getByRole('link', { name: 'Legacy', exact: true })).toBeVisible();
	expect(await storedKeys(upgraded)).toEqual({
		collections: ['legacy'], covers: [], sourceRows: [['legacy', 0], ['legacy', 1]],
		sentences: [['legacy', 0], ['legacy', 1]], vocabulary: [['legacy', 0], ['legacy', 1]],
		positions: [['legacy', 'sentence'], ['legacy', 'vocabulary']]
	});
	await upgraded.getByRole('link', { name: 'Legacy', exact: true }).click();
	await expect(upgraded.locator('[data-reader-text] > p')).toHaveText(['朝を見た。', '月を見た。']);
	await expect.poll(async () => Math.round((await upgraded.locator('#sentence-1').boundingBox())?.y ?? -1)).toBe(68);
});

test('leaves a newer database intact and explains how to recover', async ({ page }) => {
	await page.goto('/control/sentence/1/');
	await page.evaluate(() => new Promise<void>((resolve, reject) => {
		const request = indexedDB.open('ttsun', 3);
		request.onupgradeneeded = () => request.result.createObjectStore('future').put('preserve', 'example');
		request.onerror = () => reject(request.error);
		request.onsuccess = () => { request.result.close(); resolve(); };
	}));
	await page.goto('/');
	await expect(page.getByRole('status')).toContainText('newer version of Ttsun');
	await expect(page.getByLabel('Jiten CSV file')).toBeDisabled();
	expect(await storedKeys(page)).toEqual({ future: ['example'] });
});

test('synchronizes rename and confirmed deletion across tabs, while keeping other collections', async ({ page, context }) => {
	await page.goto('/');
	const firstUrl = await importCollection(page, 'First', '朝');
	const otherUrl = await importCollection(page, 'Second', '月');
	const secondId = new URL(otherUrl, page.url()).searchParams.get('id');
	const other = await context.newPage();
	await other.goto('/');
	await manage(page, 'First');
	await page.getByLabel('Collection title').fill('Renamed');
	await page.getByRole('button', { name: 'Save title' }).click();
	await expect(other.getByRole('link', { name: 'Renamed', exact: true })).toHaveAttribute('href', firstUrl);
	await expect(page.getByRole('link', { name: 'Renamed', exact: true })).toHaveAttribute('href', firstUrl);
	const staleReader = await context.newPage();
	await staleReader.goto(firstUrl);
	await expect(staleReader.locator('[data-reader-text] > p')).toHaveText('朝を見た。');
	await page.getByLabel('Custom cover').setInputFiles(await pngCover(page, 1, 1));
	await expect(page.getByRole('img', { name: 'Custom cover preview' })).toBeVisible();
	await page.getByRole('button', { name: 'Delete collection', exact: true }).click();
	await page.getByRole('button', { name: 'Cancel deletion' }).click();
	await expect(page.getByRole('link', { name: 'Renamed', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Delete collection', exact: true }).click();
	await page.getByRole('button', { name: 'Permanently delete' }).click();
	await expect(other.getByRole('link', { name: 'Renamed', exact: true })).toHaveCount(0);
	await expect(other.getByRole('link', { name: 'Second', exact: true })).toBeVisible();
	await staleReader.getByRole('link', { name: 'Library', exact: true }).click();
	expect(await storedKeys(page)).toEqual({
		collections: [secondId], covers: [], sourceRows: [[secondId, 0]], sentences: [[secondId, 0]],
		vocabulary: [[secondId, 0]], positions: [[secondId, 'sentence'], [secondId, 'vocabulary']]
	});
	await other.goto(firstUrl);
	await expect(other.getByRole('alert')).toContainText('This collection is unavailable');
});

test('keeps a pending import when its duplicate is deleted in another tab', async ({ page, context }) => {
	await page.goto('/');
	await importCollection(page, 'Original', '朝');
	const other = await context.newPage();
	await other.goto('/');
	const input = other.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	await input.setInputFiles({ name: 'New.csv', mimeType: 'text/csv', buffer: Buffer.from('Word,ExampleSentence\n朝,朝を見た。\n') });
	await expect(other.getByRole('link', { name: 'Open existing' })).toBeVisible();
	await manage(page, 'Original');
	await page.getByRole('button', { name: 'Delete collection', exact: true }).click();
	await page.getByRole('button', { name: 'Permanently delete' }).click();
	await expect(other.getByRole('link', { name: 'Open existing' })).toHaveCount(0);
	await other.getByRole('button', { name: 'Continue import' }).click();
	await expect(other.getByRole('link', { name: 'New', exact: true })).toBeVisible();
	expect((await storedKeys(other)).collections).toHaveLength(1);
});

test('an older tab cannot overwrite a more recent reading position when it exits', async ({ page, context }) => {
	await page.setViewportSize({ width: 1000, height: 560 });
	await page.goto('/');
	const csv = 'Word,ExampleSentence\n' + Array.from({ length: 24 }, (_, i) => `星${i},星${i}を見た。`).join('\n');
	const input = page.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	await input.setInputFiles({ name: 'Shared.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
	const link = page.getByRole('link', { name: 'Shared', exact: true });
	const url = (await link.getAttribute('href'))!;
	const id = new URL(url, page.url()).searchParams.get('id')!;
	await link.click();
	await page.locator('#sentence-5').evaluate((entry) => entry.scrollIntoView({ block: 'start' }));
	await expect.poll(async () => (await readProgress(page, id)).position).toBe(5);

	const newer = await context.newPage();
	await newer.setViewportSize({ width: 1000, height: 560 });
	await newer.goto(url);
	await newer.locator('#sentence-12').evaluate((entry) => entry.scrollIntoView({ block: 'start' }));
	await expect.poll(async () => (await readProgress(newer, id)).position).toBe(12);
	await page.getByRole('link', { name: 'Library', exact: true }).click();
	const progress = await readProgress(page, id);
	expect(progress.position).toBe(12);
	expect(progress.lastOpenedAt).toBeGreaterThan(0);
});

test('opening and leaving a saved batch does not timestamp the existing anchor as new progress', async ({ page }) => {
	await page.goto('/');
	const url = await importCollection(page, 'Observe', '雲');
	const id = new URL(url, page.url()).searchParams.get('id')!;
	const before = await readProgress(page, id);
	await page.getByRole('link', { name: 'Observe', exact: true }).click();
	await expect(page.locator('[data-reader-text] > p')).toHaveText('雲を見た。');
	await page.getByRole('link', { name: 'Library', exact: true }).click();
	const after = await readProgress(page, id);
	expect(after.lastOpenedAt).toBeGreaterThan(before.updatedAt);
	expect(after.updatedAt).toBe(before.updatedAt);
});

test('denied persistent storage does not prevent imports', async ({ page }) => {
	await page.goto('/');
	await page.evaluate(() => {
		navigator.storage.persisted = async () => false;
		navigator.storage.persist = async () => false;
	});
	await page.getByText('Browser storage', { exact: true }).click();
	await page.getByRole('button', { name: 'Request persistent storage' }).click();
	await expect(page.getByRole('status')).toHaveText('The browser did not grant persistent storage.');
	await importCollection(page, 'Local', '海');
});

test('stores a decoded cover, rejects an invalid replacement, and removes the cover alone', async ({ page }) => {
	await page.goto('/');
	await importCollection(page, 'Album', '雲');
	const before = await storedKeys(page);
	await manage(page, 'Album');
	const input = page.getByLabel('Custom cover');
	await input.setInputFiles(await pngCover(page, 640, 960));
	const cover = page.getByRole('img', { name: 'Custom cover preview' });
	await expect(cover).toBeVisible();
	await expect.poll(() => cover.evaluate((image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight])).toEqual([320, 480]);
	await page.evaluate(() => {
		const put = IDBObjectStore.prototype.put;
		IDBObjectStore.prototype.put = function (value, key) {
			if (this.name === 'collections') {
				IDBObjectStore.prototype.put = put;
				throw new DOMException('Simulated quota failure', 'QuotaExceededError');
			}
			return put.call(this, value, key);
		};
	});
	await input.setInputFiles(await pngCover(page, 100, 100));
	await expect(page.getByRole('alert')).toContainText('storage limit was reached');
	await input.setInputFiles({ name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('invalid image') });
	await expect(page.getByRole('alert')).toContainText('valid PNG, JPEG, or WebP');
	await expect(cover).toBeVisible();
	await page.reload();
	await manage(page, 'Album');
	await expect(cover).toBeVisible();
	await expect.poll(() => cover.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(320);
	await input.setInputFiles(await pngCover(page, 100, 100));
	await expect.poll(() => cover.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(100);
	await page.getByRole('button', { name: 'Remove cover' }).click();
	await expect(cover).toHaveCount(0);
	expect(await storedKeys(page)).toEqual(before);
});

test('shows a committed rename and cover even if follow-up storage reads fail', async ({ page }) => {
	await page.goto('/');
	await importCollection(page, 'Original', '月');
	await manage(page, 'Original');
	await page.evaluate(() => {
		const getAll = IDBObjectStore.prototype.getAll;
		const get = IDBObjectStore.prototype.get;
		IDBObjectStore.prototype.getAll = function (...args) {
			if (this.name === 'collections') throw new DOMException('Simulated library read failure', 'UnknownError');
			return getAll.apply(this, args);
		};
		IDBObjectStore.prototype.get = function (...args) {
			if (this.name === 'covers') throw new DOMException('Simulated cover read failure', 'UnknownError');
			return get.apply(this, args);
		};
	});
	await page.getByLabel('Collection title').fill('Renamed');
	await page.getByRole('button', { name: 'Save title' }).click();
	await expect(page.getByRole('link', { name: 'Renamed', exact: true })).toBeVisible();
	await page.getByLabel('Custom cover').setInputFiles(await pngCover(page, 80, 120));
	const cover = page.getByRole('img', { name: 'Custom cover preview' });
	await expect.poll(() => cover.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(80);
	await page.getByLabel('Custom cover').setInputFiles(await pngCover(page, 120, 80));
	await expect.poll(() => cover.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(120);
	await page.getByRole('button', { name: 'Close collection settings' }).click();
	await expect(cover).toHaveCount(0);
	await manage(page, 'Renamed');
	await expect.poll(() => cover.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(120);
});

test('rolls back deletion if an associated store fails', async ({ page }) => {
	await page.goto('/');
	await importCollection(page, 'Retained', '海');
	const before = await storedKeys(page);
	await page.evaluate(() => {
		const remove = IDBObjectStore.prototype.delete;
		IDBObjectStore.prototype.delete = function (key) {
			if (this.name === 'sentences') {
				IDBObjectStore.prototype.delete = remove;
				throw new DOMException('Simulated failure', 'UnknownError');
			}
			return remove.call(this, key);
		};
	});
	await manage(page, 'Retained');
	await page.getByRole('button', { name: 'Delete collection', exact: true }).click();
	await page.getByRole('button', { name: 'Permanently delete' }).click();
	await expect(page.getByRole('alert')).toContainText('Could not delete');
	await expect(page.getByRole('link', { name: 'Retained', exact: true })).toBeVisible();
	expect(await storedKeys(page)).toEqual(before);
});

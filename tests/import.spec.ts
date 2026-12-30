import { expect, test, type Page } from '@playwright/test';

const rows = [
	[' 観測 ', 'かんそく', '001', 'A comma, a "quote"\r\nand a second line', '　**観測**を続けた。　', ' extra '],
	['観測', 'カンソク', '002', '', '観測を続けた。', ''],
	['', '', '', '', '夜明けの**空**を見た。', 'retained'],
	['<b>星図</b>', 'せいず', '004', '', '', ''],
	['月', 'つき', '005', '', '月を見た。 **未完', '']
];
const headers = ['Word', 'ReadingKana', 'Occurences', 'Definitions', 'ExampleSentence', 'Extra'];
const csv = '\uFEFF' + [headers, ...rows].map((row) =>
	row.map((field) => `"${field.replaceAll('"', '""')}"`).join(',')
).join('\r\n') + '\r\n';

async function selectCsv(page: Page, name: string, content: string | Buffer) {
	const picker = page.getByLabel('Jiten CSV file');
	await expect(picker).toBeEnabled();
	await picker.setInputFiles({ name, mimeType: 'text/csv', buffer: typeof content === 'string' ? Buffer.from(content) : content });
}

function openCollection(page: Page, title: string) {
	return page.getByRole('link', { name: title, exact: true }).click();
}

async function inspectDb(page: Page) {
	return page.evaluate(async () => {
		const database = await new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open('ttsun');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		try {
			const names = ['collections', 'sourceRows', 'sentences', 'vocabulary', 'positions'];
			const tx = database.transaction(names);
			const records = await Promise.all(names.map((name) => new Promise<unknown[]>((resolve, reject) => {
				const request = tx.objectStore(name).getAll();
				request.onsuccess = () => resolve(request.result);
				request.onerror = () => reject(request.error);
			})));
			return Object.fromEntries(names.map((name, index) => [name, records[index]]));
		} finally {
			database.close();
		}
	});
}

test('imports quoted Jiten CSV locally and opens ordered sentence and vocabulary batches', async ({ page }) => {
	const externalRequests: string[] = [];
	page.context().on('request', (request) => {
		if (!request.url().startsWith('http://127.0.0.1:4174/')) externalRequests.push(request.url());
	});
	await page.goto('/');
	await selectCsv(page, 'Observatory.csv', csv);
	await expect(page.getByRole('link', { name: 'Observatory', exact: true })).toBeVisible();
	await expect(page.getByRole('status')).toContainText('Unmatched');
	await expect(page).toHaveURL(/:4174\/$/);
	const stored = await inspectDb(page);
	expect(stored.collections).toEqual([expect.objectContaining({ headers, filename: 'Observatory.csv', rowCount: 5 })]);
	expect(stored.sourceRows).toEqual(rows.map((fields, rowIndex) => expect.objectContaining({ fields, rowIndex })));
	expect(stored.sentences).toEqual([
		expect.objectContaining({ index: 0, rowIndex: 0, text: '観測を続けた。' }),
		expect.objectContaining({ index: 1, rowIndex: 2, text: '夜明けの空を見た。' }),
		expect.objectContaining({ index: 2, rowIndex: 4, text: '月を見た。 **未完' })
	]);
	expect(stored.vocabulary).toHaveLength(4);
	await page.reload();
	await openCollection(page, 'Observatory');
	const entries = page.locator('[data-reader-text] > p');
	await expect(entries).toHaveText(['観測を続けた。', '夜明けの空を見た。', '月を見た。 **未完']);
	await expect(page.getByRole('button', { name: 'Hide reader controls' })).toBeEnabled();
	await page.getByRole('link', { name: 'Vocabulary' }).click();
	await expect(entries).toHaveText(['観測', '観測', '<b>星図</b>', '月']);
	await expect(entries.locator('b')).toHaveCount(0);
	await page.reload();
	await expect(entries).toHaveCount(4);
	expect(externalRequests).toEqual([]);
});

test('offers cancel, open existing and independent copy for identical bytes', async ({ page }) => {
	await page.goto('/');
	await selectCsv(page, 'First.csv', 'Word\n夜空\n');
	const existing = page.getByRole('link', { name: 'First', exact: true });
	const firstUrl = await existing.getAttribute('href');
	await selectCsv(page, 'Renamed.csv', 'Word\n夜空\n');
	await expect(page.getByRole('link', { name: 'Open existing' })).toBeVisible();
	await page.getByRole('button', { name: 'Cancel import' }).click();
	await expect(page.getByRole('link', { name: 'Renamed', exact: true })).toHaveCount(0);
	await selectCsv(page, 'Renamed.csv', 'Word\n夜空\n');
	await page.getByRole('link', { name: 'Open existing' }).click();
	await expect(page.locator('[data-reader-text] > p')).toHaveText(['夜空']);
	await expect(page.getByRole('button', { name: 'Hide reader controls' })).toBeEnabled();
	await expect(page.getByRole('link', { name: 'Sentences unavailable' })).toBeVisible();
	await page.getByRole('link', { name: 'Library', exact: true }).click();
	await selectCsv(page, 'Renamed.csv', 'Word\n夜空\n');
	await page.getByRole('button', { name: 'Import independent copy' }).click();
	const copy = page.getByRole('link', { name: 'Renamed', exact: true });
	await expect(copy).toBeVisible();
	expect(await copy.getAttribute('href')).not.toBe(firstUrl);
	const stored = await inspectDb(page);
	expect(stored.collections).toHaveLength(2);
	expect(stored.vocabulary).toHaveLength(2);
	await copy.click();
	await expect(page.locator('[data-reader-text] > p')).toHaveText(['夜空']);
});

test('rejects malformed or unusable CSVs and retains a valid collection', async ({ page }) => {
	await page.goto('/');
	await selectCsv(page, 'Good.csv', 'Word\n月\n');
	await expect(page.getByRole('link', { name: 'Good', exact: true })).toBeVisible();
	for (const [content, message] of [
		[Buffer.from([0xff, 0xfe, 0x30]), /UTF-8/],
		['ReadingKana\nつき\n', /Word column/],
		['Word,Word\n月,月\n', /unique/],
		['Word,Extra\n月,x,y\n', /record 2/],
		['Word,Extra\n"月,x\n', /quoted/],
		['Word,Extra\n月"面,x\n', /quoted/],
		['Word\n' + '月\n'.repeat(50_001), /50,000 records/],
		['Word,' + 'x,'.repeat(500_000), /500,000 fields/],
		['Word,ExampleSentence\n,月を見た。\n', /usable words/]
	] as const) {
		await selectCsv(page, 'Invalid.csv', content);
		await expect(page.getByRole('alert')).toContainText(message);
	}
	const stored = await inspectDb(page);
	expect(stored.collections).toEqual([expect.objectContaining({ title: 'Good' })]);
	await expect(page.getByRole('link', { name: 'Invalid', exact: true })).toHaveCount(0);
});

test('preserves separate records when LF and CRLF are mixed', async ({ page }) => {
	await page.goto('/');
	await selectCsv(page, 'Mixed.csv', 'Word,Definitions\r\n赤,"red\nsecond line"\n青,blue\r\n緑,green\r');
	await expect(page.getByRole('link', { name: 'Mixed', exact: true })).toBeVisible();
	expect((await inspectDb(page)).sourceRows[0]).toEqual(expect.objectContaining({ fields: ['赤', 'red\nsecond line'] }));
	await openCollection(page, 'Mixed');
	await expect(page.locator('[data-reader-text] > p')).toHaveText(['赤', '青', '緑']);
});

test('rolls back all stores if an import fails during a write and allows retry', async ({ page }) => {
	await page.goto('/');
	await selectCsv(page, 'Good.csv', 'Word\n月\n');
	await expect(page.getByRole('link', { name: 'Good', exact: true })).toBeVisible();
	const before = await inspectDb(page);
	await page.evaluate(() => {
		const add = IDBObjectStore.prototype.add;
		IDBObjectStore.prototype.add = function (value, key) {
			if (this.name === 'sourceRows') {
				IDBObjectStore.prototype.add = add;
				throw new DOMException('Simulated quota failure', 'QuotaExceededError');
			}
			return add.call(this, value, key);
		};
	});
	await selectCsv(page, 'Retry.csv', 'Word,ExampleSentence\n夜空,夜空を見た。\n');
	await expect(page.getByRole('alert')).toContainText('Could not save');
	expect(await inspectDb(page)).toEqual(before);
	await selectCsv(page, 'Retry.csv', 'Word,ExampleSentence\n夜空,夜空を見た。\n');
	await expect(page.getByRole('link', { name: 'Retry', exact: true })).toBeVisible();
});

test('only one simultaneous import of the same bytes succeeds without approval', async ({ page, context }) => {
	const other = await context.newPage();
	await Promise.all([page.goto('/'), other.goto('/')]);
	await Promise.all([selectCsv(page, 'First.csv', csv), selectCsv(other, 'Second.csv', csv)]);
	await expect.poll(async () => (
		await page.getByRole('link', { name: 'Open existing' }).count() +
		await other.getByRole('link', { name: 'Open existing' }).count()
	)).toBe(1);
	expect((await inspectDb(page)).collections).toHaveLength(1);
});

test('cancels a pending worker import and can then import through drag and drop', async ({ page }) => {
	await page.goto('/');
	await page.evaluate(() => {
		const post = Worker.prototype.postMessage;
		Worker.prototype.postMessage = function () { Worker.prototype.postMessage = post; };
	});
	await selectCsv(page, 'Cancelled.csv', 'Word\n赤\n');
	await expect(page.getByRole('status')).toHaveText('Checking the file…');
	await page.getByRole('button', { name: 'Cancel import' }).click();
	await expect(page.getByRole('status')).toHaveText('Import cancelled.');
	expect((await inspectDb(page)).collections).toHaveLength(0);
	const dataTransfer = await page.evaluateHandle(() => {
		const transfer = new DataTransfer();
		transfer.items.add(new File(['Word\n緑\n'], 'Dropped.csv', { type: 'text/csv' }));
		return transfer;
	});
	await page.getByRole('group', { name: 'Import collections' }).dispatchEvent('drop', { dataTransfer });
	await expect(page.getByRole('link', { name: 'Dropped', exact: true })).toBeVisible();
	await openCollection(page, 'Dropped');
	await expect(page.locator('[data-reader-text] > p')).toHaveText(['緑']);
});

test('opens a bounded partial batch and resumes the last imported mode', async ({ page }) => {
	const text = 'Word,ExampleSentence\n' + Array.from({ length: 201 }, (_, i) => `星${i},星${i}を見た。`).join('\n');
	await page.goto('/');
	await selectCsv(page, 'Many.csv', text);
	await openCollection(page, 'Many');
	const entries = page.locator('[data-reader-text] > p');
	await expect(entries).toHaveCount(200);
	await expect(page.getByRole('button', { name: 'Hide reader controls' })).toBeEnabled();
	await page.getByRole('link', { name: 'Next', exact: true }).click();
	await expect(entries).toHaveText(['星200を見た。']);
	await expect(page.getByRole('button', { name: 'Hide reader controls' })).toBeEnabled();
	await page.getByRole('link', { name: 'Vocabulary' }).click();
	await expect(entries).toHaveCount(201);
	await page.getByRole('link', { name: 'Library', exact: true }).click();
	await openCollection(page, 'Many');
	await expect(entries).toHaveCount(201);
	await expect(page.getByRole('button', { name: 'Hide reader controls' })).toBeEnabled();
	await page.getByRole('link', { name: 'Sentences' }).click();
	await expect(entries).toHaveText(['星200を見た。']);
});


test('imports multiple CSV files as separate collections, skips a duplicate and reports invalid files', async ({ page }) => {
	await page.goto('/');
	const input = page.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	await input.setInputFiles([
		{ name: 'Bulk One.csv', mimeType: 'text/csv', buffer: Buffer.from('Word,ExampleSentence\n朝,朝を見た。\n') },
		{ name: 'Bulk Copy.csv', mimeType: 'text/csv', buffer: Buffer.from('Word,ExampleSentence\n朝,朝を見た。\n') },
		{ name: 'Bulk Invalid.csv', mimeType: 'text/csv', buffer: Buffer.from('Invalid\nabc\n') },
		{ name: 'Bulk Two.csv', mimeType: 'text/csv', buffer: Buffer.from('Word,ExampleSentence\n夜,夜を見た。\n') }
	]);
	await page.getByRole('button', { name: 'Skip duplicate' }).click();
	await expect(page.getByText('Imported 2 of 4 CSV files. 1 skipped. 1 failed.')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Bulk One', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Bulk Two', exact: true })).toBeVisible();
	await expect(page.getByRole('alert')).toContainText('Bulk Invalid.csv');
	await expect(input).toBeEnabled();
});

test('imports a word-list TXT file for vocabulary-only reading and study', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Import', exact: true }).click();
	const item = page.getByRole('menuitem', { name: /Import word list \(TXT\)/ });
	await expect(item).toBeVisible();
	const [chooser] = await Promise.all([page.waitForEvent('filechooser'), item.click()]);
	await chooser.setFiles({
		name: 'Night words.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from('\uFEFF# exported words\r\n 朝 \r\n\r\n夜\n朝\n<b>星図</b>\n# trailing note\n')
	});
	const collection = page.getByRole('link', { name: 'Night words', exact: true });
	await expect(collection).toBeVisible();
	const stored = await inspectDb(page);
	expect(stored.collections).toEqual([
		expect.objectContaining({
			title: 'Night words',
			filename: 'Night words.txt',
			headers: ['Word'],
			rowCount: 3,
			counts: { sentence: 0, vocabulary: 3 },
			lastMode: 'vocabulary'
		})
	]);
	await collection.click();
	const entries = page.locator('[data-reader-text] > p');
	await expect(entries).toHaveText(['朝', '夜', '<b>星図</b>']);
	await expect(entries.locator('b')).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Sentences unavailable' })).toBeVisible();
	await page.getByRole('link', { name: 'Study', exact: true }).click();
	await expect(page.getByRole('article')).toHaveCount(3);
	await expect(page.locator('#study-entry-0 .word')).toHaveAttribute('aria-label', '朝');
});

test('rejects invalid or empty word-list TXT files and supports mixed bulk imports', async ({ page }) => {
	await page.goto('/');
	const txtInput = page.getByLabel('Word list TXT file');
	await expect(txtInput).toBeEnabled();
	for (const [content, message] of [
		[Buffer.from([0xff, 0xfe, 0x30]), /UTF-8/],
		['朝\0夜\n', /plain UTF-8/],
		['# only comment\n   \n', /usable words/],
		[Array.from({ length: 50_001 }, (_, i) => `語${i}`).join('\n'), /50,000 words/]
	] as const) {
		await txtInput.setInputFiles({
			name: 'Bad words.txt',
			mimeType: 'text/plain',
			buffer: typeof content === 'string' ? Buffer.from(content) : content
		});
		await expect(page.getByRole('alert')).toContainText(message);
	}
	const input = page.getByLabel('Jiten CSV file');
	await input.setInputFiles([
		{ name: 'Words.txt', mimeType: 'text/plain', buffer: Buffer.from('星\n月\n') },
		{ name: 'Book.csv', mimeType: 'text/csv', buffer: Buffer.from('Word,ExampleSentence\n朝,朝を見た。\n') }
	]);
	await expect(page.getByText('Imported 2 of 2 files.')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Words', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Book', exact: true })).toBeVisible();
});

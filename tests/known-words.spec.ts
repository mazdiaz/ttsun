import { test, expect } from '@playwright/test';

test('known TXT words filter original vocabulary and Study indices across reloads', async ({ page }) => {
	await page.goto('/settings/?section=known');
	const file = page.getByLabel('Known words TXT file');
	const upload = (text: string) => file.setInputFiles({ name: 'known.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
	await expect(file).toBeEnabled();
	await upload('\uFEFF#separator:tab\r\n1\t月\r\n2\t 月 \r\n3\tｶﾀｶﾅ\r\n');
	await page.getByLabel('Word column').selectOption({ index: 1 });
	await expect(page.getByText(/2 unique words/)).toBeVisible();
	await page.getByRole('button', { name: 'Add words' }).click();
	await expect(page.getByText('2 known words', { exact: true })).toBeVisible();
	await page.goto('/');
	const picker = page.getByLabel('Jiten CSV file');
	await expect(picker).toBeEnabled();
	await picker.setInputFiles({ name: 'Known fixture.csv', mimeType: 'text/csv',
		buffer: Buffer.from('Word,ExampleSentence\n月,月が出た。\n月光,月光が見えた。\nカタカナ,カタカナだ。\n星,星を見た。') });
	await page.getByRole('link', { name: 'Known fixture', exact: true }).click();
	await page.getByRole('link', { name: 'Vocabulary', exact: true }).click();
	const entries = page.locator('[data-reader-text] > p');
	await expect(entries).toHaveCount(4);
	const vocabulary = page.url();
	const settings = page.getByRole('button', { name: 'Quick settings', exact: true });
	const hide = page.getByRole('checkbox', { name: 'Hide known words' });
	await settings.click();
	await page.getByRole('tab', { name: 'Mining' }).click();
	await hide.click();
	await expect(entries).toHaveText(['月光', '星']);
	await expect(entries.first()).toHaveAttribute('id', 'vocabulary-1');
	await page.reload();
	await expect(entries).toHaveText(['月光', '星']);
	await page.getByRole('link', { name: 'Study', exact: true }).click();
	await settings.click();
	await hide.click();
	await expect(page.getByRole('article')).toHaveCount(2);
	await expect(page.locator('#study-entry-1 .example')).toHaveText('月光が見えた。');
	await page.getByRole('button', { name: 'Close quick settings' }).click();
	await page.getByRole('button', { name: 'Clear filters' }).click();
	await expect(page.getByRole('article')).toHaveCount(4);
	await page.goto('/settings/?section=known');
	await expect(file).toBeEnabled();
	await upload('星\n月光\n');
	await page.getByRole('button', { name: 'Add words' }).click();
	await expect(page.getByText('4 known words', { exact: true })).toBeVisible();
	await page.goto(vocabulary + '&unknown=1');
	await page.getByRole('button', { name: 'Show all words' }).click();
	await expect(entries).toHaveCount(4);
});

test('filtered pages retain original vocabulary positions', async ({ page }) => {
	await page.goto('/settings/?section=known');
	const picker = page.getByLabel('Known words TXT file');
	await expect(picker).toBeEnabled();
	await picker.setInputFiles({ name: 'known.txt', mimeType: 'text/plain', buffer: Buffer.from('星0\n星499') });
	await page.getByRole('button', { name: 'Add words' }).click();
	await expect(page.getByText('2 known words', { exact: true })).toBeVisible();
	await page.goto('/');
	const csv = page.getByLabel('Jiten CSV file');
	await expect(csv).toBeEnabled();
	await csv.setInputFiles({ name: 'Pages.csv', mimeType: 'text/csv',
		buffer: Buffer.from(['Word', ...Array.from({ length: 503 }, (_, index) => '星' + index)].join('\n')) });
	await page.getByRole('link', { name: 'Pages', exact: true }).click();
	await page.getByRole('button', { name: 'Quick settings', exact: true }).click();
	await page.getByRole('tab', { name: 'Mining' }).click();
	await page.getByRole('checkbox', { name: 'Hide known words' }).click();
	await expect(page.locator('#vocabulary-501')).toHaveText('星501');
	await page.getByRole('link', { name: 'Next', exact: true }).click();
	await expect(page.locator('[data-reader-text] > p')).toHaveText(['星502']);
	await page.reload();
	await expect(page.locator('#vocabulary-502')).toHaveText('星502');
	await page.getByRole('button', { name: 'Quick settings', exact: true }).click();
	await page.getByRole('tab', { name: 'Mining' }).click();
	await page.getByRole('checkbox', { name: 'Hide known words' }).click();
	await expect(page.locator('[data-reader-text] > p')).toHaveText(['星500', '星501', '星502']);
});

test('toolbar filters both modes and keeps examples shared with unknown words', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 740 });
	await page.goto('/settings/?section=known');
	const file = page.getByLabel('Known words TXT file');
	await expect(file).toBeEnabled();
	await file.setInputFiles({ name: 'known.txt', mimeType: 'text/plain', buffer: Buffer.from('月') });
	await page.getByRole('button', { name: 'Add words' }).click();
	await expect(page.getByText('1 known word', { exact: true })).toBeVisible();
	await page.goto('/');
	const csv = page.getByLabel('Jiten CSV file');
	await expect(csv).toBeEnabled();
	await csv.setInputFiles({ name: 'Shared.csv', mimeType: 'text/csv',
		buffer: Buffer.from('Word,ExampleSentence\n月,**月**だ。\n月,**月**と星。\n星,月と**星**。\n,空だ。') });
	await page.getByRole('link', { name: 'Shared', exact: true }).click();
	const filter = page.getByRole('button', { name: 'Hide known words', exact: true });
	const entries = page.locator('[data-reader-text] > p');
	await filter.click();
	await expect(entries).toHaveText(['月と星。', '空だ。']);
	await expect(entries.first()).toHaveAttribute('id', 'sentence-1');
	await expect(filter).toHaveAttribute('aria-pressed', 'true');
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
	await page.getByRole('link', { name: 'Vocabulary', exact: true }).click();
	await expect(entries).toHaveText(['星']);
	await filter.click();
	await expect(entries).toHaveCount(3);
	await page.getByRole('link', { name: 'Sentences', exact: true }).click();
	await expect(entries).toHaveCount(3);
	await page.getByRole('button', { name: 'Quick settings', exact: true }).click();
	await page.getByRole('tab', { name: 'Mining' }).click();
	await page.getByRole('checkbox', { name: 'Hide known words' }).click();
	await expect(entries).toHaveText(['月と星。', '空だ。']);
	await page.getByRole('link', { name: 'Study', exact: true }).click();
	const studyFilter = page.getByRole('button', { name: 'Hide known words', exact: true });
	await expect(page.getByRole('article')).toHaveCount(3);
	await studyFilter.click();
	await expect(studyFilter).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByRole('article')).toHaveCount(1);
	await expect(page.locator('#study-entry-2 .word')).toHaveAttribute('aria-label', '星');
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('manage menu shows known-word statistics with visual chart and launch links', async ({ page }) => {
	await page.goto('/settings/?section=known');
	const file = page.getByLabel('Known words TXT file');
	await expect(file).toBeEnabled();
	await file.setInputFiles({ name: 'known.txt', mimeType: 'text/plain', buffer: Buffer.from('月\n星\n') });
	await page.getByRole('button', { name: 'Add words' }).click();
	await expect(page.getByText('2 known words', { exact: true })).toBeVisible();

	await page.goto('/');
	const csv = page.getByLabel('Jiten CSV file');
	await expect(csv).toBeEnabled();
	await csv.setInputFiles({
		name: 'Stats sample.csv',
		mimeType: 'text/csv',
		buffer: Buffer.from('Word,Occurrences,ExampleSentence\n月,6,月が出た。\n星,2,星を見た。\n太陽,1,太陽が昇る。\n空,1,空が青い。')
	});

	// Clicking the three-dots Manage button opens the redesigned dialog with stats.
	await page.getByRole('button', { name: 'Manage Stats sample', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Manage collection' });
	await expect(dialog).toBeVisible();
	await expect(dialog.getByRole('img', { name: 'Text coverage: 80.0%' })).toBeVisible();
	await expect(dialog.getByText('2 / 4 known · 2 unknown')).toBeVisible();
	await expect(dialog.locator('.metric-pct', { hasText: '50.0%' })).toBeVisible();
	await expect(dialog.getByText('8 / 10 occurrences')).toBeVisible();
	await expect(dialog.getByRole('link', { name: 'Read unknown only', exact: true })).toBeVisible();

	const openReader = dialog.getByRole('link', { name: 'Open Reader', exact: true });
	const openColors = await openReader.evaluate((el) => {
		const style = getComputedStyle(el);
		return { color: style.color, background: style.backgroundColor };
	});
	expect(openColors.color).not.toBe(openColors.background);

	await dialog.getByRole('link', { name: 'Study', exact: true }).click();
	await expect(page).toHaveURL(/\/study\/\?id=/);

	await page.goto('/');
	await page.getByRole('button', { name: 'Manage Stats sample', exact: true }).click();
	await page.getByRole('link', { name: 'Open Reader', exact: true }).click();
	await expect(page).toHaveURL(/\/reader\/\?id=/);

	// Clicking the collection card itself opens the reader immediately.
	await page.goto('/');
	await page.getByRole('link', { name: 'Stats sample', exact: true }).click();
	await expect(page).toHaveURL(/\/reader\/\?id=/);
});

test('series view shows deduplicated whole-series known-word statistics below the title', async ({ page }) => {
	await page.goto('/settings/?section=known');
	const file = page.getByLabel('Known words TXT file');
	await expect(file).toBeEnabled();
	await file.setInputFiles({ name: 'known.txt', mimeType: 'text/plain', buffer: Buffer.from('月\n星\n') });
	await page.getByRole('button', { name: 'Add words' }).click();
	await expect(page.getByText('2 known words', { exact: true })).toBeVisible();

	await page.goto('/');
	const csv = page.getByLabel('Jiten CSV file');
	await expect(csv).toBeEnabled();
	await csv.setInputFiles([
		{
			name: 'Series Vol 1.csv',
			mimeType: 'text/csv',
			buffer: Buffer.from('Word,Occurrences,ExampleSentence\n月,4,月が出た。\n太陽,2,太陽だ。')
		},
		{
			name: 'Series Vol 2.csv',
			mimeType: 'text/csv',
			buffer: Buffer.from('Word,Occurrences,ExampleSentence\n月,2,月を見た。\n星,2,星だ。\n空,2,空だ。')
		}
	]);
	await expect(page.getByRole('link', { name: 'Series Vol 1', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Series Vol 2', exact: true })).toBeVisible();

	// Assign both collections to the same Jiten series in IndexedDB.
	await page.evaluate(async () => {
		const req = indexedDB.open('ttsun', 2);
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error);
		});
		const tx = db.transaction('collections', 'readwrite');
		const store = tx.objectStore('collections');
		const all = await new Promise<any[]>((resolve, reject) => {
			const r = store.getAll();
			r.onsuccess = () => resolve(r.result);
			r.onerror = () => reject(r.error);
		});
		for (const item of all) {
			if (item.title === 'Series Vol 1') {
				item.jitenSeries = { id: 9001, title: 'My Test Series', partTitle: 'Vol 1' };
				store.put(item);
			} else if (item.title === 'Series Vol 2') {
				item.jitenSeries = { id: 9001, title: 'My Test Series', partTitle: 'Vol 2' };
				store.put(item);
			}
		}
		await new Promise<void>((resolve, reject) => {
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
		});
		db.close();
	});

	await page.reload();
	await page.getByRole('button', { name: 'Open series My Test Series' }).click();
	const header = page.locator('.series-header-info');
	await expect(header.getByRole('heading', { name: 'My Test Series' })).toBeVisible();
	// Unique words: 月 (known), 太陽 (unknown), 星 (known), 空 (unknown) => 2 / 4 = 50.0%
	// Occurrences: 月 (4+2=6 known), 星 (2 known) = 8 / (4+2+2+2+2=12) = 66.7%
	await expect(header.getByRole('img', { name: 'Series text coverage: 66.7%' })).toBeVisible();
	await expect(header.getByText('2 / 4 known · 2 unknown')).toBeVisible();
	await expect(header.locator('.stat-pct', { hasText: '50.0%' })).toBeVisible();
	await expect(header.getByText('8 / 12 occurrences')).toBeVisible();
	await expect(header.locator('.stat-pct', { hasText: '66.7%' })).toBeVisible();
});



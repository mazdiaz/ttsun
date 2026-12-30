import { deflateRawSync } from 'node:zlib';
import { expect, test } from '@playwright/test';

function crc32(bytes: Buffer): number {
	let crc = 0xffffffff;
	for (const byte of bytes) {
		crc ^= byte;
		for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
	}
	return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(files: { name: string; content: string; deflate?: boolean }[]): Buffer {
	const locals: Buffer[] = [];
	const central: Buffer[] = [];
	let offset = 0;

	for (const file of files) {
		const nameBytes = Buffer.from(file.name, 'utf-8');
		const raw = Buffer.from(file.content, 'utf-8');
		const compressed = file.deflate ? deflateRawSync(raw) : raw;
		const method = file.deflate ? 8 : 0;
		const crc = crc32(raw);

		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(20, 4);
		local.writeUInt16LE(0, 6);
		local.writeUInt16LE(method, 8);
		local.writeUInt32LE(crc, 14);
		local.writeUInt32LE(compressed.length, 18);
		local.writeUInt32LE(raw.length, 22);
		local.writeUInt16LE(nameBytes.length, 26);
		local.writeUInt16LE(0, 28);
		locals.push(local, nameBytes, compressed);

		const cd = Buffer.alloc(46);
		cd.writeUInt32LE(0x02014b50, 0);
		cd.writeUInt16LE(20, 4);
		cd.writeUInt16LE(20, 6);
		cd.writeUInt16LE(0, 8);
		cd.writeUInt16LE(method, 10);
		cd.writeUInt32LE(crc, 16);
		cd.writeUInt32LE(compressed.length, 20);
		cd.writeUInt32LE(raw.length, 24);
		cd.writeUInt16LE(nameBytes.length, 28);
		cd.writeUInt16LE(0, 30);
		cd.writeUInt16LE(0, 32);
		cd.writeUInt16LE(0, 34);
		cd.writeUInt16LE(0, 36);
		cd.writeUInt32LE(0, 38);
		cd.writeUInt32LE(offset, 42);
		central.push(cd, nameBytes);

		offset += local.length + nameBytes.length + compressed.length;
	}

	const cdBuf = Buffer.concat(central);
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(0, 4);
	eocd.writeUInt16LE(0, 6);
	eocd.writeUInt16LE(files.length, 8);
	eocd.writeUInt16LE(files.length, 10);
	eocd.writeUInt32LE(cdBuf.length, 12);
	eocd.writeUInt32LE(offset, 16);
	eocd.writeUInt16LE(0, 20);

	return Buffer.concat([...locals, cdBuf, eocd]);
}

test('imports Yomitan ZIP dictionary and falls back in Study for missing definitions', async ({ page }) => {
	const zip = buildZip([
		{
			name: 'index.json',
			content: JSON.stringify({ title: 'JMdict (English)', format: 3, revision: 'test' })
		},
		{
			name: 'term_bank_1.json',
			deflate: true,
			content: JSON.stringify([
				['月', 'つき', 'n', '', 100, ['moon', 'month'], 1, ''],
				[
					'星明かり',
					'ほしあかり',
					'n',
					'',
					50,
					[
						{
							type: 'structured-content',
							content: {
								tag: 'ul',
								content: [
									{ tag: 'li', content: 'starlight' },
									{ tag: 'li', content: [{ tag: 'ruby', content: ['light', { tag: 'rt', content: 'skip' }] }, ' of stars'] }
								]
							}
						}
					],
					2,
					''
				]
			])
		}
	]);

	await page.goto('/settings/?section=dictionary');
	await expect(page.getByText('No dictionary imported')).toBeVisible();
	await page.getByLabel('Dictionary file').setInputFiles({
		name: 'JMdict_english.zip',
		mimeType: 'application/zip',
		buffer: zip
	});
	await expect(page.getByText('JMdict (English)', { exact: true })).toBeVisible();
	await expect(page.getByText('Yomitan / Yomichan · 2 terms')).toBeVisible();

	await page.getByLabel('Test lookup').fill('星明かり');
	await page.getByRole('button', { name: 'Look up', exact: true }).click();
	await expect(page.getByText('starlight; light of stars')).toBeVisible();

	// Word-list TXT collection should receive both reading and meaning fallback in Study.
	await page.goto('/');
	await page.getByLabel('Word list TXT file').setInputFiles({
		name: 'Sky words.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from('月\n星明かり\n未知語\n')
	});
	await page.getByRole('link', { name: 'Sky words', exact: true }).click();
	await page.getByRole('link', { name: 'Study', exact: true }).click();

	const first = page.locator('#study-entry-0');
	await expect(first.locator('.reading')).toHaveAttribute('data-study-text', 'つき');
	await expect(first.locator('.meaning')).toHaveAttribute('data-study-text', 'moon; month');
	await expect(first.locator('.dict-source')).toHaveText('Dictionary');

	const second = page.locator('#study-entry-1');
	await expect(second.locator('.reading')).toHaveAttribute('data-study-text', 'ほしあかり');
	await expect(second.locator('.meaning')).toHaveAttribute('data-study-text', 'starlight; light of stars');

	const third = page.locator('#study-entry-2');
	await expect(third.locator('.meaning')).toHaveCount(0);

	// CSV with an existing definition must keep its own definition and only fall back when blank.
	await page.goto('/');
	await page.getByLabel('Jiten CSV file').setInputFiles({
		name: 'Mixed.csv',
		mimeType: 'text/csv',
		buffer: Buffer.from('Word,ReadingKana,Definitions\n月,つき,custom moon gloss\n星明かり,,\n')
	});
	await page.getByRole('link', { name: 'Mixed', exact: true }).click();
	await page.getByRole('link', { name: 'Study', exact: true }).click();

	await expect(page.locator('#study-entry-0 .meaning')).toHaveAttribute('data-study-text', 'custom moon gloss');
	await expect(page.locator('#study-entry-0 .dict-source')).toHaveCount(0);
	await expect(page.locator('#study-entry-1 .meaning')).toHaveAttribute('data-study-text', 'starlight; light of stars');
	await expect(page.locator('#study-entry-1 .dict-source')).toHaveText('Dictionary');
});

test('supports JMdict Simplified JSON replacement, removal, and invalid file errors', async ({ page }) => {
	await page.goto('/settings/?section=dictionary');
	const picker = page.getByLabel('Dictionary file');

	await picker.setInputFiles({
		name: 'bad.json',
		mimeType: 'application/json',
		buffer: Buffer.from('{not valid json')
	});
	await expect(page.getByRole('alert')).toContainText('valid JSON');

	const jmdict = JSON.stringify({
		dictDate: '2026-12-01',
		words: [
			{
				kanji: [{ text: '夜空' }],
				kana: [{ text: 'よぞら' }],
				sense: [{ gloss: [{ text: 'night sky', lang: 'eng' }] }]
			}
		]
	});
	await picker.setInputFiles({
		name: 'jmdict-eng.json',
		mimeType: 'application/json',
		buffer: Buffer.from(jmdict)
	});
	await expect(page.getByText('JMdict (2026-12-01)', { exact: true })).toBeVisible();
	await expect(page.getByText('JMdict Simplified · 2 terms')).toBeVisible();

	await page.getByRole('button', { name: 'Remove dictionary', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Remove local dictionary?' });
	await dialog.getByRole('button', { name: 'Remove dictionary', exact: true }).click();
	await expect(page.getByText('No dictionary imported')).toBeVisible();
});

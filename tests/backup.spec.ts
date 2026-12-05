import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('backup exports library and preferences and restores without overwriting existing collections', async ({ page, browser }) => {
	await page.goto('/');
	await page.getByLabel('Jiten CSV file').setInputFiles({name:'Backup sample.csv',mimeType:'text/csv',buffer:Buffer.from('Word,ExampleSentence\n朝,朝を見た。\n夜,夜を見た。\n')});
	await expect(page.getByRole('link', {name:'Backup sample',exact:true})).toBeVisible();
	await page.goto('/settings/');
	await page.getByRole('radio',{name:'Sepia',exact:true}).press('Space');
	await page.getByRole('button',{name:'Data & storage',exact:true}).click();
	const download = page.waitForEvent('download');
	await page.getByRole('button',{name:'Export backup',exact:true}).click();
	const file = await (await download).path();
	expect(file).not.toBeNull();
	const bytes = await readFile(file!);
	const data = JSON.parse(bytes.toString());
	expect(data.format).toBe('ttsun-backup');
	expect(data.collections).toHaveLength(1);
	expect(data.sourceRows).toHaveLength(2);
	expect(data.sentences).toHaveLength(2);
	expect(data.reader.appearance.theme).toBe('sepia');
	const context = await browser.newContext();
	try {
		const other = await context.newPage();
		await other.goto(new URL('/settings/',page.url()).href);
		await other.getByRole('button',{name:'Data & storage',exact:true}).click();
		const input = other.getByLabel('Restore backup file');
		await input.setInputFiles({name:'backup.json',mimeType:'application/json',buffer:bytes});
		await other.getByLabel('Restore appearance, mining and library preferences too').check();
		await other.getByRole('button',{name:'Restore collections',exact:true}).click();
		await expect(other.getByText('Restored 1 collection(s). Skipped 0 existing collection(s).')).toBeVisible();
		await expect(other.locator('html')).toHaveAttribute('data-theme','sepia');
		await input.setInputFiles({name:'backup.json',mimeType:'application/json',buffer:bytes});
		await other.getByRole('button',{name:'Restore collections',exact:true}).click();
		await expect(other.getByText('Restored 0 collection(s). Skipped 1 existing collection(s).')).toBeVisible();
		await input.setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{"format":"ttsun-backup","version":999}')});
		await expect(other.getByRole('alert')).toContainText('Unsupported Ttsun backup format or version.');
		await other.getByRole('link',{name:'Library',exact:true}).click();
		await expect(other.getByRole('link',{name:'Backup sample',exact:true})).toHaveCount(1);
	} finally { await context.close(); }
});

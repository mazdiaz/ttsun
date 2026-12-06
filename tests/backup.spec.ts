import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('backup exports library and preferences and restores without overwriting existing collections', async ({ page, browser }) => {
	await page.goto('/');
	await expect(page.getByLabel('Jiten CSV file')).toBeEnabled();
	await page.getByLabel('Jiten CSV file').setInputFiles({name:'Backup sample.csv',mimeType:'text/csv',buffer:Buffer.from('Word,ExampleSentence\n朝,朝を見た。\n夜,夜を見た。\n')});
	await expect(page.getByRole('link', {name:'Backup sample',exact:true})).toBeVisible();
	// A real reader records high-resolution, potentially fractional timestamps.
	await page.getByRole('link', {name:'Backup sample',exact:true}).click();
	await expect(page.locator('#sentence-0')).toBeVisible();
	await expect.poll(() => page.evaluate(async () => {
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const req = indexedDB.open('ttsun');
			req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
		});
		try {
			return await new Promise<boolean>((resolve, reject) => {
				const req = db.transaction('collections').objectStore('collections').getAll();
				req.onsuccess = () => resolve(typeof req.result[0]?.lastOpenedAt === 'number');
				req.onerror = () => reject(req.error);
			});
		} finally { db.close(); }
	})).toBe(true);
	await page.getByRole('button',{name:'Bookmarks',exact:true}).click();
	await page.getByRole('button',{name:'Save bookmark',exact:true}).click();
	await expect(page.getByRole('button',{name:'Open sentence bookmark 1',exact:true})).toBeVisible();
	await page.getByRole('button',{name:'Close bookmarks',exact:true}).click();
	await page.goto('/settings/');
	await page.getByRole('radio',{name:'Sepia',exact:true}).press('Space');
	await page.getByRole('radio',{name:'Vertical',exact:true}).press('Space');
	await page.getByRole('button',{name:'Data & storage',exact:true}).click();
	const download = page.waitForEvent('download');
	await page.getByRole('button',{name:'Export backup',exact:true}).click();
	const file = await (await download).path();
	expect(file).not.toBeNull();
	const bytes = await readFile(file!);
	const data = JSON.parse(bytes.toString());
	expect(data.format).toBe('ttsun-backup');
	expect(data.collections).toHaveLength(1);
	expect(data.collections[0].bookmarks).toEqual([{mode:'sentence',index:0,createdAt:expect.any(Number)}]);
	expect(data.sourceRows).toHaveLength(2);
	expect(data.sentences).toHaveLength(2);
	expect(data.reader.appearance.theme).toBe('sepia');
	expect(data.reader.appearance.orientation).toBe('vertical');
	expect(typeof data.collections[0].lastOpenedAt).toBe('number');
	// Explicit fractional timestamp keeps this regression deterministic.
	data.collections[0].lastOpenedAt = Math.floor(data.collections[0].lastOpenedAt) + 0.25;
	const restoreBytes = Buffer.from(JSON.stringify(data));
	const context = await browser.newContext();
	try {
		const other = await context.newPage();
		await other.goto(new URL('/settings/',page.url()).href);
		await other.getByRole('button',{name:'Data & storage',exact:true}).click();
		const input = other.getByLabel('Restore backup file');
		await input.setInputFiles({name:'backup.json',mimeType:'application/json',buffer:restoreBytes});
		const confirm = other.getByRole('dialog',{name:'Restore backup?',exact:true});
		await expect(confirm).toBeVisible();
		await expect(confirm.getByRole('checkbox')).not.toBeChecked();
		await confirm.getByRole('button',{name:'Cancel',exact:true}).click();
		await expect(confirm).toBeHidden();
		await input.setInputFiles({name:'backup.json',mimeType:'application/json',buffer:restoreBytes});
		await expect(confirm).toBeVisible();
		await other.getByLabel('Restore appearance, mining and library preferences too').check();
		await other.getByRole('button',{name:'Restore collections',exact:true}).click();
		await expect(other.locator('.backup [role="status"], .backup [role="alert"]')).toHaveText('Restored 1 collection(s). Skipped 0 existing collection(s).');
		await expect(other.locator('html')).toHaveAttribute('data-theme','sepia');
		await expect(other.locator('html')).toHaveAttribute('data-reader-orientation','vertical');
		await input.setInputFiles({name:'backup.json',mimeType:'application/json',buffer:restoreBytes});
		await other.getByRole('button',{name:'Restore collections',exact:true}).click();
		await expect(other.locator('.backup [role="status"], .backup [role="alert"]')).toHaveText('Restored 0 collection(s). Skipped 1 existing collection(s).');
		await input.setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{"format":"ttsun-backup","version":999}')});
		await expect(other.getByRole('alert')).toContainText('Unsupported Ttsun backup format or version.');
		await other.getByRole('link',{name:'Library',exact:true}).click();
		await expect(other.getByRole('link',{name:'Backup sample',exact:true})).toHaveCount(1);
		await other.getByRole('link',{name:'Backup sample',exact:true}).click();
		await expect(other.locator('#sentence-0')).toHaveAttribute('data-bookmarked','true');
	} finally { await context.close(); }
});

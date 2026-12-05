import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('the home page is prerendered and served by the production preview', async ({ page }) => {
	const html = await readFile(new URL('../build/index.html', import.meta.url), 'utf8');
	expect(html).toMatch(/<h1(?:\s[^>]*)?>[\s\S]*?Ttsun[\s\S]*?<\/h1>/);
	await page.goto('/');
	await expect(page.getByRole('heading', { name: 'Ttsun', exact: true })).toBeVisible();
});

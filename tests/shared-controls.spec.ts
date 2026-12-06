import { expect, test } from '@playwright/test';

test('library selection stays visibly active through pointer hover and press', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
	await page.goto('/');
	await page.getByLabel('Jiten CSV file').setInputFiles({
		name: 'Observatory notes.csv',
		mimeType: 'text/csv',
		buffer: Buffer.from('Word,ExampleSentence\n観測,星を観測した。')
	});

	const select = page.getByRole('button', { name: 'Select', exact: true });
	await select.hover();
	await expect(select).toHaveCSS('background-color', 'rgb(238, 238, 231)');
	await select.click();

	const done = page.getByRole('button', { name: 'Done selecting' });
	await expect(done).toHaveAttribute('aria-pressed', 'true');
	await done.hover();
	await expect(done).toHaveCSS('background-color', 'rgb(222, 230, 221)');
	await page.mouse.down();
	await expect(done).toHaveCSS('background-color', 'rgb(222, 230, 221)');
	await page.mouse.up();
	await expect(select).toHaveAttribute('aria-pressed', 'false');
});

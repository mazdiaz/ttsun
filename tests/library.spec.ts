import { expect, test, type Page } from '@playwright/test';

async function addBook(page: Page, title: string, words: string[]) {
	const input = page.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	const csv = ['Word,ExampleSentence', ...words.map((word) => `${word},${word}を見た。`)].join('\n');
	await input.setInputFiles({ name: `${title}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv) });
	await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
}

async function coverFile(page: Page) {
	const data = await page.evaluate(() => {
		const canvas = document.createElement('canvas');
		canvas.width = 40;
		canvas.height = 60;
		const context = canvas.getContext('2d')!;
		context.fillStyle = '#38567e';
		context.fillRect(0, 0, canvas.width, canvas.height);
		return canvas.toDataURL().split(',')[1];
	});
	return { name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
}

test('the Library import menu supports keyboard dismissal and both existing import paths', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 720 });
	await page.goto('/');
	const trigger = page.getByRole('button', { name: 'Import', exact: true });
	await expect(trigger).toBeEnabled();
	await trigger.press('ArrowDown');
	const jiten = page.getByRole('menuitem', { name: 'Import from Jiten' });
	await expect(jiten).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(trigger).toBeFocused();
	await expect(trigger).toHaveAttribute('aria-expanded', 'false');
	await trigger.press('Enter');
	await jiten.press('Enter');
	await expect(page).toHaveURL(/\/import\/jiten\/$/);
	await expect(page.getByRole('heading', { name: 'Import from Jiten', exact: true })).toBeVisible();
	await page.getByRole('link', { name: 'Back to library', exact: true }).click();
	await trigger.press('ArrowUp');
	const csv = page.getByRole('menuitem', { name: 'Import CSV' });
	await expect(csv).toBeFocused();
	const [chooser] = await Promise.all([page.waitForEvent('filechooser'), csv.press('Enter')]);
	await chooser.setFiles({
		name: 'Menu import.csv', mimeType: 'text/csv', buffer: Buffer.from('Word,ExampleSentence\n星,星を見た。')
	});
	await expect(page.getByRole('link', { name: 'Menu import', exact: true })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('the grouping menu fits a short viewport when the toolbar is near the bottom edge', async ({ page }) => {
	await page.setViewportSize({ width: 720, height: 305 });
	await page.goto('/');
	await addBook(page, 'Short viewport', ['月']);
	await page.reload();
	await page.getByRole('button', { name: 'Grouped series', exact: true }).click();
	await expect(page.getByRole('menuitemradio', { name: 'Grouped by series' })).toBeInViewport({ ratio: 1 });
	await expect(page.getByRole('menuitemradio', { name: 'Flat library' })).toBeInViewport({ ratio: 1 });
});

test('shows generated and custom covers directly on the shelf', async ({ page }) => {
	await page.goto('/');
	await addBook(page, '夜空の記録', ['星', '月']);
	const book = page.getByRole('link', { name: '夜空の記録', exact: true });
	const visual = book.locator('[data-cover]');
	await expect(visual).toHaveAttribute('data-cover', 'generated');
	const size = await visual.boundingBox();
	expect(size!.width / size!.height).toBeCloseTo(2 / 3, 2);
	await page.getByRole('button', { name: 'Manage 夜空の記録' }).click();
	await expect(page.getByRole('dialog', { name: 'Manage collection' })).toBeVisible();
	await page.getByLabel('Custom cover').setInputFiles(await coverFile(page));
	await expect(page.getByText('Cover saved.', { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Close collection settings' }).click();
	await expect(page.getByRole('button', { name: 'Manage 夜空の記録' })).toBeFocused();
	await expect(visual).toHaveAttribute('data-cover', 'custom');
	await expect.poll(() => visual.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(40);
	await page.reload();
	await expect(visual).toHaveAttribute('data-cover', 'custom');
	await page.getByRole('button', { name: 'Manage 夜空の記録' }).click();
	await page.getByRole('button', { name: 'Remove cover' }).click();
	await page.getByRole('button', { name: 'Close collection settings' }).click();
	await expect(visual).toHaveAttribute('data-cover', 'generated');
});

test('keeps keyboard focus on the safe action while confirming deletion', async ({ page }) => {
	await page.goto('/');
	await addBook(page, 'Moon notes', ['月']);
	const manage = page.getByRole('button', { name: 'Manage Moon notes' });
	await manage.focus();
	await page.keyboard.press('Enter');
	const remove = page.getByRole('button', { name: 'Delete collection', exact: true });
	await remove.focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('button', { name: 'Cancel deletion', exact: true })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(remove).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(manage).toBeFocused();
});

test('filters and sorts collections, and remembers the list view on a narrow screen', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 700 });
	await page.goto('/');
	await addBook(page, 'Zeta', ['星', '月', '雪']);
	await addBook(page, 'Alpha', ['橋']);
	const books = page.getByRole('list', { name: 'Collections' });
	await page.getByLabel('Sort collections').selectOption('title');
	await expect(books.locator('.book-title')).toHaveText(['Alpha', 'Zeta']);
	await page.getByLabel('Sort collections').selectOption('words');
	await expect(books.locator('.book-title')).toHaveText(['Zeta', 'Alpha']);
	const search = page.getByRole('searchbox', { name: 'Search collections' });
	await search.fill('ＡＬＰＨＡ');
	await expect(books.locator('.book-title')).toHaveText(['Alpha']);
	await search.fill('missing');
	await expect(page.getByText('No matching collections.', { exact: true })).toBeVisible();
	await addBook(page, 'Beta', ['道']);
	await expect(search).toHaveValue('');
	await page.getByRole('button', { name: 'List view', exact: true }).click();
	await expect(page.getByRole('button', { name: 'List view', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await page.reload();
	await expect(page.getByRole('button', { name: 'List view', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByLabel('Sort collections')).toHaveValue('words');
	await expect(books.locator('.book-title')).toHaveText(['Zeta', 'Beta', 'Alpha']);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
	await page.getByRole('button', { name: 'Grid view', exact: true }).click();
	await expect(books.getByRole('link')).toHaveCount(3);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('loads cover images as books enter the viewport', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 600 });
	await page.goto('/');
	await expect(page.getByLabel('Jiten CSV file')).toBeEnabled();
	await page.evaluate(async () => {
		const image = document.createElement('canvas');
		image.width = 2;
		image.height = 3;
		const blob = await new Promise<Blob>((resolve) => image.toBlob((result) => resolve(result!)));
		const database = await new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open('ttsun');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		const tx = database.transaction(['collections', 'covers'], 'readwrite');
		for (let index = 1; index <= 24; index++) {
			const id = `cover-test-${index}`;
			tx.objectStore('collections').add({
				id, title: `Shelf ${index}`, filename: `${id}.csv`, headers: ['Word'], fingerprint: id,
				importedAt: 100 - index, processingVersion: 1, rowCount: 1,
				counts: { vocabulary: 1, sentence: 0 }, lastMode: 'vocabulary', hasCover: true
			});
			tx.objectStore('covers').add({ collectionId: id, blob, width: 2, height: 3 });
		}
		await new Promise<void>((resolve, reject) => {
			tx.oncomplete = () => resolve();
			tx.onabort = () => reject(tx.error);
		});
		database.close();
	});
	await page.reload();
	const first = page.getByRole('link', { name: 'Shelf 1', exact: true }).locator('[data-cover]');
	const last = page.getByRole('link', { name: 'Shelf 24', exact: true }).locator('[data-cover]');
	await expect(first).toHaveAttribute('data-cover', 'custom');
	await expect(last).toHaveAttribute('data-cover', 'generated');
	await last.scrollIntoViewIfNeeded();
	await expect(last).toHaveAttribute('data-cover', 'custom');
	await expect(first).toHaveAttribute('data-cover', 'generated');
});

test('shows saved reading position and sorts opened collections first', async ({ page }) => {
	await page.setViewportSize({ width: 1000, height: 560 });
	await page.goto('/');
	await addBook(page, 'Observatory', Array.from({ length: 24 }, (_, index) => `星${index + 1}`));
	await addBook(page, 'Garden', ['庭']);
	await page.getByRole('link', { name: 'Observatory', exact: true }).click();
	const anchor = page.locator('#sentence-8');
	await anchor.evaluate((entry) => entry.scrollIntoView({ block: 'start' }));
	await page.getByRole('link', { name: 'Library', exact: true }).click();
	await page.getByLabel('Sort collections').selectOption('opened');
	const books = page.getByRole('list', { name: 'Collections' });
	await expect(books.locator('.book-title')).toHaveText(['Observatory', 'Garden']);
	await expect(page.getByText('Sentences 9 / 24', { exact: true })).toBeVisible();
	await page.getByRole('link', { name: 'Observatory', exact: true }).click();
	await expect.poll(async () => Math.round((await anchor.boundingBox())?.y ?? -1)).toBe(68);
});


test('batch deletion reviews explicit selection across filters and removes only selected data', async ({page})=>{
	await page.setViewportSize({width:390,height:844});
	await page.goto('/');
	await addBook(page,'Delete A',['月']);
	await addBook(page,'Delete B',['星']);
	await addBook(page,'Keep C',['空']);
	await page.getByRole('button',{name:'Manage Delete A',exact:true}).click();
	await page.getByLabel('Custom cover').setInputFiles(await coverFile(page));
	await expect(page.getByText('Cover saved.',{exact:true})).toBeVisible();
	await page.getByRole('button',{name:'Close collection settings'}).click();
	await page.getByRole('button',{name:'Select',exact:true}).click();
	await page.getByRole('checkbox',{name:'Select Delete A',exact:true}).check();
	await page.getByRole('searchbox',{name:'Search collections'}).fill('Delete B');
	await page.getByRole('button',{name:'Select all visible',exact:true}).click();
	await expect(page.getByText('2 selected',{exact:true})).toBeVisible();
	await page.getByRole('button',{name:'Delete selected',exact:true}).click();
	const confirm=page.getByRole('dialog',{name:'Delete 2 collections?'});
	await expect(confirm.getByRole('listitem')).toHaveCount(2);
	await expect(confirm.getByText('Delete A',{exact:true})).toBeVisible();
	await expect(confirm.getByText('Delete B',{exact:true})).toBeVisible();
	await expect(confirm.getByRole('button',{name:'Cancel deletion'})).toBeFocused();
	await confirm.getByRole('button',{name:'Cancel deletion'}).click();
	await expect(page.getByRole('button',{name:'Delete selected',exact:true})).toBeFocused();
	await page.getByRole('button',{name:'Delete selected',exact:true}).click();
	await confirm.getByRole('button',{name:'Delete 2 collections',exact:true}).click();
	await expect(page.getByText('Deleted 2 collections.',{exact:true})).toBeVisible();
	await page.reload();
	await expect(page.getByRole('link',{name:'Keep C',exact:true})).toBeVisible();
	await expect(page.getByRole('list',{name:'Collections'}).getByRole('link')).toHaveCount(1);
	const counts=await page.evaluate(async()=>{
		const db=await new Promise<IDBDatabase>((resolve,reject)=>{const req=indexedDB.open('ttsun');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
		const names=['collections','sourceRows','sentences','vocabulary','positions','covers'];
		const tx=db.transaction(names);
		const counts=await Promise.all(names.map(name=>new Promise<number>((resolve,reject)=>{const req=tx.objectStore(name).count();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);})));
		db.close();return counts;
	});
	expect(counts).toEqual([1,1,1,1,2,0]);
	expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

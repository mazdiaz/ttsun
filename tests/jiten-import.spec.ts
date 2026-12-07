import { expect,test,type Page } from '@playwright/test';

const detail={data:{mainDeck:{deckId:123,originalTitle:'Jiten sample',uniqueWordCount:2},subDecks:[]}};
const csv='Word,ReadingKana,Occurences,Definitions,ExampleSentence\n月,つき,8,moon,**月**を見た。\n空,そら,3,sky,空を見た。';
const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'content-type'};

async function openJiten(page: Page) {
	await page.getByRole('button', { name: 'Import', exact: true }).click();
	await page.getByRole('menuitem', { name: 'Import from Jiten', exact: true }).click();
	await expect(page).toHaveURL(/\/import\/jiten\/$/);
	await expect(page.getByRole('heading', { name: 'Import from Jiten', exact: true })).toBeVisible();
}

async function returnAfterImport(page: Page) {
	await expect(page.getByRole('heading', { name: 'Import complete', exact: true })).toBeVisible();
	const library = page.getByRole('contentinfo').getByRole('link', { name: 'Back to library', exact: true });
	await expect(library).toHaveCSS('color', 'rgb(255, 255, 255)');
	await library.click();
	await expect(page.getByRole('heading', { name: 'Your library', exact: true })).toBeVisible();
}

async function mockSeries(
	page: Page,
	count: number,
	download: (deckId: number) => Promise<string>,
	pageSize = 25
) {
	await page.route('https://api.jiten.moe/api/media-deck/**', async route => {
		if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
		const url = new URL(route.request().url());
		if (url.pathname.endsWith('/700/detail')) {
			const offset = Number(url.searchParams.get('offset') ?? 0);
			return route.fulfill({ headers: cors, json: {
				data: {
					mainDeck: { deckId: 700, originalTitle: 'Bridge notes', childrenDeckCount: count },
					subDecks: Array.from({ length: Math.min(pageSize, count - offset) }, (_, i) => ({
						deckId: 701 + offset + i, originalTitle: 'Volume ' + (offset + i + 1)
					}))
				},
				totalItems: count, pageSize, currentOffset: offset
			} });
		}
		const match = /\/(\d+)\/download$/.exec(url.pathname);
		if (match) {
			try {
				const body = await download(Number(match[1]));
				await route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/csv' }, body });
			} catch {
				await route.abort().catch(() => {});
			}
			return;
		}
		return route.fulfill({ status: 404, headers: cors });
	});
}

async function chooseParts(page: Page) {
	await page.getByRole('button', { name: 'Paste URL', exact: true }).click();
	await page.getByLabel('Jiten media URL or deck ID').fill('700');
	await page.getByRole('button', { name: 'Find title', exact: true }).click();
	await page.getByRole('radio', { name: 'Select volumes / episodes', exact: true }).check();
}

test('mobile Jiten selection stays explicit across pages and cancellation during downloads saves nothing', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 720 });
	let release!: () => void;
	const hold = new Promise<void>(resolve => { release = resolve; });
	await mockSeries(page, 12, async id => {
		if (id === 702) await hold;
		return 'Word,ExampleSentence\n橋' + id + ',橋を渡った。';
	}, 6);
	await page.goto('/');
	try {
		await openJiten(page);
		await chooseParts(page);
		await expect(page.getByRole('button', { name: 'Import 0 selected', exact: true })).toBeDisabled();
		await page.getByRole('button', { name: 'Load more parts' }).click();
		await expect(page.getByRole('list', { name: 'Volumes and episodes' }).getByRole('listitem')).toHaveCount(12);
		for (let i = 1; i <= 10; i++) await page.getByRole('checkbox', { name: 'Volume ' + i, exact: true }).check();
		await expect(page.getByRole('checkbox', { name: 'Volume 11', exact: true })).toBeDisabled();
		await expect(page.getByRole('button', { name: 'Import 10 selected', exact: true })).toBeEnabled();
		await page.getByRole('button', { name: 'Clear', exact: true }).click();
		await expect(page.getByRole('checkbox', { name: 'Volume 11', exact: true })).toBeEnabled();
		for (const part of [1, 2]) await page.getByRole('checkbox', { name: 'Volume ' + part, exact: true }).check();
		await page.getByRole('button', { name: 'Import 2 selected', exact: true }).click();
		await expect(page.getByRole('progressbar', { name: 'Downloads completed' })).toHaveAttribute('value', '1');
		await expect(page.getByRole('progressbar', { name: 'Downloads completed' })).toHaveAttribute('max', '2');
		await expect(page.getByRole('link', { name: 'Back to library', exact: true })).toHaveCount(0);
		expect(await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(false);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
		await page.getByRole('button', { name: 'Cancel request', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Import cancelled', exact: true })).toBeVisible();
		await expect(page.getByRole('status')).toContainText('Imported 0 of 2');
		expect(await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true);
	} finally { release(); }
	await page.getByRole('contentinfo').getByRole('link', { name: 'Back to library' }).click();
	await expect(page.getByText('0 collections', { exact: true })).toBeVisible();
});

for (const cancel of [false, true]) {
	test(cancel ? 'cancelling local import keeps the earlier commit and leaves pending files unsaved' :
		'local import reports an earlier save, a skipped duplicate and an invalid CSV separately', async ({ page }) => {
		const existing = 'Word,ExampleSentence\n橋,橋を渡った。';
		await mockSeries(page, 3, async id => id === 702 ? existing : id === 703 ?
			'WrongHeader\ninvalid' : 'Word,ExampleSentence\n川,川を渡った。');
		await page.goto('/');
		await page.getByLabel('Jiten CSV file').setInputFiles({ name: 'Existing bridge.csv', mimeType: 'text/csv', buffer: Buffer.from(existing) });
		await expect(page.getByRole('link', { name: 'Existing bridge', exact: true })).toBeVisible();
		await openJiten(page);
		await chooseParts(page);
		for (const part of [1, 2, 3]) await page.getByRole('checkbox', { name: 'Volume ' + part, exact: true }).check();
		await page.getByRole('button', { name: 'Import 3 selected', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'This collection already exists' })).toBeVisible();
		const files = page.getByRole('list', { name: 'Import files' });
		await expect(files.getByRole('listitem').filter({ hasText: 'Volume 1' })).toContainText('Imported');
		await expect(files.getByRole('listitem').filter({ hasText: 'Volume 2' })).toContainText('Needs decision');
		if (cancel) {
			await page.getByRole('button', { name: 'Cancel import', exact: true }).click();
			await expect(page.getByRole('heading', { name: 'Import cancelled', exact: true })).toBeVisible();
			await expect(files.getByRole('listitem').filter({ hasText: 'Cancelled' })).toHaveCount(2);
		} else {
			await page.getByRole('button', { name: 'Skip duplicate', exact: true }).click();
			await expect(page.getByRole('heading', { name: 'Import finished with issues' })).toBeVisible();
			await expect(page.getByRole('status')).toContainText('Imported 1 of 3 collections · 1 skipped · 1 failed');
			await expect(files.getByRole('listitem').filter({ hasText: 'Volume 3' })).toContainText('Failed');
		}
		await page.getByRole('contentinfo').getByRole('link', { name: 'Back to library' }).click();
		await expect(page.getByRole('link', { name: 'Existing bridge', exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Open series Bridge notes', exact: true }).click();
		await expect(page.getByRole('list', { name: 'Collections' }).locator('.book-title')).toHaveText(['Volume 1']);
	});
}

test('empty search and a failed download offer recovery and use the local CSV picker', async ({ page }) => {
	await page.route('https://api.jiten.moe/api/media-deck/**', async route => {
		const path = new URL(route.request().url()).pathname;
		if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
		if (path.endsWith('/get-media-decks')) return route.fulfill({ json: { data: [], totalItems: 0, currentOffset: 0, pageSize: 20 }, headers: cors });
		if (path.endsWith('/123/detail')) return route.fulfill({ json: detail, headers: cors });
		await route.abort();
	});
	await page.goto('/import/jiten/');
	await page.getByRole('searchbox', { name: 'Search Jiten titles' }).fill('No results');
	await page.getByRole('button', { name: 'Search Jiten', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'No matching titles', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Clear search', exact: true }).click();
	await expect(page.getByRole('searchbox', { name: 'Search Jiten titles' })).toBeFocused();
	await expect(page.getByRole('searchbox', { name: 'Search Jiten titles' })).toHaveValue('');
	await page.getByRole('button', { name: 'Paste URL' }).click();
	await page.getByLabel('Jiten media URL or deck ID').fill('123');
	await page.getByRole('button', { name: 'Find title' }).click();
	await page.getByRole('button', { name: 'Import to library', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Could not download from Jiten', exact: true })).toBeVisible();
	await expect(page.getByRole('alert')).toContainText('browser access policy');
	await expect(page.getByRole('link', { name: 'Open Jiten to download manually' })).toHaveAttribute('href', 'https://jiten.moe/decks/media/123/detail');
	await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeEnabled();
	const [chooser] = await Promise.all([
		page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Import CSV', exact: true }).click()
	]);
	await chooser.setFiles({ name: 'Manual recovery.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
	await returnAfterImport(page);
	await expect(page.getByRole('link', { name: 'Manual recovery', exact: true })).toBeVisible();
});

test('a single duplicate can keep the original or save a separate copy with explicit approval', async ({ page }) => {
	await mockSeries(page, 1, async () => csv);
	await page.goto('/');
	await page.getByLabel('Jiten CSV file').setInputFiles({ name: 'Existing title.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
	await expect(page.getByRole('link', { name: 'Existing title', exact: true })).toBeVisible();
	await openJiten(page);
	for (const action of ['Skip duplicate', 'Import independent copy']) {
		await chooseParts(page);
		await page.getByRole('checkbox', { name: 'Volume 1', exact: true }).check();
		await page.getByRole('button', { name: 'Import 1 selected', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'This collection already exists' })).toBeVisible();
		await page.getByRole('button', { name: action, exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Import complete', exact: true })).toBeVisible();
		await expect(page.getByRole('status')).toContainText(action === 'Skip duplicate' ? 'Imported 0 of 1 collection · 1 skipped' : 'Imported 1 of 1 collection');
		if (action === 'Skip duplicate') await page.getByRole('button', { name: 'Import another', exact: true }).click();
	}
	await returnAfterImport(page);
	await expect(page.getByRole('link', { name: 'Existing title', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Open series Bridge notes', exact: true })).toBeVisible();
});

for (const connectionChange of [true, false]) {
	test(connectionChange ? 'a storage connection change lets an in-flight save finish and stops the remaining files' :
		'Cancel remaining waits for the active transaction and skips the rest of the batch', async ({ page }) => {
		await mockSeries(page, 2, async id => 'Word,ExampleSentence\n道' + id + ',道を歩いた。');
		await page.goto('/import/jiten/');
		await chooseParts(page);
		for (const part of [1, 2]) await page.getByRole('checkbox', { name: 'Volume ' + part, exact: true }).check();
		await page.evaluate((disconnect) => {
			const add = IDBObjectStore.prototype.add;
			IDBObjectStore.prototype.add = function (value, key) {
				if (this.name === 'collections') {
					IDBObjectStore.prototype.add = add;
					if (disconnect) {
						this.transaction.db.dispatchEvent(new IDBVersionChangeEvent('versionchange'));
					} else {
						let hold = true;
						window.addEventListener('release-test-transaction', () => { hold = false; }, { once: true });
						// A pending request keeps the real transaction active while the user clicks Cancel.
						const keepAlive = () => {
							if (hold) this.get('keep-transaction-open').onsuccess = keepAlive;
						};
						keepAlive();
					}
				}
				return add.call(this, value, key);
			};
		}, connectionChange);
		await page.getByRole('button', { name: 'Import 2 selected', exact: true }).click();
		if (!connectionChange) {
			await page.getByRole('button', { name: 'Cancel remaining', exact: true }).click();
			await expect(page.getByRole('button', { name: 'Stopping after this save…', exact: true })).toBeDisabled();
			await page.evaluate(() => window.dispatchEvent(new Event('release-test-transaction')));
		}
		await expect(page.getByRole('heading', { name: 'Import cancelled', exact: true })).toBeVisible();
		await expect(page.getByRole('status')).toContainText('Imported 1 of 2');
		const files = page.getByRole('list', { name: 'Import files' });
		await expect(files.getByRole('listitem').filter({ hasText: 'Volume 1' })).toContainText('Imported');
		await expect(files.getByRole('listitem').filter({ hasText: 'Volume 2' })).toContainText('Cancelled');
		await page.getByRole('contentinfo').getByRole('link', { name: 'Back to library' }).click();
		await page.getByRole('button', { name: 'Open series Bridge notes', exact: true }).click();
		await expect(page.getByRole('list', { name: 'Collections' }).locator('.book-title')).toHaveText(['Volume 1']);
	});
}

test('a stalled Jiten download times out and leaves local storage untouched', async ({ page }) => {
	let release!: () => void;
	const hold = new Promise<void>(resolve => { release = resolve; });
	await mockSeries(page, 1, async () => { await hold; return csv; });
	await page.goto('/import/jiten/');
	try {
		await chooseParts(page);
		await page.getByRole('checkbox', { name: 'Volume 1', exact: true }).check();
		await page.clock.install();
		await page.getByRole('button', { name: 'Import 1 selected', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Downloading vocabulary' })).toBeVisible();
		await page.clock.fastForward(120000);
		await expect(page.getByRole('heading', { name: 'Could not download from Jiten' })).toBeVisible();
		await expect(page.getByRole('alert')).toContainText('The download timed out');
		await expect(page.getByText('No downloaded files from this attempt were saved.')).toBeVisible();
	} finally { release(); }
	await page.getByRole('main').getByRole('link', { name: 'Back to library' }).click();
	await expect(page.getByText('0 collections', { exact: true })).toBeVisible();
});
test('Jiten URL import uses the existing CSV pipeline and preserves source attribution',async({page})=>{
	let body:unknown;
	let requests=0;
	await page.route('https://api.jiten.moe/api/media-deck/**',async route=>{
		const request=route.request();
		if(request.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
		requests++;
		if(request.url().endsWith('/123/detail')) return route.fulfill({json:detail,headers:cors});
		if(request.url().endsWith('/123/download')) {
			body=request.postDataJSON();
			return route.fulfill({status:200,headers:{...cors,'content-type':'text/csv; charset=utf-8'},body:csv});
		}
		return route.fulfill({status:404,headers:cors});
	});
	await page.goto('/');
	await openJiten(page);
	await page.getByRole('button',{name:'Paste URL',exact:true}).click();
	const field=page.getByLabel('Jiten media URL or deck ID');
	await field.fill('https://evil.example/decks/media/123/detail');
	await page.getByRole('button',{name:'Find title',exact:true}).click();
	await expect(page.getByRole('alert')).toContainText('Use a media URL');
	expect(requests).toBe(0);
	await field.fill('https://jiten.moe/decks/media/123/vocabulary?foo=bar');
	await page.getByRole('button',{name:'Find title',exact:true}).click();
	await expect(page.getByText('Jiten sample',{exact:true})).toBeVisible();
	await page.getByLabel('Vocabulary order',{exact:true}).selectOption('2');
	await page.getByLabel('Minimum occurrences',{exact:true}).selectOption('2');
	await page.getByLabel('Exclude kana-only words').check();
	await page.getByRole('button',{name:'Import to library',exact:true}).click();
	await returnAfterImport(page);
	await expect(page.getByRole('link',{name:'Jiten sample',exact:true})).toBeVisible();
	expect(body).toMatchObject({format:2,downloadType:6,order:2,excludeKana:true,minOccurrences:2,excludeExampleSentences:false,excludeAllTrackedWords:false});
	expect(requests).toBe(2);
	await page.getByRole('button',{name:'Manage Jiten sample',exact:true}).click();
	await expect(page.getByRole('link',{name:'Jiten',exact:true})).toHaveAttribute('href','https://jiten.moe/decks/media/123/detail');
	await page.getByRole('button',{name:'Close collection settings',exact:true}).click();
	await page.reload();
	await page.getByRole('link',{name:'Jiten sample',exact:true}).click();
	await page.getByRole('link',{name:'Study',exact:true}).click();
	await expect(page.getByRole('article',{name:'Study entry 1',exact:true}).locator('.meaning')).toHaveAttribute('data-study-text','moon');
	await expect(page.getByRole('article',{name:'Study entry 1',exact:true})).toContainText('8 occurrences');
});
test('Jiten errors offer manual fallback and never create partial collections',async({page})=>{
	await page.route('https://api.jiten.moe/api/media-deck/**',route=>route.fulfill({status:429,headers:cors,body:'rate limit'}));
	await page.goto('/');
	await openJiten(page);
	await page.getByRole('button',{name:'Paste URL',exact:true}).click();
	await page.getByLabel('Jiten media URL or deck ID').fill('123');
	await page.getByRole('button',{name:'Find title',exact:true}).click();
	await expect(page.getByRole('alert')).toContainText('Jiten has limited');
	await expect(page.getByRole('link',{name:'Open Jiten to download manually'})).toHaveAttribute('href','https://jiten.moe/decks/media/123/detail');
	await expect(page.getByRole('button', { name: 'Import CSV', exact: true })).toBeEnabled();
	await page.getByRole('link', { name: 'Back to library', exact: true }).click();
	await expect(page.getByText('0 collections',{exact:true})).toBeVisible();
	await page.getByRole('button', { name: 'Import', exact: true }).click();
	await expect(page.getByRole('menuitem', { name: 'Import CSV', exact: true })).toBeEnabled();
});


test('catalogue search uses explicit queries, type filtering, pagination and single-deck import',async({page})=>{
	const searches:URL[]=[];
	const downloads:string[]=[];
	await page.route('https://api.jiten.moe/api/media-deck/**',async route=>{
		const req=route.request(),url=new URL(req.url());
		if(req.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
		if(url.pathname.endsWith('/get-media-decks')) {
			searches.push(url);
			const offset=Number(url.searchParams.get('offset'));
			const data=offset===20?[{deckId:456,originalTitle:'検索結果 第二巻',englishTitle:'Search result vol. 2',mediaType:4,uniqueWordCount:200}]:
				Array.from({length:20},(_,i)=>({deckId:100+i,originalTitle:'検索結果 '+(i+1),mediaType:4,uniqueWordCount:150}));
			return route.fulfill({json:{data,totalItems:21,pageSize:20,currentOffset:offset},headers:cors});
		}
		if(url.pathname.endsWith('/456/download')) {
			downloads.push(url.pathname);
			return route.fulfill({status:200,headers:{...cors,'content-type':'text/csv'},body:csv});
		}
		return route.fulfill({status:404,headers:cors});
	});
	await page.setViewportSize({width:390,height:844});
	await page.goto('/');
	await openJiten(page);
	const query=page.getByLabel('Search Jiten titles');
	await query.fill('検索');
	await page.getByLabel('Media type',{exact:true}).selectOption('4');
	expect(searches).toHaveLength(0);
	await page.getByRole('button',{name:'Search Jiten',exact:true}).click();
	await expect(page.getByText('21 matching titles',{exact:true})).toBeVisible();
	expect(searches[0].searchParams.get('titleFilter')).toBe('検索');
	expect(searches[0].searchParams.get('sortBy')).toBe('filter');
	expect(searches[0].searchParams.get('mediaType')).toBe('4');
	await expect(page.getByRole('list',{name:'Jiten search results'}).getByRole('listitem')).toHaveCount(20);
	await page.getByRole('button',{name:'Next results',exact:true}).click();
	await expect(page.getByRole('button',{name:/検索結果 第二巻/})).toBeVisible();
	expect(searches[1].searchParams.get('offset')).toBe('20');
	await page.getByRole('button',{name:/検索結果 第二巻/}).click();
	await expect(page.getByRole('button',{name:'Import to library',exact:true})).toBeVisible();
	expect(downloads).toHaveLength(0);
	await page.getByRole('button',{name:'Back to results',exact:true}).click();
	await expect(page.getByRole('button',{name:/検索結果 第二巻/})).toBeVisible();
	await page.getByRole('button',{name:/検索結果 第二巻/}).click();
	await page.getByRole('button',{name:'Import to library',exact:true}).click();
	await returnAfterImport(page);
	await expect(page.getByRole('link',{name:'検索結果 第二巻',exact:true})).toBeVisible();
	expect(downloads).toEqual(['/api/media-deck/456/download']);
	expect(searches).toHaveLength(2);
	expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});


test('Jiten parent detail allows selected subdecks and saves permitted covers locally',async({page})=>{
	const downloads:string[]=[];
	const cover='https://cdn.jiten.moe/501/cover.png';
	const seriesName='A very long Japanese novel series title that takes up several lines on the library shelf';
	const parent={deckId:500,originalTitle:seriesName,childrenDeckCount:2,coverName:cover};
	const children=[{deckId:501,originalTitle:'Volume 1',coverName:cover},{deckId:502,originalTitle:seriesName+' — Volume 10',coverName:'https://cdn.jiten.moe/502/cover.png'}];
	const firstTitle=seriesName+' — Volume 1', lastTitle=seriesName+' — Volume 10';
	// A generated 32×48 RGB PNG with valid chunk checksums.
	const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAwCAIAAAD/zu84AAAAM0lEQVR4nO3NMQEAMAjAsDGJCODHvwFMwJcKaCK73mX/9A4AAAAAAAAAAAAAAAAAAFhuAHD7AXl++YolAAAAAElFTkSuQmCC','base64');
	await page.route('https://cdn.jiten.moe/**',route=>route.request().url().includes('/502/')?route.fulfill({status:404,headers:cors}):route.fulfill({status:200,headers:{...cors,'content-type':'image/png'},body:png}));
	await page.route('https://api.jiten.moe/api/media-deck/**',async route=>{
		const req=route.request(),url=new URL(req.url());
		if(req.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
		if(url.pathname.endsWith('/500/detail')) return route.fulfill({json:{data:{mainDeck:parent,subDecks:children},totalItems:2,pageSize:25,currentOffset:0},headers:cors});
		if(url.pathname.endsWith('/download')) {
			downloads.push(url.pathname);
			const body=url.pathname.includes('/502/')?csv.replaceAll('月','星'):csv;
			return route.fulfill({status:200,headers:{...cors,'content-type':'text/csv'},body});
		}
		return route.fulfill({status:404,headers:cors});
	});
	await page.setViewportSize({width:1440,height:900});
	await page.goto('/');
	await openJiten(page);
	expect((await page.getByRole('main').boundingBox())!.width).toBeGreaterThan(800);
	await page.getByRole('button',{name:'Paste URL',exact:true}).click();
	await page.getByLabel('Jiten media URL or deck ID').fill('500');
	await page.getByRole('button',{name:'Find title',exact:true}).click();
	await expect(page.getByText(seriesName,{exact:true})).toBeVisible();
	await expect(page.getByRole('radio',{name:'Whole title (one collection)',exact:true})).toBeChecked();
	await page.getByRole('radio',{name:'Select volumes / episodes',exact:true}).check();
	await page.getByRole('checkbox',{name:'Volume 1',exact:true}).check();
	await page.getByRole('checkbox',{name:lastTitle,exact:true}).check();
	await page.getByRole('button',{name:'Import 2 selected',exact:true}).click();
	await returnAfterImport(page);
	await page.getByRole('button',{name:'Open series '+seriesName,exact:true}).click();
	await expect(page.getByRole('link',{name:firstTitle,exact:true})).toBeVisible();
	await expect(page.getByRole('link',{name:lastTitle,exact:true})).toBeVisible();
	expect(downloads).toEqual(['/api/media-deck/501/download','/api/media-deck/502/download']);
	const header=page.locator('.series-heading');
	await expect(header.getByRole('heading')).toHaveText(seriesName);
	await expect(header.getByText('2 imported collections',{exact:true})).toBeVisible();
	await expect(header.locator('[data-cover]')).toHaveAttribute('data-cover','custom');
	const image=header.locator('.series-header-cover img');
	await expect.poll(()=>image.evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBe(32);
	const coverBox=(await header.locator('.series-header-cover').boundingBox())!;
	const infoBox=(await header.locator('.series-header-info').boundingBox())!;
	expect(infoBox.x).toBeGreaterThanOrEqual(coverBox.x+coverBox.width);
	const labels=page.getByRole('list',{name:'Collections'}).locator('.book-title');
	await expect(labels).toHaveText(['Volume 1','Volume 10']);
	await expect(labels.first()).toHaveCSS('display','block');
	const shelf=page.getByRole('list',{name:'Collections'});
	await expect(shelf.locator('.cover-title')).toHaveText(['Volume 1','Volume 10']);
	await expect(shelf.locator('[data-cover="generated"]')).toHaveCount(2);
	await expect(page.getByRole('link',{name:lastTitle,exact:true})).toHaveAttribute('title',lastTitle);
	await page.setViewportSize({width:320,height:700});
	await expect(labels).toHaveText(['Volume 1','Volume 10']);
	const mobileCover=(await header.locator('.series-header-cover').boundingBox())!;
	const mobileInfo=(await header.locator('.series-header-info').boundingBox())!;
	expect(mobileInfo.x).toBeGreaterThanOrEqual(mobileCover.x + mobileCover.width);
	expect(mobileInfo.y).toBeGreaterThanOrEqual(mobileCover.y);
	expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

	const volumeSearch = page.getByRole('searchbox', { name: 'Search volumes' });
	await volumeSearch.fill('missing volume');
	await expect(page.getByText('No matching volumes.', { exact: true })).toBeVisible();
	await expect(header.getByText('2 imported collections', { exact: true })).toBeVisible();
	await volumeSearch.fill('Volume 10');
	await expect(labels).toHaveText(['Volume 10']);
	await page.getByRole('button', { name: 'Select', exact: true }).click();
	await page.getByRole('button', { name: 'Select all visible', exact: true }).click();
	await page.getByRole('button', { name: 'Back to library', exact: true }).click();
	const series = page.getByRole('button', { name: 'Open series ' + seriesName, exact: true });
	await expect(series).toBeFocused();
	const seriesCheckbox = page.getByRole('checkbox', { name: 'Select visible collections in ' + seriesName, exact: true });
	await expect(seriesCheckbox).toHaveJSProperty('indeterminate', true);
	await expect(page.getByText('1 of 2 selected', { exact: true })).toBeVisible();
	const shelfSearch = page.getByRole('searchbox', { name: 'Search collections' });
	await shelfSearch.fill('Volume 10');
	await seriesCheckbox.click();
	await expect(seriesCheckbox).not.toBeChecked();
	await expect(seriesCheckbox).toHaveJSProperty('indeterminate', false);
	await seriesCheckbox.click();
	await expect(seriesCheckbox).toHaveJSProperty('indeterminate', true);
	await series.click();
	await expect(volumeSearch).toHaveValue('');
	await expect(page.getByRole('checkbox', { name: 'Select ' + lastTitle, exact: true })).toBeChecked();
	await expect(page.getByRole('checkbox', { name: 'Select ' + firstTitle, exact: true })).not.toBeChecked();
	await page.getByRole('button', { name: 'Done selecting', exact: true }).click();
	await page.getByRole('button', { name: 'Back to library', exact: true }).click();
	await expect(shelfSearch).toHaveValue('Volume 10');

	await page.setViewportSize({width:1440,height:900});
	await expect(page.getByText(/Cover unavailable/)).toHaveCount(0);
	await page.reload();
	await page.getByRole('button',{name:'Open series '+seriesName,exact:true}).click();
	await expect(header.locator('[data-cover]')).toHaveAttribute('data-cover','custom');
	await page.getByRole('button',{name:'Manage '+lastTitle,exact:true}).click();
	await expect(page.getByRole('img',{name:'Custom cover preview'})).toBeVisible();
	await expect.poll(()=>page.getByRole('img',{name:'Custom cover preview'}).evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBe(32);
	await expect(page.getByRole('link',{name:'Jiten',exact:true})).toHaveAttribute('href','https://jiten.moe/decks/media/502/detail');
	await page.getByRole('button',{name:'Close collection settings',exact:true}).click();
	const back = page.getByRole('button', { name: 'Back to library', exact: true });
	await back.click();
	const grouping = page.getByRole('button', { name: /^(Grouped series|Flat library)$/ });
	await grouping.press('ArrowDown');
	await expect(page.getByRole('menuitemradio', { name: 'Grouped by series', exact: true })).toBeChecked();
	const flat = page.getByRole('menuitemradio', { name: 'Flat library', exact: true });
	await page.keyboard.press('ArrowDown');
	await expect(flat).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('link',{name:firstTitle,exact:true})).toBeVisible();
	await expect(page.getByRole('link',{name:firstTitle,exact:true}).locator('.book-title')).toHaveText(firstTitle);
	await expect(page.getByRole('link',{name:firstTitle,exact:true}).locator('[data-cover]')).toHaveAttribute('data-cover','custom');
	await page.reload();
	await grouping.click();
	await expect(flat).toBeChecked();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('link',{name:lastTitle,exact:true})).toBeVisible();

	await grouping.click();
	await page.getByRole('menuitemradio', { name: 'Grouped by series', exact: true }).click();
	await series.click();
	await page.getByRole('button', { name: 'Manage ' + lastTitle, exact: true }).click();
	await page.getByRole('button', { name: 'Delete collection', exact: true }).click();
	await page.getByRole('button', { name: 'Permanently delete', exact: true }).click();
	await expect(volumeSearch).toBeFocused();
	await expect(page.getByRole('link', { name: firstTitle, exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: lastTitle, exact: true })).toHaveCount(0);
});


test('import completion and row labels update after a parser replaces their text nodes', async ({page}) => {
	let release!: () => void;
	const hold = new Promise<void>(resolve => { release = resolve; });
	await mockSeries(page, 2, async id => {
		if (id === 701) await hold;
		return 'Word,ExampleSentence\n橋' + id + ',橋を渡った。';
	});
	await page.goto('/import/jiten/');
	try {
		await chooseParts(page);
		for (const part of [1, 2]) await page.getByRole('checkbox', { name: 'Volume ' + part, exact: true }).check();
		await page.getByRole('button', { name: 'Import 2 selected', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Downloading vocabulary', exact: true })).toBeVisible();
		await expect(page.locator('.progress-rows li').first()).toContainText('In progress');
		await page.evaluate(() => {
			for (const element of document.querySelectorAll('.stage-heading, .progress-rows li > span, .progress-rows small')) {
				for (const node of Array.from(element.childNodes)) {
					if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
					const parsed = document.createElement('span');
					parsed.className = 'test-migaku';
					parsed.textContent = node.textContent;
					node.replaceWith(parsed);
				}
			}
		});
	} finally { release(); }
	await expect(page.getByRole('heading', { name: 'Import complete', exact: true })).toBeVisible();
	await expect(page.getByRole('status')).toContainText('Imported 2 of 2 collections');
	const files = page.getByRole('list', { name: 'Import files' });
	await expect(files.getByRole('listitem').filter({ hasText: 'Imported' })).toHaveCount(2);
	await expect(files.getByRole('listitem').filter({ hasText: 'In progress' })).toHaveCount(0);
	await expect(page.locator('.stage-heading .test-migaku, .progress-rows .test-migaku')).toHaveCount(0);
	await returnAfterImport(page);
	await page.getByRole('button', {name:'Open series Bridge notes',exact:true}).click();
	await expect(page.getByRole('list',{name:'Collections'}).locator('.book-title')).toHaveText(['Volume 1','Volume 2']);
});

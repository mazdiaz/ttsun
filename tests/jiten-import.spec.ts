import { expect,test,type Page } from '@playwright/test';

const detail={data:{mainDeck:{deckId:123,originalTitle:'Jiten sample',uniqueWordCount:2},subDecks:[]}};
const csv='Word,ReadingKana,Occurences,Definitions,ExampleSentence\n月,つき,8,moon,**月**を見た。\n空,そら,3,sky,空を見た。';
const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'content-type'};

async function openJiten(page: Page) {
	await page.getByRole('button', { name: 'Import', exact: true }).click();
	await page.getByRole('menuitem', { name: 'Import from Jiten', exact: true }).click();
}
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
	await expect(page.getByRole('link',{name:'Jiten sample',exact:true})).toBeVisible();
	expect(body).toMatchObject({format:2,downloadType:6,order:2,excludeKana:true,minOccurrences:2,excludeExampleSentences:false,excludeAllTrackedWords:false});
	expect(requests).toBe(2);
	await page.getByRole('button',{name:'Manage Jiten sample',exact:true}).click();
	await expect(page.getByRole('link',{name:'Jiten',exact:true})).toHaveAttribute('href','https://jiten.moe/decks/media/123/detail');
	await page.getByRole('button',{name:'Close collection settings',exact:true}).click();
	await page.reload();
	await page.getByRole('link',{name:'Jiten sample',exact:true}).click();
	await page.getByRole('link',{name:'Study',exact:true}).click();
	await expect(page.getByRole('article',{name:'Study entry 1',exact:true})).toContainText('moon');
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
	await page.getByRole('button',{name:'Close Jiten import',exact:true}).click();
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
	const modal=page.getByRole('dialog',{name:'Import from Jiten'});
	expect((await modal.boundingBox())!.width).toBeGreaterThan(800);
	await page.getByRole('button',{name:'Paste URL',exact:true}).click();
	await page.getByLabel('Jiten media URL or deck ID').fill('500');
	await page.getByRole('button',{name:'Find title',exact:true}).click();
	await expect(page.getByText(seriesName,{exact:true})).toBeVisible();
	await expect(page.getByRole('radio',{name:'Whole title (one collection)',exact:true})).toBeChecked();
	await page.getByRole('radio',{name:'Select volumes / episodes',exact:true}).check();
	await page.getByRole('checkbox',{name:'Volume 1',exact:true}).check();
	await page.getByRole('checkbox',{name:lastTitle,exact:true}).check();
	await page.getByRole('button',{name:'Import 2 selected',exact:true}).click();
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

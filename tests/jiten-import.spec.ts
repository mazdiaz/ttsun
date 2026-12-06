import { expect,test } from '@playwright/test';

const detail={data:{mainDeck:{deckId:123,originalTitle:'Jiten sample',uniqueWordCount:2},subDecks:[]}};
const csv='Word,ReadingKana,Occurences,Definitions,ExampleSentence\n月,つき,8,moon,**月**を見た。\n空,そら,3,sky,空を見た。';
const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'content-type'};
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
	await page.getByRole('button',{name:'Import from Jiten',exact:true}).click();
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
	await page.getByRole('button',{name:'Import from Jiten',exact:true}).click();
	await page.getByLabel('Jiten media URL or deck ID').fill('123');
	await page.getByRole('button',{name:'Find title',exact:true}).click();
	await expect(page.getByRole('alert')).toContainText('Jiten has limited');
	await expect(page.getByRole('link',{name:'Open Jiten to download manually'})).toHaveAttribute('href','https://jiten.moe/decks/media/123/detail');
	await page.getByRole('button',{name:'Close Jiten import',exact:true}).click();
	await expect(page.getByText('0 collections',{exact:true})).toBeVisible();
	await expect(page.getByRole('button',{name:'Import CSV',exact:true})).toBeEnabled();
});

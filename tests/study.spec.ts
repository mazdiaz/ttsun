import { expect, test } from '@playwright/test';

test('study uses original vocabulary rows and CSV context, supports search, fields and shared bookmarks', async ({page}) => {
	await page.setViewportSize({width:390,height:844});
	await page.goto('/');
	const input=page.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	const csv=['Word,ReadingKana,Definitions,ExampleSentence',
		'観測,かんそく,observation,**観測**を続けた。',
		'観測,カンソク,measurement,観測を続けた。',
		'月,つき,moon,',
		...Array.from({length:30},(_,i)=>`星${i},ほし,star ${i},星${i}を見た。`)].join('\n');
	await input.setInputFiles({name:'Study sample.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
	await page.getByRole('link',{name:'Study sample',exact:true}).click();
	await expect(page.getByRole('link',{name:'Study',exact:true})).toBeVisible();
	await page.getByRole('link',{name:'Study',exact:true}).click();
	await expect(page).toHaveURL(/\/study\//);
	const first=page.getByRole('article',{name:'Study entry 1',exact:true});
	const second=page.getByRole('article',{name:'Study entry 2',exact:true});
	await expect(first).toContainText('かんそく');
	await expect(first).toContainText('observation');
	await expect(first.locator('mark')).toHaveText('観測');
	await expect(first.locator('mark')).toHaveCSS('text-decoration-line','none');
	await expect(second).toContainText('measurement');
	await expect(second).toContainText('カンソク');
	await expect(page.getByRole('article',{name:'Study entry 3',exact:true}).locator('.example')).toHaveCount(0);
	await page.getByLabel('Meaning',{exact:true}).uncheck();
	await expect(first).not.toContainText('observation');
	await page.getByLabel('Meaning',{exact:true}).check();
	await first.getByRole('button',{name:'Bookmark entry 1',exact:true}).click();
	await expect(first.getByRole('button',{name:'Remove bookmark for entry 1',exact:true})).toHaveAttribute('aria-pressed','true');
	await page.getByLabel('Bookmarked only').check();
	await expect(page.getByRole('article')).toHaveCount(1);
	await page.getByLabel('Bookmarked only').uncheck();
	const q=page.getByLabel('Search study vocabulary');
	await q.fill('star 29');
	await page.getByRole('button',{name:'Search',exact:true}).click();
	await expect(page.getByRole('article')).toHaveCount(1);
	await expect(page.getByRole('article',{name:'Study entry 33',exact:true})).toContainText('star 29');
	await page.getByRole('button',{name:'Clear search',exact:true}).click();
	await expect(page.getByRole('article')).toHaveCount(25);
	await page.getByRole('button',{name:'Next study page',exact:true}).click();
	await expect(page.getByText('Page 2 of 2',{exact:true})).toBeVisible();
	await page.reload();
	await expect(page.getByText('Page 2 of 2',{exact:true})).toBeVisible();
	expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	await page.getByRole('link',{name:'Vocabulary',exact:true}).click();
	await expect(page.locator('#vocabulary-0')).toHaveAttribute('data-bookmarked','true');
});

test('study works for a word-only collection and never invents fields', async ({page})=>{
	await page.goto('/');
	const input=page.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	await input.setInputFiles({name:'Words.csv',mimeType:'text/csv',buffer:Buffer.from('Word\n月\n空\n')});
	await page.getByRole('link',{name:'Words',exact:true}).click();
	await page.getByRole('link',{name:'Study',exact:true}).click();
	await expect(page.getByRole('article',{name:'Study entry 1',exact:true})).toContainText('月');
	await expect(page.getByLabel('Meaning',{exact:true})).toBeDisabled();
	await expect(page.getByLabel('Reading',{exact:true})).toBeDisabled();
	await expect(page.getByLabel('Sentence',{exact:true})).toBeDisabled();
	await expect(page.getByText('This CSV has no recognized meaning column.')).toBeVisible();
});

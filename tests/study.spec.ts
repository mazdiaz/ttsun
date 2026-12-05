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
	await expect(first.locator('.entry-number')).toHaveText('#1');
	await page.getByRole('button',{name:'Quick settings',exact:true}).click();
	await expect(first).toContainText('observation');
	await expect(first.locator('mark')).toHaveText('観測');
	await expect(first.locator('mark')).toHaveCSS('text-decoration-line','none');
	await expect(second).toContainText('measurement');
	await expect(second).toContainText('カンソク');
	await expect(page.getByRole('article',{name:'Study entry 3',exact:true}).locator('.example')).toHaveCount(0);
	await page.getByLabel('Meaning',{exact:true}).uncheck();
	await expect(first).not.toContainText('observation');
	await page.getByLabel('Meaning',{exact:true}).check();
	await page.getByRole('button',{name:'Close quick settings',exact:true}).click();
	await first.getByRole('button',{name:'Bookmark entry 1',exact:true}).click();
	await expect(first.getByRole('button',{name:'Remove bookmark for entry 1',exact:true})).toHaveAttribute('aria-pressed','true');
	await page.getByRole('button',{name:'Bookmarked only',exact:true}).click();
	await expect(page.getByRole('article')).toHaveCount(1);
	await page.getByRole('button',{name:'Bookmarked only',exact:true}).click();
	await page.getByRole('button',{name:'Search collection',exact:true}).click();
	const q=page.getByLabel('Search study vocabulary');
	await q.fill('star 29');
	await page.getByRole('button',{name:'Search',exact:true}).click();
	await expect(page.getByRole('article')).toHaveCount(1);
	await expect(page.getByRole('article',{name:'Study entry 33',exact:true})).toContainText('star 29');
	await expect(page.getByRole('complementary',{name:'Search collection',exact:true})).toBeHidden();
	await page.getByRole('button',{name:'Search collection',exact:true}).click();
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
	await page.getByRole('button',{name:'Quick settings',exact:true}).click();
	await expect(page.getByLabel('Meaning',{exact:true})).toBeDisabled();
	await expect(page.getByLabel('Reading',{exact:true})).toBeDisabled();
	await expect(page.getByLabel('Sentence',{exact:true})).toBeDisabled();
	await expect(page.getByText('This CSV has no recognized meaning column.')).toBeVisible();
});


test('study meanings collapse independently and the reader chrome stays at the bottom', async ({page})=>{
	await page.setViewportSize({width:390,height:844});
	await page.goto('/');
	const input=page.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	const long='1. To take, to hold\n2. To receive\n3. To choose\n4. To capture\n5. To photograph';
	const semi='to go; to travel; to proceed; to leave';
	const plain='A very long single definition that explains a word without dividing it into separate meanings. '.repeat(4).trim();
	const csv=['Word,ReadingKana,Definitions,ExampleSentence',
		'取る,とる,"'+long+'",**取った**。',
		'行く,いく,"'+semi+'",',
		'月,つき,"moon, lunar body",',
		'話,はなし,"'+plain+'",'].join('\n');
	await input.setInputFiles({name:'Long meanings.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
	await page.getByRole('link',{name:'Long meanings',exact:true}).click();
	await page.getByRole('link',{name:'Study',exact:true}).click();
	const first=page.getByRole('article',{name:'Study entry 1',exact:true});
	const second=page.getByRole('article',{name:'Study entry 2',exact:true});
	const third=page.getByRole('article',{name:'Study entry 3',exact:true});
	const fourth=page.getByRole('article',{name:'Study entry 4',exact:true});
	await expect(first.locator('.meaning')).toHaveText('1. To take, to hold 2. To receive 3. To choose…');
	await expect(second.locator('.meaning')).toHaveText('to go; to travel; to proceed…');
	await expect(third.locator('.meaning')).toHaveText('moon, lunar body');
	await expect(third.getByRole('button',{name:'Show all meanings'})).toHaveCount(0);
	await expect(first.locator('.entry-number')).toHaveText('#1');
	await expect(second.locator('.entry-number')).toHaveText('#2');
	await first.getByRole('button',{name:'Show all meanings'}).click();
	await expect(first.locator('.meaning')).toHaveText(long);
	await expect(first.getByRole('button',{name:'Show less'})).toHaveAttribute('aria-expanded','true');
	await expect(second.locator('.meaning')).not.toContainText('to leave');
	await first.getByRole('button',{name:'Show less'}).click();
	await expect(first.locator('.meaning')).not.toContainText('To capture');
	await fourth.getByRole('button',{name:'Show all meanings'}).click();
	await expect(fourth.locator('.meaning')).toHaveText(plain);
	await page.evaluate(()=>window.scrollTo(0,0));
	for (const width of [390,320,1440]) {
		await page.setViewportSize({width,height:844});
		await expect.poll(()=>page.locator('.study-actions').evaluate(node=>node.getBoundingClientRect().top)).toBeGreaterThan(500);
		await expect.poll(()=>first.evaluate(node=>node.getBoundingClientRect().top)).toBeGreaterThanOrEqual(68);
		expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
		const original=await first.elementHandle();
		const before=await first.boundingBox();
		await page.getByRole('button',{name:'Hide reader controls',exact:true}).click();
		await expect(page.getByRole('contentinfo',{name:'Reader controls',includeHidden:true})).toBeHidden();
		await page.getByRole('button',{name:'Show reader controls',exact:true}).click();
		expect(await first.evaluate((node,old)=>node===old,original)).toBe(true);
		expect((await first.boundingBox())?.y).toBeCloseTo(before!.y,0);
		await page.getByRole('button',{name:'Enter focus mode',exact:true}).click();
		await expect(first.locator('.entry-number')).toBeHidden();
		await page.getByRole('button',{name:'Exit focus mode',exact:true}).click();
	}
});


test('study formats flat CSV gloss lists and searches hidden meanings', async ({page})=>{
	await page.setViewportSize({width:390,height:844});
	await page.goto('/');
	const input=page.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	const csv=['Word,Definitions',
		'体,"body,torso,trunk,build,physique,frame,figure,health,constitution"',
		'姿,"appearance (shape,form),figure,posture,look"',
		'月,"moon,lunar body"',
		'取る,"1. take,hold\n2. receive,accept\n3. choose\n4. capture"'].join('\n');
	await input.setInputFiles({name:'Gloss formatting.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
	await page.getByRole('link',{name:'Gloss formatting',exact:true}).click();
	await page.getByRole('link',{name:'Study',exact:true}).click();
	const first=page.getByRole('article',{name:'Study entry 1',exact:true});
	const second=page.getByRole('article',{name:'Study entry 2',exact:true});
	const third=page.getByRole('article',{name:'Study entry 3',exact:true});
	const fourth=page.getByRole('article',{name:'Study entry 4',exact:true});
	await expect(first.locator('.meaning')).toHaveText('body, torso, trunk…');
	await expect(second.locator('.meaning')).toHaveText('appearance (shape, form), figure, posture…');
	await expect(third.locator('.meaning')).toHaveText('moon, lunar body');
	await expect(third.getByRole('button',{name:'Show all meanings'})).toHaveCount(0);
	await expect(fourth.locator('.meaning')).toHaveText('1. take, hold 2. receive, accept 3. choose…');
	await first.getByRole('button',{name:'Show all meanings'}).click();
	await expect(first.locator('.meaning')).toHaveText('body, torso, trunk, build, physique, frame, figure, health, constitution');
	await first.getByRole('button',{name:'Show less'}).click();
	await expect(first.locator('.meaning')).toHaveText('body, torso, trunk…');
	await page.getByRole('button',{name:'Search collection',exact:true}).click();
	await page.getByLabel('Search study vocabulary').fill('constitution');
	await page.getByRole('button',{name:'Search',exact:true}).click();
	await expect(page.getByRole('article')).toHaveCount(1);
	await expect(first).toBeVisible();
});

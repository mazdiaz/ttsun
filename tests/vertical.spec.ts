import { expect, test, type Page } from '@playwright/test';

async function fixture(page: Page, rows = 240) {
	await page.setViewportSize({ width: 1280, height: 820 });
	await page.goto('/');
	const input = page.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	await input.setInputFiles({name:'Vertical sample.csv',mimeType:'text/csv',buffer:Buffer.from(['Word,ExampleSentence',...Array.from({length:rows},(_,i)=>`星${i},星${i}を見た。今日は静かな朝だった。`)].join('\n'))});
	await page.getByRole('link',{name:'Vertical sample',exact:true}).click();
	await expect(page.locator('#sentence-0')).toBeVisible();
}
async function orientation(page: Page, name: 'Horizontal' | 'Vertical') {
	await page.getByRole('button',{name:'Quick settings',exact:true}).click();
	await page.getByRole('radio',{name,exact:true}).press('Space');
	await expect(page.locator('html')).toHaveAttribute('data-reader-orientation',name.toLowerCase());
	await page.getByRole('button',{name:'Close quick settings',exact:true}).click();
}
async function aligned(page: Page, index: number, mode = 'sentence') {
	await expect.poll(()=>page.locator('#'+mode+'-'+index).evaluate(node=>{
		const region=node.parentElement!;
		const right=region.getBoundingClientRect().right-parseFloat(getComputedStyle(region).paddingRight);
		return Math.abs(node.getBoundingClientRect().right-right);
	})).toBeLessThan(2);
}

test('vertical orientation keeps native nodes, reads right-to-left, and restores the entry', async ({page})=>{
	await fixture(page);
	const region=page.locator('[data-reader-text]');
	const entry=page.locator('#sentence-8');
	await entry.evaluate(node=>node.scrollIntoView({block:'start'}));
	const token=await entry.evaluateHandle(node=>{
		const span=document.createElement('span'); span.className='test-migaku'; span.append(...node.childNodes); node.append(span); return span;
	});
	await orientation(page,'Vertical');
	await expect(region).toHaveCSS('writing-mode','vertical-rl');
	await aligned(page,8);
	expect(await entry.locator('.test-migaku').evaluate((node,old)=>node===old,token)).toBe(true);
	expect(await region.evaluate(node=>node.scrollWidth>node.clientWidth)).toBe(true);
	expect(await page.locator('#sentence-9').evaluate(node=>node.getBoundingClientRect().right)).toBeLessThan(await entry.evaluate(node=>node.getBoundingClientRect().right));
	const before=await region.evaluate(node=>node.scrollLeft);
	await page.mouse.move(600,300);
	await page.mouse.wheel(0,300);
	await expect.poll(()=>region.evaluate(node=>node.scrollLeft)).toBeLessThan(before);
	const current=await page.locator('.saved-position span').getAttribute('data-counter');
	await page.getByRole('button',{name:'Refresh page',exact:true}).click();
	await expect(region).toHaveCSS('writing-mode','vertical-rl');
	await expect(page.locator('.saved-position span')).toHaveAttribute('data-counter',current!);
	await orientation(page,'Horizontal');
	await expect(region).toHaveCSS('writing-mode','horizontal-tb');
	await expect(page.locator('.saved-position span')).toHaveAttribute('data-counter',current!);
});

test('vertical search, page arrows and quick bookmark preserve precise entries', async ({page})=>{
	await fixture(page);
	await orientation(page,'Vertical');
	await page.getByRole('button',{name:'Search collection',exact:true}).click();
	const query=page.getByLabel('Find a word or sentence');
	await query.fill('星239');
	await query.press('Enter');
	await page.getByRole('button',{name:'Open sentence entry 240: 星239を見た。今日は静かな朝だった。',exact:true}).click();
	await expect(page).toHaveURL(/page=2/);
	await aligned(page,239);
	const entry=page.locator('#sentence-239');
	await expect(entry).toHaveAttribute('data-search-target','true');
	const hit=await entry.evaluate(node=>{
		const rect=node.getBoundingClientRect(), label=getComputedStyle(node,'::before');
		return {x:rect.right-parseFloat(label.width)/2,y:rect.top+parseFloat(label.top)+parseFloat(label.height)/2};
	});
	await page.mouse.move(hit.x,hit.y);
	await page.mouse.click(hit.x,hit.y);
	await expect(entry).toHaveAttribute('data-bookmarked','true');
	await page.getByRole('button',{name:'Bookmarks',exact:true}).click();
	await expect(page.getByRole('button',{name:'Open sentence bookmark 240',exact:true})).toBeVisible();
	await page.getByRole('button',{name:'Close bookmarks',exact:true}).click();
	await expect(page.getByRole('dialog',{name:'Bookmarks'})).toBeHidden();
	await expect(page.getByRole('button',{name:'Bookmarks',exact:true})).toBeFocused();
	// Keep protecting actual Japanese selections, even with a toolbar button focused.
	await entry.evaluate(node=>{
		const range=document.createRange(); range.selectNodeContents(node);
		const selection=document.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
	});
	await page.keyboard.press('ArrowRight');
	await expect(page).toHaveURL(/page=2/);
	await page.evaluate(()=>document.getSelection()?.removeAllRanges());
	await page.keyboard.press('ArrowRight');
	await expect(page).toHaveURL(/page=1/);
	await aligned(page,0);
	await page.keyboard.press('ArrowLeft');
	await expect(page).toHaveURL(/page=2/);
	await aligned(page,200);
	await page.setViewportSize({width:390,height:760});
	await aligned(page,200);
	expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});


test('Phase 13 vertical paging places next left of previous and refresh last', async ({page})=>{
	await fixture(page,401);
	await orientation(page,'Vertical');
	await page.getByRole('link',{name:'Next',exact:true}).click();
	await expect(page).toHaveURL(/page=2/);
	const next=page.getByRole('link',{name:'Next',exact:true});
	const previous=page.getByRole('link',{name:'Previous',exact:true});
	const refresh=page.getByRole('button',{name:'Refresh page',exact:true});
	await expect(next).toBeVisible();
	await expect(previous).toBeVisible();
	expect((await next.boundingBox())!.x).toBeLessThan((await previous.boundingBox())!.x);
	expect((await previous.boundingBox())!.x).toBeLessThan((await refresh.boundingBox())!.x);
});

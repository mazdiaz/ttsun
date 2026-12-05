import { expect, test } from '@playwright/test';

test('bookmarks persist, jump across batches and modes, and can be removed', async ({page}) => {
	await page.setViewportSize({width:1440,height:900});
	await page.goto('/');
	const picker=page.getByLabel('Jiten CSV file');
	await expect(picker).toBeEnabled();
	await picker.setInputFiles({name:'Bookmark sample.csv',mimeType:'text/csv',buffer:Buffer.from(['Word,ExampleSentence',...Array.from({length:425},(_,i)=>`月${i},月${i}を見た。`)].join('\n'))});
	await page.getByRole('link',{name:'Bookmark sample',exact:true}).click();
	await expect(page.locator('#sentence-0')).toBeVisible();
	const opener=page.getByRole('button',{name:'Bookmarks',exact:true});
	const modal=page.getByRole('dialog',{name:'Bookmarks'});
	await opener.click();
	await expect(modal.getByLabel('Sentence entry number')).toHaveValue('1');
	await modal.getByLabel('Sentence entry number').fill('402');
	await modal.getByRole('button',{name:'Save bookmark',exact:true}).click();
	await expect(modal.getByRole('button',{name:'Open sentence bookmark 402',exact:true})).toBeVisible();
	await expect(modal.getByRole('button',{name:'Already bookmarked',exact:true})).toBeDisabled();
	await modal.getByRole('button',{name:'Open sentence bookmark 402',exact:true}).click();
	await expect(modal).toBeHidden();
	await expect(page).toHaveURL(/page=3/);
	await expect(page.locator('#sentence-401')).toHaveAttribute('data-bookmarked','true');
	await expect.poll(async()=>Math.round((await page.locator('#sentence-401').boundingBox())?.y??-1)).toBe(68);
	await page.reload();
	await expect(page.locator('#sentence-401')).toHaveAttribute('data-bookmarked','true');
	await page.getByRole('link',{name:'Vocabulary',exact:true}).click();
	await expect(page.locator('#vocabulary-0')).toBeVisible();
	await opener.click();
	await modal.getByLabel('Vocabulary entry number').fill('2');
	await modal.getByRole('button',{name:'Save bookmark',exact:true}).click();
	await expect(modal.getByRole('button',{name:'Open vocabulary bookmark 2',exact:true})).toBeVisible();
	await modal.getByRole('button',{name:'Open sentence bookmark 402',exact:true}).click();
	await expect(page).toHaveURL(/mode=sentence/);
	await expect(page.locator('#sentence-401')).toHaveAttribute('data-bookmarked','true');
	await opener.click();
	await modal.getByRole('button',{name:'Remove sentence bookmark 402',exact:true}).click();
	await expect(modal.getByRole('button',{name:'Open sentence bookmark 402',exact:true})).toHaveCount(0);
	await modal.getByRole('button',{name:'Close bookmarks'}).click();
	await expect(page.locator('#sentence-401')).not.toHaveAttribute('data-bookmarked','true');
	await page.setViewportSize({width:320,height:640});
	await expect(opener).toBeInViewport();
	expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});


test('hover reveals a quick bookmark and clicking the number toggles it without replacing Japanese text', async ({page}) => {
	await page.setViewportSize({width:1440,height:900});
	await page.goto('/');
	const picker=page.getByLabel('Jiten CSV file');
	await expect(picker).toBeEnabled();
	await picker.setInputFiles({name:'Quick bookmark.csv',mimeType:'text/csv',buffer:Buffer.from('Word,ExampleSentence\n朝,朝を見た。\n夜,夜を見た。\n')});
	await page.getByRole('link',{name:'Quick bookmark',exact:true}).click();
	const entry=page.locator('#sentence-0');
	await expect(entry).toBeVisible();
	const token=await entry.evaluateHandle(node=>{
		const span=document.createElement('span'); span.className='annotation-test'; span.append(...node.childNodes); node.append(span); return span;
	});
	const hit=await entry.evaluate(node=>{
		const rect=node.getBoundingClientRect(), label=getComputedStyle(node,'::before');
		return {x:rect.left-8-parseFloat(label.width)/2,y:rect.top+parseFloat(label.insetBlockStart)+parseFloat(label.height)/2};
	});
	await page.mouse.move(hit.x,hit.y);
	await expect(entry).toHaveAttribute('data-bookmark-hover','true');
	await expect(entry).not.toHaveAttribute('data-bookmarked','true');
	expect(await entry.evaluate(node=>getComputedStyle(node,'::before').content)).toBe('"◇ 1"');
	await page.mouse.click(hit.x,hit.y);
	await expect(entry).toHaveAttribute('data-bookmarked','true');
	expect(await entry.locator('.annotation-test').evaluate((node,old)=>node===old,token)).toBe(true);
	await page.mouse.move(hit.x+100,hit.y);
	await expect(entry).not.toHaveAttribute('data-bookmark-hover','true');
	await page.getByRole('button',{name:'Bookmarks',exact:true}).click();
	await expect(page.getByRole('button',{name:'Open sentence bookmark 1',exact:true})).toBeVisible();
	await page.getByRole('button',{name:'Close bookmarks',exact:true}).click();
	await page.reload();
	await expect(entry).toHaveAttribute('data-bookmarked','true');
	await page.mouse.click(hit.x,hit.y);
	await expect(entry).not.toHaveAttribute('data-bookmarked','true');
	await page.reload();
	await expect(entry).not.toHaveAttribute('data-bookmarked','true');
	// Clicking the Japanese surface is not a bookmark gesture.
	await entry.click();
	await expect(entry).not.toHaveAttribute('data-bookmarked','true');
});

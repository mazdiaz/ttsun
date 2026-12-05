import { expect, test } from '@playwright/test';

test('collection search finds entries across batches and jumps in place or across modes', async ({ page }) => {
	await page.setViewportSize({width:1440,height:900});
	await page.goto('/');
	const picker = page.getByLabel('Jiten CSV file');
	await expect(picker).toBeEnabled();
	await picker.setInputFiles({ name:'Search sample.csv',mimeType:'text/csv',buffer:Buffer.from(['Word,ExampleSentence',...Array.from({length:425},(_,i)=>`星${i},星${i}を見た。`)].join('\n')) });
	await page.getByRole('link',{name:'Search sample',exact:true}).click();
	await expect(page.locator('#sentence-0')).toBeVisible();
	const original = await page.locator('#sentence-0').elementHandle();
	await page.evaluate(() => document.documentElement.dataset.searchDocument = 'original');
	const opener = page.getByRole('button',{name:'Search collection',exact:true});
	await opener.click();
	const dialog = page.getByRole('dialog',{name:'Search collection'});
	const query = dialog.getByLabel('Find a word or sentence');
	await expect(query).toBeFocused();
	await query.fill('星４０１');
	await query.press('Enter');
	await expect(dialog.getByRole('status')).toHaveText('2 matches');
	const result = dialog.getByRole('button',{name:'Open sentence entry 402: 星401を見た。',exact:true});
	await expect(result.locator('.match')).toHaveAttribute('data-preview','星401');
	await expect(result.locator('.match')).toHaveCSS('text-decoration-line','none');
	expect(await page.locator('#sentence-0').evaluate((node,old)=>node===old,original)).toBe(true);
	await dialog.getByRole('button',{name:'Open sentence entry 402: 星401を見た。',exact:true}).click();
	await expect(dialog).toBeHidden();
	await expect(page).toHaveURL(/page=3/);
	await expect.poll(async()=>Math.round((await page.locator('#sentence-401').boundingBox())?.y??-1)).toBe(68);
	await expect(page.locator('html')).toHaveAttribute('data-search-document','original');
	const target = page.locator('#sentence-401');
	await expect(target).toHaveAttribute('data-entry-number','402');
	await expect(target).toHaveAttribute('data-search-target','true');
	expect(await target.evaluate(node=>getComputedStyle(node,'::before').content)).toBe('"402"');
	await expect.poll(()=>page.evaluate(()=>Array.from(CSS.highlights.get('ttsun-search-match') ?? []).map(range=>range.toString()).join(''))).toBe('星401');
	// Simulate a parser replacing the text with split native ruby/token nodes.
	const token = await target.evaluateHandle(node=>{
		const ruby=document.createElement('ruby'); ruby.append(document.createTextNode('星'));
		const rt=document.createElement('rt'); rt.textContent='ほし'; ruby.append(rt);
		const span=document.createElement('span'); span.textContent='401';
		node.replaceChildren(ruby,span,document.createTextNode('を見た。'));
		return span;
	});
	await expect.poll(()=>page.evaluate(()=>Array.from(CSS.highlights.get('ttsun-search-match') ?? []).map(range=>range.toString()).join(''))).toBe('星401');
	expect(await target.locator('span').evaluate((node,old)=>node===old,token)).toBe(true);
	await opener.click();
	await query.fill('星402');
	await query.press('Enter');
	await dialog.getByRole('button',{name:'Open sentence entry 403: 星402を見た。',exact:true}).click();
	await expect.poll(async()=>Math.round((await page.locator('#sentence-402').boundingBox())?.y??-1)).toBe(68);
	await expect(target).not.toHaveAttribute('data-search-target','true');
	await expect(page.locator('#sentence-402')).toHaveAttribute('data-search-target','true');
	await opener.click();
	await query.fill('星401');
	await dialog.getByLabel('Search in').selectOption('vocabulary');
	await query.press('Enter');
	await dialog.getByRole('button',{name:'Open vocabulary entry 402: 星401',exact:true}).click();
	await expect(page).toHaveURL(/mode=vocabulary/);
	await expect.poll(async()=>Math.round((await page.locator('#vocabulary-401').boundingBox())?.y??-1)).toBe(68);
	await expect(page.locator('html')).not.toHaveAttribute('data-search-document');
	await expect(page.locator('#vocabulary-401')).toHaveAttribute('data-search-target','true');
	await expect.poll(()=>page.evaluate(()=>Array.from(CSS.highlights.get('ttsun-search-match') ?? []).map(range=>range.toString()).join(''))).toBe('星401');
	await page.reload();
	await expect(page.locator('#vocabulary-401')).not.toHaveAttribute('data-search-target','true');
	await expect.poll(async()=>Math.round((await page.locator('#vocabulary-401').boundingBox())?.y??-1)).toBe(68);
});

test('search handles empty results and Escape without changing reading position', async ({page}) => {
	await page.goto('/reader/?mode=sentence&page=1');
	await expect(page.locator('#sentence-0')).toBeVisible();
	const opener = page.getByRole('button',{name:'Search collection',exact:true});
	await opener.click();
	const dialog=page.getByRole('dialog',{name:'Search collection'});
	const query=dialog.getByLabel('Find a word or sentence');
	await query.fill('unmatchable-example-987654');
	await query.press('Enter');
	await expect(dialog.getByRole('status')).toHaveText('No matches found.');
	await query.press('ArrowRight');
	await expect(page).toHaveURL(/page=1/);
	await query.press('Escape');
	await expect(dialog).toBeHidden();
	await expect(opener).toBeFocused();
	await opener.click();
	await expect(query).toHaveValue('unmatchable-example-987654');
	await query.fill('');
	await query.press('Escape');
	await expect(dialog).toBeHidden();
	await expect(opener).toBeFocused();
	await expect(page.locator('#sentence-0')).toBeVisible();
});


test('entry numbers are global, do not enter native text, and hide in focus mode', async ({page}) => {
	await page.setViewportSize({width:320,height:640});
	await page.goto('/reader/?mode=sentence&page=2');
	const entry=page.locator('#sentence-24');
	await expect(entry).toBeVisible();
	await expect(entry).toHaveAttribute('data-entry-number','25');
	const before=await entry.evaluate(node=>({text:node.textContent, width:node.getBoundingClientRect().width, children:node.children.length}));
	expect(before.children).toBe(0);
	expect(await entry.evaluate(node=>getComputedStyle(node,'::before').content)).toBe('"25"');
	await page.getByRole('button',{name:'Enter focus mode'}).click();
	await expect.poll(()=>entry.evaluate(node=>getComputedStyle(node,'::before').visibility)).toBe('hidden');
	expect(await entry.evaluate(node=>({text:node.textContent,width:node.getBoundingClientRect().width,children:node.children.length}))).toEqual(before);
	await page.getByRole('button',{name:'Exit focus mode'}).click();
	await expect.poll(()=>entry.evaluate(node=>getComputedStyle(node,'::before').visibility)).toBe('visible');
	expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});


test('entry labels stay on a single horizontal line with up to five digits', async ({page}) => {
	for (const width of [320, 1440, 1920]) {
		await page.setViewportSize({width,height:760});
		await page.goto('/reader/?mode=sentence&page=2');
		const entry=page.locator('#sentence-24');
		await expect(entry).toBeVisible();
		await page.evaluate(() => {
			document.documentElement.style.setProperty('--reader-font-size','30px');
			document.documentElement.style.setProperty('--reader-font-weight','600');
			document.documentElement.style.setProperty('--reader-width','1600px');
		});
		for (const number of ['401','9999','50000']) {
			const style=await entry.evaluate((node,number)=>{
				// Exercise the largest supported labels without a large CSV fixture.
				(node as HTMLElement).dataset.entryNumber=number;
				const label=getComputedStyle(node,'::before');
				return {content:label.content,width:parseFloat(label.width),height:parseFloat(label.height),
					lineHeight:parseFloat(label.lineHeight),whiteSpace:label.whiteSpace,
					writingMode:label.writingMode,wordBreak:label.wordBreak,overflowWrap:label.overflowWrap,textAlign:label.textAlign};
			},number);
			expect(style.content).toBe(JSON.stringify(number));
			expect(style.width).toBeGreaterThanOrEqual(25);
			expect(style.height).toBeCloseTo(style.lineHeight,0);
			expect(style.whiteSpace).toBe('nowrap');
			expect(style.writingMode).toBe('horizontal-tb');
			expect(style.wordBreak).toBe('normal');
			expect(style.overflowWrap).toBe('normal');
			expect(style.textAlign).toBe('end');
		}
		expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
	}
});

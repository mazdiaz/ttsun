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
	await expect(first.locator('.reading')).toHaveAttribute('data-study-text','かんそく');
	await expect(first.locator('.entry-number')).toHaveText('#1');
	await page.getByRole('button',{name:'Quick settings',exact:true}).click();
	await expect(first.locator('.meaning')).toHaveAttribute('data-study-text','observation');
	await expect(first.locator('.example')).toHaveText('観測を続けた。');
	await expect.poll(()=>first.locator('.example').evaluate(node=>Array.from(CSS.highlights.get('ttsun-study-target') ?? []).filter(range=>node.contains(range.startContainer)).map(range=>range.toString()).join(''))).toBe('観測');
	await expect(second.locator('.meaning')).toHaveAttribute('data-study-text','measurement');
	await expect(second.locator('.reading')).toHaveAttribute('data-study-text','カンソク');
	await expect(page.getByRole('article',{name:'Study entry 3',exact:true}).locator('.example')).toHaveCount(0);
	await page.getByLabel('Meaning',{exact:true}).uncheck();
	await expect(first.locator('.meaning')).toHaveCount(0);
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
	await expect(page.getByRole('article',{name:'Study entry 33',exact:true}).locator('.meaning')).toHaveAttribute('data-study-text','star 29');
	await expect(page.getByRole('complementary',{name:'Search collection',exact:true})).toBeHidden();
	await page.getByRole('button',{name:'Search collection',exact:true}).click();
	await page.getByRole('button',{name:'Clear search',exact:true}).click();
	await expect(page.getByRole('article')).toHaveCount(25);
	await page.getByRole('button',{name:'Next study page',exact:true}).click();
	await expect(page.getByRole('button',{name:'Page 2 of 2',exact:true})).toBeVisible();
	await page.reload();
	await expect(page.getByRole('button',{name:'Page 2 of 2',exact:true})).toBeVisible();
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
	await expect(page.getByRole('article',{name:'Study entry 1',exact:true}).locator('.word')).toHaveAccessibleName('月');
	await page.getByRole('button',{name:'Quick settings',exact:true}).click();
	await expect(page.getByLabel('Meaning',{exact:true})).toBeDisabled();
	await expect(page.getByLabel('Reading fallback',{exact:true})).toBeDisabled();
	await expect(page.getByLabel('Sentence',{exact:true})).toBeDisabled();
	await expect(page.getByLabel('Occurrences',{exact:true})).toBeDisabled();
	await expect(page.getByLabel('Furigana',{exact:true})).toBeDisabled();
	await expect(page.getByRole('checkbox',{name:'Pitch accent',exact:true})).toBeDisabled();
	await expect(page.getByLabel('Frequency rank',{exact:true})).toBeDisabled();
	await expect(page.getByLabel('Minimum occurrences',{exact:true})).toBeDisabled();
	await expect(page.locator('#study-order option[value=most]')).toBeDisabled();
	await expect(page.locator('#study-order option[value=least]')).toBeDisabled();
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
	await expect(first.locator('.meaning')).toHaveAttribute('data-study-text','1. To take, to hold\n2. To receive\n3. To choose…');
	await expect(second.locator('.meaning')).toHaveAttribute('data-study-text','to go; to travel; to proceed…');
	await expect(third.locator('.meaning')).toHaveAttribute('data-study-text','moon, lunar body');
	await expect(third.getByRole('button',{name:'Show all meanings'})).toHaveCount(0);
	await expect(first.locator('.entry-number')).toHaveText('#1');
	await expect(second.locator('.entry-number')).toHaveText('#2');
	await first.getByRole('button',{name:'Show all meanings'}).click();
	await expect(first.locator('.meaning')).toHaveAttribute('data-study-text',long);
	await expect(first.getByRole('button',{name:'Show less'})).toHaveAttribute('aria-expanded','true');
	await expect(second.locator('.meaning')).not.toHaveAttribute('data-study-text',/to leave/);
	await first.getByRole('button',{name:'Show less'}).click();
	await expect(first.locator('.meaning')).not.toHaveAttribute('data-study-text',/To capture/);
	await fourth.getByRole('button',{name:'Show all meanings'}).click();
	await expect(fourth.locator('.meaning')).toHaveAttribute('data-study-text',plain);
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
	await expect(first.locator('.meaning')).toHaveAttribute('data-study-text','body, torso, trunk…');
	await expect(second.locator('.meaning')).toHaveAttribute('data-study-text','appearance (shape, form), figure, posture…');
	await expect(third.locator('.meaning')).toHaveAttribute('data-study-text','moon, lunar body');
	await expect(third.getByRole('button',{name:'Show all meanings'})).toHaveCount(0);
	await expect(fourth.locator('.meaning')).toHaveAttribute('data-study-text','1. take, hold\n2. receive, accept\n3. choose…');
	await first.getByRole('button',{name:'Show all meanings'}).click();
	await expect(first.locator('.meaning')).toHaveAttribute('data-study-text','body, torso, trunk, build, physique, frame, figure, health, constitution');
	await first.getByRole('button',{name:'Show less'}).click();
	await expect(first.locator('.meaning')).toHaveAttribute('data-study-text','body, torso, trunk…');
	await page.getByRole('button',{name:'Search collection',exact:true}).click();
	await page.getByLabel('Search study vocabulary').fill('constitution');
	await page.getByRole('button',{name:'Search',exact:true}).click();
	await expect(page.getByRole('article')).toHaveCount(1);
	await expect(first).toBeVisible();
});


test('study occurrence counts sort and filter without losing original positions or bookmarks', async ({page})=>{
	await page.setViewportSize({width:390,height:844});
	await page.goto('/');
	const input=page.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	const csv=['Word,ReadingKana,Occurences,Definitions',
		'朝,あさ,001,morning','夜,よる,38,night','星,ほし,5,star','月,つき,38,moon',
		'空,そら,,sky','風,かぜ,invalid,wind','海,うみ,0,sea'].join('\n');
	await input.setInputFiles({name:'Occurrence sample.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
	await page.getByRole('link',{name:'Occurrence sample',exact:true}).click();
	await page.getByRole('link',{name:'Study',exact:true}).click();
	const articles=page.getByRole('article');
	const numbers=()=>articles.locator('.entry-number');
	await expect(numbers()).toHaveText(['#1','#2','#3','#4','#5','#6','#7']);
	await expect(articles.nth(0).locator('.occurrences')).toHaveText('1 occurrence');
	await expect(articles.nth(1).locator('.occurrences')).toHaveText('38 occurrences');
	await expect(articles.nth(1).locator('.occurrences strong')).toHaveText('38');
	await expect(articles.nth(4).locator('.occurrences')).toHaveCount(0);
	await expect(articles.nth(5).locator('.occurrences')).toHaveCount(0);
	await expect(articles.nth(6).locator('.occurrences')).toHaveText('0 occurrences');
	await page.getByRole('button',{name:'Bookmark entry 2',exact:true}).click();
	await expect(page.getByRole('button',{name:'Remove bookmark for entry 2',exact:true})).toBeEnabled();
	const settings=page.getByRole('button',{name:'Quick settings',exact:true});
	const close=page.getByRole('button',{name:'Close quick settings',exact:true});
	const order=page.getByLabel('Study order',{exact:true});
	const minimum=page.getByLabel('Minimum occurrences',{exact:true});
	const apply=page.getByRole('button',{name:'Apply study order',exact:true});
	await settings.click();
	await order.selectOption('most');
	await apply.click();
	await expect(numbers()).toHaveText(['#2','#4','#3','#1','#7','#5','#6']);
	await expect(settings).toHaveAttribute('aria-expanded','false');
	await settings.click();
	await minimum.selectOption('5');
	await apply.click();
	await expect(numbers()).toHaveText(['#2','#4','#3']);
	await expect(settings).toHaveAttribute('aria-expanded','false');
	await page.getByRole('button',{name:'Bookmarked only',exact:true}).click();
	await expect(numbers()).toHaveText(['#2']);
	await page.getByRole('button',{name:'Bookmarked only',exact:true}).click();
	await expect(numbers()).toHaveText(['#2','#4','#3']);
	await page.getByRole('button',{name:'Search collection',exact:true}).click();
	await page.getByLabel('Search study vocabulary').fill('moon');
	await page.getByRole('button',{name:'Search',exact:true}).click();
	await expect(numbers()).toHaveText(['#4']);
	await expect(settings).toHaveAttribute('aria-expanded','false');
	await page.getByRole('button',{name:'Search collection',exact:true}).click();
	await page.getByRole('button',{name:'Clear search',exact:true}).click();
	await expect(numbers()).toHaveText(['#2','#4','#3']);
	await settings.click();
	await order.selectOption('least');
	await minimum.selectOption('0');
	await apply.click();
	await expect(numbers()).toHaveText(['#7','#1','#3','#2','#4','#5','#6']);
	await expect(settings).toHaveAttribute('aria-expanded','false');
	await settings.click();
	await order.selectOption('shuffle');
	await apply.click();
	await expect(settings).toHaveAttribute('aria-expanded','false');
	const shuffled=await numbers().allTextContents();
	expect([...shuffled].sort()).toEqual(['#1','#2','#3','#4','#5','#6','#7']);
	await page.getByRole('button',{name:'Bookmarked only',exact:true}).click();
	await expect(numbers()).toHaveText(['#2']);
	await page.getByRole('button',{name:'Bookmarked only',exact:true}).click();
	await expect(numbers()).toHaveText(shuffled);
	await settings.click();
	await page.getByLabel('Occurrences',{exact:true}).uncheck();
	await expect(page.locator('.occurrences')).toHaveCount(0);
	await order.selectOption('original');
	await apply.click();
	await expect(numbers()).toHaveText(['#1','#2','#3','#4','#5','#6','#7']);
	await expect(settings).toHaveAttribute('aria-expanded','false');
	await page.reload();
	await expect(numbers()).toHaveText(['#1','#2','#3','#4','#5','#6','#7']);
	await expect(page.locator('.occurrences')).toHaveCount(0);
	await expect(page.getByRole('button',{name:'Remove bookmark for entry 2',exact:true})).toBeVisible();
	await settings.click();
	await page.getByLabel('Occurrences',{exact:true}).check();
	await close.click();
	await expect(articles.nth(1).locator('.occurrences')).toHaveText('38 occurrences');
});


test('study reads Jiten furigana, pitch positions and general frequency without guessing missing values', async ({page})=>{
	await page.setViewportSize({width:390,height:844});
	await page.goto('/');
	const input=page.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	const csv=['Word,ReadingFurigana,ReadingKana,Occurences,ReadingFrequency,PitchPositions,Definitions',
		'食べる,食[た]べる,たべる,38,150,2,eat',
		'お金,お金[かね],おかね,7,273,"0,3",money',
		'切符,切[きっ]符[ぷ],きっぷ,2,300,0,ticket',
		'旅行,旅[りょ]行[こう],りょこう,5,200,1,travel',
		'部屋,部屋[へや],へや,8,273,2,room',
		'空,空[そら],そら,1,,,sky',
		'月,偽[つき],つき,1,invalid,"99,-1,x",moon',
		'例,例[れい],れい,1,0,"0,0,2,9",example'].join('\n');
	await input.setInputFiles({name:'Pronunciation sample.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
	await page.getByRole('link',{name:'Pronunciation sample',exact:true}).click();
	await page.getByRole('link',{name:'Study',exact:true}).click();
	const entry=(i:number)=>page.getByRole('article',{name:'Study entry '+i,exact:true});
	await expect(entry(1).locator('.word .study-furigana')).toHaveAttribute('data-study-text','た');
	await expect(entry(1).locator('.reading')).toHaveCount(0);
	await expect(entry(2).locator('.reading')).toHaveCount(0);
	await expect(entry(1).locator('.frequency')).toHaveText('150 frequency rank');
	await expect(entry(1).locator('.occurrences')).toHaveText('38 occurrences');
	await expect(entry(1).locator('.pitch-graph')).toHaveAttribute('data-position','2');
	await expect(entry(1).locator('polyline')).toHaveAttribute('points','18,29 46,10 74,29 102,29');
	await expect(entry(2).locator('.word .study-furigana')).toHaveAttribute('data-study-text','かね');
	await expect(entry(2).locator('.word .study-ruby-base')).toHaveAttribute('data-study-text','金');
	await expect(entry(2).locator('.word .study-furigana')).toHaveAttribute('data-study-text','かね');
	await expect(entry(2).locator('.pitch-graph')).toHaveCount(2);
	await expect(entry(2).locator('.pitch-graph[data-position="0"] polyline')).toHaveAttribute('points','18,29 46,10 74,10 102,10');
	await expect(entry(2).locator('.pitch-graph[data-position="3"] polyline')).toHaveAttribute('points','18,29 46,10 74,10 102,29');
	await expect(entry(3).locator('.pitch-kana')).toHaveCount(3);
	await expect.poll(()=>entry(3).locator('.pitch-kana').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node,'::before').content))).toEqual(['"き"','"っ"','"ぷ"']);
	await expect.poll(()=>entry(4).locator('.pitch-kana').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node,'::before').content))).toEqual(['"りょ"','"こ"','"う"']);
	// Simulate a parser wrapping Japanese text nodes in HTML. The graph must
	// not contain any parseable kana text nodes, while the vocabulary stays native.
	const graph=entry(4).locator('.pitch-diagram');
	await graph.evaluate(node=>{
		const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
		const targets:Text[]=[];while(walker.nextNode()){const text=walker.currentNode as Text;if(/[ぁ-ゖァ-ヺ]/u.test(text.data))targets.push(text);}
		for(const text of targets){const span=document.createElement('span');span.className='migaku-token';span.textContent=text.data;text.replaceWith(span);}
	});
	await expect(graph.locator('.migaku-token')).toHaveCount(0);
	await expect(graph.locator('.pitch-kana').first()).toBeVisible();
	await expect.poll(()=>graph.locator('.pitch-kana').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node,'::before').content))).toEqual(['"りょ"','"こ"','"う"']);
	await expect(entry(4).locator('.word')).toHaveAccessibleName('旅行');
	await expect(entry(4).locator('.pitch-graph')).toHaveAccessibleName('りょこう, pitch accent 1, downstep after mora 1');
	const alignment=await graph.evaluate(node=>Array.from(node.querySelectorAll('.pitch-kana')).map((label,i)=>{const circle=node.querySelectorAll('svg circle')[i].getBoundingClientRect(),box=label.getBoundingClientRect();return Math.abs(circle.x+circle.width/2-box.x-box.width/2);}));
	expect(alignment.every(delta=>delta<1)).toBe(true);
	await expect(entry(4).locator('polyline')).toHaveAttribute('points','18,10 46,29 74,29 102,29');
	await expect(entry(5).locator('.pitch-graph[data-position="2"] polyline')).toHaveAttribute('points','18,29 46,10 74,29');
	await expect(entry(6).locator('.pitch-graph')).toHaveCount(0);
	await expect(entry(6).locator('.frequency')).toHaveCount(0);
	await expect(entry(7).locator('.word .study-ruby')).toHaveCount(0);
	await expect(entry(7).locator('.word')).toHaveAccessibleName('月');
	await expect(entry(7).locator('.reading')).toHaveAttribute('data-study-text','つき');
	await expect(entry(7).locator('.pitch-graph')).toHaveCount(0);
	await expect(entry(7).locator('.frequency')).toHaveCount(0);
	await expect(entry(8).locator('.pitch-graph')).toHaveCount(2);
	await expect(entry(8).locator('.frequency')).toHaveCount(0);
	const settings=page.getByRole('button',{name:'Quick settings',exact:true});
	await settings.click();
	await page.getByLabel('Reading fallback',{exact:true}).uncheck();
	await expect(entry(7).locator('.reading')).toHaveCount(0);
	await page.getByLabel('Reading fallback',{exact:true}).check();
	await expect(entry(7).locator('.reading')).toHaveAttribute('data-study-text','つき');
	await page.getByLabel('Furigana',{exact:true}).uncheck();
	await expect(entry(1).locator('.reading')).toHaveCount(0);
	await page.getByRole('checkbox',{name:'Pitch accent',exact:true}).uncheck();
	await page.getByLabel('Frequency rank',{exact:true}).uncheck();
	await expect(entry(1).locator('.word')).toHaveAccessibleName('食べる');
	await expect(page.locator('.pitch-graph')).toHaveCount(0);
	await expect(page.locator('.frequency')).toHaveCount(0);
	await page.getByRole('button',{name:'Close quick settings',exact:true}).click();
	await page.reload();
	await expect(entry(1).locator('.word')).toHaveAccessibleName('食べる');
	await expect(page.locator('.pitch-graph')).toHaveCount(0);
	await settings.click();
	await page.getByLabel('Furigana',{exact:true}).check();
	await page.getByRole('checkbox',{name:'Pitch accent',exact:true}).check();
	await page.getByLabel('Frequency rank',{exact:true}).check();
	await page.getByRole('button',{name:'Close quick settings',exact:true}).click();
	await expect(entry(1).locator('.pitch-graph')).toBeVisible();
	// Check actual boxes, not just CSS: the graph is beside the word when
	// there is room and below it when the card is narrow.
	for (const width of [1440,390,320]) {
		await page.setViewportSize({width,height:844});
		const layout=await entry(1).evaluate(node=>{
			const word=node.querySelector('.word-block')!.getBoundingClientRect();
			const pitch=node.querySelector('.pitch-block')!.getBoundingClientRect();
			return {wordRight:word.right,wordBottom:word.bottom,pitchLeft:pitch.left,pitchTop:pitch.top};
		});
		if (width===1440 || width===390) {
			expect(layout.pitchLeft-layout.wordRight).toBeGreaterThanOrEqual(19);
			expect(layout.pitchLeft-layout.wordRight).toBeLessThanOrEqual(21);
			expect(layout.pitchTop).toBeLessThan(layout.wordBottom);
		}
		else if (width===320) expect(layout.pitchTop).toBeGreaterThanOrEqual(layout.wordBottom);
		expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
	}
	await expect(entry(6).locator('.pitch-block')).toHaveCount(0);
	await expect(entry(7).locator('.pitch-block')).toHaveCount(0);
});


test('study target highlights track parser-mutated surface text without wrapping or remounting', async ({page})=>{
	await page.setViewportSize({width:390,height:844});
	await page.goto('/');
	const input=page.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	const csv=['Word,ReadingKana,Definitions,ExampleSentence',
		'食べる,たべる,eat,食べる前に**食べた**。',
		'星,ほし,star,**星**と**星**を見た。',
		'月,つき,moon,月を見た。'].join('\n');
	await input.setInputFiles({name:'Highlight sample.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
	await page.getByRole('link',{name:'Highlight sample',exact:true}).click();
	await page.getByRole('link',{name:'Study',exact:true}).click();
	const first=page.getByRole('article',{name:'Study entry 1',exact:true}).locator('.example');
	const second=page.getByRole('article',{name:'Study entry 2',exact:true}).locator('.example');
	const targetText=()=>first.evaluate(node=>Array.from(CSS.highlights.get('ttsun-study-target') ?? []).filter(range=>node.contains(range.startContainer)).map(range=>range.toString()).join(''));
	await expect(first).toHaveText('食べる前に食べた。');
	await expect(first.locator('mark')).toHaveCount(0);
	await expect.poll(targetText).toBe('食べた');
	await expect.poll(()=>second.evaluate(node=>Array.from(CSS.highlights.get('ttsun-study-target') ?? []).filter(range=>node.contains(range.startContainer)).map(range=>range.toString()).join('|'))).toBe('星|星');
	// The parser may reparent, split and annotate the original text.
	await first.evaluate(node=>{
		const ruby=document.createElement('ruby');
		ruby.append(document.createTextNode('食'));
		const rt=document.createElement('rt'); rt.textContent='た'; ruby.append(rt);
		const token=document.createElement('span'); token.dataset.testToken='true'; token.textContent='べた';
		const gloss=document.createElement('span'); gloss.setAttribute('aria-hidden','true'); gloss.textContent='ate';
		node.replaceChildren(document.createTextNode('食べる前に'),ruby,token,gloss,document.createTextNode('。'));
	});
	await expect.poll(targetText).toBe('食べた');
	const token=first.locator('[data-test-token]');
	const original=await token.elementHandle();
	await page.getByRole('button',{name:'Quick settings',exact:true}).click();
	await page.getByLabel('Target word highlight',{exact:true}).selectOption('underline');
	await expect(page.locator('.study-shell')).toHaveAttribute('data-study-highlight','underline');
	await expect.poll(targetText).toBe('食べた');
	expect(await token.evaluate((node,previous)=>node===previous,original)).toBe(true);
	await expect.poll(()=>first.evaluate(node=>getComputedStyle(node,'::highlight(ttsun-study-target)').textDecorationLine)).toBe('underline');
	await page.getByRole('button',{name:'Close quick settings',exact:true}).click();
	// Unknown text should not move a highlight onto unrelated Japanese.
	await token.evaluate(node=>{node.textContent='違う';});
	await expect.poll(targetText).toBe('');
	await expect.poll(()=>second.evaluate(node=>Array.from(CSS.highlights.get('ttsun-study-target') ?? []).filter(range=>node.contains(range.startContainer)).map(range=>range.toString()).join('|'))).toBe('星|星');
	await token.evaluate(node=>{node.textContent='べた';});
	await expect.poll(targetText).toBe('食べた');
	await page.reload();
	await expect(page.locator('.study-shell')).toHaveAttribute('data-study-highlight','underline');
	await expect.poll(targetText).toBe('食べた');
	await page.getByRole('button',{name:'Quick settings',exact:true}).click();
	await page.getByLabel('Sentence',{exact:true}).uncheck();
	await expect(page.locator('.example')).toHaveCount(0);
	await expect.poll(()=>page.evaluate(()=>CSS.highlights.has('ttsun-study-target'))).toBe(false);
	await page.getByLabel('Sentence',{exact:true}).check();
	await expect.poll(targetText).toBe('食べた');
	await page.getByLabel('Target word highlight',{exact:true}).selectOption('background');
	await expect.poll(()=>first.evaluate(node=>getComputedStyle(node,'::highlight(ttsun-study-target)').textDecorationLine)).toBe('none');
});


test('study kana-only filter is persistent, uses written words and preserves source indices', async ({page})=>{
	await page.setViewportSize({width:390,height:844});
	await page.goto('/');
	const input=page.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	const csv=['Word,ReadingKana,Occurences,Definitions',
		'は,は,50,particle','を,を,40,particle','スーパー,スーパー,12,supermarket',
		'ﾃｽﾄ,テスト,2,test','食べる,たべる,8,eat','お金,おかね,15,money',
		'ＡＢＣ,えーびーしー,1,letters','々,くりかえし,1,mark','ー,ー,1,long mark',
		...Array.from({length:26},(_,i)=>`星${i},ほし,5,star ${i}`)].join('\n');
	await input.setInputFiles({name:'Kana filter.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
	await page.getByRole('link',{name:'Kana filter',exact:true}).click();
	await page.getByRole('link',{name:'Study',exact:true}).click();
	const numbers=page.locator('.entry-number');
	await expect(numbers).toHaveCount(25);
	await page.getByRole('button',{name:'Bookmark entry 1',exact:true}).click();
	await expect(page.getByRole('button',{name:'Remove bookmark for entry 1',exact:true})).toBeEnabled();
	const settings=page.getByRole('button',{name:'Quick settings',exact:true});
	const close=page.getByRole('button',{name:'Close quick settings',exact:true});
	const toggle=page.getByRole('checkbox',{name:'Show kana-only words',exact:true});
	await settings.click();
	await expect(toggle).toBeChecked();
	await toggle.uncheck();
	await expect(numbers.first()).toHaveText('#5');
	await expect(numbers).toHaveCount(25);
	await expect(numbers.nth(1)).toHaveText('#6');
	await expect(numbers.nth(2)).toHaveText('#7');
	await expect(numbers.nth(4)).toHaveText('#9');
	await close.click();
	await expect(page.getByText('Original CSV order · Kana-only words hidden')).toBeVisible();
	await page.getByRole('button',{name:'Next study page',exact:true}).click();
	await expect(numbers).toHaveCount(6);
	await expect(numbers.last()).toHaveText('#35');
	await page.reload();
	await expect(numbers.first()).toHaveText('#5');
	await settings.click();
	await expect(toggle).not.toBeChecked();
	await page.getByLabel('Minimum occurrences',{exact:true}).selectOption('10');
	await page.getByRole('button',{name:'Apply study order',exact:true}).click();
	await expect(numbers).toHaveText(['#6']);
	await expect(settings).toHaveAttribute('aria-expanded','false');
	await page.getByRole('button',{name:'Search collection',exact:true}).click();
	await page.getByLabel('Search study vocabulary').fill('particle');
	await page.getByRole('button',{name:'Search',exact:true}).click();
	await expect(page.getByRole('article')).toHaveCount(0);
	await expect(page.getByText('No matching entries.',{exact:true})).toBeVisible();
	await settings.click();
	await toggle.check();
	await expect(numbers).toHaveText(['#1','#2']);
	await close.click();
	await page.getByRole('button',{name:'Bookmarked only',exact:true}).click();
	await expect(numbers).toHaveText(['#1']);
	await expect(page.getByRole('button',{name:'Remove bookmark for entry 1',exact:true})).toBeVisible();
});


test('Phase 13 compact Study exposes active filters, resets to the original position and fits narrow screens', async ({page})=>{
	await page.setViewportSize({width:320,height:844});
	await page.goto('/');
	const input=page.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	const csv=['Word,ReadingKana,Occurences,ReadingFrequency,Definitions,ExampleSentence',
		...Array.from({length:30},(_,i)=>`星${i},ほし,${i+1},${i+100},star ${i},星${i}を見た。`)].join('\n');
	await input.setInputFiles({name:'Compact Study.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
	await page.getByRole('link',{name:'Compact Study',exact:true}).click();
	await page.getByRole('link',{name:'Study',exact:true}).click();
	await expect(page.getByRole('article')).toHaveCount(25);
	await page.getByRole('button',{name:'Next study page',exact:true}).click();
	await expect(page.locator('.entry-number').first()).toHaveText('#26');
	await page.getByRole('button',{name:'Search collection',exact:true}).click();
	await page.getByLabel('Search study vocabulary').fill('star 29');
	await page.getByRole('button',{name:'Search',exact:true}).click();
	const filters=page.getByRole('region',{name:'Active study filters'});
	await expect(filters).toContainText('1 matching entry');
	await expect(page.locator('.page-readout progress')).toHaveCount(0);
	await filters.getByRole('button',{name:'Clear search filter'}).click();
	await expect(filters).toHaveCount(0);
	await expect(page.locator('.entry-number').first()).toHaveText('#26');
	await page.getByRole('button',{name:'Quick settings',exact:true}).click();
	await page.getByLabel('Minimum occurrences',{exact:true}).selectOption('10');
	await page.getByRole('button',{name:'Apply study order',exact:true}).click();
	await expect(filters).toContainText('10 or more occurrences');
	await filters.getByRole('button',{name:'Clear filters',exact:true}).click();
	await expect(filters).toHaveCount(0);
	await expect(page.locator('.entry-number').first()).toHaveText('#26');
	for (const width of [320,390,768,1440]) {
		await page.setViewportSize({width,height:844});
		expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
	}
	await page.reload();
	await expect(page.locator('.entry-number').first()).toHaveText('#26');
});


test('Study page and position counters are parser-independent across page changes', async ({page}) => {
	await page.goto('/');
	const input=page.getByLabel('Jiten CSV file');
	await expect(input).toBeEnabled();
	await input.setInputFiles({name:'Counter sample.csv',mimeType:'text/csv',buffer:Buffer.from(['Word',...Array.from({length:30},(_,i)=>'星'+i)].join('\n'))});
	await page.getByRole('link',{name:'Counter sample',exact:true}).click();
	await page.getByRole('link',{name:'Study',exact:true}).click();
	const jump=page.locator('button[aria-controls="study-jump"]');
	const position=page.locator('.page-readout .reader-counter');
	await expect(jump).toHaveAttribute('data-counter','Page 1 of 2');
	await expect(position).toHaveAttribute('data-counter','1 of 30');
	await expect(jump).toHaveText('');
	await expect(position).toHaveText('');
	await page.getByRole('button',{name:'Next study page',exact:true}).click();
	await expect(jump).toHaveAttribute('data-counter','Page 2 of 2');
	await expect(position).toHaveAttribute('data-counter','26 of 30');
	await expect(page.locator('.entry-number').first()).toHaveText('#26');
	expect(await jump.evaluate(node=>getComputedStyle(node,'::before').content)).toBe('"Page 2 of 2"');
});


test('study protects native word and furigana presentation while leaving example sentences parseable', async ({page})=>{
	await page.goto('/');
	await page.getByLabel('Jiten CSV file').setInputFiles({name:'読み方.csv',mimeType:'text/csv',buffer:Buffer.from('Word,ReadingFurigana,ReadingKana,PitchPositions,Definitions,ExampleSentence\n食べる,食[た]べる,たべる,2,食事をする,**食べる**のが好き。\n月,,つき,1,moon,月を見た。')});
	await page.getByRole('link',{name:'読み方',exact:true}).click();
	await page.getByRole('link',{name:'Study',exact:true}).click();
	const first=page.getByRole('article',{name:'Study entry 1',exact:true});
	const second=page.getByRole('article',{name:'Study entry 2',exact:true});
	const reading=first.locator('.word .study-furigana');
	await expect(reading).toBeVisible();
	// Emulate a global extension setting that hides native furigana.
	await page.addStyleTag({content:'ruby rt, rt, rp { display: none !important; visibility: hidden !important; }'});
	await expect(first.locator('.word ruby, .word rt')).toHaveCount(0);
	await expect(reading).toBeVisible();
	await expect.poll(()=>reading.evaluate(node=>getComputedStyle(node,'::before').content)).toBe('"た"');
	const boxes=await first.locator('.study-ruby').evaluate(node=>{
		const a=node.querySelector('.study-furigana')!.getBoundingClientRect();
		const b=node.querySelector('.study-ruby-base')!.getBoundingClientRect();
		return {height:a.height,above:a.bottom<=b.top+1,centered:Math.abs(a.x+a.width/2-b.x-b.width/2)<1};
	});
	expect(boxes.height).toBeGreaterThan(0);
	expect(boxes.above).toBe(true);
	expect(boxes.centered).toBe(true);
	await expect.poll(()=>first.locator('.word .study-ruby-base').evaluate(node=>getComputedStyle(node,'::before').content)).toBe('"食"');
	await expect.poll(()=>second.locator('.reading').evaluate(node=>getComputedStyle(node,'::before').content)).toBe('"つき"');
	await expect.poll(()=>first.locator('.meaning').evaluate(node=>getComputedStyle(node,'::before').content)).toBe('"食事をする"');
	await expect(first.locator('.example')).toHaveText('食べるのが好き。');
	// A whole-page scanner can wrap actual Japanese text nodes, but none
	// outside example paragraphs should exist in the Study shell.
	const scanned=await page.locator('.study-shell').evaluate(node=>{
		const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
		const targets:Text[]=[];
		while(walker.nextNode()){
			const text=walker.currentNode as Text;
			if(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text.data))targets.push(text);
		}
		const outside=targets.filter(text=>!text.parentElement?.closest('.example')).length;
		for(const text of targets){
			const token=document.createElement('span');token.className='migaku-token';token.textContent=text.data;text.replaceWith(token);
		}
		return {outside,count:targets.length};
	});
	expect(scanned.outside).toBe(0);
	expect(scanned.count).toBe(2);
	await expect(first.locator('.example .migaku-token')).toHaveText('食べるのが好き。');
	await expect(first.locator('.word .migaku-token')).toHaveCount(0);
	await expect.poll(()=>reading.evaluate(node=>getComputedStyle(node,'::before').content)).toBe('"た"');
	await expect.poll(()=>first.locator('.example').evaluate(node=>Array.from(CSS.highlights.get('ttsun-study-target')??[]).filter(range=>node.contains(range.startContainer)).map(range=>range.toString()).join(''))).toBe('食べる');
	await page.getByRole('button',{name:'Quick settings',exact:true}).click();
	await page.getByLabel('Furigana',{exact:true}).uncheck();
	await expect(reading).toHaveCount(0);
	await expect(first.locator('.word span')).toHaveAttribute('data-study-text','食べる');
	await page.getByLabel('Furigana',{exact:true}).check();
	await expect.poll(()=>reading.evaluate(node=>getComputedStyle(node,'::before').content)).toBe('"た"');
});

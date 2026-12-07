import { createHash } from 'node:crypto';
import { test, expect } from '@playwright/test';

test('Sync settings are visible but unsupported origins cannot connect or upload',async({page})=>{
	await page.goto('/');
	await page.getByLabel('Jiten CSV file').setInputFiles({name:'Local sample.csv',mimeType:'text/csv',buffer:Buffer.from('Word,ExampleSentence\n朝,朝を見た。')});
	await expect(page.getByRole('link',{name:'Local sample',exact:true})).toBeVisible();
	await page.goto('/settings/');
	await page.getByRole('button',{name:'Sync',exact:true}).click();
	await expect(page.getByRole('heading',{name:'Synchronization',exact:true})).toBeVisible();
	await expect(page.getByRole('button',{name:'Connect device'})).toBeDisabled();
	await expect(page.getByRole('button',{name:'Upload',exact:true})).toBeDisabled();
	await expect(page.getByRole('region',{name:'Local collections'})).toContainText('Local sample');
	await page.setViewportSize({width:390,height:844});
	await page.getByLabel('Settings category').selectOption('Sync');
	await expect(page.getByRole('heading',{name:'Synchronization',exact:true})).toBeVisible();
	expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});


// These two browser origins are intercepted in isolated test contexts.
// No requests to the real protected website, no authentication bypass in app code.
test('approved localhost bridge transfers only a selected collection; second device verifies and imports', async ({browser,baseURL})=>{
	const host='https://phase8-acceptance-ttsun.mazdiaz.workers.dev';
	const local='http://localhost:5173';
	type Manifest={version:1;id:string;bytes:number;hashes:string[]};
	type Stored={manifest:Manifest;chunks:Map<number,Buffer>;committed:boolean};
	const stored=new Map<string,Stored>();
	let uploads=0, corrupt=false, failChunk=false;
	const source=await browser.newContext(), receiver=await browser.newContext({viewport:{width:390,height:844}});
	try{
		for(const context of [source,receiver]){
			await context.route(url=>url.origin===host||url.origin===local,async route=>{
				const request=route.request(), url=new URL(request.url());
				if(url.origin===host&&url.pathname.startsWith('/api/sync/v1/')){
					const reply=(json:unknown,status=200)=>route.fulfill({status,json});
					expect(request.headers()['x-ttsun-sync']).toBe('collection-v1');
					const parts=url.pathname.slice('/api/sync/v1/'.length).split('/');
					if(parts[0]==='collections'){
						const collections=[...stored.values()].filter(x=>x.committed).map(x=>({id:x.manifest.id,bytes:x.manifest.bytes}));
						const live=collections.reduce((n,c)=>n+c.bytes,0);
						return reply({collections,usage:{live,total:live,count:collections.length,staged:0}});
					}
					if(parts[0]==='begin'){
						uploads++;
						const manifest=request.postDataJSON() as Manifest;
						const prior=stored.get(manifest.id);
						if(prior&&JSON.stringify(prior.manifest)!==JSON.stringify(manifest))return reply({code:'collection-conflict'},409);
						const entry=prior??{manifest,chunks:new Map<number,Buffer>(),committed:false};
						stored.set(manifest.id,entry);
						return reply({committed:entry.committed,received:[...entry.chunks.keys()]});
					}
					const item=stored.get(parts[0]);
					if(!item)return reply({code:'not-found'},404);
					if(parts[1]==='manifest'&&item.committed)return reply({manifest:item.manifest});
					if(parts[1]==='commit'){
						if(item.chunks.size!==item.manifest.hashes.length)return reply({code:'incomplete-upload'},409);
						item.committed=true;return reply({committed:true});
					}
					if(parts[1]==='chunks'){
						const index=Number(parts[2]);
						if(request.method()==='PUT'){
							if(failChunk&&index===1){failChunk=false;return reply({code:'sync-unavailable'},503);}
							const bytes=request.postDataBuffer()!;
							expect(createHash('sha256').update(bytes).digest('hex')).toBe(item.manifest.hashes[index]);
							item.chunks.set(index,bytes);return reply({replay:false});
						}
						const bytes=item.chunks.get(index)!;
						if(!item.committed||!bytes)return reply({code:'not-found'},404);
						const body=Buffer.from(bytes);
						if(corrupt)body[0]^=1;
						return route.fulfill({status:200,contentType:'application/octet-stream',body});
					}
					return reply({code:'not-found'},404);
				}
				// Fetch only the local test build, including the protected popup's static assets.
				const response=await route.fetch({url:new URL(url.pathname+url.search,baseURL!).href});
				return route.fulfill({response});
			});
		}
		const pc=await source.newPage();
		await pc.goto(local+'/');
		const csv='Word,ReadingKana,Definitions,ExampleSentence\n朝,あさ,morning,朝を見た。\n夜,よる,night,夜を見た。\n'+Array.from({length:1600},(_,i)=>'星'+i+',ほし,star,星'+i+'を見た。'+'空'.repeat(40)).join('\n');
		await pc.getByLabel('Jiten CSV file').setInputFiles({name:'Sync fixture.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
		await expect(pc.getByRole('link',{name:'Sync fixture',exact:true})).toBeVisible();
		await pc.getByLabel('Jiten CSV file').setInputFiles({name:'Never upload.csv',mimeType:'text/csv',buffer:Buffer.from('Word\n海\n')});
		await expect(pc.getByRole('link',{name:'Never upload',exact:true})).toBeVisible();
		await pc.goto(local+'/settings/');
		await pc.getByRole('button',{name:'Sync',exact:true}).click();
		const popupPromise=pc.waitForEvent('popup');
		await pc.getByRole('button',{name:'Connect device'}).click();
		const popup=await popupPromise;
		await expect(popup.getByRole('button',{name:'Approve connection'})).toBeVisible();
		expect(uploads).toBe(0);
		await popup.getByRole('button',{name:'Approve connection'}).click();
		await expect(pc.getByText('Connected. Choose a collection to transfer.')).toBeVisible();
		const selected=pc.getByRole('region',{name:'Local collections'}).locator('.item').filter({hasText:'Sync fixture'});
		await selected.getByRole('button',{name:'Upload'}).click();
		await expect(pc.getByRole('heading',{name:'Upload this collection?'})).toBeVisible();
		expect(uploads).toBe(0);
		await pc.getByRole('button',{name:'Cancel',exact:true}).click();
		expect(uploads).toBe(0);
		await selected.getByRole('button',{name:'Upload'}).click();
		failChunk=true;
		await pc.getByRole('button',{name:'Confirm upload'}).click();
		await expect(pc.getByRole('alert')).toContainText('temporarily unavailable');
		expect(stored.size).toBe(1);
		const item=[...stored.values()][0];
		expect(item.chunks.size).toBe(1);expect(item.committed).toBe(false);
		await pc.getByRole('button',{name:'Confirm upload'}).click();
		await expect(pc.getByText('Collection uploaded. Available on your connected devices.')).toBeVisible();
		expect(item.committed).toBe(true);
		const data=JSON.parse(Buffer.concat([...item.chunks.entries()].sort((a,b)=>a[0]-b[0]).map(x=>x[1])).toString());
		expect(data.collections.map((c:{title:string})=>c.title)).toEqual(['Sync fixture']);
		expect(data.positions).toEqual([]);
		expect(data.sourceRows).toHaveLength(1602);
		expect(data.collections[0].bookmarks).toBeUndefined();
		expect(data.collections[0].studyPosition).toBeUndefined();
		await pc.getByRole('button',{name:'Disconnect',exact:true}).click();

		const phone=await receiver.newPage();
		await phone.goto(host+'/');
		await phone.getByLabel('Jiten CSV file').setInputFiles({name:'Independent copy.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
		await expect(phone.getByRole('link',{name:'Independent copy',exact:true})).toBeVisible();
		await phone.goto(host+'/settings/');
		await phone.getByLabel('Settings category').selectOption('Sync');
		await phone.getByRole('button',{name:'Connect device'}).click();
		await expect(phone.getByText('Connected. Choose a collection to transfer.')).toBeVisible();
		corrupt=true;
		await phone.getByRole('button',{name:'Review',exact:true}).click();
		await expect(phone.getByRole('alert')).toContainText('incomplete or corrupted');
		await expect(phone.getByRole('button',{name:'Add collection'})).toHaveCount(0);
		corrupt=false;
		await phone.getByRole('button',{name:'Review',exact:true}).click();
		await expect(phone.getByRole('heading',{name:'Add to library?'})).toBeVisible();
		await expect(phone.getByRole('button',{name:'Add collection'})).toBeDisabled();
		await phone.getByLabel('A matching collection exists. Keep an independent copy.').check();
		await phone.getByRole('button',{name:'Add collection'}).click();
		await expect(phone.getByText('Collection added to your library.')).toBeVisible();
		await expect(phone.getByRole('region',{name:'Local collections'})).toContainText('Sync fixture');
		await expect(phone.getByRole('region',{name:'Local collections'})).toContainText('Independent copy');
		await expect(phone.getByRole('region',{name:'Cloud collections'}).getByRole('button',{name:'Review'})).toHaveCount(0);
		await phone.getByRole('link',{name:'Library',exact:true}).click();
		await phone.getByRole('link',{name:'Sync fixture',exact:true}).click();
		await expect(phone.locator('[data-reader-text] > p').first()).toHaveText('朝を見た。');
	}finally{await source.close();await receiver.close();}
});

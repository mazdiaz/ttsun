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

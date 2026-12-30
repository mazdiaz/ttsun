import { expect, test } from '@playwright/test';
import { createServer } from 'vite';
import type { AddressInfo } from 'node:net';
import { localStudyAi } from '../scripts/local-study-ai';
import { MODELS } from '../src/lib/ai/protocol';

const answer = {
	meaning: 'To recall something previously known or experienced.',
	usage: 'The speaker remembers the meaning of a word they had encountered before.',
	nuance: 'The expression emphasizes bringing existing knowledge back to mind, rather than discovering something for the first time.'
};

test('local proxy isolates credentials and validates Groq requests and responses', async () => {
	let response = Response.json({ data: [{ id: MODELS[0] }] });
	const calls: Array<{ url: string; options?: RequestInit }> = [];
	const server = await createServer({
		configFile: false,
		server: { host: '127.0.0.1', port: 0, ws: false },
		plugins: [localStudyAi(async (url, options) => {
			calls.push({ url: String(url), options });
			return response.clone();
		})]
	});
	await server.listen();
	try {
		const origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`;
		const path = origin + '/__ttsun-study-ai';
		const send = (body: object, cookie = '', requestOrigin = origin) => fetch(path, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Origin: requestOrigin, Cookie: cookie },
			body: JSON.stringify(body)
		});
		const input = { action: 'generate', feature: 'explanation', model: MODELS[0], word: '思い出す', sentence: 'その言葉の意味を思い出した。' };
		expect((await send(input)).status).toBe(401);
		expect((await send({ action: 'key', key: 'synthetic-key' }, '', 'https://example.test')).status).toBe(403);
		expect(calls).toHaveLength(0);
		const keyReply = await send({ action: 'key', key: 'synthetic-key' });
		const setCookie = keyReply.headers.get('set-cookie')!;
		expect(setCookie).toContain('HttpOnly');
		expect(setCookie).toContain('SameSite=Strict');
		expect(setCookie).not.toContain('synthetic-key');
		expect(await keyReply.json()).toEqual({ configured: true });
		const cookie = setCookie.split(';')[0];
		expect(await (await send({ action: 'test', model: MODELS[0] }, cookie)).json()).toEqual({ connected: true });
		expect(calls[0].url).toBe('https://api.groq.com/openai/v1/models');
		expect(await (await send({ action: 'test', model: MODELS[1] }, cookie)).json()).toHaveProperty('error', expect.stringContaining('unavailable'));

		response = Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(answer) } }] });
		expect(await (await send(input, cookie)).json()).toEqual({ answer });
		const requestBody = JSON.parse(calls.at(-1)!.options!.body as string);
		expect(requestBody).toMatchObject({ model: MODELS[0], temperature: 0.3, max_completion_tokens: 1024, stream: false, response_format: { type: 'json_object' } });
		expect(JSON.parse(requestBody.messages[1].content)).toEqual({ word: input.word, sentence: input.sentence });

		response = Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{"translation":""}' } }] });
		const translation = { ...input, feature: 'translation', model: MODELS[2] };
		expect((await send(translation, cookie)).status).toBe(502);
		const translationBody = JSON.parse(calls.at(-1)!.options!.body as string);
		expect(translationBody).toMatchObject({ temperature: 0.2, max_completion_tokens: 512, include_reasoning: false });
		expect(JSON.parse(translationBody.messages[1].content)).toEqual({ sentence: input.sentence });

		response = Response.json({ error: { code: 'json_validate_failed', failed_generation: 'synthetic-key' } }, { status: 400 });
		expect(await (await send(input, cookie)).json()).toEqual({ error: 'Groq could not generate valid JSON. Try again.' });
		response = Response.json({ error: {} }, { status: 429, headers: { 'Retry-After': '60' } });
		const throttled = await send(input, cookie);
		expect(throttled.status).toBe(429);
		expect((await throttled.json()).retryAt).toBeGreaterThan(Date.now());
		const callCount = calls.length;
		expect((await send(input, cookie)).status).toBe(429);
		expect(calls).toHaveLength(callCount);
		await send({ action: 'key', key: '' }, cookie);
		expect((await send(input, cookie)).status).toBe(401);
	} finally { await server.close(); }
});

test('Study annotations work independently, persist locally and fit both layouts', async ({ page }, testInfo) => {
	const requests: Array<{ feature: string; model: string }> = [];
	let configured = false;
	let throttle = true;
	let release!: () => void;
	const delay = new Promise<void>(resolve => { release = resolve; });
	await page.route('**/__ttsun-study-ai', async route => {
		const body = route.request().postDataJSON();
		if (body.action === 'key') { configured = !!body.key; await route.fulfill({ json: { configured } }); return; }
		if (body.action === 'status') { await route.fulfill({ json: { configured } }); return; }
		if (body.action === 'test') { await route.fulfill({ json: { connected: configured } }); return; }
		requests.push(body);
		if (!configured) {
			await route.fulfill({ status: 401, json: { error: 'Add a Groq API key in Settings → AI Assistance.' } });
		} else if (body.feature === 'explanation') {
			await delay;
			await route.fulfill({ json: { answer } });
		} else if (throttle) {
			throttle = false;
			await route.fulfill({ status: 429, json: { retryAt: Date.now() + 800 } });
		} else {
			await route.fulfill({ json: { answer: { translation: 'I remembered what that word meant.' } } });
		}
	});
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/settings/?section=ai');
	await page.getByLabel('Enable AI assistance in Study Mode').check();
	await expect(page.getByLabel('Groq model')).toHaveValue(MODELS[0]);
	await page.getByLabel('Study annotation layout').selectOption('editorial');
	await expect(page.getByLabel('Groq API key')).toHaveAttribute('type', 'password');
	await page.getByLabel('Groq API key').fill('synthetic-key');
	await page.getByRole('button', { name: 'Save key' }).click();
	await page.getByRole('button', { name: 'Test connection' }).click();
	await expect(page.getByRole('status')).toHaveText('Connected to Groq. The selected model is available.');
	await page.getByRole('link', { name: 'Library', exact: true }).click();
	await page.getByLabel('Jiten CSV file').setInputFiles({
		name: 'AI sample.csv', mimeType: 'text/csv',
		buffer: Buffer.from([
			'Word,ReadingKana,ReadingFurigana,PitchPositions,Occurences,ReadingFrequency,Definitions,ExampleSentence',
			'思い出す,おもいだす,思[おも]い出[だ]す,4,128,1842,to recall,その言葉の意味を思い出した。',
			'月,つき,,,,,moon,',
			...Array.from({ length: 24 }, (_, index) => `星${index},ほし,,,,,star,星を見た。`)
		].join('\n'))
	});
	await page.getByRole('link', { name: 'AI sample', exact: true }).click();
	await page.getByRole('link', { name: 'Study', exact: true }).click();
	const studyUrl = page.url();
	const entry = page.locator('#study-entry-0');
	const explain = entry.getByRole('button', { name: 'Explanation' });
	const translate = entry.getByRole('button', { name: 'Translation' });

	await expect(explain).toBeEnabled();
	expect(requests).toHaveLength(0);

	await expect(page.locator('#study-entry-1 .ai-missing')).toBeVisible();
	await explain.click();
	await expect(entry.getByRole('status')).toHaveText('Generating…');
	await explain.dispatchEvent('click');
	await expect.poll(() => requests.length).toBe(1);
	expect(requests[0]).toMatchObject({ feature: 'explanation', model: MODELS[0] });
	await page.getByRole('button', { name: 'Next study page' }).click();
	await expect(page.locator('#study-entry-25').getByRole('status')).toHaveCount(0);
	await page.getByRole('button', { name: 'Previous study page' }).click();
	await expect(entry.getByRole('status')).toHaveText('Generating…');
	await translate.click();
	await expect(entry.getByRole('alert')).toContainText('Groq rate limit reached');
	await expect(translate).toBeEnabled();
	await translate.click();
	await expect(entry.locator('.translation')).toHaveAttribute('data-study-text', 'I remembered what that word meant.');
	release();
	await expect(entry.locator('.explanation .meaning')).toHaveAttribute('data-study-text', answer.meaning);
	await expect(entry.locator('.example')).toHaveText('その言葉の意味を思い出した。');
	await expect(entry.locator('.word')).toHaveAccessibleName('思い出す');
	await expect(entry.locator('.word')).toHaveText('');
	await expect(entry.locator('.pitch-kana').first()).toHaveAttribute('data-kana', 'お');
	await expect(entry.locator('.pitch-kana').first()).toHaveText('');
	await expect(entry.locator('.meaning').first()).toHaveAttribute('data-study-text', 'to recall');
	await expect(entry.locator('.translation')).toHaveText('');
	await translate.click();
	await expect(entry.locator('.translation')).toBeHidden();
	await expect(entry.locator('.explanation')).toBeVisible();
	await explain.click();
	await expect(entry.locator('.explanation')).toBeHidden();
	await expect(entry.locator('.example')).toBeVisible();
	await translate.press('Enter');
	await explain.click();
	await expect(entry.locator('.translation')).toBeVisible();
	await expect(entry.locator('.explanation')).toBeVisible();
	await page.screenshot({ path: testInfo.outputPath('editorial-desktop.png') });

	await page.reload();
	await expect(translate).toHaveAttribute('aria-expanded', 'false');
	await entry.screenshot({ path: testInfo.outputPath('hidden.png') });
	await translate.click();
	await expect(entry.locator('.translation')).toBeVisible();
	await entry.screenshot({ path: testInfo.outputPath('translation.png') });
	await explain.click();
	await expect(entry.locator('.explanation')).toBeVisible();
	await entry.screenshot({ path: testInfo.outputPath('both.png') });
	expect(requests).toHaveLength(3);
	await page.setViewportSize({ width: 390, height: 844 });
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	await page.screenshot({ path: testInfo.outputPath('editorial-mobile.png') });
	await page.goto('/settings/?section=ai');
	await expect(page.getByText('2 cached results')).toBeVisible();
	await page.getByLabel('Study annotation layout').selectOption('compact');
	await page.goto(studyUrl);
	await translate.click();
	await explain.click();
	await expect(entry.locator('.translation')).toBeVisible();
	await expect(entry.locator('.explanation')).toBeVisible();
	await expect(entry).not.toHaveClass(/\beditorial\b/);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	await page.screenshot({ path: testInfo.outputPath('compact-mobile.png') });
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.screenshot({ path: testInfo.outputPath('compact-desktop.png') });

	await page.goto('/settings/?section=ai');
	await page.getByLabel('Groq model').selectOption(MODELS[1]);
	await page.goto(studyUrl);
	await expect(explain).toBeEnabled();
	await expect(translate).toBeEnabled();
	expect(requests).toHaveLength(3);

	await page.goto('/settings/?section=ai');
	await page.getByLabel('Enable AI assistance in Study Mode').uncheck();
	await expect(page.getByText('2 cached results')).toBeVisible();
	await page.goto(studyUrl);
	await expect(entry.getByRole('heading')).toBeVisible();
	await expect(entry.locator('.annotations')).toHaveCount(0);
	await page.goto('/settings/?section=ai');
	await page.getByRole('button', { name: 'Clear AI cache' }).click();
	await page.getByRole('button', { name: 'Clear cached results' }).click();
	await expect(page.getByText('0 cached results')).toBeVisible();
});

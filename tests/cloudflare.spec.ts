import { expect, test } from '@playwright/test';

test('serves prerendered routes and preserves reader query parameters on redirects', async ({ request }) => {
	const paths = [
		'/', '/reader/', '/settings/', '/import/jiten/', '/control/sentence/1/', '/control/sentence/2/',
		'/control/vocabulary/1/', '/control/vocabulary/2/'
	];
	for (const path of paths) {
		const response = await request.get(path, { maxRedirects: 0 });
		expect(response.status(), path).toBe(200);
		expect(response.headers()['content-type']).toMatch(/^text\/html/);
	}

	const query = '?id=synthetic%2Bkey&mode=vocabulary&page=2';
	for (const [path, destination] of [
		[`/reader${query}`, `/reader/${query}`],
		[`/reader/index.html${query}`, `/reader/${query}`],
		['/settings', '/settings/'],
		['/import/jiten', '/import/jiten/'],
		['/control/sentence/2', '/control/sentence/2/']
	]) {
		const response = await request.get(path, { maxRedirects: 0 });
		expect([301, 307, 308], path).toContain(response.status());
		const redirected = new URL(response.headers().location, response.url());
		expect(redirected.origin).toBe(new URL(response.url()).origin);
		expect(redirected.pathname + redirected.search).toBe(destination);
	}

	for (const path of ['/missing/', '/_app/immutable/missing.js', '/_headers']) {
		expect((await request.get(path)).status(), path).toBe(404);
	}
});

test('revalidates HTML and metadata and caches fingerprinted JavaScript and CSS', async ({ request }) => {
	const html = await request.get('/');
	const etag = html.headers().etag;
	expect(etag).toBeTruthy();
	const conditional = await request.get('/', { headers: { 'If-None-Match': etag } });
	expect(conditional.status()).toBe(304);
	const metadata = await request.get('/_app/version.json');
	expect(metadata.status()).toBe(200);
	expect(metadata.headers()['content-type']).toMatch(/^application\/json/);
	for (const response of [html, metadata]) {
		const cacheControl = response.headers()['cache-control'];
		expect(cacheControl).toContain('max-age=0');
		expect(cacheControl).toContain('must-revalidate');
		expect(cacheControl).not.toContain('immutable');
	}

	const markup = await html.text();
	for (const [extension, contentType] of [['js', /javascript/], ['css', /^text\/css/]] as const) {
		const path = markup.match(new RegExp(`/_app/immutable/[^"'\\s)]+\\.${extension}\\b`))?.[0];
		expect(path, `fingerprinted ${extension} referenced by the home page`).toBeTruthy();
		const asset = await request.get(path!);
		expect(asset.status()).toBe(200);
		expect(asset.headers()['content-type']).toMatch(contentType);
		expect(asset.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
	}
});

test('opens a direct imported reader link and restores it after refresh', async ({ page }) => {
	await page.goto('/');
	const picker = page.getByLabel('Jiten CSV file');
	await expect(picker).toBeEnabled();
	await picker.setInputFiles({
		name: 'Cloudflare smoke.csv',
		mimeType: 'text/csv',
		buffer: Buffer.from('Word,ExampleSentence\n星,星を見た。\n月,月を見た。\n')
	});
	await page.getByRole('link', { name: 'Cloudflare smoke', exact: true }).click();
	await expect(page.locator('[data-reader-text] > p')).toHaveText(['星を見た。', '月を見た。']);
	const direct = new URL(page.url());
	expect(direct.searchParams.get('id')).toBeTruthy();
	direct.pathname = '/reader';
	direct.searchParams.set('mode', 'vocabulary');
	direct.searchParams.set('page', '1');
	await page.goto(direct.href);
	direct.pathname = '/reader/';
	await expect(page).toHaveURL(direct.href);
	await expect(page.locator('[data-reader-text] > p')).toHaveText(['星', '月']);
	await page.reload();
	await expect(page.locator('[data-reader-text] > p')).toHaveText(['星', '月']);
});

test('serves the license and upstream notices alongside the site', async ({ request }) => {
	const response = await request.get('/NOTICES.txt');
	expect(response.status()).toBe(200);
	expect(response.headers()['content-type']).toMatch(/^text\/plain/);
	const notices = await response.text();
	for (const holder of ['mazdiaz', 'Jake Archibald', 'Matthew Holt', 'Svelte Contributors', 'Luke Edwards', 'VoidZero Inc.']) {
		expect(notices).toContain(holder);
	}
});


test('private Jiten routes fail closed without Cloudflare Access context', async ({request}) => {
	const response=await request.get('/api/jiten/123/detail',{headers:{'X-Ttsun-Request':'1','Cf-Access-Authenticated-User-Email':'fake@example.com','Cf-Access-Jwt-Assertion':'fake.token.value'}});
	expect(response.status()).toBe(403);
	expect(response.headers()['cache-control']).toBe('no-store');
	expect(response.headers()['access-control-allow-origin']).toBeUndefined();
});

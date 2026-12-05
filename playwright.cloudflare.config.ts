import { defineConfig } from '@playwright/test';

const origin = 'http://127.0.0.1:8787';

export default defineConfig({
	testDir: './tests',
	testMatch: '**/cloudflare.spec.ts',
	use: { baseURL: origin },
	webServer: {
		command: 'pnpm exec wrangler dev --local --ip 127.0.0.1 --port 8787 --inspector-port 0',
		url: origin
	}
});

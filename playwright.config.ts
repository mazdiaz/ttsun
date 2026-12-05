import { defineConfig } from '@playwright/test';

const origin = 'http://127.0.0.1:4174';

export default defineConfig({
	testDir: './tests',
	testIgnore: '**/cloudflare.spec.ts',
	use: { baseURL: origin },
	webServer: {
		command: 'pnpm build && pnpm preview --host 127.0.0.1 --port 4174 --strictPort',
		url: origin
	}
});

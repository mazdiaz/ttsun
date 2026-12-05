import { chromium } from '@playwright/test';
import { readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import os from 'node:os';

const phase = process.argv[2];
if (!['before', 'after'].includes(phase)) throw new Error('Choose before or after');
const origin = process.env.TTSUN_REVIEW_ORIGIN ?? 'http://127.0.0.1:4174';
const buildDir = process.env.TTSUN_REVIEW_BUILD ?? 'build';
const out = 'docs/phase-9-review';
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
await context.addInitScript(() => {
  let id = 0;
  Object.defineProperty(crypto, 'randomUUID', {
    value: () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}`
  });
});
const page = await context.newPage();
const shot = (name) => page.screenshot({ path: `${out}/${phase}-${name}.png`, animations: 'disabled', fullPage: name === 'settings' });
const importCsv = async (name, rows) => {
  const picker = page.getByLabel('Jiten CSV file');
  await picker.setInputFiles({ name: name + '.csv', mimeType: 'text/csv', buffer: Buffer.from(['Word,ExampleSentence', ...rows].join('\n')) });
  const link = page.getByRole('link', { name, exact: true });
  await link.waitFor();
  return link.getAttribute('href');
};
try {
  await page.goto(origin);
  await page.getByRole('button', { name: 'Import CSV', exact: true }).first().waitFor();
  await page.getByText('No collections yet').waitFor();
  await shot('empty');
  const href = await importCsv('Letters from the Observatory', Array.from({ length: 5000 }, (_, i) =>
    `星明かり${i + 1},丘の上の観測所で、星明かりが静かな夜を照らしていた（${i + 1}）。`));
  await importCsv('River Notes', ['川辺,川辺をゆっくり歩いた。', '水面,水面に夕焼けが映った。']);
  await importCsv('The Autumn Garden', ['庭,秋の庭に風が吹いた。', '紅葉,紅葉が道に落ちていた。']);
  await shot('shelf');
  await page.evaluate(() => localStorage.setItem('ttsun:reader-preferences-v1', JSON.stringify({ batchSizes: { sentence: 'all', vocabulary: 'all' } })));
  const metrics = {};
  for (const mode of ['sentence', 'vocabulary']) {
    const url = new URL(href, origin);
    url.searchParams.set('mode', mode);
    const runs = [];
    for (let i = 0; i < 12; i++) {
      await page.goto(url.href);
      await page.waitForFunction(() => performance.getEntriesByName('ttsun:reader-ready').length > 0);
      const values = await page.evaluate(() => ({
        count: document.querySelectorAll('[data-reader-text] > p').length,
        ready: performance.getEntriesByName('ttsun:reader-ready')[0].duration,
        indexedDB: performance.getEntriesByName('ttsun:indexeddb')[0].duration,
        mount: performance.getEntriesByName('ttsun:mount')[0].duration
      }));
      if (values.count !== 5000) throw new Error('Unexpected batch size');
      if (i >= 2) runs.push(values);
    }
    metrics[mode] = runs;
    await shot(mode);
  }
  await page.evaluate(() => localStorage.removeItem('ttsun:reader-preferences-v1'));
  await page.goto(origin + href + '&mode=sentence&page=2');
  await page.getByRole('button', { name: 'Show reader controls' }).click();
  await shot('reader-controls');
  if (phase === 'after') {
    await page.getByRole('button', { name: 'Quick settings', exact: true }).click();
    await shot('quick-settings');
    await page.getByRole('radio', { name: 'Dark', exact: true }).press('Space');
    await shot('dark');
    await page.getByRole('radio', { name: 'Sepia', exact: true }).press('Space');
    await shot('sepia');
    await page.getByRole('radio', { name: 'System', exact: true }).press('Space');
  }
  await page.goto(origin + '/settings/');
  await page.getByText('星の光が静かな水面に映った。').waitFor();
  await shot('settings');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin);
  await page.getByRole('link', { name: 'River Notes' }).waitFor();
  await shot('mobile');
  if (phase === 'after') {
    await page.goto(origin + href + '&mode=sentence');
    await page.getByRole('button', { name: 'Show reader controls' }).click();
    await page.getByRole('button', { name: 'Quick settings', exact: true }).click();
    await shot('mobile-quick-settings');
  }
  const files = await readdir(buildDir, { recursive: true, withFileTypes: true });
  const sizes = await Promise.all(files.filter(f => f.isFile()).map(async f => ({
    name: f.name, bytes: (await stat(join(f.parentPath, f.name))).size
  })));
  const totals = Object.fromEntries(['total', '.js', '.css'].map(ext => [ext,
    sizes.filter(f => ext === 'total' || f.name.endsWith(ext)).reduce((sum, f) => sum + f.bytes, 0)
  ]));
  await writeFile(`${out}/${phase}-metrics.json`, JSON.stringify({
    node: process.version, browser: browser.version(), os: os.release(), cpu: os.cpus()[0].model, totals, metrics
  }, null, 2) + '\n');
} finally { await browser.close(); }

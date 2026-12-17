// Render final-frame PNG stills for every sample x aspect. Usage: node scripts/stills.mjs <url> <outDir> [fraction]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
const url = process.argv[2] ?? 'http://localhost:4173/chartreel/';
const out = process.argv[3] ?? 'test-output/stills';
const frac = process.argv[4] ?? '1000';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true })).newPage();
await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
for (let s = 0; s < 3; s++) {
  await page.locator('.chip').nth(s).click();
  for (let a = 0; a < 3; a++) {
    await page.locator('#aspect-seg .seg-btn').nth(a).click();
    await page.$eval('#scrub', (el, f) => { el.value = f; el.dispatchEvent(new Event('input')); }, frac);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#png')]);
    await dl.saveAs(path.join(out, `s${s}-a${a}-${frac}.png`));
  }
}
await browser.close();
console.log('done');

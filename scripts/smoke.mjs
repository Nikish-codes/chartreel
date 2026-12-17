// Headless smoke test: screenshots + export check. Usage: node scripts/smoke.mjs <url> <outDir> [demo]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const url = process.argv[2] ?? 'http://localhost:4173/chartreel/';
const out = process.argv[3] ?? 'test-output';
const demo = process.argv[4] === 'demo';
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);
await page.screenshot({ path: path.join(out, 'app-1280x800.png') });
console.log('status:', await page.textContent('#csv-status'));
console.log('formats:', await page.$$eval('#format option', (os) => os.map((o) => `${o.value}:${o.disabled}:${o.textContent}`)));

// PNG still of the final frame at 9:16
await page.click('#play'); // pause
await page.$eval('#scrub', (el) => { el.value = '1000'; el.dispatchEvent(new Event('input')); });
const [png] = await Promise.all([page.waitForEvent('download'), page.click('#png')]);
await png.saveAs(path.join(out, 'export-frame-9x16.png'));
console.log('png:', png.suggestedFilename());

// Other samples / types quick screenshots
for (const [i, name] of [[1, 'sample-line'], [2, 'sample-bar']]) {
  await page.locator('.chip').nth(i).click();
  await page.waitForTimeout(1800);
  await page.locator('#stage').screenshot({ path: path.join(out, `${name}.png`) });
}
// Pasted CSV with semicolons + 16:9
await page.fill('#csv', 'Team;Q1 2025;Q2 2025;Q3 2025;Q4 2025\nRed;10;25;40;38\nBlue;30;32;35;60\nGreen;5;20;45;50\nGold;12;18;22;30');
await page.waitForTimeout(600);
console.log('pasted status:', await page.textContent('#csv-status'), '| title:', await page.inputValue('#title'));
await page.locator('#aspect-seg .seg-btn').nth(2).click();
await page.waitForTimeout(1500);
await page.locator('#stage').screenshot({ path: path.join(out, 'pasted-16x9.png') });

// Export test (MP4 by default) back on sample 0 at 9:16
await page.locator('#aspect-seg .seg-btn').nth(0).click();
await page.locator('.chip').nth(0).click();
if (!demo) {
  await page.fill('#duration', '5');
  await page.$eval('#duration', (el) => el.dispatchEvent(new Event('input')));
} else {
  await page.$eval('#duration', (el) => { el.value = '24'; el.dispatchEvent(new Event('input')); });
  await page.fill('#watermark', 'made with ChartReel');
}
for (const fmt of demo ? ['mp4'] : ['mp4', 'webm']) {
  const ok = await page.$eval('#format', (s, f) => { const o = s.querySelector(`option[value="${f}"]`); if (o.disabled) return false; s.value = f; return true; }, fmt);
  if (!ok) { console.log(fmt, 'unsupported'); continue; }
  const t0 = Date.now();
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 300000 }), page.click('#export')]);
  const file = path.join(out, demo ? `demo-${dl.suggestedFilename()}` : dl.suggestedFilename());
  await dl.saveAs(file);
  console.log(fmt, 'export ok:', file, fs.statSync(file).size, 'bytes in', (Date.now() - t0) / 1000, 's');
  await page.waitForTimeout(500);
}
console.log('export status:', await page.textContent('#export-status'));

// Mobile
const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true });
const mp = await m.newPage();
await mp.goto(url, { waitUntil: 'networkidle' });
await mp.waitForTimeout(2000);
await mp.screenshot({ path: path.join(out, 'mobile-390.png') });
console.log('errors:', errors);
await browser.close();

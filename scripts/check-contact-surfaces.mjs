import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const origin = 'http://localhost:4400';
const output = path.join(process.env.LOCALAPPDATA, 'Temp/opencode/surface-check');
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch();
try {
  for (const width of [390, 1280, 1920]) {
    for (const theme of ['light', 'dark']) {
      for (const language of ['en', 'fr']) {
        for (const view of ['contact', 'research', 'experience']) {
          const page = await browser.newPage({ viewport: { width, height: 900 } });
          await page.addInitScript((value) => {
            localStorage.setItem('theme', value);
            sessionStorage.setItem('navDrone', '1');
          }, theme);
          await page.goto(`${origin}/${language === 'fr' ? 'fr/' : ''}${view}/`, { waitUntil: 'networkidle' });
          await page.waitForTimeout(1100);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
          assert.equal(await page.locator('script[data-cf-beacon]').count(), 1);
          const surfaces = await page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector('.profile-sidebar')).backgroundColor]);
          assert.notEqual(surfaces[0], surfaces[1]);
          if (view === 'contact') {
            assert.ok((await page.locator('main h2').first().innerText()).match(/Research|Recherche/));
            assert.equal(await page.locator('.service-list dt').count(), 4);
            const href = await page.locator('.contact-project').getAttribute('href');
            assert.ok(href.startsWith('mailto:guedjegedeon03@gmail.com?'));
            const params = new URLSearchParams(href.split('?')[1]);
            assert.equal(params.get('subject'), language === 'fr' ? 'Demande de projet freelance' : 'Freelance project enquiry');
            assert.ok(params.get('body').includes(language === 'fr' ? 'Outils actuels' : 'Current tools'));
            await page.locator('.contact-project').focus();
            assert.equal(await page.locator('.contact-project').evaluate((el) => el === document.activeElement), true);
          }
          const target = page.locator('.experience-entry, .content-entry').first();
          if (await target.count()) {
            await target.scrollIntoViewIfNeeded();
            await page.waitForTimeout(700);
            const before = await target.evaluate((el) => getComputedStyle(el).backgroundColor);
            await target.hover();
            await page.waitForTimeout(300);
            assert.notEqual(await target.evaluate((el) => getComputedStyle(el).backgroundColor), before);
          }
          for (const list of await page.locator('.experience-list, .research-projects, .service-list').all()) {
            await list.scrollIntoViewIfNeeded();
            await page.waitForTimeout(900);
          }
          await page.mouse.move(0, 0);
          await page.evaluate(() => scrollTo(0, 0));
          await page.waitForTimeout(600);
          if (width === 390 || width === 1920) await page.screenshot({ path: path.join(output, `${view}-${language}-${theme}-${width}.png`), fullPage: true });
          console.log(`PASS ${view} ${language} ${theme} ${width}`);
          await page.close();
        }
      }
    }
  }
  console.log(`PASS freelance email, keyboard focus, surfaces, hover and Cloudflare. Screenshots: ${output}`);
} finally {
  await browser.close();
}

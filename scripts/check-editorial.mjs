import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import { chromium } from 'playwright';

const origin = 'http://localhost:4400';
const output = path.join(process.env.LOCALAPPDATA, 'Temp/opencode/editorial-check');
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch();
try {
  for (const width of [390, 768, 1280, 1920, 2560]) {
    for (const route of ['/', '/fr/', '/cv/', '/fr/cv/']) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } });
      await page.addInitScript(() => sessionStorage.setItem('navDrone', '1'));
      await page.goto(origin + route, { waitUntil: 'networkidle' });
      await page.waitForTimeout(1800);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
        `${route} ${width}: overflow`,
      );
      assert.equal(await page.locator('script[data-cf-beacon]').count(), 1);
      assert.equal(
        await page.locator('script[data-cf-beacon]').getAttribute('data-cf-beacon'),
        '{"token":"45b69cb028de43da95cef845305b7fd4"}',
      );
      assert.equal(await page.locator('h1:visible').count(), 1);
      if (route === '/' || route === '/fr/') {
        assert.equal(await page.locator('.opening-actions a').count(), 0);
        assert.ok(
          (await page.locator('.opening-title:visible').innerText()).match(/Navigation|navigation/),
        );
        assert.ok((await page.locator('.expertise-list').innerText()).includes('CleanRL'));
        assert.ok((await page.locator('.expertise-list').innerText()).includes('Stable Diffusion'));
        for (const a of await page.locator('.opening-actions a').all()) {
          const href = await a.getAttribute('href');
          assert.equal((await page.request.get(origin + href)).status(), 200);
        }
      }
      if (width === 1920 || width === 390) {
        for (const el of await page.locator('[data-reveal]').all()) {
          await el.scrollIntoViewIfNeeded();
          await page.waitForTimeout(1100);
        }
        await page.evaluate(() => scrollTo(0, 0));
        await page.waitForTimeout(700);
        await page.screenshot({
          path: path.join(output, `${width}-${route.replaceAll('/', '_')}.png`),
          fullPage: true,
        });
      }
      console.log(`PASS ${route} ${width}px`);
      await page.close();
    }
  }
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({
      viewport: { width: 1920, height: 1080 },
      reducedMotion: 'reduce',
    });
    await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
    await page.goto(origin + '/fr/', { waitUntil: 'networkidle' });
    assert.equal(await page.locator('.opening-title:visible').count(), 1);
    await page.screenshot({ path: path.join(output, `home-${theme}.png`), fullPage: true });
    await page.close();
  }
  const processor = await createMarkdownProcessor();
  for (const name of ['README.md', 'README.fr.md']) {
    const directory = 'out/github-profile';
    const source = await fs.readFile(path.join(directory, name), 'utf8');
    const { code } = await processor.render(source);
    for (const match of source.matchAll(/(?:src="|\]\()(assets\/[^"\s)]+)/g))
      await fs.access(path.join(directory, match[1]));
    for (const match of source.matchAll(
      /https:\/\/princegedeon\.github\.io(\/[^\s)"#]*)?(?:#([^\s)"#]+))?/g,
    )) {
      const pathname = match[1] || '/';
      const file = path.join('dist', pathname, 'index.html');
      const html = await fs.readFile(file, 'utf8');
      if (match[2])
        assert.ok(html.includes(`id="${match[2]}"`), `${pathname}: missing anchor ${match[2]}`);
    }
    for (const theme of ['light', 'dark']) {
      const page = await browser.newPage({ viewport: { width: 960, height: 1000 } });
      await page.route('https://profile.local/**', async (route) => {
        const file = path.join(directory, new URL(route.request().url()).pathname);
        await route.fulfill({ body: await fs.readFile(file), contentType: 'image/svg+xml' });
      });
      await page.setContent(
        `<html><head><base href="https://profile.local/"><style>body{background:${theme === 'dark' ? '#0d1117' : '#ffffff'};color:${theme === 'dark' ? '#e6edf3' : '#1f2328'};font:16px/1.6 system-ui;margin:24px}main{max-width:900px;margin:auto}img{max-width:100%;height:auto}a{color:${theme === 'dark' ? '#79c0ff' : '#0969da'}}table{border-collapse:collapse}td,th{padding:8px;border:1px solid #8b949e}h1,h2{line-height:1.25}</style></head><body><main>${code}</main></body></html>`,
      );
      await page.waitForTimeout(600);
      assert.ok(
        await page
          .locator('img')
          .evaluateAll((images) => images.every((img) => img.complete && img.naturalWidth > 0)),
      );
      await page.screenshot({ path: path.join(output, `${name}-${theme}.png`), fullPage: true });
      await page.setViewportSize({ width: 390, height: 900 });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
        `${name}: mobile overflow`,
      );
      await page.screenshot({
        path: path.join(output, `${name}-${theme}-mobile.png`),
        fullPage: true,
      });
      await page.close();
    }
  }
  console.log(
    `PASS editorial layouts, Cloudflare, local README assets and portfolio links. Screenshots: ${output}`,
  );
} finally {
  await browser.close();
}

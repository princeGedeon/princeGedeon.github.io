/** Run after `yarn build`, with `yarn astro preview --port 4400` running. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

import { chromium } from 'playwright';

const origin = process.env.ROBOT_TEST_URL || 'http://localhost:4400';
const output =
  process.env.ROBOT_TEST_OUTPUT || 'C:/Users/HP/AppData/Local/Temp/opencode/robot-check';
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const paths = [
  '/',
  '/research/',
  '/publications/',
  '/projects/',
  '/experience/',
  '/education/',
  '/cv/',
  '/contact/',
  '/awards/',
  '/talks/',
  '/teaching/',
  '/teaching/hexagone-fer-2025/',
];
const requested = process.argv.slice(2);
const cases = requested.length
  ? requested.map((path) => ({ path, width: 1280, theme: 'light', lang: 'en' }))
  : ['en', 'fr'].flatMap((lang) =>
      paths.map((path, i) => ({
        path,
        width: i % 3 === 0 ? 1440 : 1280,
        theme: i % 2 ? 'dark' : 'light',
        lang,
      })),
    );
const results = [];

async function check(test) {
  const { width, theme, lang } = test;
  const path = lang === 'fr' ? `/fr${test.path}` : test.path;
  const label = `${lang}-${test.path.replaceAll('/', '_')}-${width}-${theme}`;
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript((theme) => {
    localStorage.setItem('theme', theme);
    sessionStorage.setItem('navDrone', '1');
    window.robotAudit = { frames: 0, visible: 0, sides: [], hits: [], states: [], painted: false };
    const audit = () => {
      const log = window.robotAudit;
      const robot = document.querySelector('[data-rp-inner] > svg');
      const layer = document.querySelector('[data-robot-path]');
      if (robot && layer && robot.checkVisibility({ visibilityProperty: true })) {
        const r = robot.getBoundingClientRect();
        const m = document.querySelector('main').getBoundingClientRect();
        log.frames++;
        if (r.bottom > 54 && r.top < innerHeight) {
          log.visible++;
          log.painted ||= [...document.querySelectorAll('.section-title')].some((el) => {
            const s = getComputedStyle(el);
            return (
              parseFloat(s.getPropertyValue('--robot-end')) >
              parseFloat(s.getPropertyValue('--robot-start'))
            );
          });
          const side = r.right < m.left ? 'left' : r.left > m.right ? 'right' : 'middle';
          if (!log.sides.includes(side)) log.sides.push(side);
          if (!log.states.includes(layer.dataset.robotState))
            log.states.push(layer.dataset.robotState);
          const hits = [];
          const intersects = (b) =>
            b.width &&
            b.height &&
            r.left < b.right &&
            r.right > b.left &&
            r.top < b.bottom &&
            r.bottom > b.top;
          const walker = document.createTreeWalker(
            document.querySelector('main').parentElement,
            NodeFilter.SHOW_TEXT,
          );
          while (walker.nextNode()) {
            const node = walker.currentNode;
            const p = node.parentElement;
            if (
              !node.textContent.trim() ||
              !p ||
              p.closest('.robot-path,.sr-only,style,script,noscript') ||
              !p.checkVisibility()
            )
              continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            if ([...range.getClientRects()].some(intersects))
              hits.push(node.textContent.trim().slice(0, 60));
          }
          for (const el of document.querySelectorAll(
            'main img,aside img,main a,aside a,main button,aside button,main iframe',
          )) {
            if (
              !el.closest('.robot-path') &&
              el.checkVisibility() &&
              intersects(el.getBoundingClientRect())
            )
              hits.push(el.tagName);
          }
          if (hits.length && log.hits.length < 5)
            log.hits.push({ state: layer.dataset.robotState, hits });
        }
      }
      requestAnimationFrame(audit);
    };
    requestAnimationFrame(audit);
  }, theme);
  await page.goto(origin + path, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1700);
  const initial = await page.evaluate(() => {
    const r = document.querySelector('[data-rp-inner] > svg').getBoundingClientRect();
    const m = document.querySelector('main').getBoundingClientRect();
    return { top: r.top - m.top, right: r.right - m.left };
  });
  assert.ok(
    initial.top >= 0 && initial.top < 10 && initial.right < 0,
    `Robot must start at the top, beside the content: ${label}`,
  );
  assert.equal(
    await page.locator('.rp-trail,.rp-svg,.rp-trail-base').count(),
    0,
    'No separate path SVG is allowed',
  );
  const cornersStayOutside = await page.evaluate(() => {
    const width = document.querySelector('main').getBoundingClientRect().width;
    return [...document.querySelectorAll('.rp-side-corner')].every((el) => {
      const b = el.getBBox();
      return b.x + b.width <= 0.1 || b.x >= width - 0.1;
    });
  });
  assert.ok(cornersStayOutside, `Corner connectors must not duplicate the title line: ${label}`);
  assert.equal(
    await page.evaluate(() =>
      [...document.querySelectorAll('.section-title')].some(
        (el) => !['none', 'normal'].includes(getComputedStyle(el, '::after').content),
      ),
    ),
    false,
    'No doubled title rule',
  );
  await page.screenshot({ path: `${output}/${label}-initial.png` });
  // Sample downward and upward movement, including between the settled positions.
  for (const fraction of [0.2, 0.5, 0.8, 1, 0.45]) {
    await page.evaluate(
      (p) => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * p),
      fraction,
    );
    await page.waitForTimeout(1050);
  }
  // Do not touch the mouse: visit the title, wave, then return to the opposite margin.
  await page.waitForTimeout(14000);
  await page.screenshot({ path: `${output}/${label}-idle.png` });
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(1800);
  // An interaction during the next visit exercises the interrupted-return path.
  await page.waitForTimeout(6500);
  await page.evaluate(() =>
    scrollTo(0, Math.min(120, document.documentElement.scrollHeight - innerHeight)),
  );
  await page.waitForTimeout(2500);
  const audit = await page.evaluate(() => ({
    ...window.robotAudit,
    overflow: document.documentElement.scrollWidth > innerWidth,
    height: document.documentElement.scrollHeight - innerHeight,
  }));
  results.push({ ...test, ...audit, errors });
  console.log(
    label,
    JSON.stringify({
      hits: audit.hits,
      visible: audit.visible,
      sides: audit.sides,
      states: audit.states,
      errors,
    }),
  );
  await page.close();
}

try {
  for (let i = 0; i < cases.length; i += 4) await Promise.all(cases.slice(i, i + 4).map(check));
  // Responsive and reduced-motion regressions.
  for (const width of [390, 768, 1024]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    await page.goto(origin + '/cv/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1700);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
      `overflow at ${width}`,
    );
    await page.screenshot({ path: `${output}/cv-${width}.png` });
    await page.close();
  }
  const reduced = await browser.newPage({ reducedMotion: 'reduce' });
  await reduced.goto(origin + '/publications/');
  assert.equal(await reduced.locator('[data-robot-path]').isVisible(), false);
  await reduced.close();
  // Real wheel events, not just settled screenshots: the companion must keep up
  // with normal reading speed rather than spending the whole movement hidden.
  for (const path of ['/', '/projects/', '/experience/', '/cv/']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => sessionStorage.setItem('navDrone', '1'));
    await page.goto(origin + path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1700);
    let visible = 0;
    let sawSideLine = false;
    for (let i = 0; i < 30; i++) {
      await page.mouse.wheel(0, i < 20 ? 60 : -60);
      await page.waitForTimeout(140);
      visible += await page.evaluate(() => {
        const el = document.querySelector('[data-rp-inner] > svg');
        const r = el.getBoundingClientRect();
        return Number(
          el.checkVisibility({ visibilityProperty: true }) && r.top > 56 && r.bottom < innerHeight,
        );
      });
      const sideLines = await page.evaluate(() => {
        const m = document.querySelector('main').getBoundingClientRect();
        return [...document.querySelectorAll('.rp-side-line')].map((el) => {
          const r = el.getBoundingClientRect();
          return {
            visible: r.height > 4,
            sideOnly: r.right < m.left || r.left > m.right,
            width: r.width,
            gradient: getComputedStyle(el).backgroundImage,
          };
        });
      });
      for (const line of sideLines.filter((line) => line.visible)) {
        sawSideLine = true;
        assert.ok(
          line.sideOnly && line.width <= 2.1 && line.gradient === 'none',
          'Continuous marks must stay in the margins, without a fading gradient',
        );
      }
    }
    console.log(`wheel ${path}: ${visible}/30 visible`);
    assert.ok(visible >= 24, `Robot lost during wheel scrolling on ${path}: ${visible}/30`);
    assert.ok(sawSideLine, `No continuous side line on ${path}`);
    // Wider text columns make some pages short enough that the reverse wheel
    // samples already return to the top. Test persistence away from that erase point.
    await page.evaluate(() =>
      scrollTo(0, (document.documentElement.scrollHeight - innerHeight) / 2),
    );
    await page.mouse.move(0, 0);
    await page.waitForTimeout(700);
    const length = () =>
      page
        .locator('.rp-side-line')
        .evaluateAll((els) => els.reduce((sum, el) => sum + el.getBoundingClientRect().height, 0));
    const before = await length();
    await page.waitForTimeout(2100);
    assert.ok(
      before > 4 && Math.abs((await length()) - before) < 1,
      `Side line must persist at rest on ${path}`,
    );
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(1400);
    assert.ok((await length()) < 1, `Side lines must erase on return to the start on ${path}`);
    await page.close();
  }
  await writeFile(`${output}/results.json`, JSON.stringify(results, null, 2));
  assert.equal(
    results.filter((r) => r.errors.length || r.hits.length || r.overflow).length,
    0,
    'Robot overlaps, JS errors or horizontal overflow detected',
  );
  assert.equal(results.filter((r) => r.visible < 10).length, 0, 'A companion was never visible');
  for (const result of results.filter((r) => r.path === '/publications/' || r.path === '/')) {
    assert.equal(
      result.painted,
      true,
      `The existing title border never turned green: ${result.lang} ${result.path}`,
    );
    assert.ok(result.sides.includes('right'), `No change of side: ${result.lang} ${result.path}`);
  }
  console.log(
    `PASS: ${results.length} page/language/theme cases, responsive layouts and reduced motion.`,
  );
} finally {
  await browser.close();
}

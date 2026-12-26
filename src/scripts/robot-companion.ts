import { gsap } from 'gsap';

import {
  distance,
  inflate,
  type Point,
  pointAt,
  type Rect,
  routeClear,
  routeLength,
  ruleCrossing,
} from '../utils/robot-motion';

interface Rule {
  el: HTMLElement;
  text: Rect;
  left: number;
  right: number;
  y: number;
}
interface Leg {
  points: Point[];
  start: number;
  length: number;
  rule?: Rule;
  side?: 0 | 1;
}

/** No overlay path. Horizontal travel is restricted to the titles' existing rules. */
export function initRobot(layer: HTMLElement) {
  const main = layer.parentElement!;
  const robot = layer.querySelector<HTMLElement>('[data-rp-robot]')!;
  const inner = layer.querySelector<HTMLElement>('[data-rp-inner]')!;
  const art = inner.querySelector<SVGSVGElement>('svg')!;
  const sideLinesRoot = layer.querySelector<HTMLElement>('[data-rp-side-lines]')!;
  const kind = layer.dataset.robotPath as 'mobile' | 'drone' | 'humanoid';
  const q = gsap.utils.selector(inner);
  const media = gsap.matchMedia();

  media.add('(min-width: 768px) and (prefers-reduced-motion: no-preference)', () => {
    const width = Number(art.getAttribute('width'));
    const height = Number(art.getAttribute('height'));
    const halfW = width / 2;
    const halfH = height / 2;
    let disposed = false;
    let box = main.getBoundingClientRect();
    let obstacles: Rect[] = [];
    let ranges: Range[] = [];
    let controls: HTMLElement[] = [];
    let rules: Rule[] = [];
    let legs: Leg[] = [];
    let total = 0;
    const cursor = { d: 0 };
    let current: Point | null = null;
    let tween: gsap.core.Tween | null = null;
    let rebuildTimer: number | undefined;
    let mode: 'scroll' | 'visit' | 'hold' | 'return' = 'scroll';
    let moving = false;
    let idleUsed = false;
    let chosenLeg: Leg | null = null;
    let wheel = 0;
    let sideLines: { leg: Leg; el: HTMLSpanElement; trimStart: number; trimEnd: number }[] = [];
    let sideCorners: { el: SVGPathElement; length: number; start: number; end: number }[] = [];

    gsap.set(q('.rp-wheel'), { transformOrigin: '50% 50%' });
    gsap.set(q('.rp-head'), { transformOrigin: '50% 100%' });
    gsap.set(q('.rp-arm-l, .rp-arm-r, .rp-leg-l, .rp-leg-r'), { transformOrigin: '50% 8%' });

    const spin =
      kind === 'drone'
        ? gsap.to(q('.rp-prop'), {
            rotation: 360,
            svgOrigin: '0 0',
            duration: 0.18,
            repeat: -1,
            ease: 'none',
            paused: true,
          })
        : null;
    const walk =
      kind === 'humanoid'
        ? gsap
            .timeline({
              paused: true,
              repeat: -1,
              yoyo: true,
              defaults: { duration: 0.26, ease: 'sine.inOut' },
            })
            .fromTo(q('.rp-leg-l'), { rotation: -9 }, { rotation: 9 }, 0)
            .fromTo(q('.rp-leg-r'), { rotation: 9 }, { rotation: -9 }, 0)
            .fromTo(q('.rp-arm-l'), { rotation: 7 }, { rotation: -7 }, 0)
        : null;

    const greet = gsap.timeline({ paused: true });
    if (kind === 'humanoid') {
      greet
        .to(q('.rp-arm-r'), { rotation: -125, duration: 0.3 })
        .to(q('.rp-arm-r'), { rotation: -145, duration: 0.18, repeat: 3, yoyo: true })
        .to(q('.rp-arm-r'), { rotation: 0, duration: 0.35 });
    } else if (kind === 'mobile') {
      greet
        .to(q('.rp-head'), { rotation: -9, duration: 0.3 })
        .to(q('.rp-head'), { rotation: 8, duration: 0.4 })
        .to(q('.rp-head'), { rotation: 0, duration: 0.3 });
    } else {
      greet
        .to(inner, { y: -7, duration: 0.4, ease: 'sine.out' })
        .to(inner, { y: 0, duration: 0.5, ease: 'sine.inOut' });
    }
    greet.to(q('.rp-eye, .rp-led'), { opacity: 0.3, duration: 0.1, repeat: 1, yoyo: true }, 0.2);

    const stopParts = () => {
      moving = false;
      walk?.pause();
      spin?.pause();
      gsap.to(q('.rp-leg-l, .rp-leg-r, .rp-arm-l'), {
        rotation: 0,
        duration: 0.25,
        overwrite: 'auto',
      });
    };
    const local = (r: DOMRect): Rect => ({
      left: r.left - box.left,
      right: r.right - box.left,
      top: r.top - box.top,
      bottom: r.bottom - box.top,
    });
    const resetPaint = () =>
      rules.forEach(({ el }) => {
        el.style.removeProperty('--robot-start');
        el.style.removeProperty('--robot-end');
      });

    const measure = () => {
      box = main.getBoundingClientRect();
      const rects: Rect[] = [];
      ranges = [];
      controls = [];
      const walker = document.createTreeWalker(main.parentElement!, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const parent = node.parentElement;
        if (
          !parent ||
          !node.textContent?.trim() ||
          parent.closest('.robot-path,.sr-only,style,script,noscript') ||
          !parent.checkVisibility()
        )
          continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        ranges.push(range);
        for (const r of range.getClientRects()) if (r.width && r.height) rects.push(local(r));
      }
      main
        .parentElement!.querySelectorAll<HTMLElement>(
          'a,button,input,textarea,select,img,video,iframe,canvas,figure,pre,table',
        )
        .forEach((el) => {
          if (el.closest('.robot-path') || !el.checkVisibility()) return;
          controls.push(el);
          rects.push(local(el.getBoundingClientRect()));
        });
      obstacles = rects.map((r) => inflate(r, halfW + 4, halfH + 4));
      rules = [...main.querySelectorAll<HTMLElement>('.section-title,[data-robot-rule]')]
        .filter(
          (el) => el.checkVisibility() && parseFloat(getComputedStyle(el).borderBottomWidth) > 0,
        )
        .map((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const r = local(el.getBoundingClientRect());
          return {
            el,
            // Project cards have an existing bottom rule without any words on it.
            text: el.hasAttribute('data-robot-rule')
              ? { left: r.left, right: r.left, top: r.bottom, bottom: r.bottom }
              : local(range.getBoundingClientRect()),
            left: r.left,
            right: r.right,
            y: r.bottom,
          };
        });
    };

    const buildLegs = () => {
      const left = -32;
      const right = box.width + halfW + 8;
      const hasRightMargin = innerWidth - box.right > width + 14;
      let point: Point = { x: left, y: 4 + halfH };
      legs = [];
      total = 0;
      const add = (points: Point[], rule?: Rule, side?: 0 | 1) => {
        const length = routeLength(points);
        if (!length || !routeClear(points, obstacles)) return false;
        legs.push({ points, rule, side, start: total, length });
        total += length;
        point = points[points.length - 1];
        return true;
      };
      let side: 0 | 1 = 0;
      for (const rule of rules) {
        // A short rule inside a two-column section cannot join both page margins
        // without drawing through the adjacent column (e.g. Languages on the CV).
        if (rule.left > 1 || rule.right < box.width - 1) continue;
        if (!hasRightMargin || rule.y < point.y + height) continue;
        const crossing = ruleCrossing(left, right, rule.y, rule.text, width, height, obstacles);
        if (!crossing) continue;
        if (side === 1) crossing.reverse();
        const start = crossing[0];
        if (!add([point, start])) continue;
        if (add(crossing, rule, side)) side = side === 0 ? 1 : 0;
      }
      add([point, { x: point.x, y: Math.max(point.y, main.offsetHeight - halfH - 12) }]);
      // Short and empty pages still have an explicit safe initial position.
      if (!legs.length && routeClear([point], obstacles))
        legs.push({ points: [point], start: 0, length: 0 });
    };

    const positionAt = (d: number): Point => {
      const leg = legs.find((l) => d <= l.start + l.length) ?? legs[legs.length - 1];
      return leg
        ? pointAt(leg.points, leg.length ? (d - leg.start) / leg.length : 0)
        : { x: -32, y: 4 + halfH };
    };

    const buildSideLines = () => {
      sideLinesRoot.replaceChildren();
      sideLines = [];
      sideCorners = [];
      const radius = 10;
      const ns = 'http://www.w3.org/2000/svg';
      const corners = document.createElementNS(ns, 'svg');
      corners.classList.add('rp-side-corners');
      corners.setAttribute('width', '1');
      corners.setAttribute('height', '1');
      sideLinesRoot.appendChild(corners);
      for (let i = 0; i < legs.length; i++) {
        const leg = legs[i];
        if (leg.rule || leg.points.length !== 2 || !leg.length) continue;
        const [a, b] = leg.points;
        if (Math.abs(a.x - b.x) > 0.1 || (a.x >= 0 && a.x <= box.width)) continue;
        const el = document.createElement('span');
        el.className = 'rp-side-line';
        el.style.left = `${a.x}px`;
        sideLinesRoot.appendChild(el);
        sideLines.push({
          leg,
          el,
          trimStart: legs[i - 1]?.rule ? radius : 0,
          trimEnd: legs[i + 1]?.rule ? radius : 0,
        });
      }
      const distanceAtX = (leg: Leg, x: number) => {
        let length = 0;
        for (let i = 1; i < leg.points.length; i++) {
          const a = leg.points[i - 1];
          const b = leg.points[i];
          if (a.x !== b.x && x >= Math.min(a.x, b.x) && x <= Math.max(a.x, b.x)) {
            return leg.start + length + distance(a, b) * ((x - a.x) / (b.x - a.x));
          }
          length += distance(a, b);
        }
        return leg.start;
      };
      const addCorner = (d: string, start: number, end: number) => {
        const path = document.createElementNS(ns, 'path');
        path.classList.add('rp-side-corner');
        path.setAttribute('d', d);
        corners.appendChild(path);
        const length = path.getTotalLength();
        path.style.strokeDasharray = `${length}`;
        path.style.strokeDashoffset = `${length}`;
        path.style.visibility = 'hidden';
        sideCorners.push({ el: path, length, start, end });
      };
      for (const leg of legs) {
        if (!leg.rule) continue;
        const { rule } = leg;
        // These short connectors stay strictly OUTSIDE the content column.
        // They stop exactly at the existing border's endpoints; no doubled line.
        const y = rule.y - 0.5;
        const startX = leg.points[0].x;
        const endX = leg.points.at(-1)!.x;
        const entryEdge = leg.side === 0 ? rule.left : rule.right;
        const exitEdge = leg.side === 0 ? rule.right : rule.left;
        const intoRule = entryEdge > startX ? 1 : -1;
        const intoMargin = endX > exitEdge ? 1 : -1;
        addCorner(
          `M${startX},${y - radius} Q${startX},${y} ${startX + intoRule * radius},${y} L${entryEdge},${y}`,
          leg.start - radius,
          distanceAtX(leg, entryEdge),
        );
        addCorner(
          `M${exitEdge},${y} L${endX - intoMargin * radius},${y} Q${endX},${y} ${endX},${y + radius}`,
          distanceAtX(leg, exitEdge),
          leg.start + leg.length + radius,
        );
      }
    };

    // Colour the existing bottom border, never a new SVG path or pseudo-element.
    const paint = () => {
      for (const leg of legs) {
        if (!leg.rule) continue;
        const { rule } = leg;
        const fraction = Math.max(0, Math.min(1, (cursor.d - leg.start) / leg.length));
        const x = pointAt(leg.points, fraction).x;
        const amount = Math.max(
          0,
          Math.min(100, ((x - rule.left) / (rule.right - rule.left)) * 100),
        );
        const a = fraction <= 0 ? 0 : leg.side === 0 ? 0 : amount;
        const b = fraction <= 0 ? 0 : leg.side === 0 ? amount : 100;
        rule.el.style.setProperty('--robot-start', `${a}%`);
        rule.el.style.setProperty('--robot-end', `${b}%`);
      }
      // Persistent side marks, driven by the same progress as the robot. They
      // shrink on the reverse journey and are empty again at the page start.
      for (const { leg, el, trimStart, trimEnd } of sideLines) {
        const [a, b] = leg.points;
        const fraction = Math.max(0, Math.min(1, (cursor.d - leg.start) / leg.length));
        const endY = a.y + (b.y - a.y) * fraction;
        const top = a.y + halfH + 0.5 + trimStart;
        const bottom = Math.min(endY, b.y - trimEnd) + halfH + 0.5;
        el.style.top = `${top}px`;
        el.style.height = `${Math.max(0, bottom - top)}px`;
      }
      for (const corner of sideCorners) {
        const fraction = Math.max(
          0,
          Math.min(1, (cursor.d - corner.start) / Math.max(1, corner.end - corner.start)),
        );
        corner.el.style.strokeDashoffset = `${corner.length * (1 - fraction)}`;
        corner.el.style.visibility = fraction > 0 ? 'visible' : 'hidden';
      }
    };

    const render = () => {
      const p = positionAt(cursor.d);
      if (!routeClear([p], obstacles)) return;
      const dx = current ? p.x - current.x : 0;
      const delta = current ? distance(p, current) : 0;
      if (Math.abs(dx) > 0.1) gsap.set(art, { scaleX: dx < 0 ? -1 : 1 });
      if (moving && delta > 0.1) {
        wheel += delta * (dx < 0 ? -1 : 1) * 7;
        gsap.set(q('.rp-wheel'), { rotation: wheel });
        walk?.play();
        spin?.play();
      }
      current = p;
      gsap.set(robot, { x: p.x - halfW, y: p.y - halfH });
      layer.dataset.robotState = mode;
      paint();
    };

    // Live measurements also protect against font swaps, open accordions and gestures.
    const safety = () => {
      if (!current) return;
      const r = art.getBoundingClientRect();
      const intersects = (b: DOMRect) =>
        b.width &&
        b.height &&
        r.left < b.right + 1 &&
        r.right > b.left - 1 &&
        r.top < b.bottom + 1 &&
        r.bottom > b.top - 1;
      const hit =
        controls.some((el) => intersects(el.getBoundingClientRect())) ||
        ranges.some((range) => [...range.getClientRects()].some(intersects));
      const nav = document.querySelector('body > header')?.getBoundingClientRect().bottom ?? 0;
      robot.style.visibility =
        hit || r.top < nav + 4 || r.left < 2 || r.right > innerWidth - 2 ? 'hidden' : 'visible';
    };

    const scrollTarget = () => {
      const max = Math.max(0, document.documentElement.scrollHeight - innerHeight);
      if (max < 2 || !legs.length || scrollY < 1) return 0;
      // Follow the visible section, not the normalized length of a winding route.
      // Horizontal crossings get their own short scroll interval centred on the rule.
      const mainTop = main.getBoundingClientRect().top;
      const startY = 4 + halfH;
      const arrival = Math.min(1, scrollY / Math.min(180, max));
      const visibleY = startY + (innerHeight * 0.46 - mainTop - startY) * arrival;
      let beforeY = legs[0].points[0].y;
      let beforeD = 0;
      const crosses = legs.filter((leg) => leg.rule);
      for (let i = 0; i < crosses.length; i++) {
        const leg = crosses[i];
        const y = leg.rule!.y - halfH - 1;
        const previous = i ? crosses[i - 1].rule!.y : 0;
        const next = crosses[i + 1]?.rule?.y ?? main.offsetHeight;
        const band = Math.max(12, Math.min(90, (y - previous) / 4, (next - y) / 4));
        if (visibleY < y - band) {
          const t = Math.max(
            0,
            Math.min(1, (visibleY - beforeY) / Math.max(1, y - band - beforeY)),
          );
          return beforeD + (leg.start - beforeD) * t;
        }
        if (visibleY <= y + band)
          return leg.start + leg.length * ((visibleY - y + band) / (2 * band));
        beforeD = leg.start + leg.length;
        beforeY = y + band;
      }
      const endY = legs[legs.length - 1].points.at(-1)!.y;
      const t = Math.max(0, Math.min(1, (visibleY - beforeY) / Math.max(1, endY - beforeY)));
      return beforeD + (total - beforeD) * t;
    };
    const go = (d: number, done?: () => void, followScroll = false) => {
      tween?.kill();
      greet.pause(0);
      moving = true;
      tween = gsap.to(cursor, {
        d,
        // Scroll events must catch up promptly: restarting a slow sine-in tween
        // on every wheel tick stranded the robot above the visible section.
        duration: followScroll ? 0.48 : Math.max(0.65, Math.min(4, Math.abs(d - cursor.d) / 210)),
        ease: followScroll ? 'power3.out' : 'sine.inOut',
        onUpdate: render,
        onComplete: () => {
          stopParts();
          done?.();
        },
      });
    };

    // Park just after the words, standing on the original rule. This point must
    // belong to its crossing; it cannot be reached by an arbitrary detour.
    const dockDistance = (leg: Leg): number | null => {
      if (!leg.rule) return null;
      // Land beyond the rounded corner, on the flat part of the existing rule.
      const x = leg.rule.text.right + halfW + 24;
      const y = leg.rule.y - halfH - 1;
      let length = 0;
      for (let i = 1; i < leg.points.length; i++) {
        const a = leg.points[i - 1];
        const b = leg.points[i];
        if (
          Math.abs(a.y - y) < 0.1 &&
          Math.abs(b.y - y) < 0.1 &&
          x >= Math.min(a.x, b.x) &&
          x <= Math.max(a.x, b.x)
        )
          return leg.start + length + Math.abs(x - a.x);
        length += distance(a, b);
      }
      return null;
    };

    const finishGreeting = gsap
      .delayedCall(2.5, () => {
        if (!chosenLeg) return;
        mode = 'return';
        // Complete this very crossing to change side; never invent a return route.
        go(chosenLeg.start + chosenLeg.length, () => {
          mode = 'scroll';
          layer.dataset.robotState = mode;
        });
      })
      .pause();
    const visit = () => {
      if (!current || mode !== 'scroll' || idleUsed) return;
      idleUsed = true;
      const mb = main.getBoundingClientRect();
      const reachable = legs
        .filter((l) => l.rule && l.rule.y + mb.top > 110 && l.rule.y + mb.top < innerHeight - 40)
        .map((l) => ({ leg: l, d: dockDistance(l) }))
        .filter((entry): entry is { leg: Leg; d: number } => entry.d !== null)
        .sort((a, b) => Math.abs(a.d - cursor.d) - Math.abs(b.d - cursor.d));
      const next = reachable[0];
      if (!next) {
        greet.restart();
        return;
      }
      chosenLeg = next.leg;
      mode = 'visit';
      go(next.d, () => {
        mode = 'hold';
        layer.dataset.robotState = mode;
        greet.restart();
        finishGreeting.restart(true);
      });
    };
    const pauseTimer = gsap.delayedCall(6, visit).pause();

    const build = () => {
      if (disposed) return;
      tween?.kill();
      finishGreeting.pause();
      greet.pause(0);
      stopParts();
      resetPaint();
      measure();
      buildLegs();
      buildSideLines();
      mode = 'scroll';
      cursor.d = scrollTarget();
      render();
      safety();
      idleUsed = false;
      pauseTimer.restart(true);
    };
    const onScroll = () => {
      finishGreeting.pause();
      pauseTimer.restart(true);
      idleUsed = false;
      mode = mode === 'scroll' ? 'scroll' : 'return';
      go(
        scrollTarget(),
        () => {
          mode = 'scroll';
          layer.dataset.robotState = mode;
        },
        true,
      );
    };
    const onActivity = () => pauseTimer.restart(true);
    const onResize = () => {
      clearTimeout(rebuildTimer);
      rebuildTimer = window.setTimeout(build, 120);
    };
    const onHover = () => {
      if (!moving) greet.restart();
    };
    const onTitleHover = (event: Event) => {
      if ((event.target as Element).closest('.section-title') && !moving) greet.restart();
    };

    gsap.ticker.add(safety);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    window.addEventListener('pointermove', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity);
    window.addEventListener('load', onResize, { once: true });
    robot.addEventListener('mouseenter', onHover);
    robot.addEventListener('click', onHover);
    main.addEventListener('mouseover', onTitleHover);
    const observer = new ResizeObserver(onResize);
    observer.observe(main);
    void document.fonts.ready.then(onResize);
    const afterIntro = gsap.delayedCall(1.5, build);
    build();

    return () => {
      disposed = true;
      clearTimeout(rebuildTimer);
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onActivity);
      window.removeEventListener('keydown', onActivity);
      window.removeEventListener('load', onResize);
      robot.removeEventListener('mouseenter', onHover);
      robot.removeEventListener('click', onHover);
      main.removeEventListener('mouseover', onTitleHover);
      gsap.ticker.remove(safety);
      [tween, walk, spin, greet, finishGreeting, pauseTimer, afterIntro].forEach((animation) =>
        animation?.kill(),
      );
      sideLinesRoot.replaceChildren();
      robot.style.visibility = 'hidden';
      resetPaint();
    };
  });
}

/** Geometry shared by the decorative robot controller and its regression tests. */
export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function inflate(rect: Rect, x: number, y: number): Rect {
  return {
    left: rect.left - x,
    right: rect.right + x,
    top: rect.top - y,
    bottom: rect.bottom + y,
  };
}

/** Segment/rectangle intersection (including boundaries). */
export function segmentClear(a: Point, b: Point, obstacles: Rect[]): boolean {
  return obstacles.every((r) => {
    let lo = 0;
    let hi = 1;
    for (const [origin, delta, min, max] of [
      [a.x, b.x - a.x, r.left, r.right],
      [a.y, b.y - a.y, r.top, r.bottom],
    ]) {
      if (Math.abs(delta) < 0.0001) {
        if (origin < min || origin > max) return true;
      } else {
        const t0 = (min - origin) / delta;
        const t1 = (max - origin) / delta;
        lo = Math.max(lo, Math.min(t0, t1));
        hi = Math.min(hi, Math.max(t0, t1));
        if (lo > hi) return true;
      }
    }
    return false;
  });
}

export function routeClear(points: Point[], obstacles: Rect[]): boolean {
  return (
    points.length > 0 &&
    points.every((p, i) => segmentClear(points[Math.max(0, i - 1)], p, obstacles))
  );
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function routeLength(points: Point[]): number {
  return points.reduce((sum, p, i) => sum + (i ? distance(points[i - 1], p) : 0), 0);
}

export function pointAt(points: Point[], progress: number): Point {
  let remaining = routeLength(points) * Math.max(0, Math.min(1, progress));
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const length = distance(a, b);
    if (length && remaining <= length) {
      const t = remaining / length;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    remaining -= length;
  }
  return points[points.length - 1] ?? { x: 0, y: 0 };
}

/** Small rounded corners, only used if the resulting route remains collision-free. */
export function rounded(points: Point[], obstacles: Rect[]): Point[] {
  if (points.length < 3) return points;
  const result = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1];
    const b = points[i];
    const c = points[i + 1];
    const radius = Math.min(10, distance(a, b) / 3, distance(b, c) / 3);
    if (!radius) continue;
    const p = {
      x: b.x + ((a.x - b.x) * radius) / distance(a, b),
      y: b.y + ((a.y - b.y) * radius) / distance(a, b),
    };
    const q = {
      x: b.x + ((c.x - b.x) * radius) / distance(b, c),
      y: b.y + ((c.y - b.y) * radius) / distance(b, c),
    };
    result.push(p);
    for (let step = 1; step <= 8; step++) {
      const t = step / 8;
      result.push({
        x: (1 - t) ** 2 * p.x + 2 * (1 - t) * t * b.x + t ** 2 * q.x,
        y: (1 - t) ** 2 * p.y + 2 * (1 - t) * t * b.y + t ** 2 * q.y,
      });
    }
  }
  result.push(points[points.length - 1]);
  return routeClear(result, obstacles) ? result : points;
}

/**
 * The ONLY horizontal crossing allowed: the existing rule under a section title.
 * The robot lifts over the words, lands just after them, then walks on that rule.
 * There is no search for alternative bands and no separately drawn path.
 */
export function ruleCrossing(
  left: number,
  right: number,
  lineY: number,
  title: Rect,
  width: number,
  height: number,
  obstacles: Rect[],
): Point[] | null {
  const y = lineY - height / 2 - 1;
  const direct = [
    { x: left, y },
    { x: right, y },
  ];
  if (routeClear(direct, obstacles)) return direct;
  const above = title.top - height / 2 - 5;
  const landingX = title.right + width / 2 + 10;
  if (landingX >= right - 4) return null;
  const points = [
    { x: left, y },
    { x: left, y: above },
    { x: landingX, y: above },
    { x: landingX, y },
    { x: right, y },
  ];
  return routeClear(points, obstacles) ? rounded(points, obstacles) : null;
}

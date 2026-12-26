import { describe, expect, it } from 'vitest';

import { inflate, pointAt, routeClear, ruleCrossing, segmentClear } from './robot-motion';

describe('robot on existing title rules', () => {
  const text = { left: 0, right: 180, top: 50, bottom: 80 };
  const obstacles = [inflate(text, 18, 24)];

  it('rejects segments through text in any direction', () => {
    expect(segmentClear({ x: -40, y: 65 }, { x: 230, y: 65 }, obstacles)).toBe(false);
    expect(segmentClear({ x: 60, y: 0 }, { x: 60, y: 120 }, obstacles)).toBe(false);
    expect(segmentClear({ x: -40, y: 0 }, { x: 230, y: 120 }, obstacles)).toBe(false);
  });

  it('initializes a short-page companion away from the title origin', () => {
    const start = { x: -32, y: 45 };
    expect(pointAt([start], 0)).toEqual(start);
    expect(routeClear([start], obstacles)).toBe(true);
  });

  it('lands on the existing rule after jumping over the title words', () => {
    const route = ruleCrossing(-32, 250, 98, text, 28, 39, obstacles)!;
    expect(route).not.toBeNull();
    expect(routeClear(route, obstacles)).toBe(true);
    expect(route[0]).toEqual({ x: -32, y: 77.5 });
    expect(route.at(-1)).toEqual({ x: 250, y: 77.5 });
    for (let i = 0; i <= 100; i++)
      expect(routeClear([pointAt(route, i / 100)], obstacles)).toBe(true);
    expect(routeClear([...route].reverse(), obstacles)).toBe(true);
  });

  it('stays in the margin if the preceding content blocks the jump', () => {
    const previous = { left: -20, right: 220, top: -25, bottom: 35 };
    expect(
      ruleCrossing(-32, 250, 98, text, 28, 39, [...obstacles, inflate(previous, 18, 24)]),
    ).toBeNull();
  });

  it('does not force a landing when a title fills the whole line', () => {
    expect(ruleCrossing(-32, 200, 98, text, 28, 39, obstacles)).toBeNull();
  });
});

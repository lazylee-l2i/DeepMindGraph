import { describe, expect, it } from 'vitest';
import type { NodeBox } from '../core';
import { CORNERS, resizeRect, type CenterRect } from './resize';

const start: CenterRect = { x: 100, y: 50, w: 120, h: 60 };
/** Stand-in for text measuring: at least 52 wide; narrow boxes wrap to a taller minimum. */
const measure = (b: NodeBox): NodeBox => ({ w: Math.max(52, b.w), h: Math.max(b.h, b.w < 100 ? 80 : 36) });
const anchor = (r: CenterRect, c: string) => [
  c.endsWith('e') ? r.x - r.w / 2 : r.x + r.w / 2,
  c.startsWith('s') ? r.y - r.h / 2 : r.y + r.h / 2,
];

describe('resizeRect', () => {
  it.each(CORNERS)('keeps the corner opposite %s fixed, growing, shrinking and past the limits', (c) => {
    for (const [dx, dy] of [[40, 30], [-40, -30], [-900, -900], [900, 900]] as const) {
      expect(anchor(resizeRect(start, c, dx, dy, measure).rect, c)).toEqual(anchor(start, c));
    }
  });

  it('follows the pointer outward for each corner and respects text minimums', () => {
    expect(resizeRect(start, 'se', 40, 30, measure).box).toEqual({ w: 160, h: 90 });
    expect(resizeRect(start, 'nw', -40, -30, measure).box).toEqual({ w: 160, h: 90 });
    expect(resizeRect(start, 'se', -900, -900, measure).box).toEqual({ w: 52, h: 80 });
    expect(resizeRect(start, 'ne', 900, -900, measure).box).toEqual({ w: 640, h: 480 });
  });
});

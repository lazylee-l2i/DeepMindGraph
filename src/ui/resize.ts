import { BOX_LIMITS } from '../core';
import type { NodeBox } from '../core';

export type Corner = 'nw' | 'ne' | 'sw' | 'se';
export const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se'];

/** Center-based rectangle in layout coordinates. */
export interface CenterRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

/**
 * Rect and stored box after moving `corner` of `start` by (dx, dy) with the opposite corner fixed.
 * `measure` gives the rendered size of a box (text minimums included), so the anchor holds even
 * when a limit is hit or wrapping forces extra height.
 */
export function resizeRect(
  start: CenterRect,
  corner: Corner,
  dx: number,
  dy: number,
  measure: (box: NodeBox) => NodeBox,
): { rect: CenterRect; box: NodeBox } {
  const sx = corner.endsWith('e') ? 1 : -1;
  const sy = corner.startsWith('s') ? 1 : -1;
  const { minW, maxW, minH, maxH } = BOX_LIMITS;
  const size = measure({ w: clamp(start.w + sx * dx, minW, maxW), h: clamp(start.h + sy * dy, minH, maxH) });
  const rect = {
    x: start.x + (sx * (size.w - start.w)) / 2,
    y: start.y + (sy * (size.h - start.h)) / 2,
    w: size.w,
    h: size.h,
  };
  return { rect, box: { w: clamp(size.w, minW, maxW), h: clamp(size.h, minH, maxH) } };
}

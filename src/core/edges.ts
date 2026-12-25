import type { LayoutNode } from './types';

/** Center-based rectangle. */
export type Rect = { x: number; y: number; w: number; h: number };

const f = (n: number) => String(Math.round(n * 100) / 100);

/** `side` is the child's side. Cubic bezier with tangents along the travel axis. */
export function edgePath(from: Rect, to: Rect, side: LayoutNode['side']): string {
  let x1: number, y1: number, x2: number, y2: number;
  let c1x: number, c1y: number, c2x: number, c2y: number;
  if (side === 'down') {
    // Org-chart connector: down, across a shared bus (depends only on the child's row), down.
    const ax = from.x;
    const ay = from.y + from.h / 2;
    const bx = to.x;
    const by = to.y - to.h / 2;
    if (Math.abs(bx - ax) < 1) return `M ${f(ax)} ${f(ay)} L ${f(bx)} ${f(by)}`;
    const ym = ay + (to.y - 12 - ay) / 2;
    const s = bx > ax ? 1 : -1;
    const r = Math.max(0, Math.min(8, Math.abs(bx - ax) / 2, ym - ay, by - ym));
    return [
      `M ${f(ax)} ${f(ay)}`,
      `L ${f(ax)} ${f(ym - r)}`,
      `Q ${f(ax)} ${f(ym)} ${f(ax + s * r)} ${f(ym)}`,
      `L ${f(bx - s * r)} ${f(ym)}`,
      `Q ${f(bx)} ${f(ym)} ${f(bx)} ${f(ym + r)}`,
      `L ${f(bx)} ${f(by)}`,
    ].join(' ');
  } else {
    const dir = side === 'left' ? -1 : 1;
    x1 = from.x + (dir * from.w) / 2;
    y1 = from.y;
    x2 = to.x - (dir * to.w) / 2;
    y2 = to.y;
    const dx = (x2 - x1) / 2;
    [c1x, c1y, c2x, c2y] = [x1 + dx, y1, x2 - dx, y2];
  }
  return `M ${f(x1)} ${f(y1)} C ${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(x2)} ${f(y2)}`;
}

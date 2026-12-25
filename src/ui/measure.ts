import type { MeasureFn, MindNode, NodeBox, ViewMode } from '../core';
import { FONT_FAMILY, PLACEHOLDER, maxContentW, metricsFor, type Metrics } from './nodeStyle';
import { wrap, type Wrapped } from './wrap';

let ctx: CanvasRenderingContext2D | null = null;
const cache = new Map<string, NodeBox>();
const wrapCache = new Map<string, Wrapped & { width: number }>();

function getCtx(): CanvasRenderingContext2D {
  if (!ctx) ctx = document.createElement('canvas').getContext('2d')!;
  return ctx;
}

export function fontOf(m: Pick<Metrics, 'weight' | 'fontPx'>): string {
  return `${m.weight} ${m.fontPx}px ${FONT_FAMILY}`;
}

export function clearMeasureCache(): void {
  cache.clear();
  wrapCache.clear();
}

/** Extra width beyond the measured text, so rounding never makes a line touch the padding. */
const SLACK = 3;

/** Outer width of a manually resized node (the text size still sets a minimum). */
const boxWidth = (box: NodeBox, m: Metrics) => Math.max(m.minW, box.w);

/** Width available to the label. */
export function wrapWidth(node: MindNode, depth: number, view: ViewMode): number {
  if (!node.box) return maxContentW(view, depth);
  const m = metricsFor(depth, node.size);
  return boxWidth(node.box, m) - 2 * m.padX - SLACK;
}

/**
 * Lines of a node's label (of the placeholder when empty). Cached, so the same node gives the same
 * object until its text, width or the fonts change.
 */
export function wrapLabel(node: MindNode, depth: number, maxW: number): Wrapped & { width: number } {
  const key = `${depth}|${maxW}|${node.size}|${node.text}`;
  let r = wrapCache.get(key);
  if (!r) {
    const c = getCtx();
    c.font = fontOf(metricsFor(depth, node.size));
    const widthOf = (s: string) => c.measureText(s).width;
    const wrapped = wrap(node.text || PLACEHOLDER, maxW, widthOf);
    r = { ...wrapped, width: Math.max(0, ...wrapped.lines.map(widthOf)) };
    wrapCache.set(key, r);
  }
  return r;
}

export function createMeasure(view: ViewMode): MeasureFn {
  return (node, depth) => measureNode(node, depth, wrapWidth(node, depth, view));
}

function measureNode(node: MindNode, depth: number, maxW: number): NodeBox {
  const { box } = node;
  const key = `${depth}|${maxW}|${box ? `${box.w}x${box.h}` : ''}|${node.size}|${node.text}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const m = metricsFor(depth, node.size);
  const r = wrapLabel(node, depth, maxW);
  const textH = r.lines.length * m.lineH + 2 * m.padY;
  const size = box
    ? { w: boxWidth(box, m), h: Math.max(box.h, textH) }
    : { w: Math.max(m.minW, Math.ceil(r.width) + SLACK + 2 * m.padX), h: textH };
  cache.set(key, size);
  return size;
}

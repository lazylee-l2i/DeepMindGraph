import type { CSSProperties } from 'react';
import type { NodeSize, ViewMode } from '../core';
import { branchColor, readableTextColor } from '../core';

export const FONT_FAMILY =
  '"Pretendard Variable", Pretendard, -apple-system, "Segoe UI", "Malgun Gothic", sans-serif';
export const SIZE_SCALE: Record<NodeSize, number> = { s: 0.86, m: 1, l: 1.22 };
export const MAX_CONTENT_W = 260;
export const PLACEHOLDER = '빈 노드';

/** Wrap width of a label. The tree view wraps deeper nodes earlier to save horizontal space. */
export function maxContentW(view: ViewMode, depth: number): number {
  return view === 'tree' && depth >= 2 ? 180 : MAX_CONTENT_W;
}

export interface Metrics {
  fontPx: number;
  weight: number;
  lineH: number;
  padX: number;
  padY: number;
  radius: number;
  minW: number;
}

export function metricsFor(depth: number, size: NodeSize): Metrics {
  const sc = SIZE_SCALE[size];
  const b =
    depth === 0
      ? { font: 18, weight: 650, padX: 26, padY: 14, radius: 999, minW: 104 }
      : depth === 1
        ? { font: 15, weight: 600, padX: 16, padY: 10, radius: 12, minW: 64 }
        : { font: 14, weight: 500, padX: 12, padY: 8, radius: 8, minW: 52 };
  const fontPx = Math.round(b.font * sc * 10) / 10;
  return {
    fontPx,
    weight: b.weight,
    lineH: Math.round(fontPx * 1.4),
    padX: Math.round(b.padX * sc),
    padY: Math.round(b.padY * sc),
    radius: b.radius,
    minW: Math.round(b.minW * sc),
  };
}

export interface Palette {
  /** mix `a` at pct% into `b` */
  mix(a: string, b: string, pct: number): string;
  ink: string;
  inkText: string;
  surface: string;
  border: string;
  text: string;
}

export const DOM_PALETTE: Palette = {
  mix: (a, b, pct) => `color-mix(in srgb, ${a} ${pct}%, ${b})`,
  ink: 'var(--ink)',
  inkText: 'var(--ink-text)',
  surface: 'var(--surface)',
  border: 'var(--border)',
  text: 'var(--text)',
};

export interface Paint {
  fill: string;
  text: string;
  stroke: string | null;
  strokeW: number;
  bottom: string | null;
}

export function paintFor(depth: number, branch: number, custom: string | null, p: Palette): Paint {
  if (custom) {
    return {
      fill: custom,
      text: readableTextColor(custom),
      stroke: p.mix('#000000', custom, 16),
      strokeW: 1,
      bottom: null,
    };
  }
  if (depth === 0) {
    return { fill: p.ink, text: p.inkText, stroke: null, strokeW: 0, bottom: null };
  }
  const bc = branchColor(Math.max(0, branch));
  if (depth === 1) {
    return { fill: p.mix(bc, p.surface, 14), text: p.text, stroke: bc, strokeW: 1.5, bottom: null };
  }
  return { fill: p.surface, text: p.text, stroke: p.border, strokeW: 1, bottom: bc };
}

export function boxShadowOf(paint: Paint): string {
  const parts: string[] = [];
  if (paint.bottom) parts.push(`inset 0 -2px 0 ${paint.bottom}`);
  if (paint.stroke) parts.push(`inset 0 0 0 ${paint.strokeW}px ${paint.stroke}`);
  return parts.length ? parts.join(', ') : 'none';
}

export function bodyStyle(depth: number, branch: number, size: NodeSize, custom: string | null): CSSProperties {
  const m = metricsFor(depth, size);
  const paint = paintFor(depth, branch, custom, DOM_PALETTE);
  return {
    fontSize: m.fontPx,
    fontWeight: m.weight,
    lineHeight: `${m.lineH}px`,
    padding: `${m.padY}px ${m.padX}px`,
    borderRadius: m.radius,
    background: paint.fill,
    color: paint.text,
    boxShadow: boxShadowOf(paint),
    ['--r' as string]: `${m.radius}px`,
    ['--branch' as string]: depth === 0 ? 'var(--accent)' : branchColor(Math.max(0, branch)),
  };
}

export function edgeWidth(childDepth: number): number {
  return childDepth <= 1 ? 3 : childDepth === 2 ? 2 : 1.5;
}

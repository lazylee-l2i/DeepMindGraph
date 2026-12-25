import type { Layout, MindDoc, ViewMode } from '../core';
import { computeLayout, edgePath } from '../core';
import { branchColor } from '../core';
import { slotOf } from './branchSlots';
import { drawSide } from './drawSide';
import { createMeasure, fontOf, wrapLabel, wrapWidth } from './measure';
import { FONT_FAMILY, edgeWidth, metricsFor, paintFor, type Palette } from './nodeStyle';

const BG = '#F6F6F3';
const PAD = 48;

function hexToRgb(h: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(h);
  const v = m ? parseInt(m[1]!, 16) : 0;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
function mixHex(a: string, b: string, pct: number): string {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  const c = A.map((x, i) => Math.round((x * pct) / 100 + B[i]! * (1 - pct / 100)));
  return `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}
export const LIGHT: Palette = {
  mix: mixHex,
  ink: '#1C1C1A',
  inkText: '#EDEDEA',
  surface: '#FFFFFF',
  border: '#E6E4DF',
  text: '#1C1C1A',
};

/** Layout for the entire map: every branch expanded. */
export function fullLayout(doc: MindDoc, view: ViewMode): Layout {
  const nodes: MindDoc['nodes'] = {};
  for (const [id, n] of Object.entries(doc.nodes)) nodes[id] = { ...n, collapsed: false };
  return computeLayout({ ...doc, nodes }, view, createMeasure(view));
}

interface SceneNode {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  fill: string;
  stroke: string | null;
  strokeW: number;
  bottom: string | null;
  color: string;
  font: string;
  fontPx: number;
  weight: number;
  lineH: number;
  /** Top of the first line, relative to the node's top: the text block is centered. */
  textTop: number;
  lines: string[];
}
interface Scene {
  w: number;
  h: number;
  ox: number;
  oy: number;
  edges: { d: string; color: string; width: number }[];
  nodes: SceneNode[];
}

function buildScene(doc: MindDoc, layout: Layout): Scene {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  const nodes: SceneNode[] = [];
  for (const id of layout.order) {
    const l = layout.nodes[id]!;
    const n = doc.nodes[id]!;
    x0 = Math.min(x0, l.x - l.w / 2);
    y0 = Math.min(y0, l.y - l.h / 2);
    x1 = Math.max(x1, l.x + l.w / 2);
    y1 = Math.max(y1, l.y + l.h / 2);
    const m = metricsFor(l.depth, n.size);
    const paint = paintFor(l.depth, slotOf(doc, l.branch), n.color, LIGHT);
    const lines = n.text === '' ? [''] : wrapLabel(n, l.depth, wrapWidth(n, l.depth, layout.view)).lines;
    nodes.push({
      x: l.x,
      y: l.y,
      w: l.w,
      h: l.h,
      r: Math.min(m.radius, l.h / 2, l.w / 2),
      fill: paint.fill,
      stroke: paint.stroke,
      strokeW: paint.strokeW,
      bottom: paint.bottom,
      color: paint.text,
      font: fontOf(m),
      fontPx: m.fontPx,
      weight: m.weight,
      lineH: m.lineH,
      textTop: (l.h - lines.length * m.lineH) / 2,
      lines,
    });
  }
  const edges = layout.edges.map((e) => {
    const a = layout.nodes[e.from]!;
    const b = layout.nodes[e.to]!;
    return {
      d: edgePath({ x: a.x, y: a.y, w: a.w, h: a.h }, { x: b.x, y: b.y, w: b.w, h: b.h }, drawSide(b.side, a.x, b.x, doc.layoutMode === 'free')),
      color: branchColor(Math.max(0, slotOf(doc, b.branch))),
      width: edgeWidth(b.depth),
    };
  });
  if (!isFinite(x0)) {
    x0 = y0 = 0;
    x1 = y1 = 1;
  }
  return { w: Math.ceil(x1 - x0 + PAD * 2), h: Math.ceil(y1 - y0 + PAD * 2), ox: PAD - x0, oy: PAD - y0, edges, nodes };
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function buildSvg(doc: MindDoc, layout: Layout): string {
  const s = buildScene(doc, layout);
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${s.w}" height="${s.h}" viewBox="0 0 ${s.w} ${s.h}" font-family='${FONT_FAMILY.replace(/"/g, '&quot;')}'>`,
  );
  out.push(`<rect width="${s.w}" height="${s.h}" fill="${BG}"/>`);
  out.push(`<g transform="translate(${s.ox} ${s.oy})">`);
  for (const e of s.edges)
    out.push(`<path d="${e.d}" fill="none" stroke="${e.color}" stroke-width="${e.width}" stroke-linecap="round"/>`);
  s.nodes.forEach((n, i) => {
    const l = n.x - n.w / 2;
    const t = n.y - n.h / 2;
    out.push(`<g>`);
    out.push(`<rect x="${l}" y="${t}" width="${n.w}" height="${n.h}" rx="${n.r}" fill="${n.fill}"/>`);
    if (n.bottom) {
      out.push(
        `<clipPath id="c${i}"><rect x="${l}" y="${t}" width="${n.w}" height="${n.h}" rx="${n.r}"/></clipPath>`,
        `<rect x="${l}" y="${t + n.h - 2}" width="${n.w}" height="2" fill="${n.bottom}" clip-path="url(#c${i})"/>`,
      );
    }
    if (n.stroke) {
      const h = n.strokeW / 2;
      out.push(
        `<rect x="${l + h}" y="${t + h}" width="${n.w - n.strokeW}" height="${n.h - n.strokeW}" rx="${Math.max(0, n.r - h)}" fill="none" stroke="${n.stroke}" stroke-width="${n.strokeW}"/>`,
      );
    }
    n.lines.forEach((line, k) => {
      if (!line) return;
      out.push(
        `<text x="${n.x}" y="${t + n.textTop + (k + 0.5) * n.lineH}" text-anchor="middle" dominant-baseline="central" font-size="${n.fontPx}" font-weight="${n.weight}" fill="${n.color}" xml:space="preserve">${esc(line)}</text>`,
      );
    });
    out.push(`</g>`);
  });
  out.push(`</g></svg>`);
  return out.join('\n');
}

export async function renderPng(doc: MindDoc, layout: Layout, scale = 2): Promise<Blob> {
  const s = buildScene(doc, layout);
  try {
    await Promise.all([400, 500, 600, 650].map((w) => document.fonts.load(`${w} 15px ${FONT_FAMILY}`, doc.title + '가나다')));
    await document.fonts.ready;
  } catch {
    /* fall back to whatever is available */
  }
  const cv = document.createElement('canvas');
  cv.width = s.w * scale;
  cv.height = s.h * scale;
  const ctx = cv.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, s.w, s.h);
  ctx.translate(s.ox, s.oy);
  ctx.lineCap = 'round';
  for (const e of s.edges) {
    ctx.strokeStyle = e.color;
    ctx.lineWidth = e.width;
    ctx.stroke(new Path2D(e.d));
  }
  for (const n of s.nodes) {
    const l = n.x - n.w / 2;
    const t = n.y - n.h / 2;
    ctx.beginPath();
    ctx.roundRect(l, t, n.w, n.h, n.r);
    ctx.fillStyle = n.fill;
    ctx.fill();
    if (n.bottom) {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = n.bottom;
      ctx.fillRect(l, t + n.h - 2, n.w, 2);
      ctx.restore();
    }
    if (n.stroke) {
      const h = n.strokeW / 2;
      ctx.beginPath();
      ctx.roundRect(l + h, t + h, n.w - n.strokeW, n.h - n.strokeW, Math.max(0, n.r - h));
      ctx.strokeStyle = n.stroke;
      ctx.lineWidth = n.strokeW;
      ctx.stroke();
    }
    ctx.font = n.font;
    ctx.fillStyle = n.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    n.lines.forEach((line, k) => ctx.fillText(line, n.x, t + n.textTop + (k + 0.5) * n.lineH));
  }
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('PNG 생성 실패'))), 'image/png'));
}

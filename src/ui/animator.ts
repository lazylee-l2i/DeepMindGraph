import { edgePath } from '../core';
import type { Layout, LayoutNode } from '../core';
import { drawSide } from './drawSide';
import type { CenterRect } from './resize';

/** 'shift' is the sort-style tween (slow, staggered) without pulsing every moved node. */
export type AnimKind = 'normal' | 'sort' | 'shift' | 'typing' | 'view' | 'instant';
const DUR: Record<AnimKind, number> = { normal: 260, sort: 650, shift: 650, typing: 110, view: 480, instant: 0 };
const STAGGER = 18;
const EXIT_DUR = 200;

interface Disp {
  x: number;
  y: number;
  w: number;
  h: number;
  s: number;
  o: number;
}
interface NodeTw {
  fx: number;
  fy: number;
  fs: number;
  fo: number;
  tx: number;
  ty: number;
  ts: number;
  to: number;
  delay: number;
  dur: number;
  pulse: boolean;
  exiting: boolean;
}
interface EdgeTw {
  fo: number;
  to: number;
  delay: number;
  dur: number;
  exiting: boolean;
}
export interface EdgeRec {
  key: string;
  from: string;
  to: string;
  side: LayoutNode['side'];
  branch: number;
  depth: number;
}

const ease = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Imperative tween engine: moves node and edge DOM elements without React re-rendering each frame. */
export class LayoutAnimator {
  nodeEls = new Map<string, HTMLElement>();
  edgeEls = new Map<string, SVGPathElement>();
  host: HTMLElement | null = null;
  followEl: HTMLElement | null = null;
  followId: string | null = null;
  /** Vertical padding of the followed editor, before centering. */
  followPadY = 0;
  onExit: () => void = () => {};
  onIdle: () => void = () => {};
  /** Free placement: edge sides follow actual positions. */
  free = false;

  /** Live, not yet committed displacement of a free-placement drag. */
  private drag: { ids: Set<string>; dx: number; dy: number } | null = null;

  /** Live, not yet committed rect of a node being resized. */
  private resize: { id: string; rect: CenterRect } | null = null;

  private disp = new Map<string, Disp>();
  private tw = new Map<string, NodeTw>();
  private edges = new Map<string, EdgeRec>();
  private eo = new Map<string, number>();
  private etw = new Map<string, EdgeTw>();
  private exitNodes = new Set<string>();
  private exitEdges = new Set<string>();
  private target: Layout | null = null;
  private t0 = 0;
  private raf = 0;
  private animating = false;

  registerNode = (id: string, el: HTMLElement | null) => {
    if (el) this.nodeEls.set(id, el);
    else this.nodeEls.delete(id);
  };
  registerEdge = (key: string, el: SVGPathElement | null) => {
    if (el) this.edgeEls.set(key, el);
    else this.edgeEls.delete(key);
  };

  exitSnapshot() {
    return {
      nodes: [...this.exitNodes],
      edges: [...this.exitEdges].map((k) => this.edges.get(k)!).filter(Boolean),
    };
  }

  setDrag(drag: { ids: Set<string>; dx: number; dy: number } | null) {
    this.drag = drag;
    this.apply();
  }

  /** Keeps the dragged nodes where they are so the following layout change does not tween them back. */
  commitDrag() {
    const g = this.drag;
    if (!g) return;
    this.drag = null;
    for (const id of g.ids) {
      const d = this.disp.get(id);
      if (d) {
        d.x += g.dx;
        d.y += g.dy;
      }
      const tw = this.tw.get(id);
      if (tw) {
        tw.fx += g.dx;
        tw.tx += g.dx;
        tw.fy += g.dy;
        tw.ty += g.dy;
      }
    }
  }

  setResize(resize: { id: string; rect: CenterRect } | null) {
    this.resize = resize;
    this.apply();
  }

  /** Makes the previewed rect current, so the following layout change tweens from it. */
  commitResize() {
    const r = this.resize;
    if (!r) return;
    this.resize = null;
    const d = this.disp.get(r.id);
    if (d) Object.assign(d, r.rect);
    this.tw.delete(r.id);
  }

  private pos(id: string): Disp | undefined {
    const d = this.disp.get(id);
    if (d && this.resize?.id === id) return { ...d, ...this.resize.rect };
    const g = this.drag;
    return d && g?.ids.has(id) ? { ...d, x: d.x + g.dx, y: d.y + g.dy } : d;
  }

  isAnimating() {
    return this.animating;
  }

  private setAnimating(b: boolean) {
    this.animating = b;
    if (this.host) this.host.dataset.animating = b ? 'true' : 'false';
  }

  /** Returns number of nodes whose target moved more than 1px. */
  setTarget(layout: Layout, kind: AnimKind, reduced: boolean, pulseId: string | null = null): { moved: number } {
    const prev = this.target;
    this.target = layout;
    const now = performance.now();
    this.t0 = now;
    const instant = reduced || kind === 'instant' || !prev;
    const dur = instant ? 0 : DUR[kind];
    const parentOf = new Map<string, string>();
    for (const e of layout.edges) parentOf.set(e.to, e.from);
    const stagger = Math.min(STAGGER, 700 / Math.max(1, layout.order.length));

    let moved = 0;
    let seq = 0;
    for (const id of layout.order) {
      const t = layout.nodes[id]!;
      const d = this.disp.get(id);
      const pt = prev?.nodes[id];
      if (pt && Math.hypot(pt.x - t.x, pt.y - t.y) > 1) moved++;
      let fx: number, fy: number, fs: number, fo: number;
      if (d) {
        ({ x: fx, y: fy, s: fs, o: fo } = d);
      } else {
        const pd = parentOf.has(id) ? this.disp.get(parentOf.get(id)!) : undefined;
        fx = pd ? pd.x : t.x;
        fy = pd ? pd.y : t.y;
        fs = 0.6;
        fo = 0;
      }
      this.exitNodes.delete(id);
      this.disp.set(id, { x: fx, y: fy, w: t.w, h: t.h, s: fs, o: fo });
      const dist = Math.hypot(fx - t.x, fy - t.y);
      const needs = dist > 0.5 || Math.abs(fs - 1) > 0.001 || Math.abs(fo - 1) > 0.001;
      if (needs && !instant) {
        this.tw.set(id, {
          fx,
          fy,
          fs,
          fo,
          tx: t.x,
          ty: t.y,
          ts: 1,
          to: 1,
          delay: kind === 'sort' || kind === 'shift' ? seq * stagger : 0,
          dur,
          pulse: (kind === 'sort' && dist > 1) || id === pulseId,
          exiting: false,
        });
        seq++;
      } else {
        this.disp.set(id, { x: t.x, y: t.y, w: t.w, h: t.h, s: 1, o: 1 });
        this.tw.delete(id);
        if (id === pulseId) this.pulse(id);
      }
    }
    // exiting nodes
    for (const [id, d] of [...this.disp]) {
      if (layout.nodes[id]) continue;
      if (instant) {
        this.disp.delete(id);
        this.tw.delete(id);
        this.exitNodes.delete(id);
        continue;
      }
      this.exitNodes.add(id);
      if (!this.tw.get(id)?.exiting) {
        this.tw.set(id, {
          fx: d.x,
          fy: d.y,
          fs: d.s,
          fo: d.o,
          tx: d.x,
          ty: d.y,
          ts: 0.92,
          to: 0,
          delay: 0,
          dur: EXIT_DUR,
          pulse: false,
          exiting: true,
        });
      }
    }
    // edges
    const newKeys = new Set<string>();
    for (const e of layout.edges) {
      const key = `${e.from}>${e.to}`;
      newKeys.add(key);
      const child = layout.nodes[e.to]!;
      const known = this.edges.has(key) && !this.exitEdges.has(key);
      this.edges.set(key, { key, from: e.from, to: e.to, side: child.side, branch: child.branch, depth: child.depth });
      this.exitEdges.delete(key);
      const cur = known || this.eo.has(key) ? (this.eo.get(key) ?? 1) : 0;
      if (cur >= 1 && !this.etw.has(key)) {
        this.eo.set(key, 1);
        continue;
      }
      if (instant) {
        this.eo.set(key, 1);
        this.etw.delete(key);
        continue;
      }
      const ctw = this.tw.get(e.to);
      this.eo.set(key, cur);
      this.etw.set(key, { fo: cur, to: 1, delay: ctw?.delay ?? 0, dur: ctw?.dur ?? dur, exiting: false });
    }
    for (const [key] of [...this.edges]) {
      if (newKeys.has(key)) continue;
      if (instant) {
        this.edges.delete(key);
        this.eo.delete(key);
        this.etw.delete(key);
        this.exitEdges.delete(key);
        continue;
      }
      this.exitEdges.add(key);
      if (!this.etw.get(key)?.exiting) {
        this.etw.set(key, { fo: this.eo.get(key) ?? 1, to: 0, delay: 0, dur: EXIT_DUR, exiting: true });
      }
    }

    this.apply();
    if (this.tw.size || this.etw.size) {
      if (!this.animating) this.setAnimating(true);
      if (!this.raf) this.raf = requestAnimationFrame(this.tick);
    } else if (this.animating) {
      this.setAnimating(false);
    }
    return { moved };
  }

  private tick = (now: number) => {
    this.raf = 0;
    let active = false;
    let exitChanged = false;
    for (const [id, tw] of this.tw) {
      const d = this.disp.get(id);
      if (!d) {
        this.tw.delete(id);
        continue;
      }
      const p = clamp01((now - this.t0 - tw.delay) / tw.dur);
      const e = p <= 0 ? 0 : ease(p);
      d.x = tw.fx + (tw.tx - tw.fx) * e;
      d.y = tw.fy + (tw.ty - tw.fy) * e;
      d.s = tw.fs + (tw.ts - tw.fs) * e;
      d.o = tw.fo + (tw.to - tw.fo) * e;
      if (p >= 1) {
        this.tw.delete(id);
        if (tw.exiting) {
          this.disp.delete(id);
          this.exitNodes.delete(id);
          exitChanged = true;
        } else if (tw.pulse) this.pulse(id);
      } else active = true;
    }
    for (const [key, tw] of this.etw) {
      const p = clamp01((now - this.t0 - tw.delay) / tw.dur);
      const e = p <= 0 ? 0 : ease(p);
      this.eo.set(key, tw.fo + (tw.to - tw.fo) * e);
      if (p >= 1) {
        this.etw.delete(key);
        if (tw.exiting) {
          this.edges.delete(key);
          this.eo.delete(key);
          this.exitEdges.delete(key);
          exitChanged = true;
        } else this.eo.set(key, 1);
      } else active = true;
    }
    this.apply();
    if (exitChanged) this.onExit();
    if (active) this.raf = requestAnimationFrame(this.tick);
    else {
      this.setAnimating(false);
      this.onIdle();
    }
  };

  private pulse(id: string) {
    const el = this.nodeEls.get(id);
    if (!el) return;
    el.classList.remove('pulse');
    void el.offsetWidth;
    el.classList.add('pulse');
    window.setTimeout(() => el.classList.remove('pulse'), 900);
  }

  apply() {
    for (const [id, el] of this.nodeEls) {
      const d = this.pos(id);
      if (!d) {
        el.style.opacity = '0';
        continue;
      }
      el.style.width = `${d.w}px`;
      el.style.height = `${d.h}px`;
      el.style.transform = `translate(${d.x - d.w / 2}px, ${d.y - d.h / 2}px) scale(${d.s})`;
      el.style.opacity = String(d.o);
    }
    for (const [key, el] of this.edgeEls) {
      const rec = this.edges.get(key);
      const a = rec && this.pos(rec.from);
      const b = rec && this.pos(rec.to);
      if (!rec || !a || !b) {
        el.style.opacity = '0';
        continue;
      }
      el.setAttribute('d', edgePath({ x: a.x, y: a.y, w: a.w, h: a.h }, { x: b.x, y: b.y, w: b.w, h: b.h }, drawSide(rec.side, a.x, b.x, this.free)));
      el.style.opacity = String(Math.min(this.eo.get(key) ?? 1, a.o, b.o));
    }
    if (this.followEl) {
      const d = this.followId ? this.pos(this.followId) : undefined;
      if (d) this.placeEditor(this.followEl, d);
    }
  }

  /**
   * Covers the node with the editor. A textarea wraps by browser rules, so while editing it grows
   * (around the node's center) whenever its content needs more room, and otherwise centers the text.
   * Only geometry and padding change, which leaves an IME composition alone.
   */
  private placeEditor(el: HTMLElement, d: Disp) {
    const editing = el.dataset.editing === 'true';
    const pad = `${this.followPadY}px`;
    el.style.width = `${d.w}px`;
    el.style.paddingTop = pad;
    el.style.paddingBottom = pad;
    let h = d.h;
    if (editing) {
      el.style.height = '0px';
      const content = el.scrollHeight; // text plus vertical padding
      h = Math.max(d.h, content);
      const top = `${this.followPadY + (h - content) / 2}px`;
      el.style.paddingTop = top;
      el.style.paddingBottom = '0px';
      el.scrollTop = 0;
    }
    el.style.height = `${h}px`;
    el.style.transform = `translate(${d.x - d.w / 2}px, ${d.y - h / 2}px)`;
  }

  dispose() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}

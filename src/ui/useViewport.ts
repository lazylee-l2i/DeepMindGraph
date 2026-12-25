import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

export interface View {
  x: number;
  y: number;
  k: number;
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const MIN_K = 0.25;
export const MAX_K = 2.5;
const clampK = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k));
const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useViewport(containerRef: RefObject<HTMLElement | null>, worldRef: RefObject<HTMLElement | null>) {
  const view = useRef<View>({ x: 0, y: 0, k: 1 });
  const raf = useRef(0);
  const [pct, setPct] = useState(100);
  const userMoved = useRef(false);

  const apply = useCallback(() => {
    const v = view.current;
    const w = worldRef.current;
    const c = containerRef.current;
    if (w) w.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`;
    if (c) {
      c.style.setProperty('--gx', `${v.x}px`);
      c.style.setProperty('--gy', `${v.y}px`);
      c.style.setProperty('--gs', String(v.k));
    }
    setPct(Math.round(v.k * 100));
  }, [containerRef, worldRef]);

  const cancel = useCallback(() => {
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = 0;
  }, []);

  const set = useCallback(
    (v: View) => {
      cancel();
      view.current = { x: v.x, y: v.y, k: clampK(v.k) };
      apply();
    },
    [apply, cancel],
  );

  const animateTo = useCallback(
    (to: View, ms = 240) => {
      cancel();
      const from = { ...view.current };
      const target = { x: to.x, y: to.y, k: clampK(to.k) };
      if (ms <= 0 || prefersReducedMotion()) {
        view.current = target;
        apply();
        return;
      }
      const t0 = performance.now();
      const step = (now: number) => {
        const p = Math.min(1, (now - t0) / ms);
        const e = easeOut(p);
        view.current = {
          x: from.x + (target.x - from.x) * e,
          y: from.y + (target.y - from.y) * e,
          k: from.k + (target.k - from.k) * e,
        };
        apply();
        raf.current = p < 1 ? requestAnimationFrame(step) : 0;
      };
      raf.current = requestAnimationFrame(step);
    },
    [apply, cancel],
  );

  const size = useCallback(() => {
    const c = containerRef.current;
    return { w: c?.clientWidth ?? 0, h: c?.clientHeight ?? 0 };
  }, [containerRef]);

  const zoomAt = useCallback(
    (factor: number, cx: number, cy: number, smooth = false) => {
      userMoved.current = true;
      const v = view.current;
      const k = clampK(v.k * factor);
      const f = k / v.k;
      const next = { x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f, k };
      if (smooth) animateTo(next, 140);
      else set(next);
    },
    [animateTo, set],
  );

  const panBy = useCallback(
    (dx: number, dy: number) => {
      userMoved.current = true;
      cancel();
      view.current = { ...view.current, x: view.current.x + dx, y: view.current.y + dy };
      apply();
    },
    [apply, cancel],
  );

  const fit = useCallback(
    (box: Box, maxK: number, animate: boolean) => {
      const { w, h } = size();
      if (!w || !h) return;
      const pad = 72;
      const k = clampK(Math.min(maxK, (w - 2 * pad) / box.w, (h - 2 * pad) / box.h));
      const next = { k, x: w / 2 - (box.x + box.w / 2) * k, y: h / 2 - (box.y + box.h / 2) * k };
      if (animate) animateTo(next, 300);
      else set(next);
    },
    [animateTo, set, size],
  );

  /** `r` is a center-based rect in world coordinates. */
  const ensureVisible = useCallback(
    (r: Box, margin = 64) => {
      const { w, h } = size();
      if (!w || !h) return;
      const v = view.current;
      const l = (r.x - r.w / 2) * v.k + v.x;
      const t = (r.y - r.h / 2) * v.k + v.y;
      const rr = l + r.w * v.k;
      const bb = t + r.h * v.k;
      let dx = 0;
      let dy = 0;
      if (l < margin) dx = margin - l;
      else if (rr > w - margin) dx = w - margin - rr;
      if (t < margin) dy = margin - t;
      else if (bb > h - margin) dy = h - margin - bb;
      if (r.w * v.k > w - 2 * margin) dx = 0 + (margin - l > 0 ? margin - l : 0);
      if (dx || dy) animateTo({ x: v.x + dx, y: v.y + dy, k: v.k }, 260);
    },
    [animateTo, size],
  );

  useEffect(() => cancel, [cancel]);

  return { view, pct, set, animateTo, zoomAt, panBy, fit, ensureVisible, size, userMoved, cancel };
}

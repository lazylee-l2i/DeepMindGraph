import type { Page } from '@playwright/test';
import { buildMap, expect, freshApp, n, snapshot, test, waitIdle, type Spec } from './helpers';

// Several branches whose order changes on Alt+S so that many nodes move.
const MAP: Spec = n('R',
  n('Shallow', n('s1')),
  n('Flat'),
  n('Mid', n('m1', n('m2'))),
  n('Deep', n('d1', n('d2', n('d3')))),
  n('Deep2', n('e1', n('e2'))),
);

interface Box { cx: number; cy: number; w?: number }
interface Frame { t: number; animating: boolean; centres: Record<string, Box>; pulsing: string[] }
interface Rec { frames: Frame[]; pressT: number; done: boolean }

async function boxes(page: Page): Promise<Record<string, Box>> {
  return page.evaluate(() => {
    const out: Record<string, { cx: number; cy: number; w: number }> = {};
    document.querySelectorAll('[data-testid="canvas"] [data-node-id]').forEach((el) => {
      const b = el.getBoundingClientRect();
      out[(el as HTMLElement).dataset.nodeId!] = { cx: b.left + b.width / 2, cy: b.top + b.height / 2, w: b.width };
    });
    return out;
  });
}

/** Starts a per-frame recorder, runs `action`, and returns the frames once the animation has finished (+ tail for the pulse). */
async function record(page: Page, action: () => Promise<void>, tailMs = 400): Promise<Rec> {
  await page.evaluate((tail) => {
    const w = window as any;
    w.__rec = { frames: [], pressT: -1, done: false };
    const canvas = document.querySelector('[data-testid="canvas"]')!;
    let sawAnimating = false;
    let lastAnimT = 0;
    const start = performance.now();
    const loop = (t: number) => {
      const animating = canvas.getAttribute('data-animating') === 'true';
      if (animating) { sawAnimating = true; lastAnimT = t; }
      const centres: Record<string, { cx: number; cy: number; w: number }> = {};
      document.querySelectorAll('[data-testid="canvas"] [data-node-id]').forEach((el) => {
        const b = el.getBoundingClientRect();
        centres[(el as HTMLElement).dataset.nodeId!] = { cx: b.left + b.width / 2, cy: b.top + b.height / 2, w: b.width };
      });
      const pulsing = Array.from(document.querySelectorAll('[data-node-id].pulse')).map((e) => (e as HTMLElement).dataset.nodeId!);
      w.__rec.frames.push({ t, animating, centres, pulsing });
      const finished = sawAnimating && !animating && t - lastAnimT > tail;
      if (finished || t - start > 6000) { w.__rec.done = true; return; }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }, tailMs);
  await page.evaluate(() => { (window as any).__rec.pressT = performance.now(); });
  await action();
  await page.waitForFunction(() => (window as any).__rec.done, undefined, { timeout: 10_000 });
  return page.evaluate(() => (window as any).__rec as Rec);
}

const dist = (a: Box, b: Box) => Math.hypot(a.cx - b.cx, a.cy - b.cy);
/** Positions relative to the root node: removes camera (pan/fit) motion so only the layout tween is measured. */
function relTo(m: Record<string, Box>, rootId: string): Record<string, Box> {
  const r = m[rootId];
  const u = 100 / r.w!; // normalise by the (layout-constant) root width: also removes camera zoom
  const out: Record<string, Box> = {};
  for (const [k, b] of Object.entries(m)) out[k] = { cx: (b.cx - r.cx) * u, cy: (b.cy - r.cy) * u };
  return out;
}
function relRec(rec: Rec, rootId: string): Rec {
  return { ...rec, frames: rec.frames.map((f) => ({ ...f, centres: relTo(f.centres, rootId) })) };
}

function analyse(rec: Rec, start: Record<string, Box>, end: Record<string, Box>) {
  const moved = Object.keys(end).filter((id) => start[id] && dist(start[id], end[id]) > 20);
  expect(moved.length, 'some nodes must move').toBeGreaterThanOrEqual(2);
  const id = moved.sort((a, b) => dist(start[b], end[b]) - dist(start[a], end[a]))[0];
  const animFrames = rec.frames.filter((f) => f.animating);
  expect(animFrames.length, 'data-animating="true" was observed').toBeGreaterThan(3);
  const durationMs = animFrames[animFrames.length - 1].t - animFrames[0].t;
  return { moved, id, animFrames, durationMs };
}

async function prepare(page: Page) {
  await freshApp(page);
  await buildMap(page, MAP);
  await page.keyboard.press('Home');
  await waitIdle(page);
}

test.describe('sort animation is visible (SPEC section 5)', () => {
  test('Alt+S: moved node passes through intermediate positions, ends in place, animation ends < 2.5 s, pulse + stagger', async ({ page }) => {
    await prepare(page);
    const root = (await snapshot(page)).doc.rootId;
    const start = relTo(await boxes(page), root);
    const rec = relRec(await record(page, () => page.keyboard.press('Alt+s')), root);
    const end = relTo(await boxes(page), root);
    const { moved, id, animFrames, durationMs } = analyse(rec, start, end);

    expect(durationMs, 'data-animating clears within 2.5 s').toBeLessThan(2500);
    expect(durationMs, 'animation is not instantaneous').toBeGreaterThan(200);

    const inBetween = animFrames.filter((f) => f.centres[id] && dist(f.centres[id], start[id]) > 2 && dist(f.centres[id], end[id]) > 2);
    expect(inBetween.length, `sampled frames strictly between start and end for ${id}`).toBeGreaterThanOrEqual(3);

    // monotone-ish: distance to the end never grows by more than 3 px between consecutive animating frames
    const dEnd = animFrames.map((f) => dist(f.centres[id], end[id]));
    for (let i = 1; i < dEnd.length; i++) expect(dEnd[i], `frame ${i}`).toBeLessThanOrEqual(dEnd[i - 1] + 3);
    expect(dEnd[0]).toBeGreaterThan(dEnd[dEnd.length - 1]);

    // final box after idle equals the last recorded frame
    const last = rec.frames[rec.frames.length - 1].centres[id];
    expect(dist(last, end[id])).toBeLessThan(1.5);

    // pulse / highlight: UI marks moved nodes with class "pulse" (animator.ts) for 900 ms
    const pulsed = new Set(rec.frames.flatMap((f) => f.pulsing));
    expect(pulsed.has(id), `moved node ${id} gets the .pulse highlight`).toBe(true);
    const unmovedPulsed = [...pulsed].filter((p) => !moved.includes(p) && start[p] && dist(start[p], end[p]) <= 1);
    expect(unmovedPulsed, 'nodes that did not move are not pulsed').toEqual([]);

    // stagger: moving nodes must not all start in the same frame (18 ms per node in SPEC)
    const startT = moved.map((m) => rec.frames.find((f) => f.centres[m] && dist(f.centres[m], start[m]) > 0.3)?.t ?? Infinity).filter(Number.isFinite);
    expect(startT.length).toBeGreaterThanOrEqual(2);
    const spread = Math.max(...startT) - Math.min(...startT);
    expect(spread, `start-time spread across ${startT.length} moved nodes (ms)`).toBeGreaterThan(15);
    expect(new Set(startT).size, 'distinct start frames').toBeGreaterThanOrEqual(2);
  });

  test('Ctrl+Z after sort animates back', async ({ page }) => {
    await prepare(page);
    const root = (await snapshot(page)).doc.rootId;
    const original = relTo(await boxes(page), root);
    await page.keyboard.press('Alt+s');
    await waitIdle(page);
    const sorted = relTo(await boxes(page), root);
    const rec = relRec(await record(page, () => page.keyboard.press('Control+z')), root);
    const end = relTo(await boxes(page), root);
    const { id, animFrames, durationMs } = analyse(rec, sorted, end);
    expect(durationMs).toBeLessThan(2500);
    expect(durationMs).toBeGreaterThan(150);
    for (const k of Object.keys(original)) expect(dist(original[k], end[k]), `node ${k} back at original place`).toBeLessThan(2);
    const inBetween = animFrames.filter((f) => dist(f.centres[id], sorted[id]) > 2 && dist(f.centres[id], end[id]) > 2);
    expect(inBetween.length).toBeGreaterThanOrEqual(3);
    const dEnd = animFrames.map((f) => dist(f.centres[id], end[id]));
    for (let i = 1; i < dEnd.length; i++) expect(dEnd[i]).toBeLessThanOrEqual(dEnd[i - 1] + 3);
  });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('Alt+S jumps to the final position and never reports animating', async ({ page }) => {
    await prepare(page);
    const start = await boxes(page);
    await page.keyboard.press('Alt+s');
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
    const nextFrame = await boxes(page);
    await page.waitForTimeout(100);
    expect(await page.getByTestId('canvas').getAttribute('data-animating'), 'animating false within 100 ms').not.toBe('true');
    await page.waitForTimeout(400);
    const final = await boxes(page);
    const movedIds = Object.keys(final).filter((id) => dist(start[id], final[id]) > 20);
    expect(movedIds.length).toBeGreaterThanOrEqual(2);
    for (const id of movedIds) expect(dist(nextFrame[id], final[id]), `node ${id} already final on next frame`).toBeLessThan(1.5);
    const s = await snapshot(page);
    expect(s.doc.nodes[s.doc.rootId].children.map((c) => s.doc.nodes[c].text)[0]).toMatch(/^Deep/);
  });
});

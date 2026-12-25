import { expect, test as base, type Download, type Locator, type Page } from '@playwright/test';

/* ---------- types mirroring SPEC section 9 (never imports src/) ---------- */
export interface DocNode {
  id: string;
  parentId: string | null;
  children: string[];
  text: string;
  color: string | null;
  size: 's' | 'm' | 'l';
  collapsed: boolean;
}
export interface Doc {
  version: number;
  title: string;
  rootId: string;
  nodes: Record<string, DocNode>;
}
export interface Rect { x: number; y: number; w: number; h: number }
export interface Snap {
  doc: Doc;
  selectedId: string;
  canUndo: boolean;
  canRedo: boolean;
  undoDepth: number;
  rects: Record<string, Rect>;
}

/* ---------- fixture: console / pageerror collection (criterion 16) ---------- */
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
      });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      await use(errors);
      // runs after the test body: criterion 16
      expect(errors, 'console errors / page exceptions').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/* ---------- app bootstrap ---------- */
/**
 * Opens the app with a clean localStorage (every test has a brand new context already).
 * `seed` pre-populates localStorage BEFORE any app script runs, only on the first load of
 * this tab (a sessionStorage flag keeps later reloads from re-seeding / clearing).
 */
export async function openApp(page: Page, seed: Record<string, string> = {}): Promise<void> {
  await page.addInitScript((s) => {
    if (!sessionStorage.getItem('__qa_seeded')) {
      localStorage.clear();
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
      sessionStorage.setItem('__qa_seeded', '1');
    }
  }, seed);
  await page.goto('/');
  await ready(page);
}

export async function ready(page: Page): Promise<void> {
  await expect(page.getByTestId('canvas')).toBeVisible();
  await page.waitForFunction(() => !!(window as any).__DMG__ && !!(window as any).__DMG__.getDoc());
  await waitIdle(page);
}

export async function reload(page: Page): Promise<void> {
  await page.reload();
  await ready(page);
}

/** Opens the app and focuses the canvas keyboard input by selecting the root node. */
export async function freshApp(page: Page, seed: Record<string, string> = {}): Promise<void> {
  await openApp(page, seed);
  await focusRoot(page);
}

export async function focusRoot(page: Page): Promise<void> {
  const s = await snapshot(page);
  await clickNode(page, s.doc.rootId);
}

/* ---------- state ---------- */
export async function snapshot(page: Page): Promise<Snap> {
  return page.evaluate(() => {
    const d = (window as any).__DMG__;
    return JSON.parse(
      JSON.stringify({
        doc: d.getDoc(),
        selectedId: d.getSelectedId(),
        canUndo: d.canUndo(),
        canRedo: d.canRedo(),
        undoDepth: d.undoDepth(),
        rects: d.getRects(),
      }),
    );
  });
}

export async function waitIdle(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const c = document.querySelector('[data-testid="canvas"]');
    return !!c && c.getAttribute('data-animating') !== 'true';
  }, undefined, { timeout: 10_000 });
}

/** waitIdle that first gives a just-triggered animation one frame to start. */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  await waitIdle(page);
}

/** Waits until the camera (fit / pan tween, not covered by data-animating) has stopped moving. */
export async function cameraStill(page: Page): Promise<void> {
  await settle(page);
  let last = '';
  await expect
    .poll(async () => {
      const cur = await page.evaluate(() => (document.querySelector('[data-testid="canvas"] .world') as HTMLElement).style.transform);
      const same = cur === last;
      last = cur;
      return same;
    }, { intervals: [120] })
    .toBe(true);
  await waitIdle(page);
}

export const editor = (page: Page): Locator => page.locator('textarea[data-testid="node-editor"]');
export const nodeLoc = (page: Page, id: string): Locator => page.locator(`[data-node-id="${id}"]`);

export async function expectEditing(page: Page, editing: boolean): Promise<void> {
  if (editing) await expect(editor(page)).toHaveAttribute('data-editing', 'true');
  else await expect(editor(page)).not.toHaveAttribute('data-editing', 'true');
}

/* ---------- doc helpers ---------- */
export function idOf(doc: Doc, text: string): string {
  const hits = Object.values(doc.nodes).filter((n) => n.text === text);
  if (hits.length !== 1) throw new Error(`expected exactly one node with text ${JSON.stringify(text)}, found ${hits.length}`);
  return hits[0].id;
}
export function childTexts(doc: Doc, id: string): string[] {
  return doc.nodes[id].children.map((c) => doc.nodes[c].text);
}
export function depthOf(doc: Doc, id: string): number {
  let d = 0;
  for (let n = doc.nodes[id]; n.parentId; n = doc.nodes[n.parentId]) d++;
  return d;
}
export function subtreeHeight(doc: Doc, id: string): number {
  const kids = doc.nodes[id].children;
  return kids.length ? 1 + Math.max(...kids.map((k) => subtreeHeight(doc, k))) : 0;
}
export function nodeCount(doc: Doc): number {
  return Object.keys(doc.nodes).length;
}
export interface Tree { t: string; c: Tree[] }
export function treeOf(doc: Doc, id: string = doc.rootId): Tree {
  return { t: doc.nodes[id].text, c: doc.nodes[id].children.map((k) => treeOf(doc, k)) };
}
export function descendants(doc: Doc, id: string): string[] {
  return doc.nodes[id].children.flatMap((k) => [k, ...descendants(doc, k)]);
}

/* ---------- keyboard-driven editing ---------- */
/** Types text into the currently open node editor (via insertText: works for Korean) and commits with Enter. */
export async function typeNewNode(page: Page, text: string, opts: { commit?: boolean } = {}): Promise<void> {
  await expect(editor(page)).toHaveAttribute('data-editing', 'true');
  await page.keyboard.insertText(text);
  if (opts.commit !== false) {
    await page.keyboard.press('Enter');
    await expectEditing(page, false);
  }
}

/** Renames the selected node with F2 (cursor at end) after selecting all text. */
export async function renameSelected(page: Page, text: string): Promise<void> {
  await page.keyboard.press('F2');
  await expectEditing(page, true);
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(text);
  await page.keyboard.press('Enter');
  await expectEditing(page, false);
}

/** Selects a node by clicking it (after fitting the view so it is on screen). */
export async function clickNode(page: Page, id: string): Promise<void> {
  const ed = await editor(page).getAttribute('data-editing');
  if (ed === 'true') await page.keyboard.press('Enter');
  // retry: the camera may still be moving (fit/pan) when the first click lands
  for (let attempt = 0; attempt < 3; attempt++) {
    await waitIdle(page);
    await nodeLoc(page, id).scrollIntoViewIfNeeded().catch(() => undefined);
    // force: the always-present transparent editor may sit on top of the selected node
    await nodeLoc(page, id).click({ force: true });
    const ok = await expect.poll(async () => (await snapshot(page)).selectedId, { timeout: 1500 }).toBe(id).then(() => true, () => false);
    if (ok) return;
  }
  await expect.poll(async () => (await snapshot(page)).selectedId).toBe(id);
}

export async function selectText(page: Page, text: string): Promise<string> {
  const s = await snapshot(page);
  const id = idOf(s.doc, text);
  await page.keyboard.press('Home');
  await waitIdle(page);
  await clickNode(page, id);
  return id;
}

export interface Spec { t: string; c?: Spec[] }
export const n = (t: string, ...c: Spec[]): Spec => ({ t, c: c.length ? c : undefined });

/**
 * Builds `spec` below the root with keyboard creation (Tab / Enter / Enter-commit).
 * Selection of an internal node before adding its children uses a click.
 * Node texts must be unique. The root keeps/gets spec.t as its text.
 */
export async function buildMap(page: Page, spec: Spec): Promise<void> {
  let s = await snapshot(page);
  const rootId = s.doc.rootId;
  await clickNode(page, rootId);
  if (s.doc.nodes[rootId].text !== spec.t) await renameSelected(page, spec.t);

  const queue: Spec[] = [spec];
  while (queue.length) {
    const cur = queue.shift()!;
    const kids = cur.c ?? [];
    if (!kids.length) continue;
    s = await snapshot(page);
    const id = idOf(s.doc, cur.t);
    await page.keyboard.press('Home');
    await waitIdle(page);
    await clickNode(page, id);
    for (let i = 0; i < kids.length; i++) {
      await page.keyboard.press(i === 0 ? 'Tab' : 'Enter');
      await typeNewNode(page, kids[i].t);
    }
    queue.push(...kids);
  }
  await settle(page);
}

/* ---------- geometry ---------- */
/**
 * getRects() is specified as {x,y,w,h} in layout coordinates, but whether (x,y) is the top-left
 * or the centre is not stated. We calibrate against the DOM boxes (screen = s*layout + t, uniform s)
 * and return top-left based rects, so tests do not depend on that ambiguity.
 */
export async function normRects(page: Page): Promise<Record<string, Rect>> {
  await waitIdle(page);
  const s = await snapshot(page);
  const ids = Object.keys(s.rects);
  expect(ids.length, 'getRects() returned entries').toBeGreaterThan(0);
  const dom: Record<string, Rect> = await page.evaluate((idList) => {
    const out: Record<string, Rect> = {};
    for (const id of idList) {
      const el = document.querySelector(`[data-node-id="${id}"]`);
      if (!el) continue;
      const b = el.getBoundingClientRect();
      out[id] = { x: b.left, y: b.top, w: b.width, h: b.height };
    }
    return out;
  }, ids);
  const common = ids.filter((id) => dom[id]);
  expect(common.length, 'rect ids present in DOM').toBeGreaterThan(1);
  const scale = (() => {
    const ratios = common.map((id) => dom[id].w / s.rects[id].w).filter((r) => Number.isFinite(r) && r > 0);
    return ratios.sort((a, b) => a - b)[Math.floor(ratios.length / 2)];
  })();
  const spread = (fx: (r: Rect) => number, fy: (r: Rect) => number): number => {
    const tx = common.map((id) => dom[id].x - scale * fx(s.rects[id]));
    const ty = common.map((id) => dom[id].y - scale * fy(s.rects[id]));
    const sp = (a: number[]) => Math.max(...a) - Math.min(...a);
    return sp(tx) + sp(ty);
  };
  const topLeft = spread((r) => r.x, (r) => r.y);
  const centre = spread((r) => r.x - r.w / 2, (r) => r.y - r.h / 2);
  const isCentre = centre < topLeft;
  const out: Record<string, Rect> = {};
  for (const id of ids) {
    const r = s.rects[id];
    out[id] = isCentre ? { x: r.x - r.w / 2, y: r.y - r.h / 2, w: r.w, h: r.h } : { ...r };
  }
  return out;
}

export function centreOf(r: Rect): { x: number; y: number } {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

export function overlappingPairs(rects: Record<string, Rect>, eps = 0.5): Array<[string, string]> {
  const ids = Object.keys(rects);
  const bad: Array<[string, string]> = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = rects[ids[i]], b = rects[ids[j]];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > eps && oy > eps) bad.push([ids[i], ids[j]]);
    }
  }
  return bad;
}

/** Same check on the real on-screen DOM boxes (independent of getRects()). */
export async function domOverlaps(page: Page): Promise<Array<[string, string]>> {
  await waitIdle(page);
  const boxes: Record<string, Rect> = await page.evaluate(() => {
    const out: Record<string, Rect> = {};
    document.querySelectorAll('[data-testid="canvas"] [data-node-id]').forEach((el) => {
      const b = el.getBoundingClientRect();
      out[(el as HTMLElement).dataset.nodeId!] = { x: b.left, y: b.top, w: b.width, h: b.height };
    });
    return out;
  });
  return overlappingPairs(boxes);
}

/** Direction pick expected by SPEC section 2: half-plane + min score (distance + 2*lateral). */
export type Dir = 'up' | 'down' | 'left' | 'right';
export function scoreOf(from: Rect, to: Rect, dir: Dir): number | null {
  const a = centreOf(from), b = centreOf(to);
  const dx = b.x - a.x, dy = b.y - a.y;
  const fwd = dir === 'right' ? dx : dir === 'left' ? -dx : dir === 'down' ? dy : -dy;
  const lat = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
  if (fwd <= 0) return null;
  return Math.hypot(dx, dy) + 2 * lat;
}
export const ARROW: Record<Dir, string> = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };

/* ---------- misc ---------- */
export async function emptyCanvasPoint(page: Page): Promise<{ x: number; y: number }> {
  const pt = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="canvas"]')!;
    const cb = c.getBoundingClientRect();
    for (let fy = 0.92; fy > 0.1; fy -= 0.07) {
      for (let fx = 0.3; fx < 0.9; fx += 0.07) {
        const x = cb.left + cb.width * fx, y = cb.top + cb.height * fy;
        const el = document.elementFromPoint(x, y);
        if (!el || !c.contains(el) || el.closest('[data-node-id],button,textarea,input,[data-testid="toast"]')) continue;
        return { x, y };
      }
    }
    return null;
  });
  if (!pt) throw new Error('no empty canvas point found');
  return pt;
}

export async function readDownload(dl: Download): Promise<Uint8Array> {
  const stream = (await dl.createReadStream()) as any;
  const chunks: Uint8Array[] = [];
  for await (const ch of stream) chunks.push(ch as Uint8Array);
  let len = 0;
  for (const c of chunks) len += c.length;
  const out = new Uint8Array(len);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
export async function readDownloadText(dl: Download): Promise<string> {
  return new TextDecoder().decode(await readDownload(dl));
}

export async function lsKeys(page: Page): Promise<string[]> {
  return page.evaluate(() => Object.keys(localStorage));
}
export async function lsGet(page: Page, key: string): Promise<string | null> {
  return page.evaluate((k) => localStorage.getItem(k), key);
}

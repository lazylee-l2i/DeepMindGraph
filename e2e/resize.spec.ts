import type { Page } from '@playwright/test';
import {
  buildMap, cameraStill, clickNode, domOverlaps, expect, freshApp, idOf, n, nodeLoc, readDownloadText,
  reload, settle, snapshot, test, treeOf, type Rect,
} from './helpers';

/* SPEC 4.3 / criterion 19: corner resizing, real mouse. */

type Corner = 'nw' | 'ne' | 'sw' | 'se';
const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se'];
const LONG = 'alpha beta gamma delta epsilon zeta eta theta';
const MAP = n('R', n('P1', n(LONG), n('B', n('b1'))), n('P2', n('C'), n('D')));

async function setup(page: Page, view: 'mindmap' | 'tree' = 'mindmap', free = false) {
  await freshApp(page);
  await buildMap(page, MAP);
  if (view === 'tree') await page.keyboard.press('Alt+2');
  if (free) await page.keyboard.press('Alt+m');
  await fitView(page);
}
async function fitView(page: Page) {
  await cameraStill(page);
  await page.keyboard.press('Home');
  await cameraStill(page);
}
const idFor = async (page: Page, t: string) => idOf((await snapshot(page)).doc, t);
const node = async (page: Page, t: string) => nodeLoc(page, await idFor(page, t));
const bbox = async (page: Page, t: string) => (await (await node(page, t)).boundingBox())!;
const rectOf = async (page: Page, t: string): Promise<Rect> => (await snapshot(page)).rects[await idFor(page, t)];
const boxOf = async (page: Page, t: string): Promise<{ w: number; h: number } | undefined> =>
  ((await snapshot(page)).doc.nodes[await idFor(page, t)] as any).box;
async function zoomOf(page: Page) {
  return page.evaluate(() => new DOMMatrix((document.querySelector('.world') as HTMLElement).style.transform).a);
}
type B = { x: number; y: number; width: number; height: number };
/** Screen point of the corner opposite to `c`. */
const anchor = (b: B, c: Corner) => ({ x: c.endsWith('e') ? b.x : b.x + b.width, y: c.startsWith('s') ? b.y : b.y + b.height });
const outward = (c: Corner) => ({ x: c.endsWith('e') ? 1 : -1, y: c.startsWith('s') ? 1 : -1 });

/** Presses the corner handle and moves by (dx,dy) outward-positive screen px; the button stays down. */
async function grab(page: Page, t: string, c: Corner, out: number, down: number) {
  const h = (await (await node(page, t)).locator(`[data-resize="${c}"]`).boundingBox())!;
  const from = { x: h.x + h.width / 2, y: h.y + h.height / 2 };
  const to = { x: from.x + outward(c).x * out, y: from.y + outward(c).y * down };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  return { from, to };
}
async function release(page: Page) {
  await page.mouse.up();
  await cameraStill(page);
}
async function otherBoxes(page: Page, t: string) {
  const id = await idFor(page, t);
  return page.evaluate((skip) => Object.fromEntries(
    [...document.querySelectorAll<HTMLElement>('[data-node-id]')].filter((e) => e.dataset.nodeId !== skip)
      .map((e) => { const r = e.getBoundingClientRect(); return [e.dataset.nodeId!, [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]]; }),
  ), id);
}
/** Labels whose text pokes out of their node box. */
async function spills(page: Page) {
  return page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-node-id]')].flatMap((el) => {
    const nb = el.querySelector('.node-body')!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el.querySelector('[data-role="label"]')!);
    return [...range.getClientRects()].some((r) => r.width > 0 && (r.left < nb.left - 1 || r.right > nb.right + 1 || r.top < nb.top - 2 || r.bottom > nb.bottom + 2))
      ? [el.textContent] : [];
  }));
}

for (const view of ['mindmap', 'tree'] as const) {
  for (const free of [false, true]) {
    test(`19. ${view}/${free ? 'free' : 'auto'}: four corners keep the opposite corner, one undo each (root, inner, leaf)`, async ({ page }) => {
      test.setTimeout(150_000);
      await setup(page, view, free);
      for (const t of ['R', 'B', 'D']) {
        for (const c of CORNERS) {
          for (const [out, down] of [[50, 30], [-700, -500]]) { // grow, then shrink far past the minimum
            const tag = `${t} ${c} ${out}`;
            await fitView(page);
            const before = await snapshot(page);
            const b0 = await bbox(page, t);
            const others = await otherBoxes(page, t);
            await grab(page, t, c, out, down);
            await expect(await node(page, t)).toHaveAttribute('data-resizing', 'true');
            const mid = await bbox(page, t);
            expect(anchor(mid, c).x, `${tag} anchor x`).toBeCloseTo(anchor(b0, c).x, 0);
            expect(anchor(mid, c).y, `${tag} anchor y`).toBeCloseTo(anchor(b0, c).y, 0);
            expect(await otherBoxes(page, t), `${tag} others stay`).toEqual(others);
            expect(await spills(page), `${tag} text inside (preview)`).toEqual([]);
            const k = await zoomOf(page);
            await release(page);
            await expect(page.locator('[data-resizing]')).toHaveCount(0);
            const after = await snapshot(page);
            const r = after.rects[await idFor(page, t)];
            expect(Math.abs(r.w - mid.width / k), `${tag} w`).toBeLessThan(1);
            expect(Math.abs(r.h - mid.height / k), `${tag} h`).toBeLessThan(1);
            if (out > 0) expect(r.w, `${tag} grew (k=${k}, start=${b0.width})`).toBeGreaterThan(b0.width / k + 40 / k);
            else expect(r.w).toBeLessThanOrEqual(b0.width / k + 0.5);
            expect(treeOf(after.doc)).toEqual(treeOf(before.doc));
            expect((after.doc as any).offsets).toEqual((before.doc as any).offsets);
            const changed = Math.round(r.w) !== Math.round(before.rects[await idFor(page, t)].w) || Math.round(r.h) !== Math.round(before.rects[await idFor(page, t)].h);
            expect(after.undoDepth, `${tag} undo depth`).toBe(before.undoDepth + (changed ? 1 : 0));
            expect(await spills(page), `${tag} text inside`).toEqual([]);
            if (!free) expect(await domOverlaps(page), `${tag} overlap`).toEqual([]);
            if (changed) {
              await page.keyboard.press('Control+z');
              await cameraStill(page);
              expect(await boxOf(page, t)).toBeUndefined();
              expect((await snapshot(page)).rects).toEqual(before.rects);
            }
          }
        }
      }
    });
  }
}

test('19. narrowing re-wraps, forced height keeps the anchor; survives reload; redo', async ({ page }) => {
  await setup(page);
  const start = await rectOf(page, LONG);
  for (const c of CORNERS) {
    await fitView(page);
    const b0 = await bbox(page, LONG);
    await grab(page, LONG, c, -600, -200);
    const mid = await bbox(page, LONG);
    expect(mid.height).toBeGreaterThan(b0.height * 2); // wrapping forces height although dragged shorter
    expect(anchor(mid, c).x).toBeCloseTo(anchor(b0, c).x, 0);
    expect(anchor(mid, c).y).toBeCloseTo(anchor(b0, c).y, 0);
    expect(await spills(page)).toEqual([]);
    await release(page);
    expect((await rectOf(page, LONG)).h).toBeGreaterThan(start.h * 2);
    expect(await spills(page)).toEqual([]);
    expect(await domOverlaps(page)).toEqual([]);
    await page.keyboard.press('Control+z');
    await cameraStill(page);
    expect(await rectOf(page, LONG)).toEqual(start);
  }
  await page.keyboard.press('Control+Shift+z');
  await cameraStill(page);
  const redone = await rectOf(page, LONG);
  expect(redone.h).toBeGreaterThan(start.h * 2);
  await page.waitForTimeout(500);
  await reload(page);
  expect(await rectOf(page, LONG)).toEqual(redone);
  await page.keyboard.press('Alt+2');
  await cameraStill(page);
  expect((await rectOf(page, LONG)).w).toBe(redone.w); // one box for both views
  expect(await spills(page)).toEqual([]);
  expect(await domOverlaps(page)).toEqual([]);
});

test('19. 50% and 200% zoom: handle stays about 14px, drag scales with zoom (root and leaf)', async ({ page }) => {
  await setup(page);
  for (const k of [0.5, 2]) {
    for (const t of ['R', 'D']) {
      await fitView(page);
      const p = await bbox(page, t);
      await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
      await page.keyboard.down('Control');
      await page.mouse.wheel(0, -Math.log(k / (await zoomOf(page))) / 0.002);
      await page.keyboard.up('Control');
      await page.waitForTimeout(300);
      expect(await zoomOf(page)).toBeCloseTo(k, 2);
      const hb = (await (await node(page, t)).locator('[data-resize="se"]').boundingBox())!;
      expect(hb.width).toBeCloseTo(14, 0);
      const before = await rectOf(page, t);
      const b0 = await bbox(page, t);
      await grab(page, t, 'se', 60, 30);
      const mid = await bbox(page, t);
      expect(mid.x).toBeCloseTo(b0.x, 0);
      expect(mid.y).toBeCloseTo(b0.y, 0);
      await release(page);
      const after = await rectOf(page, t);
      expect(Math.abs(after.w - before.w - 60 / k)).toBeLessThan(2);
      expect(Math.abs(after.h - before.h - 30 / k)).toBeLessThan(2);
      await page.keyboard.press('Control+z');
      await cameraStill(page);
      expect(await rectOf(page, t)).toEqual(before);
    }
  }
});

test('19. no-ops record nothing (all text sizes), Esc cancels, other keys ignored', async ({ page }) => {
  test.setTimeout(90_000);
  await setup(page);
  await page.keyboard.press('Alt+p');
  for (const size of ['s', 'm', 'l']) {
    for (const t of ['R', 'P1', 'D']) {
      await fitView(page);
      await clickNode(page, await idFor(page, t));
      await page.getByTestId(`size-${size}`).click();
      await fitView(page);
      const before = await snapshot(page);
      const h = (await (await node(page, t)).locator('[data-resize="se"]').boundingBox())!;
      await page.mouse.click(h.x + h.width / 2, h.y + h.height / 2); // plain click
      const { from } = await grab(page, t, 'se', 60, 40);
      await page.mouse.move(from.x, from.y, { steps: 4 }); // and back
      await release(page);
      const after = await snapshot(page);
      expect(after.undoDepth, `${size} ${t}`).toBe(before.undoDepth);
      expect(await boxOf(page, t), `${size} ${t}`).toBeUndefined();
    }
  }
  await fitView(page);
  const before = await snapshot(page);
  const b0 = await bbox(page, 'B');
  await grab(page, 'B', 'se', 80, 50);
  for (const k of ['Tab', 'Enter', 'Delete', 'Shift+Delete', 'F2', 'x', 'Space', 'ArrowUp', 'Control+z', 'Control+k', 'Alt+s', 'Alt+m', 'Alt+2', 'Alt+p']) {
    await page.keyboard.press(k);
  }
  const mid = await snapshot(page);
  expect(treeOf(mid.doc)).toEqual(treeOf(before.doc));
  expect(mid.undoDepth).toBe(before.undoDepth);
  expect(mid.selectedId).toBe(await idFor(page, 'B'));
  await expect(page.getByTestId('command-palette')).toHaveCount(0);
  await expect(page.getByTestId('design-panel')).toHaveCount(1);
  await expect(page.getByTestId('canvas')).toHaveAttribute('data-view', 'mindmap');
  await expect(page.locator('[data-resizing]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-resizing]')).toHaveCount(0);
  expect((await bbox(page, 'B')).width).toBeCloseTo(b0.width, 0);
  await page.mouse.move(b0.x + 200, b0.y + 200, { steps: 3 });
  await release(page);
  expect((await snapshot(page)).undoDepth).toBe(before.undoDepth);
  expect(await boxOf(page, 'B')).toBeUndefined();
});

test('19. double-click on a handle and "auto size" reset without opening the editor; S/M/L is independent', async ({ page }) => {
  await setup(page);
  const orig = await rectOf(page, 'B');
  await page.keyboard.press('Alt+p');
  await fitView(page);
  await clickNode(page, await idFor(page, 'B'));
  await expect(page.getByTestId('size-auto')).toBeDisabled();
  for (const c of CORNERS) {
    await fitView(page);
    await grab(page, 'B', c, 70, 40);
    await release(page);
    const boxed = await snapshot(page);
    await (await node(page, 'B')).locator(`[data-resize="${c}"]`).dblclick();
    await cameraStill(page);
    await expect(page.getByTestId('node-editor')).not.toHaveAttribute('data-editing', 'true');
    expect(await boxOf(page, 'B'), c).toBeUndefined();
    const back = await rectOf(page, 'B');
    expect([back.w, back.h], c).toEqual([orig.w, orig.h]);
    expect((await snapshot(page)).undoDepth, c).toBe(boxed.undoDepth + 1);
  }
  await fitView(page);
  await grab(page, 'B', 'se', 70, 40);
  await release(page);
  const box = (await boxOf(page, 'B'))!;
  await expect(page.getByTestId('size-auto')).toBeEnabled();
  await page.getByTestId('size-l').click();
  await cameraStill(page);
  expect(await boxOf(page, 'B')).toEqual(box);
  expect((await rectOf(page, 'B')).w).toBe(box.w);
  await page.getByTestId('size-m').click();
  await cameraStill(page);
  const depth = (await snapshot(page)).undoDepth;
  await page.getByTestId('size-auto').click();
  await cameraStill(page);
  expect(await boxOf(page, 'B')).toBeUndefined();
  expect((await snapshot(page)).undoDepth).toBe(depth + 1);
  expect((await rectOf(page, 'B')).w).toBe(orig.w);
  await page.keyboard.press('Control+z');
  expect(await boxOf(page, 'B')).toEqual(box);
});

for (const view of ['mindmap', 'tree'] as const) {
  test(`19. ${view} at 50%: dragging the middle of a small node still moves it`, async ({ page }) => {
    await setup(page, view);
    for (const free of [false, true]) {
      if (free) await page.keyboard.press('Alt+m');
      await fitView(page);
      await page.mouse.move(700, 450);
      await page.keyboard.down('Control');
      await page.mouse.wheel(0, -Math.log(0.5 / (await zoomOf(page))) / 0.002);
      await page.keyboard.up('Control');
      await page.waitForTimeout(300);
      for (const t of ['b1', 'D']) {
        const before = await snapshot(page);
        const b = await bbox(page, t);
        const r = await bbox(page, 'R');
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        await page.mouse.down();
        const to = free ? { x: b.x + 90, y: b.y + 120 } : { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        await page.mouse.move(to.x, to.y, { steps: 8 });
        await expect(page.locator('[data-resizing]'), `${t} grabbed a handle`).toHaveCount(0);
        await page.mouse.up();
        await settle(page);
        const after = await snapshot(page);
        expect(await boxOf(page, t)).toBeUndefined();
        expect(after.undoDepth, `${t} moved`).toBe(before.undoDepth + 1);
        await page.keyboard.press('Control+z');
        await page.waitForTimeout(700);
      }
    }
  });
}

test('19. IME input, pointercancel and document changes during a resize', async ({ page }) => {
  await setup(page);
  const before = await snapshot(page);
  const b0 = await bbox(page, 'B');
  const cdp = await page.context().newCDPSession(page);
  await grab(page, 'B', 'se', 60, 40);
  await cdp.send('Input.imeSetComposition', { text: '한', selectionStart: 1, selectionEnd: 1 });
  await cdp.send('Input.insertText', { text: '한' });
  await expect(page.getByTestId('node-editor')).not.toHaveAttribute('data-editing', 'true');
  await expect(page.locator('[data-resizing]')).toHaveCount(1);
  await release(page);
  await expect(page.getByTestId('node-editor')).toHaveValue('');
  expect(treeOf((await snapshot(page)).doc)).toEqual(treeOf(before.doc));
  expect((await snapshot(page)).undoDepth).toBe(before.undoDepth + 1);
  await page.keyboard.press('Control+z');
  await cameraStill(page);

  const cancelled = async (label: string, act: () => Promise<unknown>) => {
    await fitView(page);
    const w0 = (await rectOf(page, 'B')).w;
    await grab(page, 'B', 'se', 60, 40);
    await act();
    await expect(page.locator('[data-resizing]'), label).toHaveCount(0);
    await page.mouse.move(900, 700, { steps: 3 });
    await release(page);
    expect(await boxOf(page, 'B'), label).toBeUndefined();
    expect((await rectOf(page, 'B')).w, label).toBe(w0);
    const k = await zoomOf(page);
    expect((await bbox(page, 'B')).width / k, label).toBeCloseTo(w0, 0);
  };
  const domClick = (testid: string) => page.evaluate((i) => (document.querySelector(`[data-testid="${i}"]`) as HTMLElement).click(), testid);
  await cancelled('pointercancel', () => page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel'))));
  await cancelled('layout mode change', () => domClick('toggle-free'));
  await domClick('toggle-free');
  await cancelled('undo', () => domClick('undo'));
  await domClick('redo');
  await cancelled('view change', () => domClick('view-tree'));
  expect(b0.width).toBeGreaterThan(0);
});

test('19. reduced motion and dark theme', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await setup(page);
  await page.evaluate(() => {
    (window as any).__anim = 0;
    new MutationObserver(() => { if (document.querySelector('[data-testid="canvas"]')!.getAttribute('data-animating') === 'true') (window as any).__anim++; })
      .observe(document.querySelector('[data-testid="canvas"]')!, { attributes: true, attributeFilter: ['data-animating'] });
  });
  await expect(page.locator('.app')).toHaveAttribute('data-theme', 'dark');
  await grab(page, 'B', 'se', 120, 80);
  await page.screenshot({ path: 'test-results/qa-shots/dark-resizing.png' });
  await release(page);
  expect(await page.evaluate(() => (window as any).__anim)).toBe(0);
  expect((await boxOf(page, 'B'))!.w).toBeGreaterThan(150);
  expect(await domOverlaps(page)).toEqual([]);
  await (await node(page, 'B')).hover();
  await page.waitForTimeout(200);
  await page.screenshot({ path: 'test-results/qa-shots/dark-hover.png' });
});

test('19. SVG and PNG export keep the resized size and wrapping', async ({ page }) => {
  await setup(page);
  await grab(page, LONG, 'se', -200, 60);
  await release(page);
  await grab(page, 'R', 'se', 60, 60);
  await release(page);
  await grab(page, 'D', 'sw', 100, 50);
  await release(page);
  const dl = async (kind: string) => {
    await page.getByTestId('export-menu').click();
    return (await Promise.all([page.waitForEvent('download'), page.getByTestId(`export-${kind}`).click()]))[0];
  };
  const svg = await readDownloadText(await dl('svg'));
  const sizes = await page.evaluate((src) => [...new DOMParser().parseFromString(src, 'image/svg+xml').querySelectorAll('g > g')]
    .map((g) => { const r = g.querySelector('rect')!; return { w: +r.getAttribute('width')!, h: +r.getAttribute('height')!, lines: [...g.querySelectorAll('text')].map((t) => t.textContent) }; }), svg);
  for (const t of [LONG, 'R', 'D']) {
    const r = await rectOf(page, t);
    const hit = sizes.find((s) => s.lines.join(' ') === t)!;
    expect([hit.w, hit.h], t).toEqual([r.w, r.h]);
  }
  expect(sizes.find((s) => s.lines.join(' ') === LONG)!.lines.length).toBeGreaterThan(2);
  await (await dl('png')).saveAs('test-results/qa-shots/resized.png');
  await page.screenshot({ path: 'test-results/qa-shots/resized-screen.png' });
});

for (const text of ['keyboard-first mind-mapping editor', 'https://example.com/a/b/c?q=1&r=2']) {
  test(`19. editing a node shrunk to the minimum never clips the text: ${text}`, async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('R', n('P', n(text))));
    await fitView(page);
    await clickNode(page, await idFor(page, text));
    await grab(page, text, 'se', -600, -400);
    await release(page);
    expect(await spills(page)).toEqual([]);
    await page.keyboard.press('F2');
    const ed = page.getByTestId('node-editor');
    await expect(ed).toHaveAttribute('data-editing', 'true');
    await expect(ed).toHaveValue(text);
    const m = await ed.evaluate((e) => ({ sh: e.scrollHeight, ch: e.clientHeight, sw: e.scrollWidth, cw: e.clientWidth }));
    expect(m.sh).toBeLessThanOrEqual(m.ch);
    expect(m.sw).toBeLessThanOrEqual(m.cw);
  });
}

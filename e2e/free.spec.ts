import type { Page } from '@playwright/test';
import {
  buildMap, cameraStill, childTexts, descendants, expect, freshApp, idOf, n, nodeLoc, readDownloadText, reload, scoreOf,
  selectText, settle, snapshot, test, treeOf, type Snap,
} from './helpers';

/* SPEC 4.2 / criterion 18: free placement, real mouse. */

const MAP = n('R', n('P1', n('A'), n('B', n('b1'))), n('P2', n('C'), n('D')));

async function setup(page: Page) {
  await freshApp(page);
  await buildMap(page, MAP);
  await page.keyboard.press('Home');
  await cameraStill(page);
}
const canvas = (page: Page) => page.getByTestId('canvas');
async function toggleFree(page: Page) {
  await page.keyboard.press('Alt+m');
  await settle(page);
}
async function centre(page: Page, text: string, still = true) {
  if (still) await cameraStill(page);
  const s = await snapshot(page);
  const b = (await nodeLoc(page, idOf(s.doc, text)).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
/** Real mouse drag of node `text` by (dx,dy) screen px. */
async function dragBy(page: Page, text: string, dx: number, dy: number, release = true) {
  const c = await centre(page, text);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + dx, c.y + dy, { steps: 12 });
  if (release) {
    await page.mouse.up();
    await settle(page);
  }
}
function delta(a: Snap, b: Snap, text: string) {
  const id = idOf(a.doc, text);
  return { dx: b.rects[id].x - a.rects[id].x, dy: b.rects[id].y - a.rects[id].y };
}
function samePositions(actual: Snap, expected: Snap) {
  for (const [id, r] of Object.entries(expected.rects)) {
    expect(actual.rects[id].x, `x of ${expected.doc.nodes[id].text}`).toBeCloseTo(r.x, 1);
    expect(actual.rects[id].y, `y of ${expected.doc.nodes[id].text}`).toBeCloseTo(r.y, 1);
  }
}
/** Node `text` and its descendants moved by one common non-zero delta; everything else stayed. */
function expectSubtreeMoved(a: Snap, b: Snap, text: string) {
  const top = idOf(a.doc, text);
  const moved = new Set([top, ...descendants(a.doc, top)]);
  const d = delta(a, b, text);
  expect(Math.hypot(d.dx, d.dy)).toBeGreaterThan(20);
  for (const id of Object.keys(a.rects)) {
    const t = a.doc.nodes[id].text;
    const g = delta(a, b, t);
    expect(g.dx, `dx of ${t}`).toBeCloseTo(moved.has(id) ? d.dx : 0, 1);
    expect(g.dy, `dy of ${t}`).toBeCloseTo(moved.has(id) ? d.dy : 0, 1);
  }
  return d;
}
/** DOM boxes agree with the layout rects (the nodes are really drawn there). */
async function expectDomMatches(page: Page) {
  const s = await snapshot(page);
  const root = s.doc.rootId;
  const rb = (await nodeLoc(page, root).boundingBox())!;
  const k = rb.width / s.rects[root].w;
  for (const id of Object.keys(s.rects)) {
    const b = (await nodeLoc(page, id).boundingBox())!;
    expect(b.x + b.width / 2 - (rb.x + rb.width / 2)).toBeCloseTo((s.rects[id].x - s.rects[root].x) * k, 0);
    expect(b.y + b.height / 2 - (rb.y + rb.height / 2)).toBeCloseTo((s.rects[id].y - s.rects[root].y) * k, 0);
  }
}

test.describe('18. free placement', () => {
  test.beforeEach(async ({ page }) => setup(page));

  test('toggle by Alt+M and toolbar reflects aria-pressed; not an undo step', async ({ page }) => {
    const before = await snapshot(page);
    const sw = page.getByTestId('toggle-free');
    await expect(sw).toHaveAttribute('aria-pressed', 'false');
    await toggleFree(page);
    await expect(sw).toHaveAttribute('aria-pressed', 'true');
    await expect(canvas(page)).toHaveAttribute('data-layout-mode', 'free');
    await sw.click();
    await settle(page);
    await expect(sw).toHaveAttribute('aria-pressed', 'false');
    await expect(canvas(page)).toHaveAttribute('data-layout-mode', 'auto');
    await sw.click();
    await settle(page);
    await expect(sw).toHaveAttribute('aria-pressed', 'true');
    expect((await snapshot(page)).undoDepth).toBe(before.undoDepth);
  });

  test('repeated Alt+M keeps only one layout-mode toast', async ({ page }) => {
    for (let i = 0; i < 6; i++) await page.keyboard.press('Alt+m');
    await expect(page.getByTestId('toast').filter({ hasText: '모드' })).toHaveCount(1);
    await expect(page.getByTestId('toast').filter({ hasText: '자동 정렬 모드' })).toHaveCount(1);
  });

  for (const view of ['mindmap', 'tree'] as const) {
    test(`${view}: drag moves node + descendants only; undo/redo restore; structure unchanged`, async ({ page }) => {
      if (view === 'tree') await page.keyboard.press('Alt+2');
      await settle(page);
      await toggleFree(page);
      const a = await snapshot(page);
      await dragBy(page, 'P1', 70, 90);
      const b = await snapshot(page);
      expectSubtreeMoved(a, b, 'P1');
      await expectDomMatches(page);
      expect(treeOf(b.doc)).toEqual(treeOf(a.doc));
      expect(b.undoDepth).toBe(a.undoDepth + 1);
      await page.keyboard.press('Control+z');
      await settle(page);
      samePositions(await snapshot(page), a);
      await expectDomMatches(page);
      await page.keyboard.press('Control+Shift+z');
      await settle(page);
      samePositions(await snapshot(page), b);
    });
  }

  test('camera does not jump on drop; delta follows the pointer when zoomed', async ({ page }) => {
    await toggleFree(page);
    for (let i = 0; i < 2; i++) await page.getByTestId('zoom-in').click();
    await page.waitForTimeout(300);
    const c0 = await centre(page, 'B');
    const r0 = await centre(page, 'R');
    await dragBy(page, 'B', 60, 40);
    await page.waitForTimeout(400);
    const c1 = await centre(page, 'B');
    const r1 = await centre(page, 'R');
    expect(r1.x).toBeCloseTo(r0.x, 0);
    expect(r1.y).toBeCloseTo(r0.y, 0);
    expect(c1.x - c0.x).toBeCloseTo(60, 0);
    expect(c1.y - c0.y).toBeCloseTo(40, 0);
  });

  test('Esc mid-drag restores; release afterwards records nothing', async ({ page }) => {
    await toggleFree(page);
    const a = await snapshot(page);
    const c0 = await centre(page, 'B');
    await dragBy(page, 'B', 90, 70, false);
    expect((await centre(page, 'B')).x).toBeCloseTo(c0.x + 90, 0); // follows the pointer live
    await page.keyboard.press('Escape');
    expect((await centre(page, 'B')).x).toBeCloseTo(c0.x, 0);
    await page.mouse.move(c0.x + 200, c0.y + 200, { steps: 4 });
    await page.mouse.up();
    await settle(page);
    const b = await snapshot(page);
    samePositions(b, a);
    expect(b.undoDepth).toBe(a.undoDepth);
    await expectDomMatches(page);
  });

  test('a click or sub-threshold wiggle and a root drag record nothing', async ({ page }) => {
    await toggleFree(page);
    const a = await snapshot(page);
    await dragBy(page, 'B', 3, 3);
    await dragBy(page, 'R', 120, 80);
    const b = await snapshot(page);
    samePositions(b, a);
    expect(b.undoDepth).toBe(a.undoDepth);
  });

  test('reload keeps mode and positions; auto hides them; free restores them', async ({ page }) => {
    const auto = await snapshot(page);
    await toggleFree(page);
    await dragBy(page, 'P1', 60, 120);
    const moved = await snapshot(page);
    await page.waitForTimeout(500);
    await reload(page);
    await expect(canvas(page)).toHaveAttribute('data-layout-mode', 'free');
    await expect(page.getByTestId('toggle-free')).toHaveAttribute('aria-pressed', 'true');
    samePositions(await snapshot(page), moved);
    await expectDomMatches(page);
    await toggleFree(page);
    samePositions(await snapshot(page), auto);
    await expectDomMatches(page);
    await page.waitForTimeout(500);
    await reload(page);
    await expect(canvas(page)).toHaveAttribute('data-layout-mode', 'auto');
    samePositions(await snapshot(page), auto);
    await toggleFree(page);
    samePositions(await snapshot(page), moved);
  });

  test('Alt+S returns every node to its auto position, one undo brings offsets back', async ({ page }) => {
    await toggleFree(page);
    await dragBy(page, 'P1', 60, 120);
    await dragBy(page, 'C', -50, 60);
    const moved = await snapshot(page);
    await page.keyboard.press('Alt+s');
    await settle(page);
    const sorted = await snapshot(page);
    expect(sorted.undoDepth).toBe(moved.undoDepth + 1);
    expect((sorted.doc as any).offsets).toBeUndefined();
    await expect(canvas(page)).toHaveAttribute('data-layout-mode', 'free');
    await toggleFree(page);
    samePositions(await snapshot(page), sorted);
    await toggleFree(page);
    await page.keyboard.press('Control+z');
    await settle(page);
    const undone = await snapshot(page);
    samePositions(undone, moved);
    expect(treeOf(undone.doc)).toEqual(treeOf(moved.doc));
  });

  test('positions are per view; palette reset clears only the current view', async ({ page }) => {
    await toggleFree(page);
    const mmAuto = await snapshot(page);
    await dragBy(page, 'B', 50, 80);
    const mmMoved = await snapshot(page);
    await page.keyboard.press('Alt+2');
    await settle(page);
    const trAuto = await snapshot(page);
    await toggleFree(page);
    samePositions(await snapshot(page), trAuto); // tree was never moved
    await toggleFree(page);
    await dragBy(page, 'D', 40, 90);
    const trMoved = await snapshot(page);
    expectSubtreeMoved(trAuto, trMoved, 'D');
    await page.keyboard.press('Alt+1');
    await settle(page);
    samePositions(await snapshot(page), mmMoved);

    await page.getByTestId('open-palette').click();
    await expect(page.getByTestId('command-palette')).toBeVisible();
    await page.keyboard.insertText('위치 초기화');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('command-palette')).toHaveCount(0);
    await settle(page);
    await expect.poll(async () => (await snapshot(page)).undoDepth).toBe(trMoved.undoDepth + 1);
    await settle(page);
    samePositions(await snapshot(page), mmAuto);
    await page.keyboard.press('Alt+2');
    await settle(page);
    samePositions(await snapshot(page), trMoved);
    await page.keyboard.press('Alt+1');
    await page.keyboard.press('Control+z');
    await settle(page);
    samePositions(await snapshot(page), mmMoved);
  });

  test('arrow navigation uses the actual positions', async ({ page }) => {
    await toggleFree(page);
    // carry A far to the right of everything (it was on the same side as before)
    const a0 = await snapshot(page);
    const side = Math.sign(a0.rects[idOf(a0.doc, 'A')].x - a0.rects[a0.doc.rootId].x);
    const leftText = side < 0 ? 'A' : 'C'; // a node on the left half
    await dragBy(page, leftText, 1360 - (await centre(page, leftText)).x, 0);
    const s = await snapshot(page);
    const moved = idOf(s.doc, leftText);
    for (const [id, r] of Object.entries(s.rects)) if (id !== moved) expect(s.rects[moved].x).toBeGreaterThan(r.x);
    // from the root, pick the expected -> target with the SPEC scoring over ACTUAL rects
    await selectText(page, 'R');
    let best = '', bestScore = Infinity;
    for (const [id, r] of Object.entries(s.rects)) {
      const sc = scoreOf(s.rects[s.doc.rootId], r, 'right');
      if (id !== s.doc.rootId && sc !== null && sc < bestScore) { best = id; bestScore = sc; }
    }
    await page.keyboard.press('ArrowRight');
    expect((await snapshot(page)).selectedId).toBe(best);
    // the carried node is now the rightmost: Right keeps it, Left picks by its actual position
    await selectText(page, leftText);
    await page.keyboard.press('ArrowRight');
    expect((await snapshot(page)).selectedId).toBe(moved);
    let left = '', leftScore = Infinity;
    for (const [id, r] of Object.entries(s.rects)) {
      const sc = scoreOf(s.rects[moved], r, 'left');
      if (id !== moved && sc !== null && sc < leftScore) { left = id; leftScore = sc; }
    }
    await page.keyboard.press('ArrowLeft');
    expect((await snapshot(page)).selectedId).toBe(left);
  });

  test('new child appears beside its moved parent; delete keeps promoted children in place', async ({ page }) => {
    await toggleFree(page);
    await dragBy(page, 'B', 40, 130);
    const a = await snapshot(page);
    await selectText(page, 'B');
    await page.keyboard.press('Tab');
    await page.keyboard.insertText('b2');
    await page.keyboard.press('Enter');
    await settle(page);
    const b = await snapshot(page);
    const B = b.rects[idOf(b.doc, 'B')], b2 = b.rects[idOf(b.doc, 'b2')];
    expect(Math.hypot(B.x - b2.x, B.y - b2.y)).toBeLessThan(250);
    await selectText(page, 'B');
    await page.keyboard.press('Delete');
    await settle(page);
    const c = await snapshot(page);
    expect(childTexts(c.doc, idOf(c.doc, 'P1'))).toEqual(['A', 'b1', 'b2']);
    // the promoted child keeps the deleted parent's offset (it must not snap back to the old column)
    const id = idOf(c.doc, 'b1');
    expect((c.doc as any).offsets.mindmap[id]).toEqual((a.doc as any).offsets.mindmap[idOf(a.doc, 'B')]);
  });

  test('SVG export reflects the moved position', async ({ page }) => {
    const exportPos = async () => {
      await page.getByTestId('export-menu').click();
      const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-svg').click()]);
      const svg = await readDownloadText(dl);
      return page.evaluate((src) => {
        const d = new DOMParser().parseFromString(src, 'image/svg+xml');
        const out: Record<string, { x: number; y: number }> = {};
        d.querySelectorAll('text').forEach((t) => (out[t.textContent!] = { x: +t.getAttribute('x')!, y: +t.getAttribute('y')! }));
        return out;
      }, svg);
    };
    await toggleFree(page);
    const a = await snapshot(page);
    const e0 = await exportPos();
    await dragBy(page, 'B', 80, 150);
    const b = await snapshot(page);
    const e1 = await exportPos();
    const d = delta(a, b, 'B');
    for (const t of ['B', 'b1']) {
      expect(e1[t].x - e1.R.x - (e0[t].x - e0.R.x)).toBeCloseTo(d.dx, 1);
      expect(e1[t].y - e1.R.y - (e0[t].y - e0.R.y)).toBeCloseTo(d.dy, 1);
    }
    expect(e1.A.y - e1.R.y).toBeCloseTo(e0.A.y - e0.R.y, 1);
    await toggleFree(page);
    const e2 = await exportPos();
    expect(e2.B.y - e2.R.y).toBeCloseTo(e0.B.y - e0.R.y, 1);
  });
});

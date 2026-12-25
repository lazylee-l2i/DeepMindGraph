import type { Page } from '@playwright/test';
import {
  ARROW, buildMap, clickNode, centreOf, expect, freshApp, n, normRects, scoreOf, snapshot, test, waitIdle, type Dir, type Spec,
} from './helpers';

const MAP: Spec = n('R',
  n('A', n('A1', n('A1a'), n('A1b')), n('A2')),
  n('B', n('B1')),
  n('C', n('C1'), n('C2'), n('C3')),
  n('D'),
  n('E', n('E1', n('E1a'))),
);
const DIRS: Dir[] = ['up', 'down', 'left', 'right'];

async function setView(page: Page, view: 'mindmap' | 'tree') {
  await page.keyboard.press(view === 'mindmap' ? 'Alt+1' : 'Alt+2');
  await expect(page.getByTestId('canvas')).toHaveAttribute('data-view', view);
  await waitIdle(page);
}

for (const view of ['mindmap', 'tree'] as const) {
  test.describe(`criterion 5: direction moves (${view} view)`, () => {
    test(`geometry-checked moves from every node in all four directions`, async ({ page }) => {
      test.setTimeout(120_000);
      await freshApp(page);
      await buildMap(page, MAP);
      await setView(page, view);
      const ids = Object.keys((await snapshot(page)).doc.nodes);
      let useAlt = false;
      for (const from of ids) {
        for (const dir of DIRS) {
          await page.keyboard.press('Home');
          await waitIdle(page);
          await clickNode(page, from);
          const rects = await normRects(page);
          const scores = Object.entries(rects)
            .filter(([id]) => id !== from)
            .map(([id, r]) => ({ id, score: scoreOf(rects[from], r, dir) }))
            .filter((c): c is { id: string; score: number } => c.score !== null);
          useAlt = !useAlt;
          await page.keyboard.press(useAlt ? `Alt+${ARROW[dir]}` : ARROW[dir]);
          const after = (await snapshot(page)).selectedId;
          const label = `${view}: from ${from} ${dir}`;
          if (!scores.length) {
            expect(after, `${label}: no candidates -> selection stays`).toBe(from);
          } else {
            const best = Math.min(...scores.map((c) => c.score));
            const chosen = scores.find((c) => c.id === after);
            expect(chosen, `${label}: chosen node must be in the half-plane (got ${after})`).toBeTruthy();
            expect(chosen!.score, `${label}: no candidate may score better`).toBeLessThanOrEqual(best + 1);
          }
        }
      }
    });

    test('outward move from the extreme node does not change selection', async ({ page }) => {
      await freshApp(page);
      await buildMap(page, MAP);
      await setView(page, view);
      const rects = await normRects(page);
      const extreme = (key: (r: { x: number; y: number; w: number; h: number }) => number, max: boolean) =>
        Object.entries(rects).sort((a, b) => (max ? key(b[1]) - key(a[1]) : key(a[1]) - key(b[1])))[0][0];
      const cases: Array<[Dir, string]> = view === 'mindmap'
        ? [['right', extreme((r) => centreOf(r).x, true)], ['left', extreme((r) => centreOf(r).x, false)]]
        : [['down', extreme((r) => centreOf(r).y, true)], ['up', extreme((r) => centreOf(r).y, false)]];
      for (const [dir, id] of cases) {
        await page.keyboard.press('Home');
        await waitIdle(page);
        await clickNode(page, id);
        await page.keyboard.press(ARROW[dir]);
        expect((await snapshot(page)).selectedId, `${dir} from extreme node`).toBe(id);
      }
    });
  });
}

test('5. mindmap: from root, Right goes to the right branch and Left to the left branch', async ({ page }) => {
  await freshApp(page);
  await buildMap(page, MAP);
  await setView(page, 'mindmap');
  const s = await snapshot(page);
  const rects = await normRects(page);
  const rootC = centreOf(rects[s.doc.rootId]);
  await clickNode(page, s.doc.rootId);
  await page.keyboard.press('ArrowRight');
  let sel = (await snapshot(page)).selectedId;
  expect(s.doc.nodes[sel].parentId, 'right target is a first-level branch').toBe(s.doc.rootId);
  expect(centreOf(rects[sel]).x).toBeGreaterThan(rootC.x);
  await clickNode(page, s.doc.rootId);
  await page.keyboard.press('ArrowLeft');
  sel = (await snapshot(page)).selectedId;
  expect(s.doc.nodes[sel].parentId, 'left target is a first-level branch').toBe(s.doc.rootId);
  expect(centreOf(rects[sel]).x).toBeLessThan(rootC.x);
});

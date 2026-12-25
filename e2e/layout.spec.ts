import type { Page } from '@playwright/test';
import { buildMap, centreOf, depthOf, domOverlaps, expect, freshApp, n, normRects, overlappingPairs, snapshot, test, waitIdle, type Spec } from './helpers';

const LONG1 = 'A very long label that keeps going well past forty characters to force wrapping';
const LONG2 = '아주 긴 한글 이름이 계속 이어져서 마흔 글자를 훌쩍 넘기고 줄바꿈을 강제로 일으키는 노드입니다';
const LONG3 = 'Supercalifragilisticexpialidocious_unbreakable_token_without_spaces_0123456789';

const BIG: Spec = n('Center',
  n('Alpha', n('Alpha-1'), n('Alpha-2', n('Alpha-2a'), n('Alpha-2b')), n(LONG1)),
  n('베타', n('베타-1'), n('베타-2'), n('베타-3')),
  n('Gamma', n('Gamma-1', n(LONG2)), n('Gamma-2')),
  n('Delta', n('Delta-1'), n(LONG3), n('Delta-3', n('Delta-3a'))),
  n('Epsilon', n('Eps-1'), n('Eps-2'), n('Eps-3'), n('Eps-4')),
  n('Zeta', n('Zeta-1', n('Zeta-1a', n('Zeta-1a-i'))), n('Zeta-2')),
  n('Eta'),
);

async function build(page: Page) {
  await freshApp(page);
  await buildMap(page, BIG);
  const s = await snapshot(page);
  expect(Object.keys(s.doc.nodes).length).toBeGreaterThanOrEqual(30);
  return s;
}

const near = (a: number, b: number, tol = 1.5) => Math.abs(a - b) <= tol;

test.describe('criterion 10: layout readability', () => {
  test('mindmap view: no overlaps; same depth shares a column per side', async ({ page }) => {
    test.setTimeout(180_000);
    const s = await build(page);
    await page.keyboard.press('Alt+1');
    await expect(page.getByTestId('canvas')).toHaveAttribute('data-view', 'mindmap');
    await waitIdle(page);
    const r = await normRects(page);
    expect(Object.keys(r).length).toBe(Object.keys(s.doc.nodes).length);
    expect(overlappingPairs(r), 'getRects overlaps').toEqual([]);
    expect(await domOverlaps(page), 'DOM overlaps').toEqual([]);
    const rootC = centreOf(r[s.doc.rootId]);
    const groups = new Map<string, number[]>();
    for (const id of Object.keys(r)) {
      if (id === s.doc.rootId) continue;
      const right = centreOf(r[id]).x > rootC.x;
      const key = `${right ? 'R' : 'L'}${depthOf(s.doc, id)}`;
      const edge = right ? r[id].x : r[id].x + r[id].w;
      groups.set(key, [...(groups.get(key) ?? []), edge]);
    }
    expect([...groups.keys()].some((k) => k.startsWith('R'))).toBe(true);
    expect([...groups.keys()].some((k) => k.startsWith('L'))).toBe(true);
    for (const [key, edges] of groups) {
      expect(near(Math.min(...edges), Math.max(...edges)), `column ${key}: edges ${edges.join(',')}`).toBe(true);
    }
    for (const id of Object.keys(r)) expect(r[id].w, `width of ${s.doc.nodes[id].text}`).toBeLessThan(420);
  });

  test('tree view: no overlaps; same depth shares a row', async ({ page }) => {
    test.setTimeout(180_000);
    const s = await build(page);
    await page.keyboard.press('Alt+2');
    await expect(page.getByTestId('canvas')).toHaveAttribute('data-view', 'tree');
    await waitIdle(page);
    const r = await normRects(page);
    expect(Object.keys(r).length).toBe(Object.keys(s.doc.nodes).length);
    expect(overlappingPairs(r), 'getRects overlaps').toEqual([]);
    expect(await domOverlaps(page), 'DOM overlaps').toEqual([]);
    const rows = new Map<number, number[]>();
    for (const id of Object.keys(r)) rows.set(depthOf(s.doc, id), [...(rows.get(depthOf(s.doc, id)) ?? []), centreOf(r[id]).y]);
    for (const [d, ys] of rows) expect(near(Math.min(...ys), Math.max(...ys)), `row depth ${d}: ${ys.join(',')}`).toBe(true);
    // rows go top-to-bottom with increasing depth
    const ys = [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v[0]);
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThan(ys[i - 1]);
  });
});

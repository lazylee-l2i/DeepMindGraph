import { buildMap, expect, freshApp, n, selectText, snapshot, test, waitIdle } from './helpers';

test('11. Alt+1 / Alt+2 switch views keeping ids, names, order and selection', async ({ page }) => {
  await freshApp(page);
  await buildMap(page, n('R', n('A', n('A1'), n('A2')), n('B', n('B1')), n('C')));
  const sel = await selectText(page, 'A2');
  const before = await snapshot(page);
  const canvas = page.getByTestId('canvas');
  const nodeIds = async () => page.locator('[data-testid="canvas"] [data-node-id]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.nodeId));
  const idsBefore = (await nodeIds()).sort();

  await page.keyboard.press('Alt+2');
  await expect(canvas).toHaveAttribute('data-view', 'tree');
  await waitIdle(page);
  let s = await snapshot(page);
  expect(s.doc).toEqual(before.doc);
  expect(s.selectedId).toBe(sel);
  expect((await nodeIds()).sort()).toEqual(idsBefore);
  await expect(page.locator(`[data-node-id="${sel}"]`)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator(`[data-node-id="${sel}"] [data-role="label"]`)).toHaveText('A2');
  expect(s.undoDepth, 'view change is not an edit').toBe(before.undoDepth);

  await page.keyboard.press('Alt+1');
  await expect(canvas).toHaveAttribute('data-view', 'mindmap');
  await waitIdle(page);
  s = await snapshot(page);
  expect(s.doc).toEqual(before.doc);
  expect(s.selectedId).toBe(sel);

  await page.getByTestId('view-tree').click();
  await expect(canvas).toHaveAttribute('data-view', 'tree');
  await page.getByTestId('view-mindmap').click();
  await expect(canvas).toHaveAttribute('data-view', 'mindmap');
  expect((await snapshot(page)).doc).toEqual(before.doc);
});

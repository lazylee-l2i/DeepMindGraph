import { buildMap, childTexts, expect, freshApp, idOf, n, normRects, selectText, settle, snapshot, subtreeHeight, test, waitIdle, type Doc } from './helpers';

const MAP = n('R',
  n('Shallow', n('s1')),
  n('Mid', n('m1', n('m2'))),
  n('Deep', n('d1', n('d2', n('d3')))),
  n('Flat'),
);

function assertSorted(doc: Doc) {
  for (const node of Object.values(doc.nodes)) {
    const hs = node.children.map((c) => subtreeHeight(doc, c));
    for (let i = 1; i < hs.length; i++) expect(hs[i - 1], `children of ${node.text} sorted by depth desc`).toBeGreaterThanOrEqual(hs[i]);
  }
}

test.describe('criterion 9: depth sort', () => {
  test('Alt+S sorts by depth with animation, toast, and a single Ctrl+Z restores the order', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, MAP);
    await settle(page);
    const canvas = page.getByTestId('canvas');
    const before = await snapshot(page);
    expect(childTexts(before.doc, before.doc.rootId)).toEqual(['Shallow', 'Mid', 'Deep', 'Flat']);

    const animating = page.waitForSelector('[data-testid="canvas"][data-animating="true"]', { state: 'attached', timeout: 5000 });
    await page.keyboard.press('Alt+s');
    await animating;
    await expect(canvas).toHaveAttribute('data-animating', 'true');
    await waitIdle(page);
    await expect(canvas).not.toHaveAttribute('data-animating', 'true');

    const s = await snapshot(page);
    expect(childTexts(s.doc, s.doc.rootId)).toEqual(['Deep', 'Mid', 'Shallow', 'Flat']);
    assertSorted(s.doc);
    expect(s.undoDepth).toBe(before.undoDepth + 1);
    await expect(page.getByTestId('toast').first()).toBeVisible();
    await expect(page.getByTestId('toast').first()).toContainText('정렬');

    // mindmap: deepest branch starts at the top of the right side
    await page.getByTestId('view-mindmap').click().catch(() => undefined);
    const r = await normRects(page);
    const deep = r[idOf(s.doc, 'Deep')], mid = r[idOf(s.doc, 'Mid')];
    expect(deep.x).toBeGreaterThan(r[s.doc.rootId].x);
    expect(deep.y, 'Deep above Mid on the right side').toBeLessThan(mid.y);

    // undo -> original order, animated
    const animating2 = page.waitForSelector('[data-testid="canvas"][data-animating="true"]', { state: 'attached', timeout: 5000 });
    await page.keyboard.press('Control+z');
    await animating2;
    await waitIdle(page);
    const u = await snapshot(page);
    expect(childTexts(u.doc, u.doc.rootId)).toEqual(['Shallow', 'Mid', 'Deep', 'Flat']);
    expect(u.doc.nodes).toEqual(before.doc.nodes);
    expect(u.undoDepth).toBe(before.undoDepth);
  });

  test('sorting an already sorted map records nothing and says so', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, MAP);
    await page.keyboard.press('Alt+s');
    await waitIdle(page);
    const first = await snapshot(page);
    await page.keyboard.press('Alt+s');
    await settle(page);
    const second = await snapshot(page);
    expect(second.undoDepth).toBe(first.undoDepth);
    expect(second.doc).toEqual(first.doc);
    await expect(page.getByTestId('toast').last()).toContainText('이미');
  });

  test('stable sort and nested sorting (toolbar button)', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('R', n('X', n('x1'), n('x2', n('x2a'))), n('Y'), n('Z')));
    await selectText(page, 'R');
    await page.getByTestId('sort').click();
    await waitIdle(page);
    const s = await snapshot(page);
    expect(childTexts(s.doc, idOf(s.doc, 'X'))).toEqual(['x2', 'x1']);
    expect(childTexts(s.doc, s.doc.rootId)).toEqual(['X', 'Y', 'Z']); // equal depth keeps order
    assertSorted(s.doc);
  });
});

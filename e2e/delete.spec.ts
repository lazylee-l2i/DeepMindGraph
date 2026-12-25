import { buildMap, childTexts, expect, freshApp, idOf, n, selectText, snapshot, test, type Spec } from './helpers';

const MAP: Spec = n('R', n('P'), n('M', n('m1'), n('m2')), n('Q'));

test.describe('criterion 6: single delete', () => {
  test('middle node with 2 children: children take its place in order; selection = same index; Ctrl+Z restores', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, MAP);
    const before = await snapshot(page);
    await selectText(page, 'M');
    const mid = await snapshot(page);
    await page.keyboard.press('Delete');
    const s = await snapshot(page);
    expect(childTexts(s.doc, s.doc.rootId)).toEqual(['P', 'm1', 'm2', 'Q']);
    expect(s.doc.nodes[idOf(s.doc, 'm1')].parentId).toBe(s.doc.rootId);
    expect(s.doc.nodes[idOf(s.doc, 'm2')].children).toEqual([]);
    expect(s.doc.nodes[idOf(before.doc, 'M')]).toBeUndefined();
    expect(s.selectedId, 'selection = node now at same index (first adopted child)').toBe(idOf(s.doc, 'm1'));
    expect(s.undoDepth).toBe(mid.undoDepth + 1);
    await page.keyboard.press('Control+z');
    const u = await snapshot(page);
    expect(u.doc.nodes).toEqual(before.doc.nodes);
    expect(u.doc.rootId).toBe(before.doc.rootId);
    expect(u.selectedId).toBe(idOf(before.doc, 'M'));
    expect(u.undoDepth).toBe(mid.undoDepth);
  });

  test('Backspace also deletes only the node', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, MAP);
    await selectText(page, 'M');
    await page.keyboard.press('Backspace');
    const s = await snapshot(page);
    expect(childTexts(s.doc, s.doc.rootId)).toEqual(['P', 'm1', 'm2', 'Q']);
  });

  test('leaf in the middle: selection moves to the next sibling', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('R', n('a'), n('b'), n('c')));
    await selectText(page, 'b');
    await page.keyboard.press('Delete');
    const s = await snapshot(page);
    expect(childTexts(s.doc, s.doc.rootId)).toEqual(['a', 'c']);
    expect(s.selectedId).toBe(idOf(s.doc, 'c'));
  });

  test('last leaf: selection moves to the previous sibling; only child: to the parent', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('R', n('a'), n('b')));
    await selectText(page, 'b');
    await page.keyboard.press('Delete');
    let s = await snapshot(page);
    expect(s.selectedId).toBe(idOf(s.doc, 'a'));
    await page.keyboard.press('Delete');
    s = await snapshot(page);
    expect(s.doc.nodes[s.doc.rootId].children).toEqual([]);
    expect(s.selectedId).toBe(s.doc.rootId);
  });

  test('last node with children: first adopted child is selected', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('R', n('a'), n('M', n('m1'), n('m2'))));
    await selectText(page, 'M');
    await page.keyboard.press('Delete');
    const s = await snapshot(page);
    expect(childTexts(s.doc, s.doc.rootId)).toEqual(['a', 'm1', 'm2']);
    expect(s.selectedId).toBe(idOf(s.doc, 'm1'));
  });

  test('Delete on root does nothing and records nothing', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, MAP);
    await selectText(page, 'R');
    const before = await snapshot(page);
    await page.keyboard.press('Delete');
    await page.keyboard.press('Backspace');
    const after = await snapshot(page);
    expect(after.doc).toEqual(before.doc);
    expect(after.undoDepth).toBe(before.undoDepth);
    expect(after.selectedId).toBe(before.selectedId);
  });
});

test.describe('criterion 7: subtree delete', () => {
  test('Shift+Delete removes node and all descendants; one Ctrl+Z restores everything', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('R', n('P'), n('M', n('m1', n('deep')), n('m2')), n('Q')));
    await selectText(page, 'M');
    const before = await snapshot(page);
    await page.keyboard.press('Shift+Delete');
    const s = await snapshot(page);
    for (const t of ['M', 'm1', 'm2', 'deep']) expect(Object.values(s.doc.nodes).some((x) => x.text === t), t).toBe(false);
    expect(Object.keys(s.doc.nodes)).toHaveLength(Object.keys(before.doc.nodes).length - 4);
    expect(childTexts(s.doc, s.doc.rootId)).toEqual(['P', 'Q']);
    expect(s.selectedId).toBe(idOf(s.doc, 'Q'));
    expect(s.undoDepth, 'one history entry').toBe(before.undoDepth + 1);
    await page.keyboard.press('Control+z');
    const u = await snapshot(page);
    expect(u.doc.nodes).toEqual(before.doc.nodes);
    expect(u.selectedId).toBe(before.selectedId);
    expect(u.undoDepth).toBe(before.undoDepth);
  });

  test('Shift+Delete on root does nothing', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, MAP);
    await selectText(page, 'R');
    const before = await snapshot(page);
    await page.keyboard.press('Shift+Delete');
    const after = await snapshot(page);
    expect(after.doc).toEqual(before.doc);
    expect(after.undoDepth).toBe(before.undoDepth);
  });
});

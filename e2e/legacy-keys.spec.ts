import { buildMap, childTexts, expect, expectEditing, freshApp, idOf, n, selectText, snapshot, test, waitIdle } from './helpers';

for (const combo of ['Alt++', 'Alt+Equal', 'Alt+Shift+Equal']) {
  test.describe(`Alt+plus alias (${combo})`, () => {
    test('adds an empty child, selection stays, no edit mode; twice -> two children', async ({ page }) => {
      await freshApp(page);
      await buildMap(page, n('R', n('P')));
      const p = await selectText(page, 'P');
      const d0 = (await snapshot(page)).undoDepth;
      await page.keyboard.press(combo);
      let s = await snapshot(page);
      expect(s.doc.nodes[p].children).toHaveLength(1);
      expect(s.doc.nodes[s.doc.nodes[p].children[0]].text).toBe('');
      expect(s.selectedId).toBe(p);
      await expectEditing(page, false);
      expect(s.undoDepth).toBe(d0 + 1);
      await page.keyboard.press(combo);
      s = await snapshot(page);
      expect(s.doc.nodes[p].children).toHaveLength(2);
      expect(s.doc.nodes[p].children.map((c) => s.doc.nodes[c].text)).toEqual(['', '']);
      expect(s.selectedId).toBe(p);
      await expectEditing(page, false);
      await page.keyboard.press('Control+z');
      expect((await snapshot(page)).doc.nodes[p].children).toHaveLength(1);
    });
  });
}

test.describe('Ctrl+ArrowRight sibling', () => {
  test('non-root: adds a sibling right after, selects it, no edit mode', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('R', n('A'), n('B')));
    const a = await selectText(page, 'A');
    const d0 = (await snapshot(page)).undoDepth;
    await page.keyboard.press('Control+ArrowRight');
    const s = await snapshot(page);
    const kids = s.doc.nodes[s.doc.rootId].children;
    expect(kids).toHaveLength(3);
    expect(kids[0]).toBe(a);
    expect(s.doc.nodes[kids[1]].text).toBe('');
    expect(s.doc.nodes[kids[2]].text).toBe('B');
    expect(s.selectedId).toBe(kids[1]);
    await expectEditing(page, false);
    expect(s.undoDepth).toBe(d0 + 1);
  });

  test('root: no-op, no history', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('R', n('A')));
    await selectText(page, 'R');
    const before = await snapshot(page);
    await page.keyboard.press('Control+ArrowRight');
    const after = await snapshot(page);
    expect(after.doc).toEqual(before.doc);
    expect(after.undoDepth).toBe(before.undoDepth);
    expect(after.selectedId).toBe(before.selectedId);
    await expectEditing(page, false);
  });
});

for (const combo of ['Alt+-', 'Alt+Minus']) {
  test(`${combo} deletes only the node; children are promoted in place`, async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('R', n('P'), n('M', n('m1'), n('m2')), n('Q')));
    await selectText(page, 'M');
    await page.keyboard.press(combo);
    const s = await snapshot(page);
    expect(childTexts(s.doc, s.doc.rootId)).toEqual(['P', 'm1', 'm2', 'Q']);
    expect(s.selectedId).toBe(idOf(s.doc, 'm1'));
    await page.keyboard.press('Control+z');
    expect(childTexts((await snapshot(page)).doc, s.doc.rootId)).toEqual(['P', 'M', 'Q']);
  });
}

test('Alt+V sorts by depth (animating toggles) and is one undo step', async ({ page }) => {
  await freshApp(page);
  await buildMap(page, n('R', n('Shallow', n('s1')), n('Deep', n('d1', n('d2')))));
  const before = await snapshot(page);
  const animating = page.waitForSelector('[data-testid="canvas"][data-animating="true"]', { state: 'attached', timeout: 5000 });
  await page.keyboard.press('Alt+v');
  await animating;
  await waitIdle(page);
  const s = await snapshot(page);
  expect(childTexts(s.doc, s.doc.rootId)).toEqual(['Deep', 'Shallow']);
  expect(s.undoDepth).toBe(before.undoDepth + 1);
});

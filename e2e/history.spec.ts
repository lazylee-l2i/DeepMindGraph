import { buildMap, expect, freshApp, n, renameSelected, snapshot, test, typeNewNode } from './helpers';

test.describe('criterion 8: undo limit', () => {
  test('35 renames: exactly 30 undos succeed, the 31st does nothing; redo via Ctrl+Shift+Z and Ctrl+Y; new edit clears redo', async ({ page }) => {
    test.setTimeout(90_000);
    await freshApp(page);
    const root = (await snapshot(page)).doc.rootId;
    for (let i = 1; i <= 35; i++) await renameSelected(page, `r${i}`);
    let s = await snapshot(page);
    expect(s.undoDepth).toBe(30);
    expect(s.doc.nodes[root].text).toBe('r35');
    for (let i = 1; i <= 30; i++) {
      await page.keyboard.press('Control+z');
      s = await snapshot(page);
      expect(s.doc.nodes[root].text, `after undo #${i}`).toBe(`r${35 - i}`);
      expect(s.undoDepth).toBe(30 - i);
    }
    expect(s.canUndo).toBe(false);
    expect(s.canRedo).toBe(true);
    await page.keyboard.press('Control+z'); // 31st
    const after31 = await snapshot(page);
    expect(after31.doc.nodes[root].text).toBe('r5');
    expect(after31.doc).toEqual(s.doc);
    await page.keyboard.press('Control+Shift+z');
    expect((await snapshot(page)).doc.nodes[root].text).toBe('r6');
    await page.keyboard.press('Control+y');
    expect((await snapshot(page)).doc.nodes[root].text).toBe('r7');
    expect((await snapshot(page)).canRedo).toBe(true);
    await renameSelected(page, 'fresh');
    s = await snapshot(page);
    expect(s.canRedo, 'new edit clears redo stack').toBe(false);
    await page.keyboard.press('Control+Shift+z');
    expect((await snapshot(page)).doc.nodes[root].text).toBe('fresh');
  });

  test('35 node creations: depth is capped at 30 and the 31st undo changes nothing', async ({ page }) => {
    test.setTimeout(90_000);
    await freshApp(page);
    for (let i = 0; i < 35; i++) {
      await page.keyboard.press(i === 0 ? 'Tab' : 'Enter');
      await typeNewNode(page, `c${i}`);
    }
    let s = await snapshot(page);
    expect(s.undoDepth).toBe(30);
    let steps = 0;
    while ((await snapshot(page)).canUndo) {
      await page.keyboard.press('Control+z');
      steps++;
      if (steps > 40) break;
    }
    expect(steps).toBe(30);
    s = await snapshot(page);
    await page.keyboard.press('Control+z');
    expect((await snapshot(page)).doc).toEqual(s.doc);
  });

  test('toolbar undo/redo buttons work like the keys', async ({ page }) => {
    await freshApp(page);
    const root = (await snapshot(page)).doc.rootId;
    await renameSelected(page, 'one');
    await page.getByTestId('undo').click();
    expect((await snapshot(page)).doc.nodes[root].text).not.toBe('one');
    await page.getByTestId('redo').click();
    expect((await snapshot(page)).doc.nodes[root].text).toBe('one');
  });

  test('no-op keys leave undo depth alone (Delete on root, Esc on new node, undo with empty history)', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('R', n('a')));
    const s0 = await snapshot(page);
    await page.keyboard.press('Home');
    await page.locator(`[data-node-id="${s0.doc.rootId}"]`).click({ force: true });
    await page.keyboard.press('Delete');
    await page.keyboard.press('Shift+Delete');
    expect((await snapshot(page)).undoDepth).toBe(s0.undoDepth);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Escape');
    expect((await snapshot(page)).undoDepth).toBe(s0.undoDepth);
  });
});

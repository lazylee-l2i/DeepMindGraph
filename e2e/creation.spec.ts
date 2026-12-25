import { childTexts, expect, expectEditing, freshApp, idOf, nodeCount, renameSelected, snapshot, test, typeNewNode, depthOf, settle } from './helpers';

test.describe('criteria 1-3: creation', () => {
  test('1. Tab then Enter builds children A, B in order under root', async ({ page }) => {
    await freshApp(page);
    const s0 = await snapshot(page);
    await page.keyboard.press('Tab');
    await typeNewNode(page, 'A');
    await page.keyboard.press('Enter'); // sibling after A
    await typeNewNode(page, 'B');
    const s = await snapshot(page);
    expect(childTexts(s.doc, s.doc.rootId)).toEqual(['A', 'B']);
    expect(nodeCount(s.doc)).toBe(nodeCount(s0.doc) + 2);
    expect(s.selectedId).toBe(idOf(s.doc, 'B'));
    await expectEditing(page, false);
  });

  test('1. repeated Tab (commit with Enter) grows a chain one child at a time', async ({ page }) => {
    await freshApp(page);
    await page.keyboard.press('Tab');
    await typeNewNode(page, 'L1');
    await page.keyboard.press('Tab');
    await typeNewNode(page, 'L2');
    await page.keyboard.press('Tab');
    await typeNewNode(page, 'L3');
    const s = await snapshot(page);
    expect(depthOf(s.doc, idOf(s.doc, 'L1'))).toBe(1);
    expect(depthOf(s.doc, idOf(s.doc, 'L2'))).toBe(2);
    expect(depthOf(s.doc, idOf(s.doc, 'L3'))).toBe(3);
    expect(s.doc.nodes[idOf(s.doc, 'L2')].parentId).toBe(idOf(s.doc, 'L1'));
    expect(s.selectedId).toBe(idOf(s.doc, 'L3'));
  });

  test('1. Tab while editing saves the text and adds a child', async ({ page }) => {
    await freshApp(page);
    await page.keyboard.press('Tab');
    await typeNewNode(page, 'X', { commit: false });
    await page.keyboard.press('Tab');
    await typeNewNode(page, 'Y');
    const s = await snapshot(page);
    const x = idOf(s.doc, 'X');
    expect(s.doc.nodes[idOf(s.doc, 'Y')].parentId).toBe(x);
    expect(s.doc.nodes[x].parentId).toBe(s.doc.rootId);
  });

  test('2. Enter adds sibling below and Shift+Enter above; new node is selected and in edit mode', async ({ page }) => {
    await freshApp(page);
    await page.keyboard.press('Tab');
    await typeNewNode(page, 'A');
    await page.keyboard.press('Enter');
    await typeNewNode(page, 'C');
    // select A again, Enter -> new sibling right below A (between A and C)
    // new nodes grow out of the parent's position; let the tween finish before pointing at one
    await settle(page);
    const sA = await snapshot(page);
    await page.locator(`[data-node-id="${idOf(sA.doc, 'A')}"]`).click({ force: true });
    await expect.poll(async () => (await snapshot(page)).selectedId).toBe(idOf(sA.doc, 'A'));
    await page.keyboard.press('Enter');
    await expectEditing(page, true);
    let s = await snapshot(page);
    expect(s.doc.nodes[s.selectedId].text).toBe('');
    expect(s.doc.nodes[s.selectedId].parentId).toBe(s.doc.rootId);
    await typeNewNode(page, 'B');
    s = await snapshot(page);
    expect(childTexts(s.doc, s.doc.rootId)).toEqual(['A', 'B', 'C']);
    expect(s.selectedId).toBe(idOf(s.doc, 'B'));
    // Shift+Enter on B -> new sibling right above B
    await page.keyboard.press('Shift+Enter');
    await expectEditing(page, true);
    await typeNewNode(page, 'AB');
    s = await snapshot(page);
    expect(childTexts(s.doc, s.doc.rootId)).toEqual(['A', 'AB', 'B', 'C']);
    expect(s.selectedId).toBe(idOf(s.doc, 'AB'));
  });

  test('2. on root, Enter creates a child (Shift+Enter a first child)', async ({ page }) => {
    await freshApp(page);
    const root = (await snapshot(page)).doc.rootId;
    await page.keyboard.press('Enter');
    await typeNewNode(page, 'first');
    let s = await snapshot(page);
    expect(s.doc.nodes[root].children).toHaveLength(1);
    await settle(page);
    await page.locator(`[data-node-id="${root}"]`).click({ force: true });
    await expect.poll(async () => (await snapshot(page)).selectedId).toBe(root);
    await page.keyboard.press('Shift+Enter');
    await typeNewNode(page, 'zero');
    s = await snapshot(page);
    expect(s.doc.nodes[root].parentId).toBeNull();
    expect(childTexts(s.doc, root)).toEqual(['zero', 'first']);
    expect(Object.values(s.doc.nodes).filter((x) => x.parentId === null)).toHaveLength(1);
  });

  test('3. Tab then Esc leaves node count and undo depth unchanged', async ({ page }) => {
    await freshApp(page);
    await renameSelectedOnce(page);
    const before = await snapshot(page);
    await page.keyboard.press('Tab');
    await expectEditing(page, true);
    const during = await snapshot(page);
    expect(nodeCount(during.doc)).toBe(nodeCount(before.doc) + 1);
    await page.keyboard.press('Escape');
    await expectEditing(page, false);
    const after = await snapshot(page);
    expect(nodeCount(after.doc)).toBe(nodeCount(before.doc));
    expect(after.undoDepth).toBe(before.undoDepth);
    expect(after.canRedo).toBe(false);
    expect(after.doc.nodes).toEqual(before.doc.nodes);
    expect(after.selectedId).toBe(before.doc.rootId);
  });

  test('3. Tab, type text, then Esc also discards the new node', async ({ page }) => {
    await freshApp(page);
    const before = await snapshot(page);
    await page.keyboard.press('Tab');
    await typeNewNode(page, 'discard me', { commit: false });
    await page.keyboard.press('Escape');
    await expectEditing(page, false);
    const after = await snapshot(page);
    expect(nodeCount(after.doc)).toBe(nodeCount(before.doc));
    expect(after.undoDepth).toBe(before.undoDepth);
  });
});

async function renameSelectedOnce(page: import('@playwright/test').Page) {
  await renameSelected(page, 'Root');
}

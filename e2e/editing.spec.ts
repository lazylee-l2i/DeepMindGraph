import { editor, emptyCanvasPoint, expect, expectEditing, freshApp, idOf, renameSelected, snapshot, test, typeNewNode } from './helpers';

const text = async (page: import('@playwright/test').Page, id: string) => (await snapshot(page)).doc.nodes[id].text;

test.describe('criterion 4: editing names', () => {
  test('F2 + typing + Enter renames; the cursor starts at the end', async ({ page }) => {
    await freshApp(page);
    const root = (await snapshot(page)).doc.rootId;
    await renameSelected(page, 'Hello');
    expect(await text(page, root)).toBe('Hello');
    await page.keyboard.press('F2');
    await expectEditing(page, true);
    await page.keyboard.insertText(' World');
    await page.keyboard.press('Enter');
    expect(await text(page, root)).toBe('Hello World');
  });

  test('Esc cancels editing and keeps the old name', async ({ page }) => {
    await freshApp(page);
    const root = (await snapshot(page)).doc.rootId;
    await renameSelected(page, 'Keep');
    const depth = (await snapshot(page)).undoDepth;
    await page.keyboard.press('F2');
    await expectEditing(page, true);
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('Changed');
    await page.keyboard.press('Escape');
    await expectEditing(page, false);
    const s = await snapshot(page);
    expect(s.doc.nodes[root].text).toBe('Keep');
    expect(s.undoDepth).toBe(depth);
  });

  test('clicking empty canvas while editing commits the text (blur)', async ({ page }) => {
    await freshApp(page);
    const root = (await snapshot(page)).doc.rootId;
    await page.keyboard.press('F2');
    await expectEditing(page, true);
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('Blurred');
    const p = await emptyCanvasPoint(page);
    await page.mouse.click(p.x, p.y);
    await expectEditing(page, false);
    expect(await text(page, root)).toBe('Blurred');
  });

  test('typing a letter on a selected named node replaces the name', async ({ page }) => {
    await freshApp(page);
    const root = (await snapshot(page)).doc.rootId;
    await renameSelected(page, 'Original');
    await page.keyboard.press('x');
    await expectEditing(page, true);
    await expect(editor(page)).toHaveValue('x');
    await page.keyboard.insertText('yz');
    await page.keyboard.press('Enter');
    expect(await text(page, root)).toBe('xyz');
  });

  test('Korean text can be entered for a new node and via F2', async ({ page }) => {
    await freshApp(page);
    await page.keyboard.press('Tab');
    await typeNewNode(page, '한글 노드');
    let s = await snapshot(page);
    const id = idOf(s.doc, '한글 노드');
    await page.keyboard.press('F2');
    await expectEditing(page, true);
    await page.keyboard.insertText('입니다');
    await page.keyboard.press('Enter');
    s = await snapshot(page);
    expect(s.doc.nodes[id].text).toBe('한글 노드입니다');
    await expect(page.locator(`[data-node-id="${id}"] [data-role="label"]`)).toHaveText('한글 노드입니다');
  });

  test('Korean IME composition on a selected named node replaces the name', async ({ page }) => {
    await freshApp(page);
    const root = (await snapshot(page)).doc.rootId;
    await renameSelected(page, 'Before');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'ㅎ', selectionStart: 1, selectionEnd: 1 });
    await expectEditing(page, true);
    await cdp.send('Input.imeSetComposition', { text: '하', selectionStart: 1, selectionEnd: 1 });
    await cdp.send('Input.insertText', { text: '하' });
    await page.keyboard.press('Enter');
    await expectEditing(page, false);
    expect(await text(page, root)).toBe('하');
  });

  test('Shift+Enter inserts a line break instead of committing', async ({ page }) => {
    await freshApp(page);
    const root = (await snapshot(page)).doc.rootId;
    await page.keyboard.press('F2');
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('line1');
    await page.keyboard.press('Shift+Enter');
    await expectEditing(page, true);
    await page.keyboard.insertText('line2');
    await page.keyboard.press('Enter');
    expect(await text(page, root)).toBe('line1\nline2');
  });

  test('committing unchanged text records no history', async ({ page }) => {
    await freshApp(page);
    await renameSelected(page, 'Same');
    const before = await snapshot(page);
    await page.keyboard.press('F2');
    await expectEditing(page, true);
    await page.keyboard.press('Enter');
    await expectEditing(page, false);
    expect((await snapshot(page)).undoDepth).toBe(before.undoDepth);
  });
});

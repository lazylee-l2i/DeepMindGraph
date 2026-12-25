import { buildMap, expect, expectEditing, freshApp, lsGet, lsKeys, n, nodeCount, openApp, readDownloadText, ready, snapshot, test, typeNewNode, type Doc } from './helpers';

const KEY = 'deepmindgraph:v2';
const BACKUP = 'deepmindgraph:backup:';

function mkDoc(spec: { id: string; text: string; parent: string | null }[], title = 'T'): Doc {
  const nodes: Doc['nodes'] = {};
  for (const s of spec) nodes[s.id] = { id: s.id, parentId: s.parent, children: [], text: s.text, color: null, size: 'm', collapsed: false };
  for (const s of spec) if (s.parent) nodes[s.parent].children.push(s.id);
  return { version: 2, title, rootId: spec[0].id, nodes };
}

test.describe('round-3 regressions', () => {
  test('1. held Tab (autoRepeat keydowns) while editing does not spawn nodes', async ({ page }) => {
    await freshApp(page);
    const before = nodeCount((await snapshot(page)).doc);
    await page.keyboard.press('Tab');
    await expectEditing(page, true);
    const cdp = await page.context().newCDPSession(page);
    for (let i = 0; i < 10; i++) {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, autoRepeat: true });
    }
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const after = nodeCount((await snapshot(page)).doc);
    expect(after, 'at most the one node from the initial press').toBeLessThanOrEqual(before + 1);
  });

  test('1b. held Tab on a selected (not editing) node adds at most one node too', async ({ page }) => {
    await freshApp(page);
    const before = nodeCount((await snapshot(page)).doc);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    for (let i = 0; i < 10; i++) {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, autoRepeat: true });
    }
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    expect(nodeCount((await snapshot(page)).doc)).toBeLessThanOrEqual(before + 1);
  });

  test('2. creating a node and naming it is one undo unit', async ({ page }) => {
    await freshApp(page);
    const s0 = await snapshot(page);
    await page.keyboard.press('Tab');
    await page.keyboard.insertText('X');
    await page.keyboard.press('Enter');
    await expectEditing(page, false);
    const s1 = await snapshot(page);
    expect(s1.undoDepth).toBe(s0.undoDepth + 1);
    expect(Object.values(s1.doc.nodes).some((x) => x.text === 'X')).toBe(true);
    await page.keyboard.press('Control+z');
    const s2 = await snapshot(page);
    expect(nodeCount(s2.doc)).toBe(nodeCount(s0.doc));
    expect(Object.values(s2.doc.nodes).some((x) => x.text === 'X')).toBe(false);
    expect(s2.undoDepth).toBe(s0.undoDepth);
    expect(s2.selectedId).toBe(s0.selectedId);
  });

  test('3. Ctrl+O opens a file, backs up the previous map, toast action restores it', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('Mine', n('m1'), n('m2')));
    const prev = (await snapshot(page)).doc;
    const other = mkDoc([{ id: 'o-root', text: 'OtherRoot', parent: null }, { id: 'o-1', text: 'OtherChild', parent: 'o-root' }], 'Other');
    await page.waitForTimeout(500);
    const chooser = page.waitForEvent('filechooser');
    await page.keyboard.press('Control+o');
    await (await chooser).setFiles({ name: 'other.dmg.json', mimeType: 'application/json', buffer: (globalThis as any).Buffer.from(JSON.stringify(other)) });
    await expect.poll(async () => Object.values((await snapshot(page)).doc.nodes).map((x) => x.text).sort()).toEqual(['OtherChild', 'OtherRoot']);
    await expect(page.locator('[data-node-id="o-1"] [data-role="label"]')).toHaveText('OtherChild');
    const backups = (await lsKeys(page)).filter((k) => k.startsWith(BACKUP));
    expect(backups.length, 'backup key for the previous map').toBeGreaterThanOrEqual(1);
    const texts = await Promise.all(backups.map((k) => lsGet(page, k)));
    expect(texts.some((t) => t && ['Mine', 'm1', 'm2'].every((w) => t.includes(w))), 'a backup contains the previous map').toBe(true);
    const toast = page.getByTestId('toast').filter({ hasText: '되돌리기' });
    await expect(toast).toBeVisible();
    await toast.getByText('되돌리기').click();
    const restored = (await snapshot(page)).doc;
    expect(restored.nodes).toEqual(prev.nodes);
    expect(restored.rootId).toBe(prev.rootId);
  });

  test('4. untrusted node ids (quotes, brackets, spaces, Korean) render, navigate and export', async ({ page }) => {
    const ids = ['a"]x', '노드 1', 'b c', `x]y"'<z>`];
    const doc = mkDoc([
      { id: ids[0], text: 'Root', parent: null },
      { id: ids[1], text: '첫째', parent: ids[0] },
      { id: ids[2], text: 'Second', parent: ids[0] },
      { id: ids[3], text: 'Grand', parent: ids[1] },
    ]);
    await openApp(page, { [KEY]: JSON.stringify(doc) });
    expect((await lsKeys(page)).filter((k) => k.startsWith(BACKUP)), 'valid doc, no backup').toEqual([]);
    const domIds = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="canvas"] [data-node-id]')).map((e) => (e as HTMLElement).dataset.nodeId));
    expect(domIds.sort()).toEqual([...ids].sort());
    const outlineIds = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="outline"] [data-outline-id]')).map((e) => (e as HTMLElement).dataset.outlineId));
    expect(outlineIds.sort(), 'outline rows present').toEqual([...ids].sort());
    // select by clicking the node whose label is "첫째" (id selectors would need escaping)
    await page.locator('[data-testid="canvas"] [data-node-id]').filter({ hasText: '첫째' }).click({ force: true });
    await expect.poll(async () => (await snapshot(page)).selectedId).toBe(ids[1]);
    await page.keyboard.press('Home');
    // navigate: from the first child, some arrow reaches another node
    const reached = new Set<string>();
    for (const k of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp']) {
      await page.locator('[data-testid="canvas"] [data-node-id]').filter({ hasText: '첫째' }).click({ force: true });
      await page.keyboard.press(k);
      reached.add((await snapshot(page)).selectedId);
    }
    expect([...reached].some((id) => id !== ids[1]), 'navigation moved selection').toBe(true);
    await page.locator('[data-testid="canvas"] [data-node-id]').filter({ hasText: '첫째' }).click({ force: true });
    await page.keyboard.press('F2');
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('바뀜');
    await page.keyboard.press('Enter');
    expect((await snapshot(page)).doc.nodes[ids[1]].text).toBe('바뀜');
    await page.getByTestId('export-menu').click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-mermaid').click()]);
    const text = await readDownloadText(dl);
    const ok = await page.evaluate(async (t) => {
      const spec = '/node_modules/mermaid/dist/mermaid.esm.min.mjs';
      const m = (await import(/* @vite-ignore */ spec)).default;
      await m.parse(t);
      return true;
    }, text);
    expect(ok).toBe(true);
    for (const w of ['Root', 'Second', 'Grand', '바뀜']) expect(text).toContain(w);
    // outline click and delete with such ids
    await page.keyboard.press('Escape');
  });

  test('5. blocked localStorage: app renders, is editable, toast mentions 저장소', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } });
    });
    await page.goto('/');
    await ready(page);
    await expect(page.getByTestId('toast').filter({ hasText: '저장소' }).first()).toBeVisible();
    const s = await snapshot(page);
    await page.locator(`[data-node-id="${s.doc.rootId}"]`).click({ force: true });
    await page.keyboard.press('Tab');
    await typeNewNode(page, 'works');
    const after = await snapshot(page);
    expect(Object.values(after.doc.nodes).some((x) => x.text === 'works')).toBe(true);
    await page.waitForTimeout(500);
    await page.keyboard.press('Control+z');
    expect(nodeCount((await snapshot(page)).doc)).toBe(nodeCount(s.doc));
  });
});

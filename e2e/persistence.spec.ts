import { buildMap, expect, freshApp, idOf, lsGet, lsKeys, n, nodeCount, openApp, reload, selectText, snapshot, test, typeNewNode } from './helpers';

const KEY = 'deepmindgraph:v2';
const BACKUP = 'deepmindgraph:backup:';

test.describe('criterion 15: persistence', () => {
  test('reload restores the map, styles and collapsed state', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('R', n('A', n('A1')), n('B')));
    const id = await selectText(page, 'B');
    await page.keyboard.press('Alt+p');
    await page.getByTestId('size-l').click();
    await page.getByTestId('color-custom').fill('#12ab34');
    const idA = await selectText(page, 'A');
    await page.keyboard.press('Space');
    const before = await snapshot(page);
    expect(before.doc.nodes[id].size).toBe('l');
    expect(before.doc.nodes[idA].collapsed).toBe(true);
    await page.waitForTimeout(600); // 300 ms debounce
    expect(await lsGet(page, KEY), 'v2 key written').not.toBeNull();
    await reload(page);
    const after = await snapshot(page);
    expect(after.doc.nodes).toEqual(before.doc.nodes);
    expect(after.doc.rootId).toBe(before.doc.rootId);
    expect(after.doc.nodes[id].color?.toLowerCase()).toBe('#12ab34');
    expect(after.doc.nodes[id].size).toBe('l');
    expect(Object.keys(await lsKeys(page)).length).toBeGreaterThan(0);
    expect((await lsKeys(page)).filter((k) => k.startsWith(BACKUP))).toEqual([]);
  });

  test('corrupt stored value is backed up verbatim, toast shown, backup survives later edits', async ({ page }) => {
    const raw = '{"version":2, this is : not json <<<';
    await openApp(page, { [KEY]: raw });
    const backups = (await lsKeys(page)).filter((k) => k.startsWith(BACKUP));
    expect(backups, 'one backup key created').toHaveLength(1);
    expect(await lsGet(page, backups[0])).toBe(raw);
    await expect(page.getByTestId('toast').first()).toBeVisible();
    const s = await snapshot(page);
    expect(nodeCount(s.doc), 'starts with a fresh map').toBe(1);

    // make an edit and wait for the autosave
    await page.locator(`[data-node-id="${s.doc.rootId}"]`).click({ force: true });
    await page.keyboard.press('Tab');
    await typeNewNode(page, 'after-corruption');
    await page.waitForTimeout(500);
    const keys = await lsKeys(page);
    const stillBackups = keys.filter((k) => k.startsWith(BACKUP));
    expect(stillBackups).toEqual(backups);
    expect(await lsGet(page, backups[0])).toBe(raw);
    const saved = await lsGet(page, KEY);
    expect(saved).not.toBe(raw);
    expect(saved).toContain('after-corruption');
    await reload(page);
    expect((await lsKeys(page)).filter((k) => k.startsWith(BACKUP))).toEqual(backups);
    expect(await lsGet(page, backups[0])).toBe(raw);
    const r = await snapshot(page);
    idOf(r.doc, 'after-corruption');
  });

  test('valid JSON with the wrong shape is also backed up, not silently dropped', async ({ page }) => {
    const raw = JSON.stringify({ version: 2, title: 'x', rootId: 'nope', nodes: {} });
    await openApp(page, { [KEY]: raw });
    const backups = (await lsKeys(page)).filter((k) => k.startsWith(BACKUP));
    expect(backups).toHaveLength(1);
    expect(await lsGet(page, backups[0])).toBe(raw);
    await expect(page.getByTestId('toast').first()).toBeVisible();
  });

  test('legacy v1 data (deepmindgraph-document) is migrated', async ({ page }) => {
    const v1 = {
      title: '나의 마인드맵',
      rootId: 'root-1',
      selectedId: 'a-1',
      nodes: {
        'root-1': { id: 'root-1', parentId: null, children: ['a-1', 'b-1'], text: '중심 생각', color: '#dbeafe', size: 'medium' },
        'a-1': { id: 'a-1', parentId: 'root-1', children: ['c-1'], text: 'Alpha', color: '#fde68a', size: 'large', offsets: { mindmap: { x: 12, y: -4 }, tree: { x: 0, y: 30 } } },
        'b-1': { id: 'b-1', parentId: 'root-1', children: [], text: 'Beta', color: '', size: 'small' },
        'c-1': { id: 'c-1', parentId: 'a-1', children: [], text: 'Gamma', color: '#bbf7d0', size: 'medium' },
      },
    };
    await openApp(page, { 'deepmindgraph-document': JSON.stringify(v1) });
    const s = await snapshot(page);
    const d = s.doc;
    expect(d.version).toBe(2);
    expect(nodeCount(d)).toBe(4);
    expect(d.nodes[d.rootId].text).toBe('중심 생각');
    expect(d.nodes[d.rootId].children.map((c) => d.nodes[c].text)).toEqual(['Alpha', 'Beta']);
    const a = d.nodes[idOf(d, 'Alpha')], b = d.nodes[idOf(d, 'Beta')], c = d.nodes[idOf(d, 'Gamma')];
    expect(a.size).toBe('l');
    expect(a.color).toBe('#fde68a');
    expect(b.size).toBe('s');
    expect(b.color, 'empty colour becomes null').toBeNull();
    expect(c.size).toBe('m');
    expect(c.parentId).toBe(a.id);
    expect(JSON.stringify(d)).not.toContain('offsets');
    await expect(page.locator(`[data-node-id="${a.id}"] [data-role="label"]`)).toHaveText('Alpha');
    await page.waitForTimeout(600);
    // First run: v2 key may not be written until the first edit (reported as a note); legacy data must not be lost.
    const v2Written = (await lsGet(page, KEY)) !== null;
    test.info().annotations.push({ type: 'note', description: `v2 key written right after migration: ${v2Written}` });
    expect(v2Written || (await lsGet(page, 'deepmindgraph-document')) !== null, 'data kept somewhere').toBe(true);
    await page.locator(`[data-node-id="${d.rootId}"]`).click({ force: true });
    await page.keyboard.press('Tab');
    await page.keyboard.insertText('Delta');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(600);
    expect(await lsGet(page, KEY), 'after an edit the v2 key is written').not.toBeNull();
    expect((await lsKeys(page)).filter((k) => k.startsWith(BACKUP)), 'a valid legacy doc needs no backup').toEqual([]);
    await reload(page);
    expect(idOf((await snapshot(page)).doc, 'Gamma')).toBeTruthy();
  });
});

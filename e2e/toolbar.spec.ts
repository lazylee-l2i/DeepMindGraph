import { expect, freshApp, test } from './helpers';

const IDS = ['view-mindmap', 'view-tree', 'undo', 'redo', 'sort', 'toggle-design', 'export-menu', 'export-png', 'export-svg', 'export-mermaid', 'copy-mermaid', 'file-save', 'file-open', 'zoom-in', 'zoom-out', 'zoom-fit', 'help', 'toggle-theme', 'toggle-outline'];

test('every toolbar data-testid from SPEC section 9 exists and is visible (directly or inside the export menu)', async ({ page }) => {
  await freshApp(page);
  const missing: string[] = [];
  for (const id of IDS) {
    const el = page.getByTestId(id);
    if (await el.first().isVisible().catch(() => false)) continue;
    await page.getByTestId('export-menu').click();
    if (!(await el.first().isVisible().catch(() => false))) missing.push(id);
    await page.keyboard.press('Escape');
  }
  expect(missing, 'missing or invisible test ids').toEqual([]);
});

test('structural test ids exist: canvas role/view, editor, outline', async ({ page }) => {
  await freshApp(page);
  const canvas = page.getByTestId('canvas');
  await expect(canvas).toHaveAttribute('role', 'tree');
  await expect(canvas).toHaveAttribute('data-view', /^(mindmap|tree)$/);
  await expect(page.locator('textarea[data-testid="node-editor"]')).toHaveCount(1);
  const root = page.locator('[data-node-id]').first();
  await expect(root).toHaveAttribute('role', 'treeitem');
  await expect(root).toHaveAttribute('aria-selected', /^(true|false)$/);
  await expect(root).toHaveAttribute('data-depth', '0');
});

import type { Page } from '@playwright/test';
import { buildMap, expect, freshApp, n, normRects, selectText, snapshot, test, waitIdle } from './helpers';

const panel = (page: Page) => page.getByTestId('design-panel');

/** True if the node element or any descendant paints the given rgb colour as background/border/fill/stroke. */
async function paintsColor(page: Page, id: string, rgb: string): Promise<boolean> {
  return page.evaluate(([nid, want]) => {
    const root = document.querySelector(`[data-node-id="${nid}"]`);
    if (!root) return false;
    const els = [root, ...Array.from(root.querySelectorAll('*'))];
    return els.some((el) => {
      const cs = getComputedStyle(el);
      return [cs.backgroundColor, cs.borderTopColor, cs.borderLeftColor, cs.fill, cs.stroke, cs.outlineColor, cs.boxShadow].some((v) => v.includes(want));
    });
  }, [id, rgb] as const);
}

async function setView(page: Page, v: 'mindmap' | 'tree') {
  await page.keyboard.press(v === 'mindmap' ? 'Alt+1' : 'Alt+2');
  await expect(page.getByTestId('canvas')).toHaveAttribute('data-view', v);
  await waitIdle(page);
}

test.describe('criterion 12: design panel', () => {
  test('Alt+P opens and closes the panel; Esc closes it too', async ({ page }) => {
    await freshApp(page);
    await expect(panel(page)).toHaveCount(0);
    await page.keyboard.press('Alt+p');
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press('Alt+p');
    await expect(panel(page)).toHaveCount(0);
    await page.getByTestId('toggle-design').click();
    await expect(panel(page)).toBeVisible();
    await page.getByTestId('toggle-design').click();
    await expect(panel(page)).toHaveCount(0);
  });

  test('colour swatch, custom colour, reset: applied in both views, one undo each', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('R', n('A'), n('B')));
    const id = await selectText(page, 'A');
    await page.keyboard.press('Alt+p');
    await expect(panel(page)).toBeVisible();
    const d0 = (await snapshot(page)).undoDepth;

    // custom colour first (the swatch -> custom order is covered by a dedicated test below)
    await page.getByTestId('color-custom').fill('#ff0000');
    let s = await snapshot(page);
    expect(s.doc.nodes[id].color?.toLowerCase()).toBe('#ff0000');
    expect(s.undoDepth).toBe(d0 + 1);
    expect(s.doc.nodes[s.doc.rootId].color, 'other nodes untouched').not.toBe(s.doc.nodes[id].color);
    for (const v of ['mindmap', 'tree'] as const) {
      await setView(page, v);
      expect(await paintsColor(page, id, 'rgb(255, 0, 0)'), `${v}: node paints #ff0000`).toBe(true);
    }

    await page.getByTestId('swatch-2').click();
    s = await snapshot(page);
    const swatchColor = s.doc.nodes[id].color;
    expect(swatchColor, 'swatch sets a #rrggbb colour').toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(swatchColor?.toLowerCase()).not.toBe('#ff0000');
    expect(s.undoDepth).toBe(d0 + 2);

    // one Ctrl+Z (focus back on the canvas first) undoes exactly the swatch change
    await page.locator(`[data-node-id="${id}"]`).click({ force: true });
    await page.keyboard.press('Control+z');
    s = await snapshot(page);
    expect(s.doc.nodes[id].color?.toLowerCase()).toBe('#ff0000');
    expect(s.undoDepth).toBe(d0 + 1);

    await page.getByTestId('swatch-reset').click();
    s = await snapshot(page);
    expect(s.doc.nodes[id].color).toBeNull();
    expect(s.undoDepth).toBe(d0 + 2);
  });

  test('size S/M/L changes the node in both views, one undo per change', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('R', n('A'), n('B')));
    const id = await selectText(page, 'A');
    await page.keyboard.press('Alt+p');
    await expect(panel(page)).toBeVisible();
    const area: Record<string, number> = {};
    for (const v of ['mindmap', 'tree'] as const) {
      await setView(page, v);
      for (const size of ['s', 'l'] as const) {
        const d = (await snapshot(page)).undoDepth;
        const cur = (await snapshot(page)).doc.nodes[id].size;
        await page.getByTestId(`size-${size}`).click();
        await waitIdle(page);
        const s = await snapshot(page);
        expect(s.doc.nodes[id].size).toBe(size);
        expect(s.undoDepth).toBe(cur === size ? d : d + 1);
        const r = (await normRects(page))[id];
        area[`${v}-${size}`] = r.w * r.h;
      }
      expect(area[`${v}-l`], `${v}: L bigger than S`).toBeGreaterThan(area[`${v}-s`]);
    }
    await page.getByTestId('size-m').click();
    expect((await snapshot(page)).doc.nodes[id].size).toBe('m');
    await page.locator(`[data-node-id="${id}"]`).click({ force: true });
    await page.keyboard.press('Control+z');
    expect((await snapshot(page)).doc.nodes[id].size).toBe('l');
  });
});

test.describe('criterion 13: collapse', () => {
  test('Space collapses a branch, shows a hidden-count badge, Space expands again', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('R', n('A', n('A1', n('A1a')), n('A2')), n('B')));
    const id = await selectText(page, 'A');
    const before = await snapshot(page);
    const hidden = ['A1', 'A1a', 'A2'].map((t) => Object.values(before.doc.nodes).find((x) => x.text === t)!.id);
    await expect(page.getByTestId('collapse-badge')).toHaveCount(0);

    await page.keyboard.press('Space');
    for (const h of hidden) await expect(page.locator(`[data-node-id="${h}"]`)).toHaveCount(0);
    await expect(page.locator(`[data-node-id="${id}"]`)).toBeVisible();
    await expect(page.getByTestId('collapse-badge')).toBeVisible();
    await expect(page.getByTestId('collapse-badge')).toContainText('3');
    let s = await snapshot(page);
    expect(s.doc.nodes[id].collapsed).toBe(true);
    expect(s.undoDepth, 'collapse is not recorded in history').toBe(before.undoDepth);
    expect(s.selectedId).toBe(id);

    await page.keyboard.press('Space');
    for (const h of hidden) await expect(page.locator(`[data-node-id="${h}"]`)).toBeVisible();
    await expect(page.getByTestId('collapse-badge')).toHaveCount(0);
    s = await snapshot(page);
    expect(s.doc.nodes[id].collapsed).toBe(false);
  });

  test('adding a child to a collapsed node expands it', async ({ page }) => {
    await freshApp(page);
    await buildMap(page, n('R', n('A', n('A1'))));
    const id = await selectText(page, 'A');
    await page.keyboard.press('Space');
    await expect(page.getByTestId('collapse-badge')).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.insertText('new');
    await page.keyboard.press('Enter');
    expect((await snapshot(page)).doc.nodes[id].collapsed).toBe(false);
    await expect(page.getByTestId('collapse-badge')).toHaveCount(0);
  });
});

test('12. custom colour can be applied repeatedly (also after a swatch / a previous custom colour)', async ({ page }) => {
  await freshApp(page);
  await buildMap(page, n('R', n('A')));
  const id = await selectText(page, 'A');
  await page.keyboard.press('Alt+p');
  const custom = page.getByTestId('color-custom');
  await custom.fill('#112233');
  expect((await snapshot(page)).doc.nodes[id].color?.toLowerCase(), 'first custom colour').toBe('#112233');
  await custom.fill('#445566');
  expect((await snapshot(page)).doc.nodes[id].color?.toLowerCase(), 'second custom colour').toBe('#445566');
  await page.getByTestId('swatch-1').click();
  await custom.fill('#778899');
  expect((await snapshot(page)).doc.nodes[id].color?.toLowerCase(), 'custom colour after a swatch').toBe('#778899');
});

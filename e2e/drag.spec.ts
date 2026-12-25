import type { Page } from '@playwright/test';
import {
  buildMap, cameraStill, childTexts, clickNode, expect, freshApp, idOf, n, nodeLoc, settle, snapshot, test, treeOf,
} from './helpers';

/* SPEC 4.1 / criterion 17: structural drag in auto mode, real mouse. */

const MAP = n('R', n('P1', n('A'), n('B', n('b1'))), n('P2', n('C', n('c1')), n('D')));
type View = 'mindmap' | 'tree';

async function setup(page: Page, view: View) {
  await freshApp(page);
  await buildMap(page, MAP);
  if (view === 'tree') await page.keyboard.press('Alt+2');
  await settle(page);
  await cameraStill(page);
  await page.keyboard.press('Home');
  await cameraStill(page);
  await expect(page.getByTestId('canvas')).toHaveAttribute('data-view', view);
  await expect(page.getByTestId('canvas')).toHaveAttribute('data-layout-mode', 'auto');
}

async function box(page: Page, text: string) {
  await cameraStill(page);
  const s = await snapshot(page);
  const b = await nodeLoc(page, idOf(s.doc, text)).boundingBox();
  if (!b) throw new Error(`no box for ${text}`);
  return b;
}
/** Point at fraction `f` along the sibling axis of node `text` (mindmap: vertical, tree: horizontal). */
async function zone(page: Page, view: View, text: string, f: number) {
  const b = await box(page, text);
  return view === 'mindmap'
    ? { x: b.x + b.width / 2, y: b.y + b.height * f }
    : { x: b.x + b.width * f, y: b.y + b.height / 2 };
}
/** Press on `text` and move (in steps) to `to`, leaving the button held. */
async function dragTo(page: Page, text: string, to: { x: number; y: number }) {
  const b = await box(page, text);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
}
async function drop(page: Page) {
  await page.mouse.up();
  await cameraStill(page);
}
const line = (page: Page) => page.getByTestId('drop-line');
const kids = async (page: Page, text: string) => {
  const s = await snapshot(page);
  return childTexts(s.doc, idOf(s.doc, text));
};
async function expectOneUndoRestores(page: Page, before: Awaited<ReturnType<typeof snapshot>>) {
  const after = await snapshot(page);
  expect(after.undoDepth).toBe(before.undoDepth + 1);
  await page.keyboard.press('Control+z');
  await settle(page);
  const undone = await snapshot(page);
  expect(treeOf(undone.doc)).toEqual(treeOf(before.doc));
  expect(undone.undoDepth).toBe(before.undoDepth);
}

for (const view of ['mindmap', 'tree'] as const) {
  test.describe(`17. structural drag (${view})`, () => {
    test.beforeEach(async ({ page }) => setup(page, view));

    test('front edge of a sibling: moves before it, line shown, one undo', async ({ page }) => {
      const before = await snapshot(page);
      await dragTo(page, 'B', await zone(page, view, 'A', 0.1));
      await expect(line(page)).toBeVisible();
      await expect(page.locator('[data-drop]')).toHaveCount(0);
      // the line sits before A on the sibling axis
      const lb = (await line(page).boundingBox())!;
      const a = await box(page, 'A');
      if (view === 'mindmap') expect(lb.y + lb.height / 2).toBeLessThan(a.y);
      else expect(lb.x + lb.width / 2).toBeLessThan(a.x);
      await drop(page);
      await expect(line(page)).toHaveCount(0);
      expect(await kids(page, 'P1')).toEqual(['B', 'A']);
      expect(await kids(page, 'B')).toEqual(['b1']);
      await expectOneUndoRestores(page, before);
    });

    test('trailing edge of a node under another parent: next sibling, subtree moves', async ({ page }) => {
      const before = await snapshot(page);
      await dragTo(page, 'B', await zone(page, view, 'C', 0.9));
      await expect(line(page)).toBeVisible();
      await drop(page);
      expect(await kids(page, 'P2')).toEqual(['C', 'B', 'D']);
      expect(await kids(page, 'P1')).toEqual(['A']);
      expect(await kids(page, 'B')).toEqual(['b1']);
      await expectOneUndoRestores(page, before);
    });

    test('gap beside a node inserts as sibling', async ({ page }) => {
      const before = await snapshot(page);
      const a = await box(page, 'A');
      const to = view === 'mindmap' ? { x: a.x + a.width / 2, y: a.y - 3 } : { x: a.x - 4, y: a.y + a.height / 2 };
      await dragTo(page, 'B', to);
      await expect(line(page)).toBeVisible();
      await drop(page);
      expect(await kids(page, 'P1')).toEqual(['B', 'A']);
      await expectOneUndoRestores(page, before);
    });

    test('middle of a node: becomes its last child, target highlighted', async ({ page }) => {
      const before = await snapshot(page);
      await dragTo(page, 'B', await zone(page, view, 'D', 0.5));
      await expect(nodeLoc(page, idOf(before.doc, 'D'))).toHaveAttribute('data-drop', 'child');
      await expect(line(page)).toHaveCount(0);
      await drop(page);
      await expect(page.locator('[data-drop]')).toHaveCount(0);
      expect(await kids(page, 'D')).toEqual(['B']);
      expect(await kids(page, 'B')).toEqual(['b1']);
      await expectOneUndoRestores(page, before);
    });

    test('root is always a child target', async ({ page }) => {
      await dragTo(page, 'B', await zone(page, view, 'R', 0.08));
      const s = await snapshot(page);
      await expect(nodeLoc(page, s.doc.rootId)).toHaveAttribute('data-drop', 'child');
      await drop(page);
      expect(await kids(page, 'R')).toEqual(['P1', 'P2', 'B']);
    });

    test('dropping onto own subtree or itself does nothing and is marked invalid', async ({ page }) => {
      const before = await snapshot(page);
      for (const target of ['b1', 'B']) {
        await dragTo(page, 'B', { x: 0, y: 0 });
        const p = await zone(page, view, target, 0.5);
        await page.mouse.move(p.x, p.y, { steps: 8 });
        await expect(nodeLoc(page, idOf(before.doc, target))).toHaveAttribute('data-drop', 'invalid');
        await expect(line(page)).toHaveCount(0);
        await drop(page);
        const s = await snapshot(page);
        expect(s.undoDepth).toBe(before.undoDepth);
        expect(treeOf(s.doc)).toEqual(treeOf(before.doc));
      }
    });

    test('no-op drops and empty-canvas drops leave undo depth unchanged', async ({ page }) => {
      const before = await snapshot(page);
      for (const [drag, target, f] of [['B', 'A', 0.9], ['A', 'B', 0.1], ['B', 'P1', 0.5]] as const) {
        await dragTo(page, drag, await zone(page, view, target, f));
        await drop(page);
        const s = await snapshot(page);
        expect(treeOf(s.doc), `${drag} onto ${target}@${f}`).toEqual(treeOf(before.doc));
        expect(s.undoDepth, `${drag} onto ${target}@${f}`).toBe(before.undoDepth);
      }
      const c = (await page.getByTestId('canvas').boundingBox())!;
      await dragTo(page, 'B', { x: c.x + 40, y: c.y + c.height - 40 });
      await drop(page);
      expect((await snapshot(page)).undoDepth).toBe(before.undoDepth);
    });

    test('Esc cancels the drag; releasing afterwards changes nothing', async ({ page }) => {
      const before = await snapshot(page);
      const p = await zone(page, view, 'D', 0.5);
      await dragTo(page, 'B', p);
      await expect(nodeLoc(page, idOf(before.doc, 'D'))).toHaveAttribute('data-drop', 'child');
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-drop]')).toHaveCount(0);
      await expect(page.locator('.drag-ghost')).toHaveCount(0);
      await page.mouse.move(p.x + 5, p.y + 2, { steps: 3 });
      await drop(page);
      const s = await snapshot(page);
      expect(treeOf(s.doc)).toEqual(treeOf(before.doc));
      expect(s.undoDepth).toBe(before.undoDepth);
    });

    test('the root cannot be dragged', async ({ page }) => {
      const before = await snapshot(page);
      await dragTo(page, 'R', await zone(page, view, 'D', 0.5));
      await expect(page.locator('.drag-ghost')).toHaveCount(0);
      await expect(page.locator('[data-drop]')).toHaveCount(0);
      await drop(page);
      const s = await snapshot(page);
      expect(treeOf(s.doc)).toEqual(treeOf(before.doc));
      expect(s.rects).toEqual(before.rects);
    });

    test('an already selected node can be dragged, and drop animates', async ({ page }) => {
      const before = await snapshot(page);
      await clickNode(page, idOf(before.doc, 'B'));
      await dragTo(page, 'B', await zone(page, view, 'A', 0.1));
      await page.mouse.up();
      await expect(page.getByTestId('canvas')).toHaveAttribute('data-animating', 'true');
      await settle(page);
      expect(await kids(page, 'P1')).toEqual(['B', 'A']);
    });
  });
}

test('keys other than Esc are ignored while a node is being dragged', async ({ page }) => {
  await setup(page, 'mindmap');
  const before = await snapshot(page);
  await dragTo(page, 'B', await zone(page, 'mindmap', 'D', 0.5));
  for (const k of ['Tab', 'Delete', 'F2', 'ArrowUp', 'Control+z', 'x']) await page.keyboard.press(k);
  const mid = await snapshot(page);
  expect(treeOf(mid.doc)).toEqual(treeOf(before.doc));
  expect(mid.selectedId).toBe(idOf(before.doc, 'B'));
  await expect(page.getByTestId('node-editor')).not.toHaveAttribute('data-editing', 'true');
  await drop(page);
  await settle(page);
  expect(await kids(page, 'D')).toEqual(['B']);
});

test('Korean IME input during a drag does not start renaming', async ({ page }) => {
  await setup(page, 'mindmap');
  const before = await snapshot(page);
  await dragTo(page, 'B', await zone(page, 'mindmap', 'D', 0.5));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: '한', selectionStart: 1, selectionEnd: 1 });
  await cdp.send('Input.insertText', { text: '한' });
  await expect(page.getByTestId('node-editor')).not.toHaveAttribute('data-editing', 'true');
  expect(treeOf((await snapshot(page)).doc)).toEqual(treeOf(before.doc));
  await drop(page);
  await settle(page);
  expect(await kids(page, 'D')).toEqual(['B']);
  await expect(page.getByTestId('node-editor')).toHaveValue('');
});

import type { Page } from '@playwright/test';
import { buildMap, expect, freshApp, n, readDownload, readDownloadText, test } from './helpers';

const SPECIAL = `Sp()[]{}"'<>#&;:,|\\/*+`;

async function openExport(page: Page, id: string) {
  const item = page.getByTestId(id);
  if (!(await item.isVisible())) await page.getByTestId('export-menu').click();
  await expect(item).toBeVisible();
  return item;
}

async function mapForExport(page: Page) {
  await freshApp(page);
  await buildMap(page, n('Hub', n('Plain'), n('한글 가지', n('leaf')), n(SPECIAL, n('x (1) [y] {z}'), n('say "hi" & <b>#1</b>'))));
}

test.describe('criterion 14: export', () => {
  test('PNG download has valid PNG magic bytes and sensible size', async ({ page }) => {
    await mapForExport(page);
    const item = await openExport(page, 'export-png');
    const [dl] = await Promise.all([page.waitForEvent('download'), item.click()]);
    expect(dl.suggestedFilename()).toMatch(/\.png$/i);
    const bytes = await readDownload(dl);
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    expect(view.getUint32(16)).toBeGreaterThan(100); // IHDR width
    expect(view.getUint32(20)).toBeGreaterThan(50); // IHDR height
    expect(bytes.length).toBeGreaterThan(2000);
  });

  test('SVG download is an svg document containing the labels', async ({ page }) => {
    await mapForExport(page);
    const item = await openExport(page, 'export-svg');
    const [dl] = await Promise.all([page.waitForEvent('download'), item.click()]);
    expect(dl.suggestedFilename()).toMatch(/\.svg$/i);
    const text = await readDownloadText(dl);
    expect(text).toContain('<svg');
    for (const label of ['Hub', 'Plain', '한글 가지', 'leaf']) expect(text, label).toContain(label);
    const doc = await page.evaluate((t) => {
      const d = new DOMParser().parseFromString(t, 'image/svg+xml');
      return { err: d.querySelector('parsererror')?.textContent ?? null, root: d.documentElement.nodeName };
    }, text);
    expect(doc.err, 'SVG is well-formed XML').toBeNull();
    expect(doc.root).toBe('svg');
  });

  test('Mermaid download passes the real mermaid.parse, including special characters', async ({ page }) => {
    await mapForExport(page);
    const item = await openExport(page, 'export-mermaid');
    const [dl] = await Promise.all([page.waitForEvent('download'), item.click()]);
    expect(dl.suggestedFilename()).toMatch(/\.mmd$/i);
    const text = await readDownloadText(dl);
    expect(text.trim().length).toBeGreaterThan(10);
    expect(text).toContain('Plain');
    expect(text).toContain('한글 가지');
    const result = await page.evaluate(async (t) => {
      const spec = '/node_modules/mermaid/dist/mermaid.esm.min.mjs'; const m = (await import(/* @vite-ignore */ spec)).default;
      let negative = 'no-throw';
      try { await m.parse('this is :::: not (( valid mermaid'); } catch { negative = 'threw'; }
      await m.parse(t);
      return { ok: true, negative };
    }, text);
    expect(result.negative, 'parser sanity check: invalid text must be rejected').toBe('threw');
    expect(result.ok).toBe(true);
  });

  test('copy-mermaid puts the same Mermaid text on the clipboard', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await mapForExport(page);
    const dlItem = await openExport(page, 'export-mermaid');
    const [dl] = await Promise.all([page.waitForEvent('download'), dlItem.click()]);
    const fileText = await readDownloadText(dl);
    const copy = await openExport(page, 'copy-mermaid');
    await copy.click();
    const norm = (t: string) => t.replace(/\r\n/g, '\n');
    await expect.poll(async () => norm(await page.evaluate(() => navigator.clipboard.readText()))).toBe(norm(fileText));
  });
});

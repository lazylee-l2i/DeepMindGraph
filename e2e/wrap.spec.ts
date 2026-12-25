import type { Page } from '@playwright/test';
import { cameraStill, expect, freshApp, readDownloadText, snapshot, test, typeNewNode } from './helpers';

/* Never-resized nodes: text stays inside, and the screen wraps exactly like the SVG export. */

const SAMPLES: Record<string, string> = {
  korean: '간단한 조작으로 마인드맵을 만들 수 있는 키보드 중심 편집기를 개발한다 그리고 같은 깊이의 노드는 같은 열에 정렬한다',
  koreanUnbroken: '띄어쓰기없이아주길게이어지는한국어문장은어디에서줄을바꿔야하는지확인하기위한것입니다정말로길어요',
  longWord: 'Supercalifragilisticexpialidocious_Supercalifragilisticexpialidocious_Supercalifragilistic',
  url: 'https://example.com/very/long/path/segments/that/keep/going?query=value&other=thing#fragment',
  hyphens: 'state-of-the-art self-contained well-known cross-platform keyboard-first mind-mapping editor',
  lineBreaks: '첫째 줄\n둘째 줄은 조금 더 길게 적어서 줄바꿈을 확인한다\n\nlast line after a blank',
  mixed: '버전2.0(beta)출시-예정입니다,그리고/또는 다음 주에 배포합니다. 가격은 1,000,000원입니다',
  hyphenChain: 'aaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbbbbbbbbbbbb-cccccccccccccccccccccccccc-dddddddddddddddddddddddddd',
  chinese: '这是一个很长的中文句子，用来确认换行的位置是否正确，并且不会超出节点的边框，请仔细检查一下，谢谢。',
  emoji: '👨‍👩‍👧‍👦'.repeat(20),
  japanese: 'これは非常に長い日本語の文章です。改行の位置を確認するためのテストです。よろしくお願いします。',
};

/** Rendered lines of every label, from per-character boxes. */
async function screenLines(page: Page): Promise<{ lines: string[]; spill: boolean }[]> {
  return page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-node-id]')].map((el) => {
    const label = el.querySelector('[data-role="label"]')!;
    const nb = el.querySelector('.node-body')!.getBoundingClientRect();
    // every text node of the label: rendered lines may be separated by <br>
    const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    while (walker.nextNode()) texts.push(walker.currentNode as Text);
    const lines: string[] = [];
    // the text block itself must not be taller than the box
    let spill = (label as HTMLElement).offsetHeight > (el as HTMLElement).offsetHeight + 0.5;
    let top = -1e9;
    let cur = '';
    const seg = new Intl.Segmenter();
    for (const { tn, segment, index } of texts.flatMap((tn) => [...seg.segment(tn.data)].map((x) => ({ tn, ...x })))) {
      if (segment === '\n') { lines.push(cur); cur = ''; top = -1e9; continue; }
      const r = document.createRange();
      r.setStart(tn, index);
      r.setEnd(tn, index + segment.length);
      const b = r.getBoundingClientRect();
      if (segment.trim() && (b.left < nb.left - 1 || b.right > nb.right + 1 || b.top < nb.top - 2 || b.bottom > nb.bottom + 2)) spill = true;
      if (segment.trim() && top > -1e9 && b.top > top + b.height / 2) { lines.push(cur); cur = ''; }
      if (segment.trim()) top = b.top;
      cur += segment;
    }
    lines.push(cur);
    return { lines: lines.map((l) => l.trim()), spill };
  }));
}
async function svgLines(page: Page): Promise<string[][]> {
  await page.getByTestId('export-menu').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-svg').click()]);
  const src = await readDownloadText(dl);
  return page.evaluate((s) => [...new DOMParser().parseFromString(s, 'image/svg+xml').querySelectorAll('g > g')]
    .map((g) => [...g.querySelectorAll('text')].map((t) => t.textContent!.trim())), src);
}

for (const view of ['mindmap', 'tree'] as const) {
  for (const [name, text] of Object.entries(SAMPLES)) {
    test(`wrap ${view} ${name}: inside the box and same lines as SVG`, async ({ page }) => {
      await freshApp(page);
      // depth 1 and depth 2 (the tree view wraps depth >= 2 narrower)
      await page.keyboard.press('Tab');
      await typeNewNode(page, text);
      await page.keyboard.press('Tab');
      await typeNewNode(page, text);
      if (view === 'tree') await page.keyboard.press('Alt+2');
      await cameraStill(page);
      await page.keyboard.press('Home');
      await cameraStill(page);
      const screen = await screenLines(page);
      const ids = Object.keys((await snapshot(page)).rects);
      expect(screen).toHaveLength(ids.length);
      expect.soft(screen.map((s) => s.spill), 'text outside its box').toEqual(screen.map(() => false));
      // SVG drops empty lines (nothing to draw)
      expect.soft(screen.map((s) => s.lines.filter(Boolean)), 'screen lines vs SVG lines').toEqual((await svgLines(page)).map((l) => l.filter(Boolean)));
    });
  }
}

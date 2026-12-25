import { describe, expect, it } from 'vitest';
import { computeLayout, LAYOUT_GAPS } from './layout';
import { docOf } from './testutil';
import { findDirectional } from './navigation';
import { edgePath } from './edges';
import type { Layout, MindDoc, MindNode, NodeBox, ViewMode } from './types';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function randomDoc(rand: () => number, count: number, collapseRate: number): MindDoc {
  const nodes: Record<string, MindNode> = {};
  const mk = (id: string, parentId: string | null): MindNode => ({
    id, parentId, children: [], text: '', color: null, size: 'm', collapsed: false,
  });
  nodes.n0 = mk('n0', null);
  const ids = ['n0'];
  for (let i = 1; i < count; i++) {
    const p = ids[Math.floor(rand() * ids.length)]!;
    nodes['n' + i] = mk('n' + i, p);
    nodes[p]!.children.push('n' + i);
    ids.push('n' + i);
  }
  for (const id of ids) if (nodes[id]!.children.length && rand() < collapseRate) nodes[id]!.collapsed = true;
  return { version: 2, title: '', rootId: 'n0', nodes };
}

const randomMeasure = (rand: () => number) => {
  const sizes = new Map<string, NodeBox>();
  return (n: MindNode): NodeBox => {
    if (!sizes.has(n.id)) sizes.set(n.id, { w: 20 + Math.floor(rand() * 240), h: 20 + Math.floor(rand() * 90) });
    return sizes.get(n.id)!;
  };
};

function overlaps(l: Layout): [string, string] | null {
  const ns = Object.values(l.nodes);
  for (let i = 0; i < ns.length; i++)
    for (let j = i + 1; j < ns.length; j++) {
      const a = ns[i]!, b = ns[j]!;
      if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 1e-6 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 - 1e-6) return [a.id, b.id];
    }
  return null;
}

describe('layout', () => {
  const fixed = () => ({ w: 100, h: 40 });

  it('never overlaps boxes, in both views, for random trees (incl. collapsed)', () => {
    const rand = rng(12345);
    for (const view of ['mindmap', 'tree'] as ViewMode[]) {
      for (let t = 0; t < 150; t++) {
        const doc = randomDoc(rand, 1 + Math.floor(rand() * 120), t % 3 === 0 ? 0.2 : 0);
        const layout = computeLayout(doc, view, randomMeasure(rand));
        expect(overlaps(layout), `${view} trial ${t}`).toBeNull();
        expect(layout.order).toHaveLength(Object.keys(layout.nodes).length);
      }
    }
  });

  it('mindmap: root at origin, right/left split by leaf count, columns aligned per depth', () => {
    const doc = docOf(['r', ['a', 'a1', 'a2'], ['b', 'b1'], 'c', 'd']);
    const l = computeLayout(doc, 'mindmap', (n) => ({ w: n.id.length === 1 ? 80 : 120, h: 30 }));
    expect(l.nodes.r).toMatchObject({ x: 0, y: 0, side: 'center', branch: -1 });
    // leaves: a=2,b=1,c=1,d=1 -> total 5; right takes a,b (3 >= 2.5)
    expect(['a', 'b', 'c', 'd'].map((k) => l.nodes[k]!.side)).toEqual(['right', 'right', 'left', 'left']);
    expect(l.nodes.a!.x).toBe(l.nodes.b!.x);
    expect(l.nodes.c!.x).toBe(l.nodes.d!.x);
    expect(l.nodes.a1!.x).toBe(l.nodes.b1!.x);
    expect(l.nodes.a1!.x).toBeGreaterThan(l.nodes.a!.x);
    expect(l.nodes.c!.x).toBeLessThan(0);
    expect(l.nodes.a!.branch).toBe(0);
    expect(l.nodes.a2!.branch).toBe(0);
    expect(l.nodes.d!.branch).toBe(3);
    expect(l.nodes.a!.y).toBeCloseTo((l.nodes.a1!.y + l.nodes.a2!.y) / 2);
    // root half width 40 (w=80) + col gap = near edge of column 1; a is 80 wide
    expect(l.nodes.a!.x - 40 - 40).toBeCloseTo(LAYOUT_GAPS.col);
  });

  it('mindmap: left columns are right-aligned (shared outer edge) with mixed widths', () => {
    const doc = docOf(['r', ['p', 'p1', 'p2', 'p3', 'p4'], ['c', 'c1', 'c2'], ['d', 'd1']]);
    const widths: Record<string, number> = { c1: 90, c2: 200, d1: 50 };
    const l = computeLayout(doc, 'mindmap', (n) => ({ w: widths[n.id] ?? 60, h: 30 }));
    const leftKids = ['c1', 'c2', 'd1'].filter((k) => l.nodes[k]!.side === 'left');
    expect(leftKids.length).toBeGreaterThan(1);
    const edges = leftKids.map((k) => Math.round((l.nodes[k]!.x + l.nodes[k]!.w / 2) * 1000));
    expect(new Set(edges).size).toBe(1);
  });

  it('a single child goes to the right side', () => {
    const l = computeLayout(docOf(['r', 'a']), 'mindmap', fixed);
    expect(l.nodes.a!.side).toBe('right');
    expect(l.nodes.a!.y).toBe(0);
  });

  it('tree: same depth same row, root top-centered, parent centered over children', () => {
    const doc = docOf(['r', ['a', 'a1', 'a2'], ['b', 'b1']]);
    const l = computeLayout(doc, 'tree', (n) => ({ w: 80 + n.id.length * 10, h: n.id === 'a1' ? 60 : 30 }));
    expect(l.nodes.r!.x).toBe(0);
    expect(l.nodes.a!.y).toBe(l.nodes.b!.y);
    expect(l.nodes.a1!.y).toBe(l.nodes.b1!.y);
    expect(l.nodes.a1!.y).toBe(l.nodes.a2!.y);
    expect(l.nodes.a!.y).toBeGreaterThan(l.nodes.r!.y);
    expect(l.nodes.a!.x).toBeCloseTo((l.nodes.a1!.x + l.nodes.a2!.x) / 2);
    expect(Object.values(l.nodes).every((n) => n.side === 'down' || n.id === 'r')).toBe(true);
    expect(l.nodes.a!.y - 15 - (l.nodes.r!.y + 15)).toBeCloseTo(LAYOUT_GAPS.row);
  });

  it('collapse hides descendants, reports hiddenCount, bounds and order cover visible nodes', () => {
    const doc = docOf(['r', ['a', ['a1', 'x'], 'a2'], 'b']);
    doc.nodes.a!.collapsed = true;
    for (const view of ['mindmap', 'tree'] as ViewMode[]) {
      const l = computeLayout(doc, view, fixed);
      expect(Object.keys(l.nodes).sort()).toEqual(['a', 'b', 'r']);
      expect(l.nodes.a!.hiddenCount).toBe(3);
      expect(l.nodes.b!.hiddenCount).toBe(0);
      expect(l.order).toEqual(['r', 'a', 'b']);
      expect(l.edges).toEqual([{ from: 'r', to: 'a' }, { from: 'r', to: 'b' }]);
      for (const n of Object.values(l.nodes)) {
        expect(n.x - n.w / 2).toBeGreaterThanOrEqual(l.bounds.x - 1e-9);
        expect(n.x + n.w / 2).toBeLessThanOrEqual(l.bounds.x + l.bounds.w + 1e-9);
        expect(n.y + n.h / 2).toBeLessThanOrEqual(l.bounds.y + l.bounds.h + 1e-9);
      }
    }
  });

  it('order is visible pre-order following document order', () => {
    const l = computeLayout(docOf(['r', ['a', 'a1'], 'b']), 'mindmap', fixed);
    expect(l.order).toEqual(['r', 'a', 'a1', 'b']);
  });
});

describe('navigation', () => {
  const doc = docOf(['r', ['a', 'a1', 'a2'], ['b', 'b1'], 'c', 'd']);
  const mm = computeLayout(doc, 'mindmap', () => ({ w: 80, h: 30 }));

  it('right/left from the root reach the right/left branches', () => {
    expect(mm.nodes[findDirectional(mm, 'r', 'right')!]!.side).toBe('right');
    expect(mm.nodes[findDirectional(mm, 'r', 'left')!]!.side).toBe('left');
  });

  it('moves among stacked siblings vertically and into children horizontally', () => {
    expect(findDirectional(mm, 'a', 'down')).toBe('b');
    expect(findDirectional(mm, 'b', 'up')).toBe('a');
    expect(['a1', 'a2']).toContain(findDirectional(mm, 'a', 'right'));
    expect(findDirectional(mm, 'a1', 'left')).toBe('a');
  });

  it('returns null when no candidate lies in that half-plane', () => {
    expect(findDirectional(mm, 'a1', 'right')).toBeNull();
    expect(findDirectional(mm, 'c', 'left')).toBeNull();
    expect(findDirectional(mm, 'missing', 'left')).toBeNull();
  });

  it('works in the tree view', () => {
    const t = computeLayout(doc, 'tree', () => ({ w: 80, h: 30 }));
    expect(findDirectional(t, 'r', 'down')).toBeTruthy();
    expect(findDirectional(t, 'r', 'up')).toBeNull();
    expect(findDirectional(t, 'a', 'right')).toBe('b');
    expect(findDirectional(t, 'a', 'down')).toBe('a1');
    expect(findDirectional(t, 'a1', 'up')).toBe('a');
  });
});

describe('edgePath', () => {
  const a = { x: 0, y: 0, w: 100, h: 40 };
  const b = { x: 200, y: 50, w: 60, h: 20 };
  it('right: parent right edge to child left edge', () => {
    expect(edgePath(a, b, 'right')).toBe('M 50 0 C 110 0 110 50 170 50');
  });
  it('left: parent left edge to child right edge', () => {
    expect(edgePath(a, { ...b, x: -200 }, 'left')).toBe('M -50 0 C -110 0 -110 50 -170 50');
  });
  it('down: parent bottom to child top', () => {
    expect(edgePath(a, { x: 10, y: 100, w: 60, h: 20 }, 'down')).toBe(
      'M 0 20 L 0 49 Q 0 54 5 54 L 5 54 Q 10 54 10 59 L 10 90',
    );
  });
  it('down: aligned child is a straight line; siblings share the same bus y', () => {
    expect(edgePath(a, { x: 0, y: 100, w: 60, h: 20 }, 'down')).toBe('M 0 20 L 0 90');
    const y = (x: number, h: number) => edgePath(a, { x, y: 100, w: 60, h }, 'down').split(' ')[4];
    expect(y(-100, 20)).toBe(y(100, 30));
  });
});

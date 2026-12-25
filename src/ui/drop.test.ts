import { describe, expect, it } from 'vitest';
import { computeLayout, createDefaultDoc, createStore } from '../core';
import type { Layout, MeasureFn, ViewMode } from '../core';
import { drawSide } from './drawSide';
import { resolveDrop } from './drop';

const measure: MeasureFn = () => ({ w: 80, h: 30 });

/** root -> a(a1), b, c */
function setup(view: ViewMode) {
  const store = createStore(createDefaultDoc());
  const root = store.getSnapshot().doc.rootId;
  const add = (p: string) => store.addChild(p).createdId!;
  const a = add(root);
  const b = add(root);
  const c = add(root);
  const d = add(root);
  const a1 = add(a);
  const doc = store.getSnapshot().doc;
  const layout: Layout = computeLayout(doc, view, measure);
  return { store, doc, layout, root, a, b, c, d, a1 };
}

describe.each(['mindmap', 'tree'] as const)('resolveDrop (%s)', (view) => {
  const at = (s: ReturnType<typeof setup>, id: string, rel: number) => {
    const n = s.layout.nodes[id]!;
    return view === 'mindmap' ? { x: n.x, y: n.y + rel * n.h } : { x: n.x + rel * n.w, y: n.y };
  };

  it('middle is child; leading/trailing quarter is before/after with index excluding the dragged node', () => {
    const s = setup(view);
    expect(resolveDrop(s.doc, s.layout, s.b, at(s, s.a, 0))).toEqual({ kind: 'child', targetId: s.a });
    expect(resolveDrop(s.doc, s.layout, s.b, at(s, s.a, -0.4))).toMatchObject({ kind: 'before', parentId: s.root, index: 0 });
    expect(resolveDrop(s.doc, s.layout, s.b, at(s, s.a, 0.4))).toMatchObject({ kind: 'after', parentId: s.root, index: 1 });
  });

  it('gap beside a node inserts and reparent lands there, also across parents', () => {
    const s = setup(view);
    const drop = resolveDrop(s.doc, s.layout, s.b, at(s, s.a1, 0.6));
    expect(drop).toMatchObject({ kind: 'after', targetId: s.a1, parentId: s.a, index: 1 });
    if (drop?.kind !== 'after') throw new Error('expected after');
    s.store.reparent(s.b, drop.parentId, drop.index);
    expect(s.store.getSnapshot().doc.nodes[s.a]!.children).toEqual([s.a1, s.b]);
  });

  it('root is always child; own subtree is invalid; far away is nothing', () => {
    const s = setup(view);
    expect(resolveDrop(s.doc, s.layout, s.b, at(s, s.root, -0.45))).toEqual({ kind: 'child', targetId: s.root });
    expect(resolveDrop(s.doc, s.layout, s.a, at(s, s.a1, 0))).toEqual({ kind: 'invalid', targetId: s.a1 });
    expect(resolveDrop(s.doc, s.layout, s.a, { x: 5000, y: 5000 })).toBeNull();
  });
});

describe('drawSide', () => {
  it('follows actual positions only in free mode', () => {
    expect(drawSide('right', 0, -100, true)).toBe('left');
    expect(drawSide('left', 0, 100, true)).toBe('right');
    expect(drawSide('right', 0, -100, false)).toBe('right');
    expect(drawSide('down', 0, -100, true)).toBe('down');
  });
});

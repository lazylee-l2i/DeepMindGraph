import { describe, expect, it } from 'vitest';
import { computeLayout } from './layout';
import { toMermaid } from './mermaid';
import { parseDocText, serializeDoc } from './persistence';
import { createStore } from './store';
import { docOf, shape } from './testutil';
import type { LayoutMode, MeasureFn, MindDoc, ViewMode } from './types';

type S = ReturnType<typeof createStore>;
const doc = (s: S) => s.getSnapshot().doc;
const sh = (s: S) => shape(doc(s));
const measure: MeasureFn = () => ({ w: 100, h: 40 });
const tree = () => docOf(['r', ['a', ['a1', 'a11'], 'a2'], 'b']);

describe('setLayoutMode', () => {
  it('publishes a new snapshot without history; unchanged or invalid is a no-op', () => {
    const s = createStore(tree());
    let calls = 0;
    s.subscribe(() => calls++);
    expect(s.setLayoutMode('auto').changed).toBe(false);
    expect(s.setLayoutMode('bogus' as LayoutMode).changed).toBe(false);
    const before = s.getSnapshot();
    expect(s.setLayoutMode('free').changed).toBe(true);
    expect(s.getSnapshot()).not.toBe(before);
    expect(doc(s).layoutMode).toBe('free');
    expect(s.undoDepth()).toBe(0);
    expect(calls).toBe(1);
  });

  it('is not flipped by undo, redo or discardCreated', () => {
    const s = createStore(tree());
    s.rename('a', 'x');
    s.setLayoutMode('free');
    s.undo();
    expect(doc(s).nodes.a!.text).toBe('a');
    expect(doc(s).layoutMode).toBe('free');
    s.setLayoutMode('auto');
    s.redo();
    expect(doc(s).layoutMode).toBe('auto');
    const r = s.addChild('a');
    s.setLayoutMode('free');
    expect(s.discardCreated(r.createdId!)).toBe(true);
    expect(doc(s).layoutMode).toBe('free');
  });
});

describe('moveFree / resetOffsets', () => {
  it('accumulates per view, as one undo step each', () => {
    const s = createStore(tree());
    s.moveFree('a', 'mindmap', { dx: 10, dy: 5 });
    s.moveFree('a', 'mindmap', { dx: 1, dy: 1 });
    expect(doc(s).offsets).toEqual({ mindmap: { a: { dx: 11, dy: 6 } } });
    expect(s.undoDepth()).toBe(2);
    s.undo();
    expect(doc(s).offsets).toEqual({ mindmap: { a: { dx: 10, dy: 5 } } });
    s.undo();
    expect('offsets' in doc(s)).toBe(false);
    s.redo();
    expect(doc(s).offsets).toEqual({ mindmap: { a: { dx: 10, dy: 5 } } });
  });

  it('ignores root, unknown ids, tiny, non-finite and bad-view input', () => {
    const s = createStore(tree());
    expect(s.moveFree('r', 'mindmap', { dx: 9, dy: 9 }).changed).toBe(false);
    expect(s.moveFree('zz', 'mindmap', { dx: 9, dy: 9 }).changed).toBe(false);
    expect(s.moveFree('a', 'mindmap', { dx: 0.4, dy: -0.4 }).changed).toBe(false);
    expect(s.moveFree('a', 'mindmap', { dx: NaN, dy: 3 }).changed).toBe(false);
    expect(s.moveFree('a', 'x' as ViewMode, { dx: 3, dy: 3 }).changed).toBe(false);
    expect(s.undoDepth()).toBe(0);
    expect('offsets' in doc(s)).toBe(false);
  });

  it('removes an entry that returns to zero', () => {
    const s = createStore(tree());
    s.moveFree('a', 'tree', { dx: 10, dy: 0 });
    expect(s.moveFree('a', 'tree', { dx: -10, dy: 0 }).changed).toBe(true);
    expect('offsets' in doc(s)).toBe(false);
  });

  it('resets one view or both in one step', () => {
    const s = createStore(tree());
    expect(s.resetOffsets().changed).toBe(false);
    s.moveFree('a', 'mindmap', { dx: 10, dy: 0 });
    s.moveFree('b', 'tree', { dx: 0, dy: 10 });
    expect(s.resetOffsets('x' as ViewMode).changed).toBe(false);
    expect(s.resetOffsets('tree').changed).toBe(true);
    expect(doc(s).offsets).toEqual({ mindmap: { a: { dx: 10, dy: 0 } } });
    expect(s.resetOffsets('tree').changed).toBe(false);
    s.moveFree('b', 'tree', { dx: 0, dy: 10 });
    const depth = s.undoDepth();
    expect(s.resetOffsets().changed).toBe(true);
    expect('offsets' in doc(s)).toBe(false);
    expect(s.undoDepth()).toBe(depth + 1);
    s.undo();
    expect(Object.keys(doc(s).offsets!)).toEqual(['mindmap', 'tree']);
  });
});

describe('sortByDepth with offsets', () => {
  it('reorders and clears offsets in one undo step', () => {
    const s = createStore(docOf(['r', 'b', ['a', 'a1']]));
    s.moveFree('a', 'mindmap', { dx: 10, dy: 0 });
    const depth = s.undoDepth();
    expect(s.sortByDepth().changed).toBe(true);
    expect(sh(s)).toBe('r(a(a1),b)');
    expect('offsets' in doc(s)).toBe(false);
    expect(s.undoDepth()).toBe(depth + 1);
    s.undo();
    expect(sh(s)).toBe('r(b,a(a1))');
    expect(doc(s).offsets).toEqual({ mindmap: { a: { dx: 10, dy: 0 } } });
  });

  it('changes when only offsets exist; no-op when neither applies', () => {
    const s = createStore(tree());
    expect(s.sortByDepth().changed).toBe(false);
    s.moveFree('b', 'tree', { dx: 10, dy: 0 });
    expect(s.sortByDepth().changed).toBe(true);
    expect('offsets' in doc(s)).toBe(false);
  });
});

describe('delete with offsets', () => {
  it('deleteNode carries the offset to promoted children per view', () => {
    const s = createStore(tree());
    s.moveFree('a', 'mindmap', { dx: 10, dy: 20 });
    s.moveFree('a1', 'mindmap', { dx: 1, dy: 2 });
    s.moveFree('a2', 'mindmap', { dx: -10, dy: -20 });
    s.moveFree('a', 'tree', { dx: 5, dy: 0 });
    s.setLayoutMode('free');
    const before = computeLayout(doc(s), 'mindmap', measure);
    s.deleteNode('a');
    expect(doc(s).offsets).toEqual({
      mindmap: { a1: { dx: 11, dy: 22 } },
      tree: { a1: { dx: 5, dy: 0 }, a2: { dx: 5, dy: 0 } },
    });
    // Offset-only displacement of each promoted child is unchanged.
    const shift = (d: MindDoc, id: string) => {
      const free = computeLayout(d, 'mindmap', measure).nodes[id]!;
      const auto = computeLayout(d, 'mindmap', measure, { applyOffsets: false }).nodes[id]!;
      return { dx: free.x - auto.x, dy: free.y - auto.y };
    };
    expect(before.nodes.a1).toBeDefined();
    expect(shift(doc(s), 'a1')).toEqual({ dx: 11, dy: 22 });
    expect(shift(doc(s), 'a2')).toEqual({ dx: 0, dy: 0 });
    s.undo();
    expect(doc(s).offsets!.mindmap!.a).toEqual({ dx: 10, dy: 20 });
  });

  it('deleteSubtree drops offsets of all removed ids', () => {
    const s = createStore(tree());
    s.moveFree('a11', 'mindmap', { dx: 3, dy: 3 });
    s.moveFree('a', 'tree', { dx: 3, dy: 3 });
    s.moveFree('b', 'tree', { dx: 3, dy: 3 });
    s.deleteSubtree('a');
    expect(doc(s).offsets).toEqual({ tree: { b: { dx: 3, dy: 3 } } });
  });
});

describe('layout offsets', () => {
  const moved = (): MindDoc => ({
    ...tree(),
    offsets: { mindmap: { a: { dx: 1000, dy: 500 }, a1: { dx: 10, dy: 1 } } },
  });

  it('applies by mode, cumulatively over subtrees, and recomputes bounds', () => {
    const auto = computeLayout(moved(), 'mindmap', measure);
    const free = computeLayout({ ...moved(), layoutMode: 'free' }, 'mindmap', measure);
    const d = (id: string) => [free.nodes[id]!.x - auto.nodes[id]!.x, free.nodes[id]!.y - auto.nodes[id]!.y];
    expect(d('r')).toEqual([0, 0]);
    expect(d('b')).toEqual([0, 0]);
    expect(d('a')).toEqual([1000, 500]);
    expect(d('a2')).toEqual([1000, 500]);
    expect(d('a1')).toEqual([1010, 501]);
    expect(d('a11')).toEqual([1010, 501]);
    const all = Object.values(free.nodes);
    expect(free.bounds.x + free.bounds.w).toBe(Math.max(...all.map((n) => n.x + n.w / 2)));
    expect(free.bounds.y + free.bounds.h).toBe(Math.max(...all.map((n) => n.y + n.h / 2)));
    expect(free.bounds.w).toBeGreaterThan(auto.bounds.w);
  });

  it('honors applyOffsets override and is per view', () => {
    const d: MindDoc = { ...moved(), layoutMode: 'free' };
    const auto = computeLayout(tree(), 'mindmap', measure);
    expect(computeLayout(d, 'mindmap', measure, { applyOffsets: false })).toEqual(auto);
    expect(computeLayout(moved(), 'mindmap', measure, { applyOffsets: true }).nodes.a!.x).toBe(auto.nodes.a!.x + 1000);
    expect(computeLayout(d, 'tree', measure)).toEqual(computeLayout(tree(), 'tree', measure));
  });
});

describe('sanitize', () => {
  const dirty = {
    ...tree(),
    layoutMode: 'sideways',
    offsets: {
      mindmap: {
        a: { dx: 4, dy: 5, extra: 1 },
        r: { dx: 1, dy: 1 },
        ghost: { dx: 1, dy: 1 },
        b: { dx: '1', dy: 0 },
        a1: { dx: null, dy: 0 },
        a2: { dx: 0, dy: 0 },
        a11: null,
      },
      tree: 'nope',
      radial: { a: { dx: 1, dy: 1 } },
    },
  };

  it('drops bad layoutMode and offset entries on parse without rejecting the doc', () => {
    const d = parseDocText(JSON.stringify(dirty));
    expect('layoutMode' in d).toBe(false);
    expect(d.offsets).toEqual({ mindmap: { a: { dx: 4, dy: 5 } } });
    expect('offsets' in parseDocText(JSON.stringify({ ...tree(), offsets: 7 }))).toBe(false);
  });

  it('sanitizes on load and round-trips valid data', () => {
    const s = createStore(tree());
    s.load(dirty as unknown as MindDoc);
    expect(doc(s).offsets).toEqual({ mindmap: { a: { dx: 4, dy: 5 } } });
    const good: MindDoc = { ...tree(), layoutMode: 'free', offsets: { tree: { b: { dx: -3, dy: 2 } } } };
    expect(parseDocText(serializeDoc(good))).toEqual(good);
  });

  it('mermaid output ignores offsets and mode', () => {
    expect(toMermaid({ ...tree(), layoutMode: 'free', offsets: { tree: { b: { dx: 9, dy: 9 } } } })).toBe(toMermaid(tree()));
  });
});

describe('reparent within the same parent', () => {
  // index = position in the parent's children after the moved node is removed.
  const make = () => createStore(docOf(['r', 'a', 'b', 'c', 'd']));
  const order = (s: S) => doc(s).nodes.r!.children.join('');
  const without = (s: S, id: string) => doc(s).nodes.r!.children.filter((c) => c !== id);

  it('puts a node right before or after a target, both directions', () => {
    const cases: Array<[string, string, 0 | 1, string]> = [
      ['b', 'd', 0, 'acbd'],
      ['b', 'd', 1, 'acdb'],
      ['d', 'b', 0, 'adbc'],
      ['d', 'b', 1, 'abdc'],
    ];
    for (const [id, target, after, expected] of cases) {
      const s = make();
      expect(s.reparent(id, 'r', without(s, id).indexOf(target) + after).changed).toBe(true);
      expect(order(s)).toBe(expected);
    }
  });

  it('is a no-op without history when the position does not change', () => {
    const s = make();
    expect(s.reparent('b', 'r', 1).changed).toBe(false);
    expect(s.reparent('d', 'r').changed).toBe(false);
    expect(s.reparent('b', 'r', NaN).changed).toBe(false);
    expect(s.undoDepth()).toBe(0);
  });

  it('rejects root and own subtree; cross-parent move drops the offset', () => {
    const s = createStore(tree());
    expect(s.reparent('r', 'a').changed).toBe(false);
    expect(s.reparent('a', 'a11').changed).toBe(false);
    s.moveFree('a1', 'mindmap', { dx: 7, dy: 7 });
    s.reparent('a1', 'b');
    // Changing parent drops the moved node's own offset (see 'reparent and offsets').
    expect(doc(s).offsets).toBeUndefined();
  });
});

describe('reparent and offsets', () => {
  it('clears the moved node offset when it changes parent, keeps it on same-parent reorder', () => {
    const s = createStore(tree());
    s.moveFree('a2', 'mindmap', { dx: 40, dy: 100 });
    s.moveFree('a2', 'tree', { dx: 10, dy: 10 });
    s.moveFree('a1', 'mindmap', { dx: 5, dy: 5 });
    expect(s.reparent('a2', 'a', 0).changed).toBe(true);
    expect(doc(s).offsets?.mindmap?.a2).toEqual({ dx: 40, dy: 100 });
    expect(s.reparent('a2', 'b').changed).toBe(true);
    expect(doc(s).offsets?.mindmap?.a2).toBeUndefined();
    expect(doc(s).offsets?.tree?.a2).toBeUndefined();
    expect(doc(s).offsets?.mindmap?.a1).toEqual({ dx: 5, dy: 5 });
    expect(s.undo()).toBe(true);
    expect(doc(s).offsets?.mindmap?.a2).toEqual({ dx: 40, dy: 100 });
  });
});

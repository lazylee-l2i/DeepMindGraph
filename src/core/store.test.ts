import { describe, expect, it } from 'vitest';
import { createStore, HISTORY_LIMIT } from './store';
import { docOf, shape } from './testutil';

type S = ReturnType<typeof createStore>;
const sel = (s: S) => s.getSnapshot().selectedId;
const sh = (s: S) => shape(s.getSnapshot().doc);

describe('create', () => {
  it('addChild twice makes two empty children, selects the new one, parent keeps position', () => {
    const s = createStore(docOf(['r', 'a']), 'a');
    const r1 = s.addChild('a');
    expect(r1.changed).toBe(true);
    expect(sel(s)).toBe(r1.createdId);
    s.select('a');
    const r2 = s.addChild('a');
    const doc = s.getSnapshot().doc;
    expect(doc.nodes.a!.children).toEqual([r1.createdId, r2.createdId]);
    expect(doc.nodes[r1.createdId!]!.text).toBe('');
    expect(s.undoDepth()).toBe(2);
  });

  it('addChild expands a collapsed parent', () => {
    const d = docOf(['r', ['a', 'a1']]);
    d.nodes.a!.collapsed = true;
    const s = createStore(d);
    s.addChild('a');
    expect(s.getSnapshot().doc.nodes.a!.collapsed).toBe(false);
  });

  it('addSibling before/after, selects the new node', () => {
    const s = createStore(docOf(['r', 'a', 'b']));
    const after = s.addSibling('a', 'after');
    const before = s.addSibling('a', 'before');
    expect(s.getSnapshot().doc.nodes.r!.children).toEqual([before.createdId, 'a', after.createdId, 'b']);
    expect(sel(s)).toBe(before.createdId);
  });

  it('addSibling on root adds a child (first for before, last for after)', () => {
    const s = createStore(docOf(['r', 'a', 'b']));
    const first = s.addSibling('r', 'before');
    const last = s.addSibling('r', 'after');
    expect(s.getSnapshot().doc.nodes.r!.children).toEqual([first.createdId, 'a', 'b', last.createdId]);
  });

  it('discardCreated reverts the creation and leaves undo depth unchanged', () => {
    const s = createStore(docOf(['r', 'a']), 'a');
    s.rename('a', 'x');
    const depth = s.undoDepth();
    const { createdId } = s.addChild('a');
    expect(s.undoDepth()).toBe(depth + 1);
    expect(s.discardCreated(createdId!)).toBe(true);
    expect(s.undoDepth()).toBe(depth);
    expect(s.canRedo()).toBe(false);
    expect(sh(s)).toBe('r(a)');
    expect(sel(s)).toBe('a');
  });

  it('discardCreated refuses stale, non-empty or unknown nodes', () => {
    const s = createStore(docOf(['r']));
    const a = s.addChild('r').createdId!;
    s.rename(a, 'text');
    expect(s.discardCreated(a)).toBe(false);
    const b = s.addChild('r').createdId!;
    s.addChild('r');
    expect(s.discardCreated(b)).toBe(false);
    expect(s.discardCreated('nope')).toBe(false);
  });
});

describe('rename / style / title', () => {
  it('rename with same text is a no-op that records nothing', () => {
    const s = createStore(docOf(['r', 'a']));
    const snap = s.getSnapshot();
    expect(s.rename('a', 'a')).toEqual({ changed: false });
    expect(s.undoDepth()).toBe(0);
    expect(s.getSnapshot()).toBe(snap);
    expect(s.rename('a', 'b').changed).toBe(true);
  });

  it('setStyle validates and ignores unchanged values', () => {
    const s = createStore(docOf(['r', 'a']));
    expect(s.setStyle('a', { color: 'red' }).changed).toBe(false);
    expect(s.setStyle('a', { color: '#12345' }).changed).toBe(false);
    expect(s.setStyle('a', { size: 'xl' as never }).changed).toBe(false);
    expect(s.setStyle('a', { size: 'm' }).changed).toBe(false);
    expect(s.setStyle('a', { color: '#AABBCC', size: 'l' }).changed).toBe(true);
    expect(s.getSnapshot().doc.nodes.a).toMatchObject({ color: '#aabbcc', size: 'l' });
    expect(s.setStyle('a', { color: null }).changed).toBe(true);
    expect(s.undoDepth()).toBe(2);
  });

  it('setTitle', () => {
    const s = createStore(docOf(['r']));
    expect(s.setTitle('t').changed).toBe(false);
    expect(s.setTitle('new').changed).toBe(true);
    expect(s.getSnapshot().doc.title).toBe('new');
  });
});

describe('delete', () => {
  it('single delete: children take its place in order; selection = same index; one undo restores', () => {
    const s = createStore(docOf(['r', 'a', ['m', 'm1', 'm2'], 'z']), 'm');
    const before = s.getSnapshot();
    expect(s.deleteNode('m').changed).toBe(true);
    expect(sh(s)).toBe('r(a,m1,m2,z)');
    expect(sel(s)).toBe('m1');
    expect(s.getSnapshot().doc.nodes.m1!.parentId).toBe('r');
    expect(s.undoDepth()).toBe(1);
    s.undo();
    expect(s.getSnapshot().doc).toBe(before.doc);
    expect(sel(s)).toBe('m');
  });

  it('selection falls to next sibling, then previous sibling, then parent', () => {
    let s = createStore(docOf(['r', 'a', 'b', 'c']), 'b');
    s.deleteNode('b');
    expect(sel(s)).toBe('c');
    s.deleteNode('c');
    expect(sel(s)).toBe('a');
    s.deleteNode('a');
    expect(sel(s)).toBe('r');
    s = createStore(docOf(['r', ['a', 'a1']]), 'a1');
    s.deleteNode('a1');
    expect(sel(s)).toBe('a');
  });

  it('subtree delete removes all descendants in one undo step', () => {
    const s = createStore(docOf(['r', 'a', ['m', ['m1', 'x'], 'm2'], 'z']), 'm');
    const before = s.getSnapshot().doc;
    expect(s.deleteSubtree('m').changed).toBe(true);
    expect(sh(s)).toBe('r(a,z)');
    expect(Object.keys(s.getSnapshot().doc.nodes).sort()).toEqual(['a', 'r', 'z']);
    expect(sel(s)).toBe('z');
    expect(s.undoDepth()).toBe(1);
    s.undo();
    expect(s.getSnapshot().doc).toBe(before);
    expect(sel(s)).toBe('m');
    expect(s.redo()).toBe(true);
    expect(sh(s)).toBe('r(a,z)');
  });

  it('root cannot be deleted and nothing is recorded', () => {
    const s = createStore(docOf(['r', 'a']));
    expect(s.deleteNode('r')).toEqual({ changed: false });
    expect(s.deleteSubtree('r')).toEqual({ changed: false });
    expect(s.undoDepth()).toBe(0);
  });
});

describe('history', () => {
  it('35 edits give exactly 30 undos, redo works, a new edit clears redo', () => {
    const s = createStore(docOf(['r']));
    for (let i = 0; i < 35; i++) s.addChild('r');
    expect(s.undoDepth()).toBe(HISTORY_LIMIT);
    let n = 0;
    while (s.undo()) n++;
    expect(n).toBe(30);
    expect(s.undo()).toBe(false);
    expect(s.getSnapshot().doc.nodes.r!.children).toHaveLength(5);
    expect(s.redo()).toBe(true);
    expect(s.getSnapshot().doc.nodes.r!.children).toHaveLength(6);
    expect(s.canRedo()).toBe(true);
    s.addChild('r');
    expect(s.canRedo()).toBe(false);
    expect(s.redo()).toBe(false);
  });

  it('undo restores selection; select() is not recorded', () => {
    const s = createStore(docOf(['r', 'a', 'b']), 'a');
    s.select('b');
    expect(s.undoDepth()).toBe(0);
    s.addChild('b');
    s.undo();
    expect(sel(s)).toBe('b');
  });

  it('snapshot identity is stable between changes and new after each change', () => {
    const s = createStore(docOf(['r', 'a']));
    const a = s.getSnapshot();
    expect(s.getSnapshot()).toBe(a);
    let calls = 0;
    const off = s.subscribe(() => calls++);
    s.rename('a', 'q');
    expect(s.getSnapshot()).not.toBe(a);
    expect(calls).toBe(1);
    s.select('a');
    s.select('a');
    expect(calls).toBe(2);
    off();
    s.rename('a', 'w');
    expect(calls).toBe(2);
  });

  it('load replaces the document and clears history', () => {
    const s = createStore(docOf(['r']));
    s.addChild('r');
    s.load(docOf(['x', 'y']));
    expect(s.undoDepth()).toBe(0);
    expect(sel(s)).toBe('x');
    expect(() => s.load({ version: 2, title: '', rootId: 'q', nodes: {} })).toThrow();
  });
});

describe('sort / move / reparent / collapse', () => {
  it('sortByDepth is stable, depth-descending, and one undo step', () => {
    const s = createStore(docOf(['r', 'a', ['b', ['b1', 'b2']], 'c', ['d', 'd1']]));
    expect(s.sortByDepth().changed).toBe(true);
    expect(sh(s)).toBe('r(b(b1(b2)),d(d1),a,c)');
    expect(s.undoDepth()).toBe(1);
    s.undo();
    expect(sh(s)).toBe('r(a,b(b1(b2)),c,d(d1))');
  });

  it('sortByDepth on an already sorted map is a no-op', () => {
    const s = createStore(docOf(['r', ['a', 'a1'], 'b']));
    expect(s.sortByDepth()).toEqual({ changed: false });
    expect(s.undoDepth()).toBe(0);
  });

  it('moveAmongSiblings swaps and ignores edges', () => {
    const s = createStore(docOf(['r', 'a', 'b']));
    expect(s.moveAmongSiblings('a', -1).changed).toBe(false);
    expect(s.moveAmongSiblings('a', 1).changed).toBe(true);
    expect(sh(s)).toBe('r(b,a)');
    expect(s.moveAmongSiblings('r', 1).changed).toBe(false);
  });

  it('reparent moves a subtree and rejects root, self and descendants', () => {
    const s = createStore(docOf(['r', ['a', 'a1'], 'b']));
    expect(s.reparent('r', 'a').changed).toBe(false);
    expect(s.reparent('a', 'a').changed).toBe(false);
    expect(s.reparent('a', 'a1').changed).toBe(false);
    expect(s.undoDepth()).toBe(0);
    expect(s.reparent('b', 'a', 0).changed).toBe(true);
    expect(sh(s)).toBe('r(a(b,a1))');
    expect(s.getSnapshot().doc.nodes.b!.parentId).toBe('a');
    expect(s.reparent('a1', 'r').changed).toBe(true);
    expect(sh(s)).toBe('r(a(b),a1)');
  });

  it('reparent within the same parent reorders; same position is a no-op', () => {
    const s = createStore(docOf(['r', 'a', 'b', 'c']));
    expect(s.reparent('c', 'r').changed).toBe(false);
    expect(s.reparent('c', 'r', 0).changed).toBe(true);
    expect(sh(s)).toBe('r(c,a,b)');
  });

  it('toggleCollapse changes the snapshot but not history; leaves are no-ops', () => {
    const s = createStore(docOf(['r', ['a', 'a1'], 'b']));
    const snap = s.getSnapshot();
    expect(s.toggleCollapse('b').changed).toBe(false);
    expect(s.toggleCollapse('a').changed).toBe(true);
    expect(s.getSnapshot()).not.toBe(snap);
    expect(s.getSnapshot().doc.nodes.a!.collapsed).toBe(true);
    expect(s.undoDepth()).toBe(0);
    s.toggleCollapse('a');
    expect(s.getSnapshot().doc.nodes.a!.collapsed).toBe(false);
  });
});

describe('create + first name is one history unit', () => {
  it('rename right after creation amends the creation entry', () => {
    const s = createStore(docOf(['r']));
    const a = s.addChild('r').createdId!;
    expect(s.rename(a, 'first').changed).toBe(true);
    expect(s.undoDepth()).toBe(1);
    s.undo();
    expect(s.getSnapshot().doc.nodes[a]).toBeUndefined();
    s.redo();
    expect(s.getSnapshot().doc.nodes[a]!.text).toBe('first');
  });

  it('a later rename or an intervening command records its own step', () => {
    const s = createStore(docOf(['r']));
    const a = s.addChild('r').createdId!;
    s.rename(a, 'one');
    s.rename(a, 'two');
    expect(s.undoDepth()).toBe(2);
    const b = s.addChild('r').createdId!;
    s.addChild('r');
    s.rename(b, 'late');
    expect(s.undoDepth()).toBe(5);
  });
});

import {
  HEX_COLOR,
  isLayoutMode,
  isValidDoc,
  isZeroOffset,
  newId,
  normalizeBox,
  offsetOf,
  sameBox,
  sanitizeDoc,
  subtreeIds,
  VIEW_MODES,
  withOffsets,
  type Offsets,
} from './doc';
import type { CommandResult, EditorSnapshot, MindDoc, MindNode, MindStore, NodeId, NodeSize } from './types';

export const HISTORY_LIMIT = 30;

const NOOP: CommandResult = { changed: false };

/** Docs are treated as immutable: every edit builds a new doc and shares untouched nodes. */
type Draft = Record<NodeId, MindNode>;

function patchNodes(doc: MindDoc, patch: (nodes: Draft) => void, extra: Partial<MindDoc> = {}): MindDoc {
  const nodes: Draft = { ...doc.nodes };
  patch(nodes);
  return { ...doc, ...extra, nodes };
}

function setNode(nodes: Draft, id: NodeId, change: Partial<MindNode>): void {
  nodes[id] = { ...nodes[id]!, ...change };
}

/** Removes the offsets of deleted nodes from every view. */
function dropOffsets(doc: MindDoc, removed: Iterable<NodeId>): MindDoc {
  if (!doc.offsets) return doc;
  const offsets: Offsets = {};
  for (const view of VIEW_MODES) {
    const map = { ...doc.offsets[view] };
    for (const id of removed) delete map[id];
    offsets[view] = map;
  }
  return withOffsets(doc, offsets);
}

/** A deleted node's offset is added to its promoted children so they stay where they were. */
function carryOffsets(doc: MindDoc, removedId: NodeId, children: NodeId[]): MindDoc {
  if (!doc.offsets) return doc;
  const offsets: Offsets = {};
  for (const view of VIEW_MODES) {
    const map = { ...doc.offsets[view] };
    const gone = offsetOf(map, removedId);
    if (gone) {
      for (const c of children) {
        const own = offsetOf(map, c);
        const sum = { dx: (own?.dx ?? 0) + gone.dx, dy: (own?.dy ?? 0) + gone.dy };
        if (isZeroOffset(sum)) delete map[c];
        else map[c] = sum;
      }
      delete map[removedId];
    }
    offsets[view] = map;
  }
  return withOffsets(doc, offsets);
}

/** layoutMode is view state: history moves keep the current one instead of restoring the recorded one. */
function keepLayoutMode(restored: MindDoc, current: MindDoc): MindDoc {
  if (restored.layoutMode === current.layoutMode) return restored;
  const next: MindDoc = { ...restored };
  if (current.layoutMode === undefined) delete next.layoutMode;
  else next.layoutMode = current.layoutMode;
  return next;
}

function newNode(parentId: NodeId): MindNode {
  return { id: newId(), parentId, children: [], text: '', color: null, size: 'm', collapsed: false };
}

/** Longest downward path (in edges) of each node's subtree, ignoring collapse. */
function heights(doc: MindDoc): Map<NodeId, number> {
  const h = new Map<NodeId, number>();
  const calc = (id: NodeId): number => {
    let v = h.get(id);
    if (v === undefined) {
      v = 0;
      for (const c of doc.nodes[id]!.children) v = Math.max(v, calc(c) + 1);
      h.set(id, v);
    }
    return v;
  };
  calc(doc.rootId);
  return h;
}

export function createStore(initial: MindDoc, selectedId?: NodeId): MindStore {
  let doc = sanitizeDoc(initial);
  let selected = selectedId && doc.nodes[selectedId] ? selectedId : doc.rootId;
  let snapshot: EditorSnapshot = { doc, selectedId: selected };
  let past: EditorSnapshot[] = [];
  let future: EditorSnapshot[] = [];
  // The node made by the most recent recorded command, so Esc can revert exactly that command.
  let lastCreated: NodeId | null = null;
  const listeners = new Set<() => void>();

  const publish = () => {
    snapshot = { doc, selectedId: selected };
    listeners.forEach((l) => l());
  };

  /** Records the current state in history, then applies the new doc/selection. */
  const commit = (next: MindDoc, nextSelected: NodeId, created?: NodeId): CommandResult => {
    past.push(snapshot);
    if (past.length > HISTORY_LIMIT) past = past.slice(past.length - HISTORY_LIMIT);
    future = [];
    doc = next;
    selected = nextSelected;
    lastCreated = created ?? null;
    publish();
    return created ? { changed: true, createdId: created } : { changed: true };
  };

  const insertChild = (parentId: NodeId, index: number | null): CommandResult => {
    const parent = doc.nodes[parentId];
    if (!parent) return NOOP;
    const node = newNode(parentId);
    const next = patchNodes(doc, (nodes) => {
      const at = index === null ? parent.children.length : index;
      const children = parent.children.slice();
      children.splice(at, 0, node.id);
      nodes[node.id] = node;
      setNode(nodes, parentId, { children, collapsed: false });
    });
    return commit(next, node.id, node.id);
  };

  /** Selection after removing the node at `index` of the parent's new child list. */
  const selectionAfterRemoval = (parentId: NodeId, newChildren: NodeId[], index: number): NodeId =>
    newChildren[index] ?? newChildren[index - 1] ?? parentId;

  const store: MindStore = {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    select(id) {
      if (!doc.nodes[id] || id === selected) return;
      selected = id;
      publish();
    },

    addChild: (parentId) => insertChild(parentId, null),

    addSibling(id, where) {
      const node = doc.nodes[id];
      if (!node) return NOOP;
      if (node.parentId === null) return insertChild(id, where === 'before' ? 0 : null);
      const i = doc.nodes[node.parentId]!.children.indexOf(id);
      return insertChild(node.parentId, where === 'before' ? i : i + 1);
    },

    discardCreated(id) {
      const node = doc.nodes[id];
      if (lastCreated !== id || !node || node.text !== '' || node.children.length || !past.length) return false;
      const before = past.pop()!;
      doc = keepLayoutMode(before.doc, doc);
      selected = before.selectedId;
      lastCreated = null;
      publish();
      return true;
    },

    rename(id, text) {
      const node = doc.nodes[id];
      if (!node || node.text === text) return NOOP;
      if (lastCreated === id && node.text === '' && past.length) {
        // First name of a node created by the immediately preceding command: one history unit.
        doc = patchNodes(doc, (n) => setNode(n, id, { text }));
        lastCreated = null;
        publish();
        return { changed: true };
      }
      return commit(patchNodes(doc, (n) => setNode(n, id, { text })), selected);
    },

    setStyle(id, patch) {
      const node = doc.nodes[id];
      if (!node) return NOOP;
      const change: Partial<MindNode> = {};
      if (patch.color !== undefined) {
        if (patch.color !== null && !HEX_COLOR.test(patch.color)) return NOOP;
        change.color = patch.color === null ? null : patch.color.toLowerCase();
      }
      if (patch.size !== undefined) {
        if (!(['s', 'm', 'l'] as NodeSize[]).includes(patch.size)) return NOOP;
        change.size = patch.size;
      }
      const next: MindNode = { ...node, ...change };
      if (patch.box === null) delete next.box;
      else if (patch.box !== undefined) {
        const box = normalizeBox(patch.box);
        if (!box) return NOOP;
        next.box = box;
      }
      if (next.color === node.color && next.size === node.size && sameBox(next.box, node.box)) return NOOP;
      return commit(patchNodes(doc, (n) => void (n[id] = next)), selected);
    },

    deleteNode(id) {
      const node = doc.nodes[id];
      if (!node || node.parentId === null) return NOOP;
      const parent = doc.nodes[node.parentId]!;
      const i = parent.children.indexOf(id);
      const children = parent.children.slice();
      children.splice(i, 1, ...node.children);
      const next = patchNodes(doc, (n) => {
        delete n[id];
        for (const c of node.children) setNode(n, c, { parentId: parent.id });
        setNode(n, parent.id, { children });
      });
      return commit(
        carryOffsets(next, id, node.children),
        selected === id ? selectionAfterRemoval(parent.id, children, i) : selected,
      );
    },

    deleteSubtree(id) {
      const node = doc.nodes[id];
      if (!node || node.parentId === null) return NOOP;
      const parent = doc.nodes[node.parentId]!;
      const i = parent.children.indexOf(id);
      const children = parent.children.filter((c) => c !== id);
      const removed = new Set(subtreeIds(doc, id));
      const next = patchNodes(doc, (n) => {
        removed.forEach((r) => delete n[r]);
        setNode(n, parent.id, { children });
      });
      return commit(dropOffsets(next, removed), removed.has(selected) ? selectionAfterRemoval(parent.id, children, i) : selected);
    },

    moveAmongSiblings(id, delta) {
      const node = doc.nodes[id];
      if (!node || node.parentId === null) return NOOP;
      const parent = doc.nodes[node.parentId]!;
      const i = parent.children.indexOf(id);
      const j = i + delta;
      if (j < 0 || j >= parent.children.length) return NOOP;
      const children = parent.children.slice();
      [children[i], children[j]] = [children[j]!, children[i]!];
      return commit(patchNodes(doc, (n) => setNode(n, parent.id, { children })), selected);
    },

    reparent(id, newParentId, index) {
      const node = doc.nodes[id];
      const target = doc.nodes[newParentId];
      if (!node || !target || node.parentId === null || id === newParentId || Number.isNaN(index)) return NOOP;
      if (subtreeIds(doc, id).includes(newParentId)) return NOOP;
      const oldParent = doc.nodes[node.parentId]!;
      // `index` addresses the target's children after the node has been lifted out.
      const base = (oldParent.id === target.id ? oldParent.children.filter((c) => c !== id) : target.children).slice();
      const at = Math.max(0, Math.min(index ?? base.length, base.length));
      const targetChildren = base.slice();
      targetChildren.splice(at, 0, id);
      if (oldParent.id === target.id && targetChildren.every((c, k) => c === oldParent.children[k])) return NOOP;
      const next = patchNodes(doc, (n) => {
        if (oldParent.id !== target.id) {
          setNode(n, oldParent.id, { children: oldParent.children.filter((c) => c !== id) });
        }
        setNode(n, target.id, { children: targetChildren, collapsed: false });
        setNode(n, id, { parentId: target.id });
      });
      // A node that changes parent starts from its new automatic spot: a stale free-placement
      // offset (possibly hidden in auto mode) would otherwise pull it away from its new parent.
      return commit(oldParent.id === target.id ? next : dropOffsets(next, [id]), selected);
    },

    toggleCollapse(id) {
      const node = doc.nodes[id];
      if (!node || !node.children.length) return NOOP;
      doc = patchNodes(doc, (n) => setNode(n, id, { collapsed: !node.collapsed }));
      publish();
      return { changed: true };
    },

    sortByDepth() {
      const h = heights(doc);
      let changed = false;
      const next = patchNodes(doc, (nodes) => {
        for (const [id, node] of Object.entries(doc.nodes)) {
          // Array.prototype.sort is stable, so equal heights keep their order.
          const sorted = node.children.slice().sort((a, b) => h.get(b)! - h.get(a)!);
          if (sorted.some((c, k) => c !== node.children[k])) {
            changed = true;
            setNode(nodes, id, { children: sorted });
          }
        }
      });
      if (!changed && !doc.offsets) return NOOP;
      return commit(withOffsets(changed ? next : doc, {}), selected);
    },

    setLayoutMode(mode) {
      if (!isLayoutMode(mode) || mode === (doc.layoutMode ?? 'auto')) return NOOP;
      doc = { ...doc, layoutMode: mode };
      publish();
      return { changed: true };
    },

    moveFree(id, view, delta) {
      const node = doc.nodes[id];
      if (!node || node.parentId === null || !VIEW_MODES.includes(view)) return NOOP;
      if (!Number.isFinite(delta.dx) || !Number.isFinite(delta.dy) || isZeroOffset(delta)) return NOOP;
      const map = { ...doc.offsets?.[view] };
      const old = offsetOf(map, id);
      const sum = { dx: (old?.dx ?? 0) + delta.dx, dy: (old?.dy ?? 0) + delta.dy };
      if (!Number.isFinite(sum.dx) || !Number.isFinite(sum.dy)) return NOOP;
      if (isZeroOffset(sum)) delete map[id];
      else map[id] = sum;
      return commit(withOffsets(doc, { ...doc.offsets, [view]: map }), selected);
    },

    resetOffsets(view) {
      if (view !== undefined && !VIEW_MODES.includes(view)) return NOOP;
      if (view === undefined ? !doc.offsets : !doc.offsets?.[view]) return NOOP;
      return commit(withOffsets(doc, view === undefined ? {} : { ...doc.offsets, [view]: undefined }), selected);
    },

    setTitle(title) {
      if (doc.title === title) return NOOP;
      return commit({ ...doc, title }, selected);
    },

    undo() {
      const prev = past.pop();
      if (!prev) return false;
      future.push(snapshot);
      doc = keepLayoutMode(prev.doc, doc);
      selected = prev.selectedId;
      lastCreated = null;
      publish();
      return true;
    },

    redo() {
      const next = future.pop();
      if (!next) return false;
      past.push(snapshot);
      doc = keepLayoutMode(next.doc, doc);
      selected = next.selectedId;
      lastCreated = null;
      publish();
      return true;
    },

    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    undoDepth: () => past.length,

    load(next) {
      if (!isValidDoc(next)) throw new Error('Cannot load an invalid document.');
      doc = sanitizeDoc(next);
      selected = next.rootId;
      past = [];
      future = [];
      lastCreated = null;
      publish();
    },
  };
  return store;
}

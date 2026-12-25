import type { LayoutMode, MindDoc, MindNode, NodeBox, NodeId, Offset, ViewMode } from './types';

let counter = 0;

export function newId(): NodeId {
  counter = (counter + 1) % 1_679_616;
  const rand = Math.floor(Math.random() * 1_679_616).toString(36).padStart(4, '0');
  return `n${Date.now().toString(36)}${counter.toString(36)}${rand}`;
}

export function createDefaultDoc(): MindDoc {
  const id = newId();
  return {
    version: 2,
    title: '',
    rootId: id,
    nodes: { [id]: { id, parentId: null, children: [], text: '중심 주제', color: null, size: 'm', collapsed: false } },
  };
}

export function depthOf(doc: MindDoc, id: NodeId): number {
  let depth = 0;
  for (let cur = doc.nodes[id]; cur && cur.parentId !== null; cur = doc.nodes[cur.parentId]) depth++;
  return depth;
}

/** The node and all descendants in pre-order (ignores collapse). */
export function subtreeIds(doc: MindDoc, id: NodeId): NodeId[] {
  const out: NodeId[] = [];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    const node = doc.nodes[cur];
    if (!node) continue;
    out.push(cur);
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]!);
  }
  return out;
}

export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/** Range of a manually resized box, layout px. */
export const BOX_LIMITS = { minW: 40, maxW: 640, minH: 24, maxH: 480 } as const;

const clampInt = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

/** Rounded and clamped copy of a box; null when it is not two finite numbers. */
export function normalizeBox(value: unknown): NodeBox | null {
  if (!value || typeof value !== 'object') return null;
  const { w, h } = value as Record<string, unknown>;
  if (typeof w !== 'number' || typeof h !== 'number' || !Number.isFinite(w) || !Number.isFinite(h)) return null;
  return { w: clampInt(w, BOX_LIMITS.minW, BOX_LIMITS.maxW), h: clampInt(h, BOX_LIMITS.minH, BOX_LIMITS.maxH) };
}

export function sameBox(a: NodeBox | undefined, b: NodeBox | undefined): boolean {
  return a === b || (!!a && !!b && a.w === b.w && a.h === b.h);
}

/** Drops unusable `box` values and normalizes the rest. Returns `doc` itself when nothing changes. */
function sanitizeBoxes(doc: MindDoc): MindDoc {
  let nodes: MindDoc['nodes'] | null = null;
  for (const [id, node] of Object.entries(doc.nodes)) {
    if (!Object.prototype.hasOwnProperty.call(node, 'box')) continue;
    const box = normalizeBox(node.box);
    if (box && sameBox(box, node.box)) continue;
    const next: MindNode = { ...node };
    if (box) next.box = box;
    else delete next.box;
    nodes ??= { ...doc.nodes };
    nodes[id] = next;
  }
  return nodes ? { ...doc, nodes } : doc;
}

function isValidNode(key: string, n: unknown): n is MindNode {
  if (!n || typeof n !== 'object') return false;
  const node = n as Record<string, unknown>;
  return (
    node.id === key &&
    (node.parentId === null || typeof node.parentId === 'string') &&
    Array.isArray(node.children) &&
    node.children.every((c) => typeof c === 'string') &&
    typeof node.text === 'string' &&
    (node.color === null || (typeof node.color === 'string' && HEX_COLOR.test(node.color))) &&
    (node.size === 's' || node.size === 'm' || node.size === 'l') &&
    typeof node.collapsed === 'boolean'
  );
}

export function isValidDoc(value: unknown): value is MindDoc {
  if (!value || typeof value !== 'object') return false;
  const doc = value as Record<string, unknown>;
  if (doc.version !== 2 || typeof doc.title !== 'string' || typeof doc.rootId !== 'string') return false;
  if (!doc.nodes || typeof doc.nodes !== 'object' || Array.isArray(doc.nodes)) return false;
  const nodes = doc.nodes as Record<string, unknown>;
  const keys = Object.keys(nodes);
  if (!keys.every((k) => isValidNode(k, nodes[k]))) return false;
  const typed = nodes as Record<string, MindNode>;
  const root = typed[doc.rootId];
  if (!root || root.parentId !== null) return false;
  // Every node must be reachable exactly once from the root with consistent parent links.
  const seen = new Set<string>();
  const stack = [doc.rootId];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) return false;
    seen.add(id);
    for (const c of typed[id]!.children) {
      const child = typed[c];
      if (!child || child.parentId !== id) return false;
      stack.push(c);
    }
  }
  return seen.size === keys.length;
}

export const VIEW_MODES: readonly ViewMode[] = ['mindmap', 'tree'];

export type Offsets = NonNullable<MindDoc['offsets']>;

export function isLayoutMode(value: unknown): value is LayoutMode {
  return value === 'auto' || value === 'free';
}

/** Offsets below half a layout px on both axes count as zero. */
export function isZeroOffset(o: Offset): boolean {
  return Math.abs(o.dx) < 0.5 && Math.abs(o.dy) < 0.5;
}

const has = (obj: object, key: string): boolean => Object.prototype.hasOwnProperty.call(obj, key);

/** Own-property lookup, so ids such as "constructor" never hit the prototype. */
export function offsetOf(map: Record<NodeId, Offset> | undefined, id: NodeId): Offset | undefined {
  return map && has(map, id) ? map[id] : undefined;
}

/** Returns `doc` with the given offsets, leaving no empty view maps or empty `offsets` object. */
export function withOffsets(doc: MindDoc, offsets: Offsets): MindDoc {
  const kept: Offsets = {};
  for (const view of VIEW_MODES) {
    const map = offsets[view];
    if (map && Object.keys(map).length) kept[view] = map;
  }
  const next: MindDoc = { ...doc };
  if (Object.keys(kept).length) next.offsets = kept;
  else delete next.offsets;
  return next;
}

/**
 * Drops invalid optional data (node boxes, layoutMode, offsets) from an otherwise valid document.
 * Bad entries are discarded silently; the document itself is never rejected for them.
 */
export function sanitizeDoc(input: MindDoc): MindDoc {
  const doc = sanitizeBoxes(input);
  const raw = doc as unknown as Record<string, unknown>;
  if (!has(raw, 'layoutMode') && !has(raw, 'offsets')) return doc;
  const offsets: Offsets = {};
  const source = raw.offsets;
  if (source && typeof source === 'object') {
    for (const view of VIEW_MODES) {
      const map = (source as Record<string, unknown>)[view];
      if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
      const entries: Array<[NodeId, Offset]> = [];
      for (const [id, value] of Object.entries(map)) {
        if (id === doc.rootId || !has(doc.nodes, id) || !value || typeof value !== 'object') continue;
        const { dx, dy } = value as Record<string, unknown>;
        if (typeof dx !== 'number' || typeof dy !== 'number' || !Number.isFinite(dx) || !Number.isFinite(dy)) continue;
        if (!isZeroOffset({ dx, dy })) entries.push([id, { dx, dy }]);
      }
      offsets[view] = Object.fromEntries(entries);
    }
  }
  const next = withOffsets(doc, offsets);
  if (!isLayoutMode(next.layoutMode)) delete next.layoutMode;
  return next;
}

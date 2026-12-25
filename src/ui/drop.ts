import { LAYOUT_GAPS, subtreeIds } from '../core';
import type { Layout, LayoutNode, MindDoc, NodeId } from '../core';

/** Insertion line in layout coordinates: centered at (x, y), `length` long, across the sibling axis. */
export interface DropLine {
  x: number;
  y: number;
  length: number;
}

export type Drop =
  | { kind: 'invalid'; targetId: NodeId }
  | { kind: 'child'; targetId: NodeId }
  | { kind: 'before' | 'after'; targetId: NodeId; parentId: NodeId; index: number; line: DropLine };

/** Extra reach beyond a node's cross extent when the pointer is in a gap. */
const CROSS_SLACK = 8;
const MIN_LINE = 40;

/**
 * Where would dropping `dragId` at layout point `p` put it (SPEC 4.1)? Middle 50% of a node along the
 * sibling axis: its child; leading/trailing 25% or up to half the gap beside it: previous/next sibling.
 */
export function resolveDrop(doc: MindDoc, layout: Layout, dragId: NodeId, p: { x: number; y: number }): Drop | null {
  const vertical = layout.view === 'mindmap'; // sibling axis
  const main = (n: { x: number; y: number }) => (vertical ? n.y : n.x);
  const cross = (n: { x: number; y: number }) => (vertical ? n.x : n.y);
  const mainSize = (n: LayoutNode) => (vertical ? n.h : n.w);
  const crossSize = (n: LayoutNode) => (vertical ? n.w : n.h);
  const own = new Set(subtreeIds(doc, dragId));

  /** Visible neighbour on the same side of the same parent; dir -1 = previous, 1 = next. */
  const neighbour = (t: LayoutNode, dir: -1 | 1): LayoutNode | undefined => {
    const siblings = doc.nodes[doc.nodes[t.id]!.parentId!]!.children;
    for (let i = siblings.indexOf(t.id) + dir; i >= 0 && i < siblings.length; i += dir) {
      const n = layout.nodes[siblings[i]!];
      if (n && n.side === t.side) return n;
    }
    return undefined;
  };
  const gapBeside = (t: LayoutNode, other: LayoutNode | undefined, dir: -1 | 1): number => {
    if (other) return Math.max(0, dir * (main(other) - main(t)) - (mainSize(other) + mainSize(t)) / 2);
    const topLevel = doc.nodes[t.id]!.parentId === doc.rootId;
    if (vertical) return topLevel ? LAYOUT_GAPS.branch : LAYOUT_GAPS.sibling;
    return topLevel ? LAYOUT_GAPS.treeBranch : LAYOUT_GAPS.treeSibling;
  };
  const insert = (t: LayoutNode, where: 'before' | 'after'): Drop => {
    const parentId = doc.nodes[t.id]!.parentId!;
    const dir = where === 'before' ? -1 : 1;
    const list = doc.nodes[parentId]!.children.filter((c) => c !== dragId);
    const at = main(t) + (dir * (mainSize(t) + gapBeside(t, neighbour(t, dir), dir))) / 2;
    const length = Math.max(MIN_LINE, crossSize(t));
    return {
      kind: where,
      targetId: t.id,
      parentId,
      index: list.indexOf(t.id) + (where === 'after' ? 1 : 0),
      line: vertical ? { x: t.x, y: at, length } : { x: at, y: t.y, length },
    };
  };

  // 1. directly over a node
  for (const id of layout.order) {
    const n = layout.nodes[id]!;
    if (Math.abs(p.x - n.x) > n.w / 2 || Math.abs(p.y - n.y) > n.h / 2) continue;
    if (own.has(id)) return { kind: 'invalid', targetId: id };
    const rel = (main(p) - main(n)) / mainSize(n) + 0.5;
    if (id !== doc.rootId && rel < 0.25) return insert(n, 'before');
    if (id !== doc.rootId && rel > 0.75) return insert(n, 'after');
    return { kind: 'child', targetId: id };
  }

  // 2. in a gap beside a node: the nearest one wins
  let best: { node: LayoutNode; where: 'before' | 'after'; score: number } | null = null;
  for (const id of layout.order) {
    if (own.has(id) || id === doc.rootId) continue;
    const t = layout.nodes[id]!;
    const dir = main(p) < main(t) ? -1 : 1;
    const dist = Math.abs(main(p) - main(t)) - mainSize(t) / 2;
    const other = neighbour(t, dir);
    if (dist <= 0 || dist > gapBeside(t, other, dir) / 2) continue;
    // the gap is as wide as the wider of the two nodes that bound it
    const lo = Math.min(cross(t) - crossSize(t) / 2, other ? cross(other) - crossSize(other) / 2 : Infinity);
    const hi = Math.max(cross(t) + crossSize(t) / 2, other ? cross(other) + crossSize(other) / 2 : -Infinity);
    if (cross(p) < lo - CROSS_SLACK || cross(p) > hi + CROSS_SLACK) continue;
    const score = dist + Math.abs(cross(p) - cross(t)) / 1000;
    if (!best || score < best.score) best = { node: t, where: dir < 0 ? 'before' : 'after', score };
  }
  return best ? insert(best.node, best.where) : null;
}

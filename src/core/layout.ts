import { offsetOf } from './doc';
import type {
  Layout,
  LayoutEdge,
  LayoutNode,
  LayoutOptions,
  MeasureFn,
  MindDoc,
  NodeBox,
  NodeId,
  Offset,
  ViewMode,
} from './types';

export const LAYOUT_GAPS = {
  /** Horizontal gap between mind-map columns. */
  col: 56,
  /** Vertical gap between sibling subtrees (mind map). */
  sibling: 12,
  /** Vertical gap between depth-1 branches (mind map). */
  branch: 28,
  /** Vertical gap between rows (tree view). */
  row: 72,
  /** Horizontal gap between sibling subtrees (tree view). */
  treeSibling: 20,
  /** Horizontal gap between depth-1 branches (tree view). */
  treeBranch: 36,
} as const;

export function computeLayout(
  doc: MindDoc,
  view: ViewMode,
  measure: MeasureFn,
  options: LayoutOptions = {},
): Layout {
  const boxes = new Map<NodeId, NodeBox>();
  const depths = new Map<NodeId, number>();
  const kids = new Map<NodeId, NodeId[]>();
  const hidden = new Map<NodeId, number>();
  const order: NodeId[] = [];
  const edges: LayoutEdge[] = [];

  // Visible pre-order traversal (iterative); also counts descendants hidden by collapse.
  const countAll = (id: NodeId): number => {
    let n = 0;
    const stack = [...doc.nodes[id]!.children];
    while (stack.length) {
      const cur = stack.pop()!;
      n++;
      stack.push(...doc.nodes[cur]!.children);
    }
    return n;
  };
  const stack: Array<[NodeId, number]> = [[doc.rootId, 0]];
  while (stack.length) {
    const [id, depth] = stack.pop()!;
    const node = doc.nodes[id]!;
    order.push(id);
    depths.set(id, depth);
    boxes.set(id, measure(node, depth));
    const visible = node.collapsed ? [] : node.children;
    kids.set(id, visible);
    hidden.set(id, node.collapsed ? countAll(id) : 0);
    for (const c of visible) edges.push({ from: id, to: c });
    for (let i = visible.length - 1; i >= 0; i--) stack.push([visible[i]!, depth + 1]);
  }

  const size = (id: NodeId, axis: 'w' | 'h') => boxes.get(id)![axis];

  /**
   * Extent-based stacking along one axis. A node's extent is max(own size, children block);
   * the node is centered on its children block, so subtrees never overlap.
   */
  const stacker = (axis: 'w' | 'h', gapFor: (parentDepth: number) => number) => {
    const memo = new Map<NodeId, number>();
    const block = (id: NodeId): number => {
      const cs = kids.get(id)!;
      let t = 0;
      cs.forEach((c, i) => (t += extent(c) + (i ? gapFor(depths.get(id)!) : 0)));
      return t;
    };
    const extent = (id: NodeId): number => {
      let e = memo.get(id);
      if (e === undefined) {
        e = Math.max(size(id, axis), block(id));
        memo.set(id, e);
      }
      return e;
    };
    /** Places the subtree in [start, start + extent]; writes centers into out. */
    const place = (id: NodeId, start: number, out: Map<NodeId, number>) => {
      const e = extent(id);
      out.set(id, start + e / 2);
      let cur = start + (e - block(id)) / 2;
      for (const c of kids.get(id)!) {
        place(c, cur, out);
        cur += extent(c) + gapFor(depths.get(id)!);
      }
    };
    return { extent, place };
  };

  const nodes: Record<NodeId, LayoutNode> = {};
  const rootKids = kids.get(doc.rootId)!;
  const branchOf = new Map<NodeId, number>();
  const assignBranch = (id: NodeId, b: number) => {
    branchOf.set(id, b);
    for (const c of kids.get(id)!) assignBranch(c, b);
  };
  doc.nodes[doc.rootId]!.children.forEach((c, i) => kids.has(c) && assignBranch(c, i));
  branchOf.set(doc.rootId, -1);

  const put = (id: NodeId, x: number, y: number, side: LayoutNode['side']) => {
    const b = boxes.get(id)!;
    nodes[id] = {
      id, x, y, w: b.w, h: b.h,
      depth: depths.get(id)!, side, branch: branchOf.get(id)!, hiddenCount: hidden.get(id)!,
    };
  };

  if (view === 'mindmap') {
    const leaves = new Map<NodeId, number>();
    const leafCount = (id: NodeId): number => {
      let n = leaves.get(id);
      if (n === undefined) {
        const cs = kids.get(id)!;
        n = cs.length ? cs.reduce((s, c) => s + leafCount(c), 0) : 1;
        leaves.set(id, n);
      }
      return n;
    };
    const total = rootKids.reduce((s, c) => s + leafCount(c), 0);
    const right: NodeId[] = [];
    const left: NodeId[] = [];
    let acc = 0;
    for (const c of rootKids) {
      if (acc * 2 < total) {
        right.push(c);
        acc += leafCount(c);
      } else left.push(c);
    }

    put(doc.rootId, 0, 0, 'center');
    const rootHalf = size(doc.rootId, 'w') / 2;
    const { extent, place } = stacker('h', () => LAYOUT_GAPS.sibling);

    const layoutSide = (branches: NodeId[], dir: 1 | -1) => {
      if (!branches.length) return;
      const sideOf: LayoutNode['side'] = dir === 1 ? 'right' : 'left';
      // Column width per depth = widest node at that depth on this side.
      const colW: number[] = [];
      const collect = (id: NodeId) => {
        const d = depths.get(id)!;
        colW[d] = Math.max(colW[d] ?? 0, size(id, 'w'));
        kids.get(id)!.forEach(collect);
      };
      branches.forEach(collect);
      // Near edge of each column, measured outward from the root's center.
      const near: number[] = [];
      near[1] = rootHalf + LAYOUT_GAPS.col;
      for (let d = 2; d < colW.length; d++) near[d] = near[d - 1]! + colW[d - 1]! + LAYOUT_GAPS.col;

      let totalH = 0;
      branches.forEach((b, i) => (totalH += extent(b) + (i ? LAYOUT_GAPS.branch : 0)));
      const ys = new Map<NodeId, number>();
      let cur = -totalH / 2;
      for (const b of branches) {
        place(b, cur, ys);
        cur += extent(b) + LAYOUT_GAPS.branch;
      }
      const emit = (id: NodeId) => {
        const d = depths.get(id)!;
        // Right side is left-aligned in its column, left side is right-aligned.
        put(id, dir * (near[d]! + size(id, 'w') / 2), ys.get(id)!, sideOf);
        kids.get(id)!.forEach(emit);
      };
      branches.forEach(emit);
    };
    layoutSide(right, 1);
    layoutSide(left, -1);
  } else {
    const { extent, place } = stacker('w', (pd) => (pd === 0 ? LAYOUT_GAPS.treeBranch : LAYOUT_GAPS.treeSibling));
    const xs = new Map<NodeId, number>();
    place(doc.rootId, -extent(doc.rootId) / 2, xs);
    const rowH: number[] = [];
    for (const id of order) {
      const d = depths.get(id)!;
      rowH[d] = Math.max(rowH[d] ?? 0, size(id, 'h'));
    }
    const rowY: number[] = [];
    let top = 0;
    rowH.forEach((h, d) => {
      rowY[d] = top + h / 2;
      top += h + LAYOUT_GAPS.row;
    });
    for (const id of order) put(id, xs.get(id)!, rowY[depths.get(id)!]!, 'down');
  }

  const offsets = (options.applyOffsets ?? doc.layoutMode === 'free') ? doc.offsets?.[view] : undefined;
  if (offsets) {
    // Pre-order guarantees a parent's total shift is known before its children's.
    const shift = new Map<NodeId, Offset>();
    for (const id of order) {
      const parentId = doc.nodes[id]!.parentId;
      const base = parentId === null ? undefined : shift.get(parentId);
      const own = offsetOf(offsets, id);
      const total = { dx: (base?.dx ?? 0) + (own?.dx ?? 0), dy: (base?.dy ?? 0) + (own?.dy ?? 0) };
      shift.set(id, total);
      nodes[id]!.x += total.dx;
      nodes[id]!.y += total.dy;
    }
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of Object.values(nodes)) {
    minX = Math.min(minX, n.x - n.w / 2);
    maxX = Math.max(maxX, n.x + n.w / 2);
    minY = Math.min(minY, n.y - n.h / 2);
    maxY = Math.max(maxY, n.y + n.h / 2);
  }
  return { view, nodes, order, edges, bounds: { x: minX, y: minY, w: maxX - minX, h: maxY - minY } };
}

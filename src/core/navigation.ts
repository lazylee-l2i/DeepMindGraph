import type { Direction, Layout, NodeId } from './types';

/** Half-plane candidates in the input direction; score = distance + 2 * lateral offset. Screen y grows downward. */
export function findDirectional(layout: Layout, fromId: NodeId, dir: Direction): NodeId | null {
  const from = layout.nodes[fromId];
  if (!from) return null;
  let best: NodeId | null = null;
  let bestScore = Infinity;
  for (const id of layout.order) {
    if (id === fromId) continue;
    const n = layout.nodes[id];
    if (!n) continue;
    const dx = n.x - from.x;
    const dy = n.y - from.y;
    const forward = dir === 'right' ? dx : dir === 'left' ? -dx : dir === 'down' ? dy : -dy;
    if (forward <= 1e-9) continue;
    const lateral = dir === 'left' || dir === 'right' ? dy : dx;
    const score = Math.hypot(dx, dy) + 2 * Math.abs(lateral);
    if (score < bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

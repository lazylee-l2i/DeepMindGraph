import type { MindDoc } from '../core';
import { BRANCH_COLORS } from '../core';

/**
 * Branch colors stay attached to a depth-1 node when siblings are reordered (sort, drag, undo),
 * so a sort animation moves nodes without recoloring them.
 */
const slots = new Map<string, number>();

export function syncSlots(doc: MindDoc): void {
  const kids = doc.nodes[doc.rootId]?.children ?? [];
  const used = new Set<number>();
  const pending: string[] = [];
  for (const id of kids) {
    const s = slots.get(id);
    if (s !== undefined && !used.has(s)) used.add(s);
    else pending.push(id);
  }
  let n = BRANCH_COLORS.length;
  for (const id of pending) {
    let s = 0;
    while (s < n && used.has(s)) s++;
    if (s >= n) s = used.size % n;
    slots.set(id, s);
    used.add(s);
  }
}

/** Maps a layout `branch` index (position among root's children) to a stable color slot. */
export function slotOf(doc: MindDoc, branch: number): number {
  if (branch < 0) return branch;
  const id = doc.nodes[doc.rootId]?.children[branch];
  return (id !== undefined ? slots.get(id) : undefined) ?? branch;
}

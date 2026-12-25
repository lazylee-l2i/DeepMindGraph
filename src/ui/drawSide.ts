import type { LayoutNode } from '../core';

/**
 * Side used to draw the edge (and badge) of a child. In free placement a node may sit across its
 * parent, so mind-map sides follow the actual positions; tree view and auto mode keep the layout side.
 */
export function drawSide(side: LayoutNode['side'], fromX: number, toX: number, free: boolean): LayoutNode['side'] {
  if (!free || (side !== 'left' && side !== 'right')) return side;
  return toX < fromX ? 'left' : 'right';
}

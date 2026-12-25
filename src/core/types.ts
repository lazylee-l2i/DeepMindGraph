// Contract between src/core (pure logic, no DOM) and src/ui (React).
// See docs/SPEC.md for behavior. Change this file only by agreement of both sides.

export type NodeId = string;
export type NodeSize = 's' | 'm' | 'l';
export type ViewMode = 'mindmap' | 'tree';
export type Direction = 'up' | 'down' | 'left' | 'right';

export interface MindNode {
  id: NodeId;
  parentId: NodeId | null;
  children: NodeId[];
  text: string;
  /** Custom fill color as #rrggbb, or null to use the branch color theme. */
  color: string | null;
  size: NodeSize;
  collapsed: boolean;
  /** Manual box size set by dragging a corner. Absent = sized to the text. `w` is exact, `h` is a minimum (text is never clipped). */
  box?: NodeBox;
}

/** Manual displacement (layout px) added by free-placement mode. */
export interface Offset {
  dx: number;
  dy: number;
}

/** 'auto': pure automatic layout. 'free': automatic layout plus the stored per-view offsets. */
export type LayoutMode = 'auto' | 'free';

export interface MindDoc {
  version: 2;
  title: string;
  rootId: NodeId;
  nodes: Record<NodeId, MindNode>;
  /** Absent = 'auto'. Persisted with the document; not recorded in history. */
  layoutMode?: LayoutMode;
  /**
   * Free-placement offsets per view. An offset moves the node AND its whole subtree
   * (final position = auto position + sum of own and ancestor offsets). Kept (hidden) while in 'auto' mode.
   * Never contains zero offsets, the root, or ids that are not in `nodes`.
   */
  offsets?: Partial<Record<ViewMode, Record<NodeId, Offset>>>;
}

export interface EditorSnapshot {
  doc: MindDoc;
  selectedId: NodeId;
}

/** Result of a structural command, used by the UI for selection, editing and animation. */
export interface CommandResult {
  /** false when the command was a no-op (nothing recorded in history). */
  changed: boolean;
  /** Node created by the command, if any (UI starts inline editing on it). */
  createdId?: NodeId;
}

export interface MindStore {
  getSnapshot(): EditorSnapshot; // immutable; a new object identity after every change
  subscribe(listener: () => void): () => void; // compatible with React useSyncExternalStore

  select(id: NodeId): void; // not recorded in history

  addChild(parentId: NodeId): CommandResult; // appends as last child, selects it, expands parent
  addSibling(id: NodeId, where: 'before' | 'after'): CommandResult; // on root: adds a child (first for 'before', last for 'after')
  /** Removes a node created by the immediately preceding command (Esc on a new node). Leaves no history trace. */
  discardCreated(id: NodeId): boolean;

  rename(id: NodeId, text: string): CommandResult; // no-op if unchanged
  setStyle(id: NodeId, patch: { color?: string | null; size?: NodeSize; box?: NodeBox | null }): CommandResult;

  deleteNode(id: NodeId): CommandResult; // children take its place; root: no-op
  deleteSubtree(id: NodeId): CommandResult; // root: no-op

  moveAmongSiblings(id: NodeId, delta: -1 | 1): CommandResult;
  /** Re-parent as child of newParentId at index (default: last). Rejects moving into own subtree.
   *  Moving to a different parent clears the moved node's own offsets (both views). */
  reparent(id: NodeId, newParentId: NodeId, index?: number): CommandResult;
  toggleCollapse(id: NodeId): CommandResult; // not recorded in history; no-op for leaves
  /** Sorts children by subtree depth AND clears all free-placement offsets (both views), as one history step. */
  sortByDepth(): CommandResult;

  /** Not recorded in history (like collapse) but persisted. No-op if unchanged. */
  setLayoutMode(mode: LayoutMode): CommandResult;
  /** Adds (dx, dy) to the node's offset in `view` (moves its subtree too). One history step. Root or zero delta: no-op. */
  moveFree(id: NodeId, view: ViewMode, delta: Offset): CommandResult;
  /** Clears offsets of one view (or both when omitted). One history step; no-op if none. */
  resetOffsets(view?: ViewMode): CommandResult;
  setTitle(title: string): CommandResult;

  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  undoDepth(): number; // number of available undo steps (max 30)

  /** Replace the whole document (file open). Clears history. */
  load(doc: MindDoc): void;
}

/** Size of a rendered node box, measured by the UI (text wrapping included). */
export interface NodeBox {
  w: number;
  h: number;
}
export type MeasureFn = (node: MindNode, depth: number) => NodeBox;

export interface LayoutOptions {
  /** Apply doc.offsets[view]. Default: doc.layoutMode === 'free'. */
  applyOffsets?: boolean;
}

export interface LayoutNode {
  id: NodeId;
  /** Center of the node in layout coordinates. */
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  /** Which side of the root (mindmap view). Root: 'center'. Tree view: 'down'. */
  side: 'left' | 'right' | 'center' | 'down';
  /** Index of the depth-1 ancestor among root's children (root: -1). Drives branch color. */
  branch: number;
  /** Number of hidden descendants when collapsed (else 0). */
  hiddenCount: number;
}

export interface LayoutEdge {
  from: NodeId;
  to: NodeId;
}

export interface Layout {
  view: ViewMode;
  nodes: Record<NodeId, LayoutNode>; // visible nodes only (descendants of collapsed nodes excluded)
  order: NodeId[]; // visible nodes in pre-order (render & stagger order)
  edges: LayoutEdge[];
  bounds: { x: number; y: number; w: number; h: number };
}

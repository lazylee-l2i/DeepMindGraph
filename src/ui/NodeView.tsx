import { Fragment, memo, useCallback, type PointerEvent as RPointerEvent } from 'react';
import type { NodeSize } from '../core';
import { branchColor, readableTextColor } from '../core';
import { bodyStyle } from './nodeStyle';
import type { Wrapped } from './wrap';
import { CORNERS, type Corner } from './resize';

export interface NodeViewProps {
  id: string;
  text: string;
  /** The label's lines (the placeholder's when the text is empty). */
  wrapped: Wrapped;
  color: string | null;
  size: NodeSize;
  depth: number;
  branch: number;
  side: 'left' | 'right' | 'center' | 'down';
  collapsed: boolean;
  hasChildren: boolean;
  hiddenCount: number;
  selected: boolean;
  editing: boolean;
  drop: 'child' | 'invalid' | null;
  dragging: boolean;
  /** Being moved live by a free-placement drag. */
  moving: boolean;
  resizing: boolean;
  onResizeStart: (e: RPointerEvent, id: string, corner: Corner) => void;
  onResizeReset: (id: string) => void;
  register: (id: string, el: HTMLElement | null) => void;
  onPointerDown: (e: RPointerEvent, id: string) => void;
  onDoubleClick: (id: string) => void;
}

function NodeViewImpl(p: NodeViewProps) {
  const ref = useCallback((el: HTMLElement | null) => p.register(p.id, el), [p.register, p.id]);
  const badgeColor = p.color ?? (p.depth === 0 ? 'var(--accent)' : branchColor(Math.max(0, p.branch)));
  const badgeText = p.color || p.depth > 0 ? (p.color ? readableTextColor(p.color) : '#ffffff') : '#ffffff';
  return (
    <div
      ref={ref}
      id={`node-${p.id}`}
      className="node"
      role="treeitem"
      aria-selected={p.selected}
      aria-level={p.depth + 1}
      aria-expanded={p.hasChildren ? !p.collapsed : undefined}
      data-node-id={p.id}
      data-depth={p.depth}
      data-side={p.side}
      data-selected={p.selected || undefined}
      data-drop={p.drop ?? undefined}
      data-dragging={p.dragging || undefined}
      data-moving={p.moving || undefined}
      data-resizing={p.resizing || undefined}
      onPointerDown={(e) => p.onPointerDown(e, p.id)}
      onDoubleClick={() => p.onDoubleClick(p.id)}
    >
      <div className="node-body" style={bodyStyle(p.depth, p.branch, p.size, p.color)}>
        <span
          className="node-label"
          data-role="label"
          data-placeholder={p.text ? undefined : p.wrapped.lines.join('\n')}
          style={{ visibility: p.editing ? 'hidden' : undefined }}
        >
          {p.text ? <Lines {...p.wrapped} /> : null}
        </span>
      </div>
      {CORNERS.map((c) => (
        <span
          key={c}
          className="resize-handle"
          data-resize={c}
          aria-hidden="true"
          onPointerDown={(e) => {
            e.stopPropagation(); // never starts a node move
            p.onResizeStart(e, p.id, c);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation(); // never opens the name editor
            p.onResizeReset(p.id);
          }}
        />
      ))}
      {p.hiddenCount > 0 && (
        <span
          className="badge"
          data-testid="collapse-badge"
          data-side={p.side}
          style={{ background: badgeColor, color: badgeText }}
          aria-label={`숨겨진 노드 ${p.hiddenCount}개`}
        >
          {p.hiddenCount}
        </span>
      )}
    </div>
  );
}

export const NodeView = memo(NodeViewImpl);

/**
 * Renders exactly the given lines; textContent stays equal to the text. Whitespace consumed by a break
 * takes no room, and a hard break is the text's own newline.
 */
function Lines({ lines, gaps }: Wrapped) {
  return lines.map((line, i) => {
    const gap = gaps[i]!;
    const hard = gap.endsWith('\n');
    const spaces = hard ? gap.slice(0, -1) : gap;
    return (
      <Fragment key={i}>
        {line}
        {spaces && <span className="gap">{spaces}</span>}
        {hard ? '\n' : i < lines.length - 1 && <br />}
      </Fragment>
    );
  });
}

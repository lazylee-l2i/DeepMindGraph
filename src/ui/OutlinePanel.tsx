import { useEffect, useRef } from 'react';
import type { MindDoc } from '../core';
import { branchColor } from '../core';
import { slotOf } from './branchSlots';
import { PLACEHOLDER } from './nodeStyle';

interface Row {
  id: string;
  depth: number;
  branch: number;
}

function rows(doc: MindDoc): Row[] {
  const out: Row[] = [];
  const walk = (id: string, depth: number, branch: number) => {
    out.push({ id, depth, branch: slotOf(doc, branch) });
    doc.nodes[id]!.children.forEach((c, i) => walk(c, depth + 1, depth === 0 ? i : branch));
  };
  walk(doc.rootId, 0, -1);
  return out;
}

export function OutlinePanel({
  doc,
  selectedId,
  onSelect,
}: {
  doc: MindDoc;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector(`[data-outline-id="${CSS.escape(selectedId)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);
  return (
    <nav className="outline" data-testid="outline" aria-label="개요">
      <div className="outline-head">개요</div>
      <div className="outline-list" ref={listRef} role="tree" aria-label="노드 목록">
        {rows(doc).map((r) => {
          const n = doc.nodes[r.id]!;
          return (
            <div
              key={r.id}
              role="treeitem"
              aria-selected={r.id === selectedId}
              aria-level={r.depth + 1}
              className="outline-row"
              data-outline-id={r.id}
              data-selected={r.id === selectedId || undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onSelect(r.id)}
            >
              <span className="outline-guides" style={{ width: r.depth * 14 }} aria-hidden="true" />
              <span
                className="outline-dot"
                aria-hidden="true"
                style={{ background: n.color ?? (r.depth === 0 ? 'var(--ink)' : branchColor(Math.max(0, r.branch))) }}
              />
              <span className="outline-text" data-empty={n.text ? undefined : true}>
                {n.text || PLACEHOLDER}
              </span>
              {n.collapsed && n.children.length > 0 && <span className="outline-fold">접힘</span>}
            </div>
          );
        })}
      </div>
    </nav>
  );
}

import { useCallback, useRef } from 'react';
import type { MindDoc, MindStore, NodeSize } from '../core';
import { BRANCH_COLORS } from '../core';
import { PLACEHOLDER } from './nodeStyle';
import { Icon } from './icons';

export const NEUTRALS = ['#1C1C1A', '#6B6A65', '#D9D7D0', '#FFFFFF'];
const SWATCHES = [...BRANCH_COLORS, ...NEUTRALS];

const SIZES: { id: NodeSize; label: string; hint: string }[] = [
  { id: 's', label: 'S', hint: '작게' },
  { id: 'm', label: 'M', hint: '보통' },
  { id: 'l', label: 'L', hint: '크게' },
];

export function DesignPanel({
  doc,
  selectedId,
  store,
  onClose,
  focusCanvas,
}: {
  doc: MindDoc;
  selectedId: string;
  store: MindStore;
  onClose: () => void;
  focusCanvas: () => void;
}) {
  const node = doc.nodes[selectedId]!;
  const detach = useRef<(() => void) | null>(null);
  const selRef = useRef(selectedId);
  selRef.current = selectedId;
  const colorRef = useCallback(
    (el: HTMLInputElement | null) => {
      detach.current?.();
      detach.current = null;
      if (!el) return;
      const h = () => {
        store.setStyle(selRef.current, { color: el.value.toUpperCase() });
        focusCanvas();
      };
      el.addEventListener('change', h);
      detach.current = () => el.removeEventListener('change', h);
    },
    [store, focusCanvas],
  );

  const keep = (e: React.MouseEvent) => e.preventDefault();
  const cur = node.color?.toUpperCase() ?? null;
  return (
    <aside
      className="design-panel"
      data-testid="design-panel"
      aria-label="디자인"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="panel-head">
        <div>
          <div className="panel-title">디자인</div>
          <div className="panel-sub" data-empty={node.text ? undefined : true}>
            {node.text || PLACEHOLDER}
          </div>
        </div>
        <button type="button" className="icon-btn" aria-label="디자인 패널 닫기" onMouseDown={keep} onClick={onClose}>
          <Icon name="x" />
        </button>
      </header>

      <section className="panel-section">
        <h3>색상</h3>
        <div className="swatches" role="group" aria-label="노드 색상">
          {SWATCHES.map((c, i) => (
            <button
              key={c}
              type="button"
              className="swatch"
              data-testid={`swatch-${i}`}
              data-neutral={i >= BRANCH_COLORS.length || undefined}
              aria-label={`색상 ${c}`}
              aria-pressed={cur === c.toUpperCase()}
              style={{ background: c }}
              onMouseDown={keep}
              onClick={() => store.setStyle(selectedId, { color: c })}
            />
          ))}
        </div>
        <div className="color-row">
          <button
            type="button"
            className="chip-btn"
            data-testid="swatch-reset"
            aria-pressed={cur === null}
            onMouseDown={keep}
            onClick={() => store.setStyle(selectedId, { color: null })}
          >
            자동(가지 색)
          </button>
          <label className="custom-color">
            <input ref={colorRef} type="color" data-testid="color-custom" aria-label="사용자 색상" defaultValue={cur ?? '#5B5BD6'} key={selectedId + (cur ?? '')} />
            <span>직접 선택</span>
          </label>
        </div>
      </section>

      <section className="panel-section">
        <h3>크기</h3>
        <div className="segmented" role="group" aria-label="노드 크기">
          {SIZES.map((s) => (
            <button
              key={s.id}
              type="button"
              data-testid={`size-${s.id}`}
              aria-pressed={node.size === s.id}
              aria-label={`크기 ${s.hint}`}
              onMouseDown={keep}
              onClick={() => store.setStyle(selectedId, { size: s.id })}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="color-row">
          <button
            type="button"
            className="chip-btn"
            data-testid="size-auto"
            disabled={!node.box}
            onMouseDown={keep}
            onClick={() => store.setStyle(selectedId, { box: null })}
          >
            자동 크기
          </button>
        </div>
      </section>
    </aside>
  );
}

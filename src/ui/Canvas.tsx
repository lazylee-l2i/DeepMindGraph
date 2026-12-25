import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type PointerEvent as RPointerEvent,
  type RefObject,
} from 'react';
import type { Layout, MindDoc, NodeBox, Offset, ViewMode } from '../core';
import { branchColor, subtreeIds } from '../core';
import { LayoutAnimator, type AnimKind, type EdgeRec } from './animator';
import { drawSide } from './drawSide';
import { resolveDrop, type Drop } from './drop';
import { Icon } from './icons';
import { createMeasure, wrapLabel, wrapWidth } from './measure';
import { NodeView } from './NodeView';
import { PLACEHOLDER, bodyStyle, edgeWidth, metricsFor } from './nodeStyle';
import { resizeRect, type CenterRect, type Corner } from './resize';
import { slotOf } from './branchSlots';
import { prefersReducedMotion, useViewport, type Box } from './useViewport';

export interface CanvasApi {
  fit(maxK?: number, animate?: boolean): void;
  zoomBy(factor: number): void;
  cancelDrag(): boolean;
  /** True once a node drag or corner resize has passed the start threshold (keys other than Esc are ignored meanwhile). */
  isDragging(): boolean;
  focusEditor(): void;
}

export interface EditorHandlers {
  onInput(): void;
  onCompositionStart(): void;
  onBlur(e: React.FocusEvent): void;
}

interface Props {
  doc: MindDoc;
  layout: Layout;
  selectedId: string;
  view: ViewMode;
  editing: boolean;
  animKind: MutableRefObject<AnimKind>;
  /** Node to pulse after the next layout change. */
  pulseRef: MutableRefObject<string | null>;
  onApplied(info: { kind: AnimKind; moved: number }): void;
  onSelect(id: string): void;
  onEdit(id: string): void;
  onReparent(id: string, parentId: string, index?: number): void;
  /** Commit a free-placement drag; delta in layout px. */
  onMoveFree(id: string, delta: Offset): void;
  /** Set (or with null, remove) a manual box. Returns false when nothing changed. */
  onResize(id: string, box: NodeBox | null): boolean;
  taRef: RefObject<HTMLTextAreaElement | null>;
  editor: EditorHandlers;
  apiRef: MutableRefObject<CanvasApi | null>;
  fontVersion: number;
}

interface DragState {
  id: string;
  free: boolean;
  /** Auto mode: where the node would land. */
  drop: Drop | null;
  /** The dragged node and its descendants. */
  ids: Set<string>;
}

interface DragSession {
  id: string;
  sx: number;
  sy: number;
  /** Pointer position in layout coordinates at pointerdown. */
  wx: number;
  wy: number;
  px: number;
  py: number;
  active: boolean;
  /** Document when the drag became active; a change cancels the drag. */
  doc: MindDoc | null;
  state: DragState;
  delta: Offset;
  cleanup(): void;
}

interface ResizeSession {
  id: string;
  corner: Corner;
  /** Pointer at pointerdown: screen px and layout coordinates. */
  sx: number;
  sy: number;
  wx: number;
  wy: number;
  /** Set once the pointer has moved past the threshold. */
  active: { doc: MindDoc; start: CenterRect; box: NodeBox } | null;
  cleanup(): void;
}

function boundsOf(layout: Layout): Box {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const id of layout.order) {
    const n = layout.nodes[id]!;
    x0 = Math.min(x0, n.x - n.w / 2);
    y0 = Math.min(y0, n.y - n.h / 2);
    x1 = Math.max(x1, n.x + n.w / 2);
    y1 = Math.max(y1, n.y + n.h / 2);
  }
  if (!isFinite(x0)) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function Canvas(p: Props) {
  const { doc, layout, selectedId, view, editing } = p;
  const containerRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const vp = useViewport(containerRef, worldRef);
  const engine = useMemo(() => new LayoutAnimator(), []);
  const [exit, setExit] = useState<{ nodes: string[]; edges: EdgeRec[] }>({ nodes: [], edges: [] });
  const vmCache = useRef(new Map<string, ReturnType<typeof buildVm>>());
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const holdCamera = useRef(false);
  const resizeRef = useRef<ResizeSession | null>(null);
  /** `box` is the previewed size: the label wraps to it before it is committed. */
  const [resizing, setResizing] = useState<{ id: string; corner: Corner; box: NodeBox } | null>(null);
  const free = doc.layoutMode === 'free';
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const docRef = useRef(doc);
  docRef.current = doc;
  const propsRef = useRef(p);
  propsRef.current = p;
  const fitted = useRef(false);
  const lastSize = useRef({ w: 0, h: 0 });

  function buildVm(id: string) {
    const n = doc.nodes[id]!;
    const l = layout.nodes[id]!;
    const shown = resizing?.id === id ? { ...n, box: resizing.box } : n;
    return {
      id,
      text: n.text,
      wrapped: wrapLabel(shown, l.depth, wrapWidth(shown, l.depth, view)),
      color: n.color,
      size: n.size,
      depth: l.depth,
      branch: slotOf(doc, l.branch),
      side: drawSide(l.side, (n.parentId ? layout.nodes[n.parentId]?.x : undefined) ?? l.x, l.x, free),
      collapsed: n.collapsed,
      hasChildren: n.children.length > 0,
      hiddenCount: l.hiddenCount,
    };
  }
  for (const id of layout.order) if (doc.nodes[id]) vmCache.current.set(id, buildVm(id));

  useLayoutEffect(() => {
    engine.host = containerRef.current;
    engine.onExit = () => setExit(engine.exitSnapshot());
  }, [engine]);

  // layout -> animation targets
  useLayoutEffect(() => {
    const kind = p.animKind.current;
    p.animKind.current = 'normal';
    const pulseId = p.pulseRef.current;
    p.pulseRef.current = null;
    engine.free = free;
    const { moved } = engine.setTarget(layout, kind, prefersReducedMotion(), pulseId);
    const snap = engine.exitSnapshot();
    setExit((old) => (old.nodes.length === 0 && snap.nodes.length === 0 && old.edges.length === 0 && snap.edges.length === 0 ? old : snap));
    p.onApplied({ kind, moved });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, engine]);

  const selNode = doc.nodes[selectedId];
  const selLayout = layout.nodes[selectedId];
  const editorMetrics = selNode && selLayout ? metricsFor(selLayout.depth, selNode.size) : null;
  useLayoutEffect(() => {
    engine.followEl = p.taRef.current;
    engine.followId = selectedId;
    engine.followPadY = editorMetrics?.padY ?? 0;
    engine.apply();
  });

  useEffect(() => () => engine.dispose(), [engine]);

  // fit on start, refit when fonts change before the user moves
  const fit = useCallback(
    (maxK = 1, animate = false) => {
      vp.fit(boundsOf(layoutRef.current), maxK, animate);
    },
    [vp],
  );
  // The camera is frozen while a layout tween runs; requests wait and run once afterwards.
  const pending = useRef<{ fit?: number; visible?: boolean }>({});
  const requestFit = (maxK: number) => {
    if (engine.isAnimating()) pending.current.fit = maxK;
    else fit(maxK, true);
  };
  const requestVisible = () => {
    if (engine.isAnimating()) pending.current.visible = true;
    else {
      const n = layoutRef.current.nodes[propsRef.current.selectedId];
      if (n) vp.ensureVisible(n);
    }
  };
  const runPending = () => {
    const q = pending.current;
    pending.current = {};
    if (q.fit !== undefined) fit(q.fit, true);
    else if (q.visible) requestVisible();
  };
  const runPendingRef = useRef(runPending);
  runPendingRef.current = runPending;
  useLayoutEffect(() => {
    engine.onIdle = () => runPendingRef.current();
  }, [engine]);

  useEffect(() => {
    const c = containerRef.current!;
    const ro = new ResizeObserver(() => {
      const w = c.clientWidth;
      const h = c.clientHeight;
      const { w: lw, h: lh } = lastSize.current;
      if (!fitted.current && w > 0) {
        fitted.current = true;
        fit(1, false);
      } else if (fitted.current && w > 0 && lw > 0 && (w !== lw || h !== lh)) {
        // keep the world point at the viewport center where it was
        if (engine.isAnimating()) {
          if (!vp.userMoved.current) pending.current.fit = 1;
          else pending.current.visible = true;
        } else if (!vp.userMoved.current) {
          fit(1, false); // still in the automatic fit-to-view state: refit to the new size
        } else {
          const v = vp.view.current;
          vp.set({ k: v.k, x: v.x + (w - lw) / 2, y: v.y + (h - lh) / 2 });
          const n = layoutRef.current.nodes[propsRef.current.selectedId];
          if (n) vp.ensureVisible(n);
        }
      }
      lastSize.current = { w, h };
    });
    ro.observe(c);
    return () => ro.disconnect();
  }, [fit, vp]);
  useEffect(() => {
    if (!vp.userMoved.current && fitted.current) {
      if (engine.isAnimating()) pending.current.fit = 1;
      else fit(1, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.fontVersion]);

  // keep selection visible
  useEffect(() => {
    // never move the camera under a held pointer, nor right after a free-placement drop
    const hold = holdCamera.current || !!dragRef.current || !!resizeRef.current;
    holdCamera.current = false;
    if (fitted.current && !hold) requestVisible();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, layout]);

  // wheel
  useEffect(() => {
    const c = containerRef.current!;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('.canvas-ui')) return;
      e.preventDefault();
      const r = c.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        vp.zoomAt(Math.exp(-e.deltaY * 0.002), e.clientX - r.left, e.clientY - r.top);
      } else {
        vp.panBy(-(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX), e.shiftKey && !e.deltaX ? 0 : -e.deltaY);
      }
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, [vp]);

  // background pan
  const onBgPointerDown = (e: RPointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    if ((e.target as Element).closest('[data-node-id],.canvas-ui,.editor')) return;
    const c = containerRef.current!;
    c.classList.add('panning');
    let lx = e.clientX;
    let ly = e.clientY;
    const move = (ev: PointerEvent) => {
      vp.panBy(ev.clientX - lx, ev.clientY - ly);
      lx = ev.clientX;
      ly = ev.clientY;
    };
    const up = () => {
      c.classList.remove('panning');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // node drag
  const toWorld = useCallback(
    (cx: number, cy: number) => {
      const r = containerRef.current!.getBoundingClientRect();
      const v = vp.view.current;
      return { x: (cx - r.left - v.x) / v.k, y: (cy - r.top - v.y) / v.k };
    },
    [vp],
  );
  const placeGhost = () => {
    const d = dragRef.current;
    if (d && ghostRef.current) ghostRef.current.style.transform = `translate(${d.px + 14}px, ${d.py + 14}px)`;
  };
  useLayoutEffect(placeGhost);
  const endDrag = useCallback(() => {
    dragRef.current?.cleanup();
    dragRef.current = null;
    engine.setDrag(null);
    setDrag(null);
    containerRef.current?.classList.remove('dragging');
  }, [engine]);
  const endResize = useCallback(() => {
    resizeRef.current?.cleanup();
    resizeRef.current = null;
    engine.setResize(null);
    setResizing(null);
  }, [engine]);
  // an edit, view or mode change while dragging or resizing cancels it
  useEffect(() => {
    const d = dragRef.current;
    if (d?.active && d.doc !== doc) endDrag();
    const r = resizeRef.current;
    if (r?.active && r.active.doc !== doc) endResize();
  }, [doc, endDrag, endResize]);
  useEffect(() => {
    if (dragRef.current?.active) endDrag();
    if (resizeRef.current) endResize();
  }, [view, endDrag, endResize]);

  const onResizeStart = useCallback(
    (e: RPointerEvent, id: string, corner: Corner) => {
      if (e.button !== 0) return;
      // selecting must not move the camera under the pointer (the selection effect consumes this)
      if (id !== propsRef.current.selectedId) holdCamera.current = true;
      propsRef.current.onSelect(id);
      resizeRef.current?.cleanup();
      const w = toWorld(e.clientX, e.clientY);
      const move = (ev: PointerEvent) => {
        const r = resizeRef.current;
        if (!r) return;
        const cur = docRef.current;
        const n = layoutRef.current.nodes[r.id];
        if (!n || !cur.nodes[r.id]) return endResize();
        if (!r.active) {
          if (Math.hypot(ev.clientX - r.sx, ev.clientY - r.sy) <= 2) return;
          const start = { x: n.x, y: n.y, w: n.w, h: n.h };
          r.active = { doc: cur, start, box: { w: n.w, h: n.h } };
        }
        const at = toWorld(ev.clientX, ev.clientY);
        const measure = createMeasure(propsRef.current.view);
        const node = cur.nodes[r.id]!;
        const next = resizeRect(r.active.start, r.corner, at.x - r.wx, at.y - r.wy, (box) => measure({ ...node, box }, n.depth));
        r.active.box = next.box;
        engine.setResize({ id: r.id, rect: next.rect });
        setResizing((old) =>
          old?.id === r.id && old.box.w === next.box.w && old.box.h === next.box.h ? old : { id: r.id, corner: r.corner, box: next.box },
        );
      };
      const up = () => {
        const r = resizeRef.current;
        if (!r) return;
        const a = r.active;
        // unchanged size: nothing to record
        if (a && (a.box.w !== a.start.w || a.box.h !== a.start.h) && propsRef.current.onResize(r.id, a.box)) {
          engine.commitResize();
          holdCamera.current = true;
        }
        endResize();
      };
      const abort = () => endResize();
      const cleanup = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', abort);
      };
      resizeRef.current = { id, corner, sx: e.clientX, sy: e.clientY, wx: w.x, wy: w.y, active: null, cleanup };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', abort);
    },
    [endResize, engine, toWorld],
  );
  const onResizeReset = useCallback((id: string) => void propsRef.current.onResize(id, null), []);

  const onNodePointerDown = useCallback(
    (e: RPointerEvent, id: string) => {
      if (e.button !== 0) return;
      propsRef.current.onSelect(id);
      if (id === docRef.current.rootId) return;
      dragRef.current?.cleanup();
      const w = toWorld(e.clientX, e.clientY);
      const move = (ev: PointerEvent) => {
        const d = dragRef.current;
        if (!d) return;
        d.px = ev.clientX;
        d.py = ev.clientY;
        const cur = docRef.current;
        if (!d.active) {
          if (Math.hypot(ev.clientX - d.sx, ev.clientY - d.sy) <= 6) return;
          d.active = true;
          d.doc = cur;
          d.state = { id: d.id, free: cur.layoutMode === 'free', drop: null, ids: new Set(subtreeIds(cur, d.id)) };
          containerRef.current?.classList.add('dragging');
          setDrag(d.state);
        }
        const at = toWorld(ev.clientX, ev.clientY);
        if (d.state.free) {
          d.delta = { dx: at.x - d.wx, dy: at.y - d.wy };
          engine.setDrag({ ids: d.state.ids, ...d.delta });
          return;
        }
        placeGhost();
        const drop = resolveDrop(cur, layoutRef.current, d.id, at);
        if (JSON.stringify(drop) !== JSON.stringify(d.state.drop)) {
          d.state = { ...d.state, drop };
          setDrag(d.state);
        }
      };
      const up = () => {
        const d = dragRef.current;
        if (!d) return;
        if (!d.active) {
          dragRef.current = null;
          d.cleanup();
          // a plain click: bring the selection into view now that the pointer is released
          const n = layoutRef.current.nodes[d.id];
          if (n && !engine.isAnimating()) vp.ensureVisible(n);
          return;
        }
        if (d.state.free) {
          // same threshold as the store's "zero offset"
          if (Math.abs(d.delta.dx) >= 0.5 || Math.abs(d.delta.dy) >= 0.5) {
            engine.commitDrag();
            holdCamera.current = true;
            propsRef.current.onMoveFree(d.id, d.delta);
          }
        } else {
          const drop = d.state.drop;
          if (drop?.kind === 'child') propsRef.current.onReparent(d.id, drop.targetId);
          else if (drop && drop.kind !== 'invalid') propsRef.current.onReparent(d.id, drop.parentId, drop.index);
        }
        endDrag();
      };
      const abort = () => endDrag();
      const cleanup = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', abort);
      };
      dragRef.current = {
        id,
        sx: e.clientX,
        sy: e.clientY,
        wx: w.x,
        wy: w.y,
        px: e.clientX,
        py: e.clientY,
        active: false,
        doc: null,
        state: { id, free: false, drop: null, ids: new Set() },
        delta: { dx: 0, dy: 0 },
        cleanup,
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', abort);
    },
    [endDrag, engine, toWorld, vp],
  );

  useEffect(() => {
    p.apiRef.current = {
      fit: (maxK = 1, animate = false) => (animate ? requestFit(maxK) : fit(maxK, false)),
      zoomBy: (f) => {
        const { w, h } = vp.size();
        vp.zoomAt(f, w / 2, h / 2, true);
      },
      cancelDrag: () => {
        if (!dragRef.current && !resizeRef.current) return false;
        endDrag();
        endResize();
        return true;
      },
      isDragging: () => !!dragRef.current?.active || !!resizeRef.current?.active,
      focusEditor: () => p.taRef.current?.focus({ preventScroll: true }),
    };
  });

  const vms = layout.order.map((id) => vmCache.current.get(id)!).filter(Boolean);
  const exitVms = exit.nodes.map((id) => vmCache.current.get(id)).filter((v): v is NonNullable<typeof v> => !!v && !layout.nodes[v.id]);
  const edgeRecs: EdgeRec[] = layout.edges.map((e) => {
    const c = layout.nodes[e.to]!;
    return { key: `${e.from}>${e.to}`, from: e.from, to: e.to, side: c.side, branch: slotOf(doc, c.branch), depth: c.depth };
  });
  const liveKeys = new Set(edgeRecs.map((r) => r.key));
  const allEdges = [...edgeRecs, ...exit.edges.filter((r) => !liveKeys.has(r.key))];

  const rootN = layout.nodes[doc.rootId];
  // The corner radius is capped: a tall editor with the root's pill shape would clip its text.
  const editorStyle =
    selNode && selLayout && editorMetrics
      ? {
          ...bodyStyle(selLayout.depth, selLayout.branch, selNode.size, selNode.color),
          borderRadius: Math.min(editorMetrics.radius, 2 * editorMetrics.padX),
        }
      : undefined;
  const dragNode = drag && !drag.free ? doc.nodes[drag.id] : null;
  const drop = drag?.drop ?? null;
  const line = drop?.kind === 'before' || drop?.kind === 'after' ? drop.line : null;

  return (
    <div
      ref={containerRef}
      className="canvas"
      data-testid="canvas"
      data-view={view}
      data-layout-mode={free ? 'free' : 'auto'}
      data-animating="false"
      role="tree"
      aria-label="마인드맵"
      aria-activedescendant={`node-${selectedId}`}
      onPointerDown={onBgPointerDown}
      onMouseDown={(e) => {
        const t = e.target as Element;
        if (!t.closest('input,textarea')) e.preventDefault();
        p.taRef.current?.focus({ preventScroll: true });
      }}
      data-resize-corner={resizing?.corner}
      data-drop-invalid={drop?.kind === 'invalid' ? 'true' : undefined}
    >
      <div className="world" ref={worldRef}>
        <svg className="edges" width="1" height="1" aria-hidden="true">
          {allEdges.map((r) => (
            <EdgePath key={r.key} rec={r} register={engine.registerEdge} />
          ))}
        </svg>
        {[...vms, ...exitVms].map((v) => (
          <NodeView
            key={v.id}
            {...v}
            selected={v.id === selectedId}
            editing={editing && v.id === selectedId}
            drop={drop && (drop.kind === 'child' || drop.kind === 'invalid') && drop.targetId === v.id ? drop.kind : null}
            dragging={!!drag && !drag.free && drag.ids.has(v.id)}
            moving={!!drag?.free && drag.ids.has(v.id)}
            resizing={resizing?.id === v.id}
            onResizeStart={onResizeStart}
            onResizeReset={onResizeReset}
            register={engine.registerNode}
            onPointerDown={onNodePointerDown}
            onDoubleClick={p.onEdit}
          />
        ))}
        {line && (
          <div
            className="drop-line"
            data-testid="drop-line"
            data-axis={view === 'mindmap' ? 'horizontal' : 'vertical'}
            aria-hidden="true"
            style={{ left: line.x, top: line.y, ['--len' as string]: `${line.length}px` }}
          />
        )}
        <textarea
          ref={p.taRef}
          className="editor"
          data-testid="node-editor"
          data-editing={editing ? 'true' : 'false'}
          aria-label="노드 이름 편집기"
          placeholder="이름 입력"
          rows={1}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          autoFocus
          style={editorStyle}
          onInput={p.editor.onInput}
          onCompositionStart={p.editor.onCompositionStart}
          onBlur={p.editor.onBlur}
        />
        {layout.order.length === 1 && rootN && !editing && (
          <div className="onboarding" style={{ left: rootN.x, top: rootN.y + rootN.h / 2 + 22 }}>
            <kbd>Tab</kbd>을 눌러 첫 가지를 추가하세요
          </div>
        )}
      </div>

      {dragNode && (
        <div ref={ghostRef} className="drag-ghost" aria-hidden="true">
          <div className="node-body" style={bodyStyle(1, 0, 'm', null)}>
            <span className="node-label">{dragNode.text || PLACEHOLDER}</span>
          </div>
        </div>
      )}

      <div className="hint-chip canvas-ui" aria-hidden="true">
        <kbd>Tab</kbd> 자식 <i>·</i> <kbd>Enter</kbd> 형제 <i>·</i> <kbd>F2</kbd> 편집 <i>·</i> <kbd>Ctrl+K</kbd> 명령
      </div>

      <div className="zoom canvas-ui" role="group" aria-label="확대/축소">
        <button type="button" className="icon-btn" data-testid="zoom-out" aria-label="축소" data-tip="축소  Ctrl+-" onClick={() => propsRef.current && p.apiRef.current?.zoomBy(1 / 1.2)}>
          <Icon name="minus" size={16} />
        </button>
        <span className="zoom-readout" aria-live="off">
          {vp.pct}%
        </span>
        <button type="button" className="icon-btn" data-testid="zoom-in" aria-label="확대" data-tip="확대  Ctrl+=" onClick={() => p.apiRef.current?.zoomBy(1.2)}>
          <Icon name="plus" size={16} />
        </button>
        <span className="zoom-sep" />
        <button type="button" className="icon-btn" data-testid="zoom-fit" aria-label="전체 보기" data-tip="전체 보기  Home" onClick={() => fit(1.5, true)}>
          <Icon name="fit" size={16} />
        </button>
      </div>
    </div>
  );
}

function EdgePath({ rec, register }: { rec: EdgeRec; register: (k: string, el: SVGPathElement | null) => void }) {
  const ref = useCallback((el: SVGPathElement | null) => register(rec.key, el), [register, rec.key]);
  return (
    <path
      ref={ref}
      className="edge"
      data-edge={rec.key}
      fill="none"
      stroke={branchColor(Math.max(0, rec.branch))}
      strokeWidth={edgeWidth(rec.depth)}
      strokeLinecap="round"
    />
  );
}

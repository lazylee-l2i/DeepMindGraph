import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Direction, MindDoc, ViewMode } from '../core';
import {
  backupDoc,
  computeLayout,
  createDefaultDoc,
  createStore,
  findDirectional,
  loadFromStorage,
  saveToStorage,
  toMermaid,
} from '../core';
import type { AnimKind } from './animator';
import { Canvas, type CanvasApi } from './Canvas';
import { CommandPalette } from './CommandPalette';
import { DesignPanel } from './DesignPanel';
import { buildSvg, fullLayout, renderPng } from './exportImage';
import { downloadBlob, downloadText, openDocFile, safeName, saveDocFile } from './files';
import { HelpDialog } from './HelpDialog';
import { findCommand, type CommandId } from './keymap';
import { clearMeasureCache, createMeasure } from './measure';
import { OutlinePanel } from './OutlinePanel';
import { Toasts, useToasts } from './Toasts';
import { Toolbar } from './Toolbar';
import { syncSlots } from './branchSlots';
import { getStorage, setLastGood } from './storage';
import { useSnapshot } from './useStore';

type Theme = 'light' | 'dark';
const THEME_KEY = 'deepmindgraph:theme';

export function initialTheme(): Theme {
  try {
    const s = window.localStorage.getItem(THEME_KEY);
    if (s === 'light' || s === 'dark') return s;
  } catch {
    /* ignore */
  }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

interface Editing {
  id: string;
  isNew: boolean;
  original: string;
}

/** Structure and free positions: what a sort changes. */
function sig(doc: MindDoc): string {
  const tree = Object.keys(doc.nodes)
    .sort()
    .map((id) => `${id}:${doc.nodes[id]!.children.join(',')}`)
    .join('|');
  return `${tree}#${JSON.stringify(doc.offsets ?? {})}`;
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) throw new Error('copy failed');
  }
}

const NO_RESET: ReadonlySet<CommandId> = new Set<CommandId>(['resetPositions']);

export function App() {
  const init = useMemo(() => {
    const storage = getStorage();
    if (!storage) return { store: createStore(createDefaultDoc()), notice: 'unavailable' as const, storage, backupFailed: false };
    const { doc, notice, backupFailed } = loadFromStorage(storage);
    return { store: createStore(doc), notice, storage, backupFailed: !!backupFailed };
  }, []);
  const store = init.store;
  const snap = useSnapshot(store);
  const doc = snap.doc;
  const selectedId = snap.selectedId;
  useMemo(() => syncSlots(doc), [doc]);

  const [view, setView] = useState<ViewMode>('mindmap');
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [outlineOpen, setOutlineOpen] = useState(() => window.innerWidth >= 1000);
  const [designOpen, setDesignOpen] = useState(false);
  const [modal, setModal] = useState<'palette' | 'help' | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null);
  const [fontVersion, setFontVersion] = useState(0);
  const { toasts, push, dismiss } = useToasts();

  const taRef = useRef<HTMLTextAreaElement>(null);
  const apiRef = useRef<CanvasApi | null>(null);
  const animKind = useRef<AnimKind>('normal');
  const editingRef = useRef<Editing | null>(null);
  const modalRef = useRef(modal);
  modalRef.current = modal;
  const sortPairs = useRef<{ before: string; after: string }[]>([]);
  const sortToast = useRef(false);
  const pulseRef = useRef<string | null>(null);
  const freeMode = doc.layoutMode === 'free';

  const layout = useMemo(
    () => {
      const measure = createMeasure(view);
      return computeLayout(doc, view, (node, depth) =>
        measure(draft && node.id === draft.id ? { ...node, text: draft.text } : node, depth),
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, view, draft, fontVersion],
  );
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const focusCanvas = useCallback(() => {
    taRef.current?.focus({ preventScroll: true });
  }, []);

  // ---- theme
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* ignore */
    }
  }, [theme]);

  useEffect(() => {
    document.title = `${doc.title} · DeepMindGraph`;
  }, [doc.title]);

  // ---- fonts
  useEffect(() => {
    const bump = () => {
      clearMeasureCache();
      animKind.current = 'instant';
      setFontVersion((v) => v + 1);
    };
    document.fonts.addEventListener('loadingdone', bump);
    void document.fonts.ready.then(bump);
    return () => document.fonts.removeEventListener('loadingdone', bump);
  }, []);

  // ---- persistence
  useEffect(() => {
    const storage = init.storage;
    let saveEnabled = !!storage;
    let warned = false;
    if (!storage) {
      push('브라우저 저장소를 쓸 수 없어 이 창에서만 유지돼요', { tone: 'error' });
    } else if (init.notice === 'recovered' && init.backupFailed) {
      // The unreadable original is the only copy: never autosave over it.
      saveEnabled = false;
      push('저장된 데이터를 읽지 못했고 백업도 하지 못했어요. 원본을 지키려고 자동 저장을 멈췄어요 · Ctrl+S로 파일 저장', { tone: 'error' });
    } else if (init.notice === 'recovered') {
      push('저장된 데이터를 읽지 못해 백업해 두고 새 맵으로 시작했어요', { tone: 'error' });
    } else if (init.notice === 'migrated') {
      saveToStorage(storage, store.getSnapshot().doc);
      push('이전 버전 데이터를 새 형식으로 옮겼어요');
    }
    let timer = 0;
    const flush = () => {
      if (!timer) return; // nothing changed since the last save: never overwrite untouched stored data
      clearTimeout(timer);
      timer = 0;
      if (!saveEnabled || !storage) return;
      if (saveToStorage(storage, store.getSnapshot().doc)) warned = false;
      else if (!warned) {
        warned = true;
        push('자동 저장에 실패했어요 · Ctrl+S로 파일 저장', { tone: 'error' });
      }
    };
    const unsub = store.subscribe(() => {
      if (timer) clearTimeout(timer);
      timer = window.setTimeout(flush, 300);
    });
    window.addEventListener('pagehide', flush);
    return () => {
      unsub();
      window.removeEventListener('pagehide', flush);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => setLastGood(doc), [doc]);

  // ---- test hook
  useEffect(() => {
    (window as unknown as { __DMG__: unknown }).__DMG__ = {
      getDoc: () => store.getSnapshot().doc,
      getSelectedId: () => store.getSnapshot().selectedId,
      canUndo: () => store.canUndo(),
      canRedo: () => store.canRedo(),
      undoDepth: () => store.undoDepth(),
      getRects: () => {
        const out: Record<string, { x: number; y: number; w: number; h: number }> = {};
        for (const id of layoutRef.current.order) {
          const n = layoutRef.current.nodes[id]!;
          out[id] = { x: n.x, y: n.y, w: n.w, h: n.h };
        }
        return out;
      },
    };
  }, [store]);

  // ---- editing
  const clearEditing = useCallback(() => {
    editingRef.current = null;
    if (taRef.current) taRef.current.value = '';
    setEditing(null);
    setDraft(null);
  }, []);

  const beginEdit = useCallback(
    (id: string, opts: { isNew?: boolean; replace?: boolean } = {}) => {
      const ta = taRef.current;
      const node = store.getSnapshot().doc.nodes[id];
      if (!ta || !node) return;
      const ed = { id, isNew: !!opts.isNew, original: node.text };
      editingRef.current = ed;
      if (!opts.replace) {
        ta.value = opts.isNew ? '' : node.text;
        ta.setSelectionRange(ta.value.length, ta.value.length);
      }
      setEditing(ed);
      setDraft({ id, text: ta.value });
      ta.focus({ preventScroll: true });
    },
    [store],
  );

  const commitEdit = useCallback(() => {
    const ed = editingRef.current;
    const ta = taRef.current;
    if (!ed || !ta) return;
    const text = ta.value.trim();
    clearEditing();
    if (store.getSnapshot().doc.nodes[ed.id]) store.rename(ed.id, text);
  }, [clearEditing, store]);

  const cancelEdit = useCallback(() => {
    const ed = editingRef.current;
    if (!ed) return;
    clearEditing();
    if (ed.isNew) store.discardCreated(ed.id);
  }, [clearEditing, store]);

  useEffect(() => {
    const ed = editingRef.current;
    if (ed && (snap.selectedId !== ed.id || !snap.doc.nodes[ed.id])) clearEditing();
  }, [snap, clearEditing]);

  // ---- history helpers
  const history = useCallback(
    (which: 'undo' | 'redo') => {
      const before = sig(store.getSnapshot().doc);
      const ok = which === 'undo' ? store.undo() : store.redo();
      if (!ok) return;
      const after = sig(store.getSnapshot().doc);
      const isSort = sortPairs.current.some(
        (p) => (p.after === before && p.before === after) || (p.before === before && p.after === after),
      );
      animKind.current = isSort ? 'sort' : 'normal';
    },
    [store],
  );

  const doSort = useCallback(() => {
    const before = sig(store.getSnapshot().doc);
    animKind.current = 'sort';
    const res = store.sortByDepth();
    if (!res.changed) {
      animKind.current = 'normal';
      push('이미 깊이 순서로 정렬되어 있어요');
      return;
    }
    sortPairs.current.push({ before, after: sig(store.getSnapshot().doc) });
    sortToast.current = true;
  }, [push, store]);

  const onApplied = useCallback(
    (info: { kind: AnimKind; moved: number }) => {
      if (sortToast.current && info.kind === 'sort') {
        sortToast.current = false;
        push(info.moved ? `깊이 정렬 · ${info.moved}개 노드 이동` : '깊이 정렬 · 저장된 자유 배치 위치를 초기화했어요', {
          action: { label: '실행 취소', run: () => runRef.current('undo') },
        });
      }
      if (info.kind === 'view') apiRef.current?.fit(1, true);
    },
    [push],
  );

  // ---- exports / files
  const doExport = useCallback(
    async (kind: 'png' | 'svg' | 'mmd' | 'copy') => {
      const d = store.getSnapshot().doc;
      const name = safeName(d.title);
      try {
        if (kind === 'copy') {
          await copyText(toMermaid(d));
          push('Mermaid 코드를 복사했어요');
          return;
        }
        if (kind === 'mmd') downloadText(toMermaid(d), `${name}.mmd`);
        else {
          const lay = fullLayout(d, view);
          if (kind === 'png') downloadBlob(await renderPng(d, lay, 2), `${name}.png`);
          else downloadText(buildSvg(d, lay), `${name}.svg`, 'image/svg+xml');
        }
        push(`${kind === 'mmd' ? 'Mermaid' : kind.toUpperCase()} 파일을 내려받았어요`);
      } catch {
        push('내보내지 못했어요. 다시 시도해 주세요', { tone: 'error' });
      } finally {
        focusCanvas();
      }
    },
    [focusCanvas, push, store, view],
  );

  const doSave = useCallback(async () => {
    try {
      if (await saveDocFile(store.getSnapshot().doc)) push('파일로 저장했어요');
    } catch {
      push('파일을 저장하지 못했어요', { tone: 'error' });
    }
    focusCanvas();
  }, [focusCanvas, push, store]);

  const doOpen = useCallback(async () => {
    try {
      const d = await openDocFile();
      if (d) {
        const prev = store.getSnapshot().doc;
        const saved = init.storage ? backupDoc(init.storage, prev) : false;
        animKind.current = 'view';
        store.load(d);
        push(saved ? '파일을 열었어요 · 이전 맵은 백업됨' : '파일을 열었어요', {
          action: {
            label: '되돌리기',
            run: () => {
              animKind.current = 'view';
              store.load(prev);
            },
          },
        });
      }
    } catch {
      push('파일을 읽지 못했어요. DeepMindGraph JSON 파일인지 확인해 주세요', { tone: 'error' });
    }
    focusCanvas();
  }, [focusCanvas, init.storage, push, store]);

  const toggleLayoutMode = useCallback(() => {
    const next = store.getSnapshot().doc.layoutMode === 'free' ? 'auto' : 'free';
    animKind.current = 'shift';
    store.setLayoutMode(next);
    push(next === 'free' ? '자유 배치 모드 — 노드를 끌어 원하는 곳에 두세요' : '자동 정렬 모드 — 끌어서 순서·부모를 바꿉니다', { group: 'layout-mode' });
  }, [push, store]);

  const resetPositions = useCallback(() => {
    animKind.current = 'shift';
    if (store.resetOffsets(view).changed) {
      push('위치를 초기화했어요', { action: { label: '실행 취소', run: () => runRef.current('undo') } });
    } else {
      animKind.current = 'normal';
      push('초기화할 위치가 없어요');
    }
  }, [push, store, view]);

  const reparent = useCallback(
    (id: string, parentId: string, index?: number) => {
      animKind.current = 'shift';
      pulseRef.current = id;
      if (!store.reparent(id, parentId, index).changed) {
        animKind.current = 'normal';
        pulseRef.current = null;
      }
    },
    [store],
  );

  const changeView = useCallback(
    (v: ViewMode) => {
      setView((cur) => {
        if (cur !== v) animKind.current = 'view';
        return v;
      });
    },
    [],
  );

  const openModal = useCallback(
    (m: 'palette' | 'help') => {
      commitEdit();
      setExportOpen(false);
      setModal(m);
    },
    [commitEdit],
  );
  const closeModal = useCallback(() => {
    setModal(null);
    setTimeout(focusCanvas, 0);
  }, [focusCanvas]);

  // ---- commands
  const runCommand = (id: CommandId) => {
    const sel = store.getSnapshot().selectedId;
    switch (id) {
      case 'addChild': {
        const r = store.addChild(sel);
        if (r.createdId) beginEdit(r.createdId, { isNew: true });
        break;
      }
      case 'addSiblingAfter':
      case 'addSiblingBefore': {
        const r = store.addSibling(sel, id === 'addSiblingAfter' ? 'after' : 'before');
        if (r.createdId) beginEdit(r.createdId, { isNew: true });
        break;
      }
      case 'edit':
        beginEdit(sel);
        break;
      case 'legacyAddChild':
        if (store.addChild(sel).changed) store.select(sel);
        break;
      case 'legacyAddSibling':
        if (sel !== store.getSnapshot().doc.rootId) store.addSibling(sel, 'after');
        break;
      case 'legacyDelete':
        store.deleteNode(sel);
        break;
      case 'navLeft':
      case 'navRight':
      case 'navUp':
      case 'navDown': {
        const dir = id.slice(3).toLowerCase() as Direction;
        const to = findDirectional(layoutRef.current, sel, dir);
        if (to) store.select(to);
        break;
      }
      case 'moveUp':
      case 'moveDown':
        store.moveAmongSiblings(sel, id === 'moveUp' ? -1 : 1);
        break;
      case 'delete':
        store.deleteNode(sel);
        break;
      case 'deleteSubtree':
        store.deleteSubtree(sel);
        break;
      case 'collapse':
        store.toggleCollapse(sel);
        break;
      case 'undo':
      case 'redo':
        history(id);
        break;
      case 'sort':
        doSort();
        break;
      case 'layoutMode':
        toggleLayoutMode();
        break;
      case 'resetPositions':
        resetPositions();
        break;
      case 'design':
        setDesignOpen((o) => !o);
        break;
      case 'viewMindmap':
        changeView('mindmap');
        break;
      case 'viewTree':
        changeView('tree');
        break;
      case 'palette':
        openModal('palette');
        break;
      case 'help':
        openModal('help');
        break;
      case 'save':
        void doSave();
        break;
      case 'open':
        void doOpen();
        break;
      case 'fit':
        apiRef.current?.fit(1.5, true);
        break;
      case 'zoomIn':
        apiRef.current?.zoomBy(1.2);
        break;
      case 'zoomOut':
        apiRef.current?.zoomBy(1 / 1.2);
        break;
      case 'outline':
        setOutlineOpen((o) => !o);
        break;
      case 'theme':
        setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
        break;
      case 'exportPng':
        void doExport('png');
        break;
      case 'exportSvg':
        void doExport('svg');
        break;
      case 'exportMermaid':
        void doExport('mmd');
        break;
      case 'copyMermaid':
        void doExport('copy');
        break;
    }
    if (id !== 'save' && id !== 'open' && id !== 'palette' && id !== 'help') {
      if (!editingRef.current && document.activeElement !== taRef.current && !modalRef.current) focusCanvas();
    }
  };
  const runRef = useRef(runCommand);
  runRef.current = runCommand;

  // ---- keyboard
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (modalRef.current) return;
      const t = e.target as HTMLElement | null;
      const isEditor = t === taRef.current;
      if (!isEditor && t?.closest('input,textarea,select,[contenteditable="true"]')) return;
      if (!isEditor && t?.closest('button,[role="menuitem"],a') && (e.key === 'Enter' || e.key === ' ')) return;
      if (e.isComposing || e.keyCode === 229 || e.key === 'Process') return;

      // While a node is being dragged only Esc (cancel) is honoured, so no command can
      // change the document or selection under the pointer.
      if (e.key !== 'Escape' && apiRef.current?.isDragging()) {
        e.preventDefault();
        return;
      }

      const ed = editingRef.current;
      if (ed) {
        const fc = findCommand(e);
        if (e.repeat && (e.key === 'Tab' || e.key === 'Enter' || (fc?.whileEditing && !fc.repeat))) {
          e.preventDefault(); // holding a key must not auto-repeat commit/create commands
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          cancelEdit();
        } else if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          commitEdit();
        } else if (e.key === 'Tab') {
          e.preventDefault();
          commitEdit();
          if (!e.shiftKey) runCommand('addChild');
        } else {
          const c = findCommand(e);
          if (c?.whileEditing) {
            e.preventDefault();
            commitEdit();
            runCommand(c.id as CommandId);
          }
        }
        return;
      }

      if (e.key === 'Escape') {
        if (apiRef.current?.cancelDrag()) {
          e.preventDefault();
        } else if (exportOpenRef.current) {
          e.preventDefault();
          setExportOpen(false);
        } else if (designOpenRef.current) {
          e.preventDefault();
          setDesignOpen(false);
        }
        focusCanvas();
        return;
      }
      const c = findCommand(e);
      if (c) {
        e.preventDefault();
        if (e.repeat && !c.repeat) return;
        runCommand(c.id as CommandId);
        return;
      }
      if (e.key === 'Tab') e.preventDefault();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (editingRef.current && e.target !== taRef.current) commitEdit();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  });
  const exportOpenRef = useRef(exportOpen);
  exportOpenRef.current = exportOpen;
  const designOpenRef = useRef(designOpen);
  designOpenRef.current = designOpen;

  const editorHandlers = useMemo(
    () => ({
      onInput: () => {
        const ta = taRef.current!;
        // IME keydowns (keyCode 229) bypass the drag key block, so drop their text here.
        if (!editingRef.current && apiRef.current?.isDragging()) {
          ta.value = '';
          return;
        }
        if (!editingRef.current) beginEdit(store.getSnapshot().selectedId, { replace: true });
        else setDraft({ id: editingRef.current.id, text: ta.value });
        animKind.current = 'typing';
      },
      onCompositionStart: () => {
        if (!editingRef.current && !apiRef.current?.isDragging()) beginEdit(store.getSnapshot().selectedId, { replace: true });
      },
      onBlur: (e: React.FocusEvent) => {
        if (editingRef.current) commitEdit();
        if (!e.relatedTarget && !modalRef.current) setTimeout(focusCanvas, 0);
      },
    }),
    [beginEdit, commitEdit, focusCanvas, store],
  );

  return (
    <div className="app" data-theme={theme}>
      <Toolbar
        title={doc.title}
        onTitle={(t) => store.setTitle(t)}
        focusCanvas={focusCanvas}
        view={view}
        freeMode={freeMode}
        onView={changeView}
        canUndo={store.canUndo()}
        canRedo={store.canRedo()}
        outlineOpen={outlineOpen}
        designOpen={designOpen}
        theme={theme}
        run={(id) => runCommand(id)}
        exportOpen={exportOpen}
        setExportOpen={setExportOpen}
      />
      <div className="workspace">
        {outlineOpen && (
          <OutlinePanel
            doc={doc}
            selectedId={selectedId}
            onSelect={(id) => {
              commitEdit();
              store.select(id);
              focusCanvas();
            }}
          />
        )}
        <Canvas
          doc={doc}
          layout={layout}
          selectedId={selectedId}
          view={view}
          editing={!!editing}
          animKind={animKind}
          pulseRef={pulseRef}
          onApplied={onApplied}
          onSelect={(id) => store.select(id)}
          onEdit={(id) => {
            store.select(id);
            beginEdit(id);
          }}
          onReparent={reparent}
          onMoveFree={(id, delta) => store.moveFree(id, view, delta)}
          onResize={(id, box) => store.setStyle(id, { box }).changed}
          taRef={taRef}
          editor={editorHandlers}
          apiRef={apiRef}
          fontVersion={fontVersion}
        />
        {designOpen && (
          <DesignPanel
            doc={doc}
            selectedId={selectedId}
            store={store}
            focusCanvas={focusCanvas}
            onClose={() => {
              setDesignOpen(false);
              focusCanvas();
            }}
          />
        )}
      </div>
      <Toasts toasts={toasts} dismiss={dismiss} />
      {modal === 'palette' && (
        <CommandPalette
          hidden={freeMode || doc.offsets?.[view] ? undefined : NO_RESET}
          onClose={closeModal}
          onRun={(id) => {
            closeModal();
            setTimeout(() => runRef.current(id), 0);
          }}
        />
      )}
      {modal === 'help' && <HelpDialog onClose={closeModal} />}
    </div>
  );
}

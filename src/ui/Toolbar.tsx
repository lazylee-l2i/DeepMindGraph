import { useEffect, useRef, useState } from 'react';
import type { ViewMode } from '../core';
import { Icon, LogoMark, type IconName } from './icons';
import { tipFor, type CommandId } from './keymap';

interface BtnProps {
  testId: string;
  label: string;
  icon: IconName;
  cmd?: CommandId;
  disabled?: boolean;
  pressed?: boolean;
  onClick: () => void;
}

function Btn({ testId, label, icon, cmd, disabled, pressed, onClick }: BtnProps) {
  return (
    <button
      type="button"
      className="icon-btn"
      data-testid={testId}
      aria-label={label}
      aria-pressed={pressed}
      data-tip={tipFor(label, cmd)}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  );
}

export function Toolbar(p: {
  title: string;
  onTitle: (t: string) => void;
  focusCanvas: () => void;
  view: ViewMode;
  freeMode: boolean;
  onView: (v: ViewMode) => void;
  canUndo: boolean;
  canRedo: boolean;
  outlineOpen: boolean;
  designOpen: boolean;
  theme: 'light' | 'dark';
  run: (id: CommandId) => void;
  exportOpen: boolean;
  setExportOpen: (b: boolean) => void;
}) {
  const [draft, setDraft] = useState(p.title);
  useEffect(() => setDraft(p.title), [p.title]);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!p.exportOpen) return;
    const h = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) p.setExportOpen(false);
    };
    window.addEventListener('pointerdown', h, true);
    return () => window.removeEventListener('pointerdown', h, true);
  }, [p]);

  const commit = () => {
    const t = draft.trim();
    if (t && t !== p.title) p.onTitle(t);
    else setDraft(p.title);
  };
  const menuItem = (testId: string, icon: IconName, label: string, id: CommandId) => (
    <button
      type="button"
      role="menuitem"
      className="menu-item"
      data-testid={testId}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        p.setExportOpen(false);
        p.run(id);
      }}
    >
      <Icon name={icon} size={16} />
      {label}
    </button>
  );

  return (
    <header className="toolbar" role="toolbar" aria-label="도구 모음">
      <div className="tb-left">
        <Btn testId="toggle-outline" label="개요 패널" icon="outline" pressed={p.outlineOpen} onClick={() => p.run('outline')} />
        <LogoMark size={22} />
        <input
          className="title-input"
          data-testid="doc-title"
          aria-label="문서 제목"
          placeholder="제목 없는 마인드맵"
          value={draft}
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            commit();
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
              p.focusCanvas();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setDraft(p.title);
              p.focusCanvas();
            }
          }}
        />
      </div>

      <div className="tb-center">
        <div className="segmented tb-view" role="group" aria-label="보기 방식">
          <button type="button" data-testid="view-mindmap" aria-pressed={p.view === 'mindmap'} data-tip={tipFor('마인드맵 보기', 'viewMindmap')} onMouseDown={(e) => e.preventDefault()} onClick={() => p.onView('mindmap')}>
            <Icon name="mindmap" size={16} />
            마인드맵
          </button>
          <button type="button" data-testid="view-tree" aria-pressed={p.view === 'tree'} data-tip={tipFor('하향식 보기', 'viewTree')} onMouseDown={(e) => e.preventDefault()} onClick={() => p.onView('tree')}>
            <Icon name="tree" size={16} />
            하향식
          </button>
        </div>
        <button
          type="button"
          className="free-switch"
          data-testid="toggle-free"
          aria-label="자유 배치"
          aria-pressed={p.freeMode}
          data-tip={tipFor(p.freeMode ? '자유 배치 켜짐 · 누르면 자동 정렬' : '자유 배치 켜기', 'layoutMode')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => p.run('layoutMode')}
        >
          <Icon name="free" size={16} />
          <span>자유 배치</span>
        </button>
      </div>

      <div className="tb-right">
        <Btn testId="open-palette" label="명령 팔레트" icon="search" cmd="palette" onClick={() => p.run('palette')} />
        <span className="tb-sep" />
        <Btn testId="undo" label="실행 취소" icon="undo" cmd="undo" disabled={!p.canUndo} onClick={() => p.run('undo')} />
        <Btn testId="redo" label="다시 실행" icon="redo" cmd="redo" disabled={!p.canRedo} onClick={() => p.run('redo')} />
        <span className="tb-sep" />
        <Btn testId="sort" label="깊이 기준 정렬" icon="sort" cmd="sort" onClick={() => p.run('sort')} />
        <Btn testId="toggle-design" label="디자인 패널" icon="design" cmd="design" pressed={p.designOpen} onClick={() => p.run('design')} />
        <span className="tb-sep" />
        <div className="menu-wrap" ref={menuRef}>
          <button
            type="button"
            className="icon-btn"
            data-testid="export-menu"
            aria-label="내보내기"
            aria-haspopup="menu"
            aria-expanded={p.exportOpen}
            data-tip="내보내기"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => p.setExportOpen(!p.exportOpen)}
          >
            <Icon name="download" />
          </button>
          {p.exportOpen && (
            <div className="menu" role="menu" aria-label="내보내기">
              {menuItem('export-png', 'image', 'PNG 이미지', 'exportPng')}
              {menuItem('export-svg', 'vector', 'SVG 벡터', 'exportSvg')}
              {menuItem('export-mermaid', 'code', 'Mermaid 다운로드 (.mmd)', 'exportMermaid')}
              {menuItem('copy-mermaid', 'copy', 'Mermaid 코드 복사', 'copyMermaid')}
            </div>
          )}
        </div>
        <Btn testId="file-save" label="JSON 저장" icon="save" cmd="save" onClick={() => p.run('save')} />
        <Btn testId="file-open" label="JSON 열기" icon="open" cmd="open" onClick={() => p.run('open')} />
        <span className="tb-sep" />
        <Btn testId="toggle-theme" label={p.theme === 'dark' ? '밝은 테마로' : '어두운 테마로'} icon={p.theme === 'dark' ? 'sun' : 'moon'} onClick={() => p.run('theme')} />
        <Btn testId="help" label="단축키 도움말" icon="help" cmd="help" onClick={() => p.run('help')} />
      </div>
    </header>
  );
}

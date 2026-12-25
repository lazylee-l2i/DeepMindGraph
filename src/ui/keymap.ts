export type CommandId =
  | 'addChild'
  | 'addSiblingAfter'
  | 'addSiblingBefore'
  | 'edit'
  | 'navLeft'
  | 'navRight'
  | 'navUp'
  | 'navDown'
  | 'moveUp'
  | 'moveDown'
  | 'delete'
  | 'deleteSubtree'
  | 'collapse'
  | 'undo'
  | 'redo'
  | 'sort'
  | 'layoutMode'
  | 'resetPositions'
  | 'design'
  | 'viewMindmap'
  | 'viewTree'
  | 'palette'
  | 'save'
  | 'open'
  | 'fit'
  | 'zoomIn'
  | 'zoomOut'
  | 'help'
  | 'outline'
  | 'theme'
  | 'exportPng'
  | 'exportSvg'
  | 'exportMermaid'
  | 'copyMermaid'
  | 'legacyAddChild'
  | 'legacyAddSibling'
  | 'legacyDelete';

export type Group = '편집' | '이동' | '보기' | '파일' | '기타';
export const GROUPS: Group[] = ['편집', '이동', '보기', '파일', '기타'];

export interface Command {
  id: CommandId | `info:${string}`;
  label: string;
  group: Group;
  /** Display strings, e.g. "Ctrl+Z". */
  keys: string[];
  match?: (e: KeyboardEvent) => boolean;
  palette?: boolean;
  /** May run while the name editor is open (commits the edit first). */
  whileEditing?: boolean;
  repeat?: boolean;
}

const ctrl = (e: KeyboardEvent) => e.ctrlKey || e.metaKey;
const plain = (e: KeyboardEvent) => !ctrl(e) && !e.altKey && !e.shiftKey;
const arrow = (key: string) => (e: KeyboardEvent) => e.key === key && !ctrl(e) && !e.shiftKey;
const ctrlCode = (code: string, shift = false) => (e: KeyboardEvent) =>
  ctrl(e) && !e.altKey && e.shiftKey === shift && e.code === code;
const altCode = (code: string) => (e: KeyboardEvent) => e.altKey && !ctrl(e) && !e.shiftKey && e.code === code;

export const COMMANDS: Command[] = [
  { id: 'addChild', label: '자식 추가', group: '편집', keys: ['Tab'], match: (e) => e.key === 'Tab' && plain(e), palette: true },
  { id: 'addSiblingAfter', label: '아래에 형제 추가', group: '편집', keys: ['Enter'], match: (e) => e.key === 'Enter' && plain(e), palette: true },
  { id: 'addSiblingBefore', label: '위에 형제 추가', group: '편집', keys: ['Shift+Enter'], match: (e) => e.key === 'Enter' && e.shiftKey && !ctrl(e) && !e.altKey, palette: true },
  { id: 'edit', label: '이름 편집', group: '편집', keys: ['F2', '더블클릭'], match: (e) => e.key === 'F2' && plain(e), palette: true },
  { id: 'info:type', label: '글자 입력으로 이름 바꾸며 편집 시작', group: '편집', keys: ['글자 입력'] },
  { id: 'delete', label: '노드 삭제 (자식은 자리를 이어받음)', group: '편집', keys: ['Delete', 'Backspace'], match: (e) => (e.key === 'Delete' || e.key === 'Backspace') && plain(e), palette: true },
  { id: 'deleteSubtree', label: '가지 전체 삭제', group: '편집', keys: ['Shift+Delete'], match: (e) => e.key === 'Delete' && e.shiftKey && !ctrl(e) && !e.altKey, palette: true },
  { id: 'moveUp', label: '형제 순서 올리기', group: '편집', keys: ['Ctrl+↑'], match: (e) => e.key === 'ArrowUp' && ctrl(e) && !e.shiftKey && !e.altKey, palette: true },
  { id: 'moveDown', label: '형제 순서 내리기', group: '편집', keys: ['Ctrl+↓'], match: (e) => e.key === 'ArrowDown' && ctrl(e) && !e.shiftKey && !e.altKey, palette: true },
  { id: 'collapse', label: '가지 접기/펼치기', group: '편집', keys: ['Space'], match: (e) => e.key === ' ' && plain(e), palette: true },
  { id: 'undo', label: '실행 취소', group: '편집', keys: ['Ctrl+Z'], match: ctrlCode('KeyZ'), palette: true },
  { id: 'redo', label: '다시 실행', group: '편집', keys: ['Ctrl+Shift+Z', 'Ctrl+Y'], match: (e) => ctrlCode('KeyZ', true)(e) || ctrlCode('KeyY')(e), palette: true },
  { id: 'sort', label: '깊이 기준 정렬', group: '편집', keys: ['Alt+S'], match: altCode('KeyS'), palette: true, whileEditing: true },

  { id: 'resetPositions', label: '위치 초기화 (현재 보기)', group: '편집', keys: [], palette: true },
  { id: 'info:resize', label: '노드 크기 바꾸기', group: '편집', keys: ['모서리 드래그'] },
  { id: 'info:resize-reset', label: '크기를 글자에 맞게 되돌리기', group: '편집', keys: ['모서리 더블클릭'] },
  { id: 'info:drag', label: '자동 정렬: 순서·부모 바꾸기 / 자유 배치: 위치 옮기기', group: '편집', keys: ['노드 드래그'] },

  { id: 'navLeft', label: '왼쪽 노드로 이동', group: '이동', keys: ['←', 'Alt+←'], match: arrow('ArrowLeft'), repeat: true },
  { id: 'navRight', label: '오른쪽 노드로 이동', group: '이동', keys: ['→', 'Alt+→'], match: arrow('ArrowRight'), repeat: true },
  { id: 'navUp', label: '위쪽 노드로 이동', group: '이동', keys: ['↑', 'Alt+↑'], match: arrow('ArrowUp'), repeat: true },
  { id: 'navDown', label: '아래쪽 노드로 이동', group: '이동', keys: ['↓', 'Alt+↓'], match: arrow('ArrowDown'), repeat: true },
  { id: 'fit', label: '전체 보기', group: '이동', keys: ['Home'], match: (e) => e.key === 'Home' && plain(e), palette: true },
  { id: 'zoomIn', label: '확대', group: '이동', keys: ['Ctrl+='], match: (e) => ctrl(e) && !e.altKey && (e.key === '=' || e.key === '+'), palette: true, whileEditing: true, repeat: true },
  { id: 'zoomOut', label: '축소', group: '이동', keys: ['Ctrl+-'], match: (e) => ctrl(e) && !e.altKey && (e.key === '-' || e.key === '_'), palette: true, whileEditing: true, repeat: true },
  { id: 'info:wheel', label: '화면 이동 / 확대', group: '이동', keys: ['휠', 'Ctrl+휠', '빈 곳 드래그'] },

  { id: 'viewMindmap', label: '마인드맵 보기', group: '보기', keys: ['Alt+1'], match: altCode('Digit1'), palette: true, whileEditing: true },
  { id: 'viewTree', label: '하향식 보기', group: '보기', keys: ['Alt+2'], match: altCode('Digit2'), palette: true, whileEditing: true },
  { id: 'layoutMode', label: '배치 모드 전환 (자동 정렬 ↔ 자유 배치)', group: '보기', keys: ['Alt+M'], match: altCode('KeyM'), palette: true, whileEditing: true },
  { id: 'design', label: '디자인 패널 열기/닫기', group: '보기', keys: ['Alt+P'], match: altCode('KeyP'), palette: true, whileEditing: true },
  { id: 'outline', label: '개요 패널 열기/닫기', group: '보기', keys: [], palette: true },
  { id: 'theme', label: '밝은/어두운 테마 전환', group: '보기', keys: [], palette: true },

  { id: 'save', label: 'JSON 파일로 저장', group: '파일', keys: ['Ctrl+S'], match: ctrlCode('KeyS'), palette: true, whileEditing: true },
  { id: 'open', label: 'JSON 파일 열기', group: '파일', keys: ['Ctrl+O'], match: ctrlCode('KeyO'), palette: true, whileEditing: true },
  { id: 'exportPng', label: 'PNG 이미지로 내보내기', group: '파일', keys: [], palette: true },
  { id: 'exportSvg', label: 'SVG로 내보내기', group: '파일', keys: [], palette: true },
  { id: 'exportMermaid', label: 'Mermaid 파일로 내보내기', group: '파일', keys: [], palette: true },
  { id: 'copyMermaid', label: 'Mermaid 코드 복사', group: '파일', keys: [], palette: true },

  { id: 'palette', label: '명령 팔레트', group: '기타', keys: ['Ctrl+K'], match: ctrlCode('KeyK'), whileEditing: true },
  { id: 'help', label: '단축키 도움말', group: '기타', keys: ['Ctrl+/'], match: (e) => ctrl(e) && !e.altKey && e.key === '/', palette: true, whileEditing: true },
  { id: 'info:esc', label: '팝업 닫기 · 편집 취소 · 드래그 취소', group: '기타', keys: ['Esc'] },
];

/** Keys from v1. They work but are listed apart in help and left out of the palette. */
export const LEGACY_COMMANDS: Command[] = [
  {
    id: 'legacyAddChild',
    label: '빈 자식 추가 (선택 유지)',
    group: '기타',
    keys: ['Alt++'],
    match: (e) =>
      e.altKey && !ctrl(e) && (e.key === '+' || e.key === '=' || e.code === 'Equal' || e.code === 'NumpadAdd'),
  },
  {
    id: 'legacyAddSibling',
    label: '빈 형제 추가',
    group: '기타',
    keys: ['Ctrl+→'],
    match: (e) => e.key === 'ArrowRight' && ctrl(e) && !e.altKey && !e.shiftKey,
  },
  {
    id: 'legacyDelete',
    label: '노드만 삭제',
    group: '기타',
    keys: ['Alt+-'],
    match: (e) =>
      e.altKey && !ctrl(e) && (e.key === '-' || e.code === 'Minus' || e.code === 'NumpadSubtract'),
  },
  { id: 'sort', label: '깊이 기준 정렬', group: '기타', keys: ['Alt+V'], match: (e) => e.altKey && !ctrl(e) && !e.shiftKey && e.code === 'KeyV' },
];

export function findCommand(e: KeyboardEvent): Command | null {
  for (const c of COMMANDS) if (c.match?.(e)) return c;
  for (const c of LEGACY_COMMANDS) if (c.match?.(e)) return c;
  return null;
}

export function shortcutOf(id: CommandId): string {
  return COMMANDS.find((c) => c.id === id)?.keys[0] ?? '';
}

export function tipFor(label: string, id?: CommandId): string {
  const k = id ? shortcutOf(id) : '';
  return k ? `${label}  ${k}` : label;
}

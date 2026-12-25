# 모듈 계약 (core ↔ ui)

타입은 `src/core/types.ts`에 있다. `src/core`는 DOM과 React를 쓰지 않는다. 아래 이름과 시그니처는 고정이며, 바꿔야 하면 리드와 합의한다.

| 파일 | 내보내기 |
|---|---|
| `src/core/doc.ts` | `createDefaultDoc(): MindDoc` (루트 '중심 주제'만) · `newId(): NodeId` · `depthOf(doc, id): number` · `subtreeIds(doc, id): NodeId[]` · `isValidDoc(value: unknown): value is MindDoc` · `sanitizeDoc(doc): MindDoc` · `BOX_LIMITS`, `normalizeBox`, `sameBox` (노드 상자 크기) |
| `src/core/store.ts` | `createStore(doc: MindDoc, selectedId?: NodeId): MindStore` · `HISTORY_LIMIT = 30` |
| `src/core/layout.ts` | `computeLayout(doc: MindDoc, view: ViewMode, measure: MeasureFn, options?: LayoutOptions): Layout` (offset 적용 시 하위 트리 누적, bounds도 실제 위치 기준) · 간격 상수 `LAYOUT_GAPS` |
| `src/core/edges.ts` | `edgePath(from: Rect, to: Rect, side: LayoutNode['side']): string` (SVG path `d`) · `type Rect = {x,y,w,h}` (중심 좌표) |
| `src/core/navigation.ts` | `findDirectional(layout: Layout, fromId: NodeId, dir: Direction): NodeId \| null` |
| `src/core/persistence.ts` | `STORAGE_KEY = 'deepmindgraph:v2'` · `LEGACY_KEY = 'deepmindgraph-document'` · `BACKUP_PREFIX = 'deepmindgraph:backup:'` · `loadFromStorage(storage: Storage, now?: Date): { doc: MindDoc; notice: null \| 'recovered' \| 'migrated' }` · `saveToStorage(storage: Storage, doc: MindDoc): boolean` · `serializeDoc(doc): string` · `parseDocText(text: string): MindDoc` (실패 시 throw; v1 형식도 받음) · `migrateLegacy(value: unknown): MindDoc` |
| `src/core/mermaid.ts` | `toMermaid(doc: MindDoc): string` |
| `src/core/colors.ts` | `BRANCH_COLORS: string[]` (8개, #rrggbb) · `branchColor(index: number): string` · `readableTextColor(hex: string): '#ffffff' \| '#1c1c1a'` |
| `src/core/index.ts` | 위 모두 re-export |

edgePath 규칙: `side`는 **자식** 노드의 side이다. right이면 부모 오른쪽 변 중앙 → 자식 왼쪽 변 중앙, left이면 반대, down이면 부모 아래 변 중앙 → 자식 위 변 중앙. 진행 축 방향으로 접선을 둔 3차 베지어(`M x1 y1 C …`)를 쓴다.

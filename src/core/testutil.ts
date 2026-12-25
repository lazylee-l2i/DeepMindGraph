import type { MindDoc, MindNode, NodeSize } from './types';

export type Spec = string | [string, ...Spec[]];

/** Builds a doc from nested arrays: ['root', ['a', 'a1'], 'b']. Ids equal the labels. */
export function docOf(spec: Spec): MindDoc {
  const nodes: Record<string, MindNode> = {};
  const build = (s: unknown, parentId: string | null): string => {
    const [label, ...rest] = Array.isArray(s) ? (s as unknown[]) : [s];
    const id = label as string;
    nodes[id] = { id, parentId, children: [], text: id, color: null, size: 'm' as NodeSize, collapsed: false };
    nodes[id].children = rest.map((c) => build(c, id));
    return id;
  };
  const rootId = build(spec, null);
  return { version: 2, title: 't', rootId, nodes };
}

/** Compact structure string for assertions, e.g. r(a(a1,a2),b). */
export function shape(doc: MindDoc, id = doc.rootId): string {
  const c = doc.nodes[id]!.children;
  return c.length ? `${id}(${c.map((x) => shape(doc, x)).join(',')})` : id;
}

export class FakeStorage implements Storage {
  private map = new Map<string, string>();
  quota = Infinity;
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  setItem(k: string, v: string) {
    if (this.map.size >= this.quota && !this.map.has(k)) throw new Error('QuotaExceededError');
    this.map.set(k, String(v));
  }
}

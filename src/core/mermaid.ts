import type { MindDoc, NodeId } from './types';

const EMPTY_LABEL = '빈 노드';

/** Quoted Mermaid label: entity-encode what could break parsing, flatten newlines. */
function label(text: string): string {
  const t = text
    .replace(/\s*[\r\n]+\s*/g, ' ')
    .replace(/[\u0000-\u001f]/g, ' ')
    .trim();
  if (!t) return EMPTY_LABEL;
  return t.replace(/#/g, '#35;').replace(/"/g, '#quot;');
}

export function toMermaid(doc: MindDoc): string {
  const lines = ['mindmap'];
  let k = 0;
  const walk = (id: NodeId, depth: number) => {
    const node = doc.nodes[id]!;
    const pad = '  '.repeat(depth + 1);
    lines.push(depth === 0 ? `${pad}root(("${label(node.text)}"))` : `${pad}n${++k}["${label(node.text)}"]`);
    for (const c of node.children) walk(c, depth + 1);
  };
  walk(doc.rootId, 0);
  return lines.join('\n') + '\n';
}

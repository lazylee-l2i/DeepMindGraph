const HISTORY_LIMIT = 30;

function copy(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeId() {
  return globalThis.crypto?.randomUUID?.() ?? `node-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function createMindMap(title = 'My mind map') {
  const rootId = makeId();
  return {
    title,
    rootId,
    selectedId: rootId,
    nodes: {
      [rootId]: { id: rootId, parentId: null, children: [], text: 'Central idea', color: '#dbeafe', size: 'medium' },
    },
  };
}

export function isValidMindMap(state) {
  try {
    if (!state || typeof state !== 'object' || !state.nodes) return false;
    new MindMapStore(state);
    return true;
  } catch { return false; }
}

export class MindMapStore {
  #state;
  #history = [];
  #listeners = new Set();

  constructor(state = createMindMap()) {
    this.#state = copy(state);
    this.#assertValid();
  }

  getState() { return copy(this.#state); }
  canUndo() { return this.#history.length > 0; }
  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit() {
    const state = this.getState();
    for (const listener of this.#listeners) listener(state);
  }

  #assertValid() {
    const { rootId, nodes } = this.#state;
    if (!rootId || !nodes?.[rootId] || nodes[rootId].parentId !== null) throw new Error('Mind map must have one valid root.');
    const visited = new Set();
    const visit = (id) => {
      if (visited.has(id) || !nodes[id]) throw new Error('Mind map contains a cycle or missing node.');
      visited.add(id);
      const node = nodes[id];
      if (node.id !== id || !Array.isArray(node.children) || typeof node.text !== 'string' || typeof node.color !== 'string' || !['small', 'medium', 'large'].includes(node.size)) throw new Error('Mind map node data is invalid.');
      if (node.offsets && Object.values(node.offsets).some((point) => !Number.isFinite(point?.x) || !Number.isFinite(point?.y))) {
        throw new Error('Mind map node position is invalid.');
      }
      for (const childId of nodes[id].children) {
        if (!nodes[childId] || nodes[childId].parentId !== id) throw new Error('Mind map parent/child links do not match.');
        visit(childId);
      }
    };
    visit(rootId);
    if (visited.size !== Object.keys(nodes).length) throw new Error('Mind map contains unreachable nodes.');
    if (!nodes[this.#state.selectedId]) this.#state.selectedId = rootId;
  }

  #edit(mutator) {
    const before = copy(this.#state);
    try {
      mutator();
      this.#assertValid();
    } catch (error) {
      this.#state = before;
      throw error;
    }
    if (JSON.stringify(before) === JSON.stringify(this.#state)) return false;
    this.#history.push(before);
    if (this.#history.length > HISTORY_LIMIT) this.#history.shift();
    this.#emit();
    return true;
  }

  select(id) {
    if (!this.#state.nodes[id] || id === this.#state.selectedId) return false;
    this.#state.selectedId = id;
    this.#emit();
    return true;
  }

  addChild() {
    const parent = this.#state.nodes[this.#state.selectedId];
    if (!parent) return false;
    return this.#edit(() => {
      const id = makeId();
      this.#state.nodes[id] = { id, parentId: parent.id, children: [], text: '', color: '', size: 'medium' };
      parent.children.push(id);
    });
  }

  addSibling() {
    const node = this.#state.nodes[this.#state.selectedId];
    if (!node?.parentId) return false;
    return this.#edit(() => {
      const parent = this.#state.nodes[node.parentId];
      const index = parent.children.indexOf(node.id);
      const id = makeId();
      this.#state.nodes[id] = { id, parentId: parent.id, children: [], text: '', color: '', size: 'medium' };
      parent.children.splice(index + 1, 0, id);
      this.#state.selectedId = id;
    });
  }

  deleteSelected({ subtree = false } = {}) {
    const node = this.#state.nodes[this.#state.selectedId];
    if (!node?.parentId) return false;
    return this.#edit(() => {
      const parent = this.#state.nodes[node.parentId];
      const index = parent.children.indexOf(node.id);
      if (subtree) {
        const remove = (id) => { for (const child of this.#state.nodes[id].children) remove(child); delete this.#state.nodes[id]; };
        remove(node.id);
        parent.children.splice(index, 1);
      } else {
        parent.children.splice(index, 1, ...node.children);
        for (const childId of node.children) this.#state.nodes[childId].parentId = parent.id;
        delete this.#state.nodes[node.id];
      }
      this.#state.selectedId = parent.id;
    });
  }

  undo() {
    const previous = this.#history.pop();
    if (!previous) return false;
    this.#state = previous;
    this.#assertValid();
    this.#emit();
    return true;
  }

  sortByDepth() {
    return this.#edit(() => {
      const subtreeDepth = (id) => this.#state.nodes[id].children.length
        ? 1 + Math.max(...this.#state.nodes[id].children.map(subtreeDepth)) : 0;
      for (const node of Object.values(this.#state.nodes)) node.children.sort((a, b) => subtreeDepth(b) - subtreeDepth(a));
    });
  }

  updateNode(id, patch) {
    const node = this.#state.nodes[id];
    if (!node) return false;
    const allowed = {};
    if (patch.size !== undefined && !['small', 'medium', 'large'].includes(patch.size)) return false;
    for (const key of ['text', 'color']) if (key in patch) allowed[key] = String(patch[key]);
    if (patch.size !== undefined) allowed.size = patch.size;
    return this.#edit(() => Object.assign(node, allowed));
  }

  setTitle(title) {
    return this.#edit(() => { this.#state.title = String(title); });
  }

  moveNode(id, mode, dx, dy) {
    const node = this.#state.nodes[id];
    if (!node || !['graph', 'hierarchy'].includes(mode) || !Number.isFinite(dx) || !Number.isFinite(dy) || (!dx && !dy)) return false;
    const previous = node.offsets?.[mode] ?? { x: 0, y: 0 };
    return this.#edit(() => {
      node.offsets = { ...node.offsets, [mode]: { x: previous.x + dx, y: previous.y + dy } };
    });
  }

  moveFocus(direction, positionsById) {
    const deltas = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const delta = deltas[direction];
    const current = positionsById?.[this.#state.selectedId];
    if (!delta || !current) return this.#state.selectedId;
    const [dx, dy] = delta;
    let bestId = this.#state.selectedId;
    let bestScore = Infinity;
    for (const [id, point] of Object.entries(positionsById)) {
      if (id === this.#state.selectedId || !this.#state.nodes[id]) continue;
      const x = point.x - current.x;
      const y = point.y - current.y;
      const forward = x * dx + y * dy;
      if (forward <= 0) continue;
      const lateral = Math.abs(x * -dy + y * dx);
      const distance = Math.hypot(x, y);
      const score = distance + lateral * 1.5;
      if (score < bestScore) { bestScore = score; bestId = id; }
    }
    if (bestId !== this.#state.selectedId) this.select(bestId);
    return bestId;
  }
}

export function layoutTree(state, mode = 'graph') {
  const positions = {};
  const edges = [];
  const dimensions = {};
  const nodes = state.nodes;
  if (!nodes?.[state.rootId]) return { positions, edges, dimensions, bounds: { x: 0, y: 0, width: 0, height: 0 } };

  for (const node of Object.values(nodes)) {
    const scale = node.size === 'large' ? 1.25 : node.size === 'small' ? 0.8 : 1;
    dimensions[node.id] = { width: 140 * scale, height: 44 * scale };
  }

  if (mode === 'hierarchy') {
    let leaf = 0;
    const place = (id, depth) => {
      const children = nodes[id].children;
      let y;
      if (!children.length) y = leaf++ * 190;
      else { const ys = children.map((child) => place(child, depth + 1)); y = (ys[0] + ys.at(-1)) / 2; }
      positions[id] = { x: y, y: depth * 150 };
      return y;
    };
    place(state.rootId, 0);
  } else {
    const depthNodes = [];
    const leafCounts = new Map();
    const getDepth = (id, depth = 0) => {
      (depthNodes[depth] ??= []).push(id);
      const children = nodes[id].children;
      const count = children.length ? children.reduce((sum, child) => sum + getDepth(child, depth + 1), 0) : 1;
      leafCounts.set(id, count);
      return count;
    };
    const totalLeaves = getDepth(state.rootId);
    const leafAngles = new Map();
    let leafIndex = 0;
    const assignAngles = (id, start, end) => {
      const children = nodes[id].children;
      if (!children.length) {
        const angle = totalLeaves === 1 ? 0 : -Math.PI / 2 + (leafIndex + 0.5) * (2 * Math.PI / totalLeaves);
        leafIndex++;
        leafAngles.set(id, angle);
        return angle;
      }
      let cursor = start;
      for (const child of children) {
        const fraction = leafCounts.get(child) / leafCounts.get(id);
        const childEnd = cursor + (end - start) * fraction;
        assignAngles(child, cursor, childEnd);
        const angles = collectLeafAngles(child);
        leafAngles.set(child, angles.reduce((sum, angle) => sum + angle, 0) / angles.length);
        cursor = childEnd;
      }
      return leafAngles.get(id) ?? 0;
    };
    // Use a full turn, centered at the top. Child centers inherit the mean angle of their leaves.
    assignAngles(state.rootId, -Math.PI / 2, (3 * Math.PI) / 2);
    function collectLeafAngles(id) {
      if (!nodes[id].children.length) return [leafAngles.get(id)];
      return nodes[id].children.flatMap(collectLeafAngles);
    }
    positions[state.rootId] = { x: 0, y: 0 };
    let radius = 0;
    for (let depth = 1; depth < depthNodes.length; depth++) {
      const ids = depthNodes[depth];
      const maxWidth = Math.max(...ids.map((id) => dimensions[id].width));
      const maxHeight = Math.max(...ids.map((id) => dimensions[id].height));
      const maxDiagonal = Math.max(...ids.map((id) => Math.hypot(dimensions[id].width, dimensions[id].height)));
      const angles = ids.map((id) => ((leafAngles.get(id) ?? 0) + 2 * Math.PI) % (2 * Math.PI)).sort((a, b) => a - b);
      let minGap = 2 * Math.PI;
      if (angles.length > 1) {
        for (let index = 0; index < angles.length; index++) {
          const next = angles[(index + 1) % angles.length] + (index === angles.length - 1 ? 2 * Math.PI : 0);
          minGap = Math.min(minGap, next - angles[index]);
        }
      }
      // Bound each pair by its node diagonals so adjacent angular sectors cannot overlap.
      const angularRadius = angles.length > 1 && minGap > 0
        ? (maxDiagonal + 12) / (2 * Math.sin(Math.min(Math.PI, minGap) / 2))
        : 0;
      radius = Math.max(radius + maxDiagonal + 55, angularRadius);
      for (const id of ids) {
        const angle = leafAngles.get(id) ?? 0;
        positions[id] = { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
      }
    }
  }

  const automaticBounds = getBounds(positions, dimensions);
  for (const node of Object.values(nodes)) {
    const offset = node.offsets?.[mode];
    if (offset) {
      positions[node.id].x += offset.x;
      positions[node.id].y += offset.y;
    }
    for (const child of node.children) edges.push({ from: node.id, to: child });
  }
  return { positions, edges, dimensions, automaticBounds, bounds: getBounds(positions, dimensions) };
}

function getBounds(positions, dimensions) {
  const xs = Object.entries(positions).map(([id, p]) => [p.x, dimensions[id].width / 2]);
  const ys = Object.entries(positions).map(([id, p]) => [p.y, dimensions[id].height / 2]);
  const minX = Math.min(...xs.map(([x, w]) => x - w));
  const maxX = Math.max(...xs.map(([x, w]) => x + w));
  const minY = Math.min(...ys.map(([y, h]) => y - h));
  const maxY = Math.max(...ys.map(([y, h]) => y + h));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

const escapeXml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
const escapeMermaid = (value) => String(value).replace(/[&<>()[\]{}|"'`#]/g, (character) => ({
  '&': '#38;', '<': '#60;', '>': '#62;', '(': '#40;', ')': '#41;', '[': '#91;', ']': '#93;',
  '{': '#123;', '}': '#125;', '|': '#124;', '"': '#34;', "'": '#39;', '`': '#96;', '#': '#35;',
}[character])).replace(/\r?\n/g, '<br/>');

export function toMermaid(state) {
  const lines = ['mindmap'];
  const visit = (id, depth) => {
    const node = state.nodes[id];
    lines.push(`${'  '.repeat(depth + 1)}${id === state.rootId ? `root((${escapeMermaid(node.text || state.title || 'Mind map')}))` : `${id.replace(/[^a-zA-Z0-9_]/g, '_')}(${escapeMermaid(node.text || ' ')})`}`);
    for (const child of node.children) visit(child, depth + 1);
  };
  visit(state.rootId, 0);
  return lines.join('\n');
}

export function toSvg(state, mode = 'graph') {
  const { positions, edges } = layoutTree(state, mode);
  const values = Object.values(positions);
  if (!values.length) return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>';
  const padX = 110, padY = 55;
  const minX = Math.min(...values.map((p) => p.x)) - padX;
  const minY = Math.min(...values.map((p) => p.y)) - padY;
  const maxX = Math.max(...values.map((p) => p.x)) + padX;
  const maxY = Math.max(...values.map((p) => p.y)) + padY;
  const width = maxX - minX, height = maxY - minY;
  const point = (id) => ({ x: positions[id].x - minX, y: positions[id].y - minY });
  const edgeMarkup = edges.map(({ from, to }) => { const a = point(from), b = point(to); return `<path d="M ${a.x} ${a.y} L ${b.x} ${b.y}" stroke="#94a3b8" stroke-width="2" fill="none"/>`; }).join('');
  const nodeMarkup = Object.values(state.nodes).map((node) => {
    const p = point(node.id), size = node.size === 'large' ? 1.25 : node.size === 'small' ? 0.8 : 1;
    const w = 140 * size, h = 44 * size;
    return `<g><rect x="${p.x - w / 2}" y="${p.y - h / 2}" width="${w}" height="${h}" rx="12" fill="${/^#[\da-f]{3,8}$/i.test(node.color) ? node.color : '#ffffff'}" stroke="#64748b"/><text x="${p.x}" y="${p.y + 5}" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#0f172a">${escapeXml(node.text || ' ')}</text></g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img"><title>${escapeXml(state.title || 'Mind map')}</title>${edgeMarkup}${nodeMarkup}</svg>`;
}

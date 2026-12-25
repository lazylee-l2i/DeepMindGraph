import {
  createMindMap, MindMapStore, layoutTree, toMermaid, toSvg,
} from './model.mjs';

const STORAGE_KEY = 'deepmindgraph-document';
const byId = (id) => document.getElementById(id);
const canvas = byId('canvas');
const viewport = byId('viewport');
const status = byId('status');
const design = byId('design');
const panel = byId('design-panel');
const nodeColor = byId('node-color');
const nodeSize = byId('node-size');
const nodeText = byId('node-text');
const treeButtons = new Map();
const buttons = new Map();
const svgNamespace = 'http://www.w3.org/2000/svg';
let mode = 'graph';
let editor = null;
let storageWarning = false;
let renderedNodes = null;
let treeSnapshot;
let designTarget;
let designText;
const store = loadStore();

function loadStore() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return new MindMapStore(JSON.parse(stored));
  } catch {
    storageWarning = true;
  }
  const state = createMindMap('나의 마인드맵');
  state.nodes[state.rootId].text = '중심 생각';
  return new MindMapStore(state);
}

function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    storageWarning = false;
  } catch {
    storageWarning = true;
  }
}

function labelFor(node) {
  return node.text.trim() || '빈 노드';
}

function paintStatus(state) {
  const selected = state.nodes[state.selectedId];
  status.textContent = `선택: ${labelFor(selected)} · 노드 ${Object.keys(state.nodes).length}개`;
  if (storageWarning) status.textContent += ' · 브라우저 저장 내용을 확인할 수 없습니다.';
}

function focusSelection() {
  const { selectedId } = store.getState();
  const element = editor?.id === selectedId ? editor.input : buttons.get(selectedId);
  element?.focus({ preventScroll: true });
  element?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function displayColor(color) {
  return /^#[\da-f]{6}$/i.test(color) ? color : '#ffffff';
}

function textColor(hex) {
  const rgb = hex.match(/[0-9a-f]{2}/gi).map((channel) => parseInt(channel, 16) / 255);
  const linear = rgb.map((channel) => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  const luminance = linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722;
  return luminance > .179 ? '#101010' : '#ffffff';
}

function place(element, position) {
  element.style.left = `${position.x - position.width / 2}px`;
  element.style.top = `${position.y - position.height / 2}px`;
  element.style.width = `${position.width}px`;
  element.style.height = `${position.height}px`;
}

function render(state) {
  const refocus = canvas.contains(document.activeElement);
  if (editor && editor.id !== state.selectedId) finishRename(editor, false);
  const nodeSnapshot = JSON.stringify(state.nodes);
  if (nodeSnapshot !== renderedNodes) {
    editor = null;
    renderCanvas(state);
    renderedNodes = nodeSnapshot;
  }
  for (const [id, button] of buttons) {
    const selected = id === state.selectedId;
    button.tabIndex = selected ? 0 : -1;
    button.setAttribute('aria-pressed', String(selected));
  }
  byId('graph-view').setAttribute('aria-pressed', String(mode === 'graph'));
  byId('outline-view').setAttribute('aria-pressed', String(mode === 'hierarchy'));
  byId('undo').disabled = !store.canUndo();
  const selected = state.nodes[state.selectedId];
  renderTree(state, nodeSnapshot);
  if (designTarget !== selected.id || designText !== selected.text) {
    nodeText.value = selected.text;
    designTarget = selected.id;
    designText = selected.text;
  }
  for (const id of ['add-sibling', 'delete-node', 'delete-branch']) {
    byId(id).disabled = state.selectedId === state.rootId;
  }
  byId('design-target').textContent = labelFor(selected);
  nodeColor.value = displayColor(selected.color);
  nodeSize.value = selected.size;
  paintStatus(state);
  if (refocus && !editor) focusSelection();
}

function renderTree(state, snapshot) {
  if (treeSnapshot !== snapshot) {
    treeButtons.clear();
    function makeItem(id) {
      const node = state.nodes[id];
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-sm tree-node';
      button.textContent = labelFor(node);
      button.title = labelFor(node);
      button.addEventListener('click', () => {
        store.select(id);
        focusSelection();
      });
      treeButtons.set(id, button);
      item.append(button);
      if (node.children.length) {
        const list = document.createElement('ul');
        list.className = 'list-unstyled';
        list.append(...node.children.map(makeItem));
        item.append(list);
      }
      return item;
    }
    byId('tree-list').replaceChildren(makeItem(state.rootId));
    treeSnapshot = snapshot;
  }
  for (const [id, button] of treeButtons) {
    button.setAttribute('aria-current', String(id === state.selectedId));
  }
}

function renderCanvas(state) {
  const { positions: centers, dimensions, edges, bounds, automaticBounds } = layoutTree(state, mode);
  const padding = 30;
  const centerX = automaticBounds.x + automaticBounds.width / 2;
  const centerY = automaticBounds.y + automaticBounds.height / 2;
  const halfWidth = Math.max(centerX - bounds.x, bounds.x + bounds.width - centerX) + padding;
  const halfHeight = Math.max(centerY - bounds.y, bounds.y + bounds.height - centerY) + padding;
  const width = Math.ceil(halfWidth * 2);
  const height = Math.ceil(halfHeight * 2);
  const positions = Object.fromEntries(Object.entries(centers).map(([id, point]) => [id, {
    x: point.x - centerX + width / 2,
    y: point.y - centerY + height / 2,
    ...dimensions[id],
  }]));
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  const svg = document.createElementNS(svgNamespace, 'svg');
  const connections = [];
  svg.classList.add('edges');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  for (const { from, to } of edges) {
    const start = positions[from];
    const end = positions[to];
    const line = document.createElementNS(svgNamespace, 'line');
    line.setAttribute('x1', start.x);
    line.setAttribute('y1', start.y);
    line.setAttribute('x2', end.x);
    line.setAttribute('y2', end.y);
    line.setAttribute('stroke', '#8190ad');
    line.setAttribute('stroke-width', '2');
    svg.append(line);
    connections.push({ from, to, line });
  }

  buttons.clear();
  for (const [id, position] of Object.entries(positions)) {
    const node = state.nodes[id];
    const button = document.createElement('button');
    button.className = 'node';
    button.type = 'button';
    button.dataset.nodeId = id;
    button.dataset.empty = String(!node.text.trim());
    button.title = labelFor(node);
    button.textContent = labelFor(node);
    button.style.backgroundColor = displayColor(node.color);
    button.style.color = textColor(displayColor(node.color));
    place(button, position);
    button.addEventListener('click', () => {
      store.select(id);
      focusSelection();
    });
    button.addEventListener('dblclick', () => startRename());
    enableNodeDrag(button, id, position, connections);
    buttons.set(id, button);
  }
  canvas.replaceChildren(svg, ...buttons.values());
}

function enableCanvasPan() {
  let offsetX = 0;
  let offsetY = 0;
  let gesture;

  viewport.addEventListener('pointerdown', (event) => {
    if (gesture || event.pointerType !== 'mouse' || event.button !== 0) return;
    if (event.target !== viewport && event.target !== canvas) return;
    // Keep the selected node or its active editor focused while moving the view.
    event.preventDefault();
    const controller = new AbortController();
    const { signal } = controller;
    gesture = {
      pointerId: event.pointerId,
      startX: event.clientX - offsetX,
      startY: event.clientY - offsetY,
      controller,
    };
    viewport.classList.add('is-panning');
    document.addEventListener('pointermove', move, { signal, capture: true });
    document.addEventListener('pointerup', end, { signal, capture: true });
    document.addEventListener('pointercancel', end, { signal, capture: true });
    window.addEventListener('blur', end, { signal });
  });

  function move(event) {
    if (event.pointerId !== gesture.pointerId) return;
    if (!(event.buttons & 1)) {
      end(event);
      return;
    }
    offsetX = event.clientX - gesture.startX;
    offsetY = event.clientY - gesture.startY;
    canvas.style.translate = `${offsetX}px ${offsetY}px`;
    viewport.style.backgroundPosition = `${offsetX}px ${offsetY}px`;
  }

  function end(event) {
    if (event.type !== 'blur' && event.pointerId !== gesture.pointerId) return;
    gesture.controller.abort();
    gesture = null;
    viewport.classList.remove('is-panning');
  }
}

enableCanvasPan();

function enableNodeDrag(button, id, position, connections) {
  let drag;
  let suppressClick = false;

  button.addEventListener('pointerdown', (event) => {
    if (drag || !event.isPrimary || event.button !== 0) return;
    suppressClick = false;
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false, controller };
    document.addEventListener('pointermove', move, options);
    document.addEventListener('pointerup', release, options);
    document.addEventListener('pointercancel', cancel, options);
    window.addEventListener('blur', cancel, { signal: controller.signal });
    button.setPointerCapture(event.pointerId);
  });
  function draw(dx, dy) {
    button.style.transform = dx || dy ? `translate(${dx}px, ${dy}px)` : '';
    for (const { from, to, line } of connections) {
      if (from !== id && to !== id) continue;
      const endpoint = from === id ? '1' : '2';
      line.setAttribute(`x${endpoint}`, position.x + dx);
      line.setAttribute(`y${endpoint}`, position.y + dy);
    }
  }
  function move(event) {
    if (drag?.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    draw(dx, dy);
  }
  function release(event) {
    if (drag?.pointerId !== event.pointerId) return;
    const { x, y, moved, controller } = drag;
    drag = null;
    controller.abort();
    if (!moved || !button.isConnected) return;
    suppressClick = true;
    draw(0, 0);
    store.select(id);
    store.moveNode(id, mode, event.clientX - x, event.clientY - y);
    focusSelection();
  }
  function cancel(event) {
    if (!drag || (event.type !== 'blur' && drag.pointerId !== event.pointerId)) return;
    draw(0, 0);
    drag.controller.abort();
    drag = null;
  }
  button.addEventListener('lostpointercapture', cancel);
  button.addEventListener('click', (event) => {
    if (!suppressClick) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true });
}

function startRename({ append = false, firstCharacter = '' } = {}) {
  if (editor) return;
  const { selectedId, nodes } = store.getState();
  const button = buttons.get(selectedId);
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'node-editor';
  input.setAttribute('aria-label', '노드 이름');
  input.value = nodes[selectedId].text + firstCharacter;
  for (const property of ['left', 'top', 'width', 'height']) {
    input.style[property] = button.style[property];
  }
  const edit = { input, button, id: selectedId };
  editor = edit;
  button.replaceWith(input);
  input.addEventListener('blur', () => finishRename(edit, false));
  input.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    finishRename(edit, event.key === 'Enter');
    focusSelection();
  });
  input.focus();
  if (append) input.setSelectionRange(input.value.length, input.value.length);
  else input.select();
}

function finishRename(edit, commit) {
  if (editor !== edit) return;
  editor = null;
  edit.input.replaceWith(edit.button);
  if (commit) store.updateNode(edit.id, { text: edit.input.value });
}

function toggleDesign() {
  panel.hidden = !panel.hidden;
  design.setAttribute('aria-expanded', String(!panel.hidden));
  if (panel.hidden && panel.contains(document.activeElement)) focusSelection();
  buttons.get(store.getState().selectedId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function setView(nextMode) {
  if (mode !== nextMode) {
    mode = nextMode;
    renderedNodes = null;
    render(store.getState());
  }
  focusSelection();
}

function download(text, mime, name) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderedCenters() {
  return Object.fromEntries([...buttons].map(([id, button]) => {
    const { x, y, width, height } = button.getBoundingClientRect();
    return [id, { x: x + width / 2, y: y + height / 2 }];
  }));
}

function handleShortcut(event) {
  const { key, code, altKey, ctrlKey, metaKey, shiftKey, target } = event;
  if (event.defaultPrevented || target.isContentEditable
    || target.closest?.('input, textarea, select')) return;

  const onNode = target.closest?.('.node') && canvas.contains(target);
  if (event.isComposing || event.keyCode === 229 || key === 'Process' || key === 'Dead') {
    if (onNode && !ctrlKey && !altKey && !metaKey) startRename({ append: true });
    return;
  }
  const altGraph = event.getModifierState('AltGraph');
  if (onNode && ((!ctrlKey && !altKey && !metaKey) || altGraph) && [...key].length === 1) {
    event.preventDefault();
    startRename({ append: true, firstCharacter: key });
    return;
  }
  if (altGraph) return;

  const letter = key.toLowerCase();
  const isDirection = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].includes(key);
  const move = () => store.moveFocus(key, renderedCenters());
  let action;
  if (altKey && !ctrlKey && !metaKey) {
    if (key === '+' || key === '=' || code === 'Equal' || code === 'NumpadAdd') action = () => store.addChild();
    if (key === '-' || key === '_' || code === 'Minus' || code === 'NumpadSubtract') action = () => store.deleteSelected();
    if (isDirection) action = move;
    if (letter === 'v' || code === 'KeyV') action = () => store.sortByDepth();
    if (letter === 'd' || code === 'KeyD') action = toggleDesign;
  } else if (ctrlKey && !altKey && !metaKey) {
    if (!shiftKey && key === 'ArrowRight') action = () => store.addSibling();
    if (!shiftKey && (letter === 'z' || code === 'KeyZ')) action = () => store.undo();
    if (shiftKey && code === 'Space') action = toggleDesign;
  } else if (!ctrlKey && !altKey && !metaKey) {
    if (key === 'Delete') action = () => store.deleteSelected({ subtree: shiftKey });
    if ((key === 'Enter' || key === 'F2') && canvas.contains(target)) action = startRename;
    if (onNode && isDirection) action = move;
  }

  if (!action) return;
  event.preventDefault();
  if (event.repeat && !isDirection) return;
  action();
  if (!editor) focusSelection();
}

byId('graph-view').addEventListener('click', () => setView('graph'));
byId('outline-view').addEventListener('click', () => setView('hierarchy'));
byId('undo').addEventListener('click', () => {
  store.undo();
  focusSelection();
});
// An IME can begin composition without a printable keydown.
canvas.addEventListener('compositionstart', (event) => {
  if (event.target.closest?.('.node')) startRename({ append: true });
});
design.addEventListener('click', toggleDesign);
const shortcutHelp = document.querySelector('.shortcut-help');
shortcutHelp.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !shortcutHelp.open) return;
  event.preventDefault();
  shortcutHelp.open = false;
  shortcutHelp.querySelector('summary').focus();
});
byId('node-text-form').addEventListener('submit', (event) => {
  event.preventDefault();
  store.updateNode(store.getState().selectedId, { text: nodeText.value });
});
for (const [id, action] of Object.entries({
  'add-child': () => store.addChild(),
  'add-sibling': () => store.addSibling(),
  'delete-node': () => store.deleteSelected(),
  'delete-branch': () => store.deleteSelected({ subtree: true }),
  'sort-depth': () => store.sortByDepth(),
})) {
  byId(id).addEventListener('click', () => {
    action();
    focusSelection();
  });
}
nodeColor.addEventListener('change', () => store.updateNode(store.getState().selectedId, { color: nodeColor.value }));
nodeSize.addEventListener('change', () => store.updateNode(store.getState().selectedId, { size: nodeSize.value }));
byId('export-svg').addEventListener('click', () => download(toSvg(store.getState(), mode), 'image/svg+xml;charset=utf-8', 'mindmap.svg'));
byId('export-mermaid').addEventListener('click', () => download(toMermaid(store.getState()), 'text/plain;charset=utf-8', 'mindmap.mmd'));
document.addEventListener('keydown', handleShortcut, { capture: true });

store.subscribe((state) => {
  saveState(state);
  render(state);
});
render(store.getState());
focusSelection();

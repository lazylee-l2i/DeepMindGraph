import test from 'node:test';
import assert from 'node:assert/strict';
import { createMindMap, MindMapStore, layoutTree, toMermaid, toSvg, isValidMindMap } from '../model.mjs';

function storeWithChildren(count = 3) {
  const store = new MindMapStore(createMindMap('QA map'));
  const root = store.getState().rootId;
  for (let i = 0; i < count; i += 1) store.addChild();
  return { store, root, children: store.getState().nodes[root].children };
}

test('manual node movement survives reload in its view and undo restores the original coordinates', () => {
  const { store, root, children: [child] } = storeWithChildren(1);
  const initial = store.getState();
  const originalGraph = layoutTree(initial, 'graph').positions;
  const originalHierarchy = layoutTree(initial, 'hierarchy').positions;

  assert.equal(store.moveNode(child, 'graph', -37, 53), true);
  const restored = new MindMapStore(JSON.parse(JSON.stringify(store.getState())));
  const moved = layoutTree(restored.getState(), 'graph').positions;
  assert.deepEqual(moved[root], originalGraph[root]);
  assert.deepEqual(moved[child], { x: originalGraph[child].x - 37, y: originalGraph[child].y + 53 });
  assert.deepEqual(layoutTree(restored.getState(), 'hierarchy').positions, originalHierarchy);
  assert.notEqual(toSvg(restored.getState(), 'graph'), toSvg(initial, 'graph'));

  assert.equal(store.undo(), true);
  assert.deepEqual(store.getState(), initial);
});

test('child creation repeats under selected parent and keeps selection; sibling inserts after and selects', () => {
  const { store, root, children } = storeWithChildren(2);
  let state = store.getState();
  assert.equal(state.selectedId, root);
  assert.deepEqual(state.nodes[root].children, children);
  assert.ok(children.every((id) => state.nodes[id].text === ''));

  store.select(children[0]);
  assert.equal(store.addSibling(), true);
  state = store.getState();
  const sibling = state.nodes[root].children[1];
  assert.notEqual(sibling, children[1]);
  assert.equal(state.selectedId, sibling);
  assert.equal(state.nodes[sibling].text, '');
  assert.equal(store.select(root), true);
  assert.equal(store.addSibling(), false, 'root has no sibling');
});

test('single delete promotes ordered children into deleted node position and one undo restores it', () => {
  const { store, root, children } = storeWithChildren(3);
  const [before, target, after] = children;
  store.select(target);
  store.addChild();
  const grandchildA = store.getState().nodes[target].children[0];
  store.addChild();
  const grandchildB = store.getState().nodes[target].children[1];
  store.select(target);
  assert.equal(store.deleteSelected(), true);
  let state = store.getState();
  assert.deepEqual(state.nodes[root].children, [before, grandchildA, grandchildB, after]);
  assert.equal(state.nodes[grandchildA].parentId, root);
  assert.equal(state.nodes[grandchildB].parentId, root);
  assert.equal(state.selectedId, root);
  assert.equal(store.undo(), true);
  state = store.getState();
  assert.deepEqual(state.nodes[root].children, children);
  assert.deepEqual(state.nodes[target].children, [grandchildA, grandchildB]);
  assert.equal(state.selectedId, target);
});

test('subtree delete is a single undoable action; root deletion is a no-op', () => {
  const { store, root, children } = storeWithChildren(2);
  const victim = children[0];
  store.select(victim);
  store.addChild();
  const grandchild = store.getState().nodes[victim].children[0];
  store.select(victim);
  assert.equal(store.deleteSelected({ subtree: true }), true);
  assert.equal(store.getState().nodes[victim], undefined);
  assert.equal(store.getState().nodes[grandchild], undefined);
  assert.equal(store.getState().selectedId, root);
  assert.equal(store.undo(), true);
  assert.ok(store.getState().nodes[grandchild]);
  assert.equal(store.getState().nodes[victim].children[0], grandchild);
  assert.equal(store.select(root), true);
  assert.equal(store.deleteSelected(), false);
  assert.equal(store.deleteSelected({ subtree: true }), false);
});

test('undo history is capped at the newest 30 edits and no-op actions add no history', () => {
  const store = new MindMapStore(createMindMap());
  const root = store.getState().rootId;
  assert.equal(store.addSibling(), false);
  assert.equal(store.canUndo(), false);
  for (let i = 0; i < 35; i += 1) store.setTitle(`title ${i}`);
  for (let i = 0; i < 30; i += 1) assert.equal(store.undo(), true);
  assert.equal(store.getState().title, 'title 4');
  assert.equal(store.undo(), false);
  assert.equal(store.getState().nodes[root] !== undefined, true);
});

test('directional focus selects the best forward candidate and keeps selection when none exists', () => {
  const { store, root, children } = storeWithChildren(3);
  const [diagonal, near, behind] = children;
  const result = store.moveFocus('right', {
    [root]: { x: 0, y: 0 },
    [diagonal]: { x: 30, y: 25 },
    [near]: { x: 90, y: 0 },
    [behind]: { x: -10, y: 0 },
  });
  assert.equal(result, diagonal, 'distance plus lateral deviation ranks the short diagonal ahead');
  assert.equal(store.moveFocus('up', { [diagonal]: { x: 0, y: 0 }, [root]: { x: 0, y: 20 } }), diagonal);
});

test('layout and exports include the full hierarchy and escape labels', () => {
  const store = new MindMapStore(createMindMap('A & B'));
  const root = store.getState().rootId;
  store.updateNode(root, { text: 'Root <topic>' });
  store.addChild();
  const child = store.getState().nodes[root].children[0];
  store.updateNode(child, { text: 'Child "one"' });
  const state = store.getState();
  assert.equal(isValidMindMap(state), true);
  for (const mode of ['graph', 'hierarchy']) {
    const layout = layoutTree(state, mode);
    assert.deepEqual(Object.keys(layout.positions).sort(), [root, child].sort());
    assert.equal(layout.edges.length, 1);
  }
  assert.match(toMermaid(state), /Root #60;topic#62;/);
  assert.match(toMermaid(state), /Child #34;one#34;/);
  assert.match(toSvg(state), /Root &lt;topic&gt;/);
  assert.match(toSvg(state), /A &amp; B/);
});

test('hierarchy layout keeps same-level node boxes from overlapping', () => {
  const { store, root } = storeWithChildren(4);
  const state = store.getState();
  for (const id of state.nodes[root].children) store.updateNode(id, { size: 'large' });
  const { positions, dimensions } = layoutTree(store.getState(), 'hierarchy');
  const siblings = store.getState().nodes[root].children;
  for (let i = 1; i < siblings.length; i += 1) {
    const previous = siblings[i - 1], current = siblings[i];
    const separation = Math.abs(positions[current].x - positions[previous].x);
    const minimum = (dimensions[current].width + dimensions[previous].width) / 2;
    assert.ok(separation >= minimum, `siblings ${i - 1} and ${i} overlap: ${separation}px < ${minimum}px`);
  }
});

test('Mermaid export keeps delimiter-heavy labels inside one node label', () => {
  const store = new MindMapStore(createMindMap('Root (group)'));
  const root = store.getState().rootId;
  store.updateNode(root, { text: 'Root (group) )) "quoted"' });
  store.addChild();
  const child = store.getState().nodes[root].children[0];
  store.updateNode(child, { text: 'Child (A) ))' });
  const output = toMermaid(store.getState());
  assert.match(output, /Root/);
  assert.match(output, /Child/);
  assert.doesNotMatch(output, /Root \(group\) \)\)/, 'raw closing delimiters must not escape the root label');
  assert.doesNotMatch(output, /Child \(A\) \)\)/, 'raw closing delimiters must not escape the child label');
});

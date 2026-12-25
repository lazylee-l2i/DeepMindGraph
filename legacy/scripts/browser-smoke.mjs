import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const port = Number(process.env.DMG_TEST_PORT ?? 4198);
const debugPort = Number(process.env.DMG_TEST_DEBUG_PORT ?? 9248);
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: fileURLToPath(new URL('..', import.meta.url)), env: { ...process.env, PORT: String(port) },
  stdio: 'inherit', windowsHide: true,
});
const profile = await mkdtemp(join(tmpdir(), 'deepmindgraph-edge-'));
let edge;
let socket;
try {
  let ready = false;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try { ready = (await fetch(base)).ok; } catch {}
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(ready, 'local server did not respond');
  edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', [
    '--headless=new', '--disable-gpu', '--no-first-run', `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`, base,
  ], { stdio: 'inherit', windowsHide: true });
  let target;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
      target = targets.find((item) => item.type === 'page' && item.url?.startsWith(base));
    } catch {}
    if (target) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.ok(target?.webSocketDebuggerUrl, 'Edge CDP target did not appear');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  const runtimeErrors = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.text);
    if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') runtimeErrors.push(message.params.entry.text);
    const deferred = pending.get(message.id);
    if (deferred) { pending.delete(message.id); deferred(message); }
  };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => reject(new Error(`CDP timeout: ${method}`)), 5000);
    pending.set(id, (message) => { clearTimeout(timer); message.error ? reject(message.error) : resolve(message.result); });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Log.enable');
  let loaded = false;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    loaded = await evaluate(`Boolean(document.querySelector('.node'))`);
    if (loaded) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(loaded, 'editor did not finish loading');
  const key = async (key, code, modifiers = 0, text = undefined) => {
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code, modifiers, ...(text ? { text } : {}) });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers });
  };
  assert.equal(await evaluate(`document.querySelectorAll('.node').length`), 1);
  await key('+', 'Equal', 9, '+'); // Alt+Shift+= produces the plus character on common layouts.
  await key('+', 'Equal', 9, '+');
  assert.equal(await evaluate(`document.querySelectorAll('.node').length`), 3, 'Alt++ creates children repeatedly');
  assert.equal(await evaluate(`document.querySelector('.node[aria-pressed="true"]')?.textContent`), '중심 생각');
  await evaluate(`document.querySelectorAll('.node')[1].click()`);
  await key('ArrowRight', 'ArrowRight', 2);
  assert.equal(await evaluate(`document.querySelectorAll('.node').length`), 4, 'Ctrl+Right adds sibling');
  await key('F2', 'F2');
  assert.equal(await evaluate(`document.querySelector('.node-editor') instanceof HTMLInputElement`), true);
  await cdp('Input.insertText', { text: 'QA renamed' });
  await key('Enter', 'Enter');
  assert.equal(await evaluate(`document.querySelector('.node[aria-pressed="true"]')?.textContent`), 'QA renamed');
  await key('d', 'KeyD', 1);
  assert.equal(await evaluate(`document.querySelector('#design-panel').hidden`), false, 'Alt+D opens design panel');
  await evaluate(`document.querySelector('#node-color').value='#ff0000'; document.querySelector('#node-color').dispatchEvent(new Event('change', {bubbles:true}))`);
  assert.equal(await evaluate(`document.querySelector('.node[aria-pressed="true"]').style.backgroundColor`), 'rgb(255, 0, 0)');
  await evaluate(`window.__originalCreateObjectURL=URL.createObjectURL.bind(URL); URL.createObjectURL=(blob)=>{ window.__exportBlob=blob; return window.__originalCreateObjectURL(blob); }; document.querySelector('#export-svg').click()`);
  assert.match(await evaluate(`window.__exportBlob.text()`), /<svg/);
  await evaluate(`document.querySelector('#export-mermaid').click()`);
  assert.match(await evaluate(`window.__exportBlob.text()`), /mindmap/);
  await evaluate(`document.querySelector('#outline-view').click()`);
  assert.equal(await evaluate(`document.querySelector('#outline-view').getAttribute('aria-pressed')`), 'true');

  const firstChild = await evaluate(`JSON.parse(localStorage.getItem('deepmindgraph-document')).nodes[JSON.parse(localStorage.getItem('deepmindgraph-document')).rootId].children[0]`);
  await evaluate(`document.querySelector('[data-node-id="${firstChild}"]').click()`);
  await key('+', 'Equal', 9, '+');
  await key('+', 'Equal', 9, '+');
  assert.equal(await evaluate(`document.querySelectorAll('.node').length`), 6);
  await key('Delete', 'Delete', 8);
  assert.equal(await evaluate(`document.querySelectorAll('.node').length`), 3, 'Shift+Delete removes the selected subtree at once');
  await key('z', 'KeyZ', 2);
  assert.equal(await evaluate(`document.querySelectorAll('.node').length`), 6, 'one undo restores the whole subtree');
  await evaluate(`document.querySelector('[data-node-id="${firstChild}"]').click()`);
  await key('Delete', 'Delete');
  assert.equal(await evaluate(`document.querySelectorAll('.node').length`), 5, 'Delete promotes children while removing only one node');
  await key('z', 'KeyZ', 2);
  assert.equal(await evaluate(`document.querySelectorAll('.node').length`), 6, 'undo restores the single deleted node');
  assert.equal(await evaluate(`localStorage.getItem('deepmindgraph-document') !== null`), true);
  await cdp('Page.reload', { ignoreCache: true });
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(await evaluate(`[...document.querySelectorAll('.node')].some((node) => node.textContent === 'QA renamed')`), true, 'reload restores renamed map');
  assert.equal(await evaluate(`document.querySelectorAll('.node').length`), 6);
  assert.deepEqual(runtimeErrors, [], `browser console/runtime errors: ${runtimeErrors.join('; ')}`);
  console.log('Browser smoke passed: creation, sibling, rename, design/style, both exports, views, deletes/undo, persistence/reload.');
  assert.equal(await evaluate(`Array.from(document.styleSheets).some(sheet => sheet.href?.endsWith('/vendor/bootstrap.min.css') && sheet.cssRules.length > 0)`), true, 'local Bootstrap CSS loads');
  assert.equal(await evaluate(`document.querySelector('.shortcut-help').open`), false);
  await evaluate(`document.querySelector('.shortcut-help summary').click()`);
  assert.equal(await evaluate(`document.querySelector('.shortcut-help').open`), true);
  await evaluate(`document.querySelector('.shortcut-help summary').click()`);
  assert.equal(await evaluate(`document.querySelector('.shortcut-help').open`), false);
  await evaluate(`Array.from(document.querySelectorAll('#tree-list button')).find(button => button.textContent === 'QA renamed').click()`);
  assert.equal(await evaluate(`document.activeElement.textContent`), 'QA renamed', 'tree selects and focuses the matching canvas node');
  await key('n', 'KeyN', 0, 'n');
  assert.equal(await evaluate(`document.activeElement.value`), 'QA renamedn', 'first printable character appends to the name');
  await key('Enter', 'Enter');
  assert.equal(await evaluate(`document.querySelector('.node[aria-pressed="true"]').textContent`), 'QA renamedn');
  assert.equal(await evaluate(`document.querySelectorAll('.node').length`), 6, 'typing never adds a child');
  await key('z', 'KeyZ', 2);
  assert.equal(await evaluate(`document.activeElement.textContent`), 'QA renamed', 'undo restores label and focus');
  await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', code: 'KeyG', windowsVirtualKeyCode: 229 });
  assert.equal(await evaluate(`document.activeElement.matches('.node-editor')`), true, 'IME process key starts editing');
  await cdp('Input.imeSetComposition', { text: '한', selectionStart: 1, selectionEnd: 1 });
  await cdp('Input.insertText', { text: '한글' });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Process', code: 'KeyG', windowsVirtualKeyCode: 229 });
  await key('Enter', 'Enter');
  assert.equal(await evaluate(`document.activeElement.textContent`), 'QA renamed한글', 'composed text appends to the name');
  await key('z', 'KeyZ', 2);
  await evaluate(`{ const view = document.querySelector('#outline-view'); view.focus(); view.click(); }`);
  assert.equal(await evaluate(`document.activeElement.textContent`), 'QA renamed', 'view switch keeps canvas focus');
  await key(' ', 'Space', 10);
  assert.equal(await evaluate(`document.querySelector('#design-panel').hidden`), false, 'Ctrl+Shift+Space opens design');
  await evaluate(`{ const input = document.querySelector('#node-text'); input.focus(); input.value = 'Panel name'; input.setSelectionRange(input.value.length, input.value.length); }`);
  await key('n', 'KeyN', 0, 'n');
  assert.equal(await evaluate(`document.querySelectorAll('.node').length`), 6, 'typing in the design form does not create a node');
  await evaluate(`document.querySelector('#node-text-form button[type="submit"]').click()`);
  const selectedLabel = await evaluate(`document.querySelector('.node[aria-pressed="true"]').textContent`);
  assert.equal(selectedLabel, 'Panel namen');
  assert.equal(await evaluate(`document.querySelector('#tree-list [aria-current="true"]').textContent`), selectedLabel, 'renaming syncs the tree');
  const position = `(() => {
    const { x, y, width, height } = document.querySelector('.node[aria-pressed="true"]').getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  })()`;
  await evaluate(`document.querySelector('.node[aria-pressed="true"]').scrollIntoView({block:'center',inline:'center'})`);
  const beforeDrag = await evaluate(position);
  assert.equal(await evaluate(`document.elementFromPoint(${beforeDrag.x}, ${beforeDrag.y})?.matches('.node[aria-pressed="true"]')`), true, 'drag starts on a visible node');
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...beforeDrag, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: beforeDrag.x + 45, y: beforeDrag.y + 30, buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: beforeDrag.x + 45, y: beforeDrag.y + 30, button: 'left', clickCount: 1 });
  assert.notDeepEqual(await evaluate(position), beforeDrag, 'drag changes the selected node position');
  await key('z', 'KeyZ', 2);
  assert.deepEqual(await evaluate(position), beforeDrag, 'one undo restores the node position');
  const savedBeforePan = await evaluate(`localStorage.getItem('deepmindgraph-document')`);
  const blank = await evaluate(`(() => {
    const viewport = document.querySelector('#viewport');
    const box = viewport.getBoundingClientRect();
    for (let y = box.top + 65; y < Math.min(box.bottom, innerHeight) - 50; y += 20) {
      for (let x = box.left + 30; x < box.right - 65; x += 20) {
        const target = document.elementFromPoint(x, y);
        if (target?.matches('#canvas, #viewport')) return { x, y };
      }
    }
  })()`);
  assert.ok(blank, 'a blank part of the canvas is visible');
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...blank, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: blank.x + 45, y: blank.y + 30, buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: blank.x + 45, y: blank.y + 30, button: 'left', clickCount: 1 });
  assert.deepEqual(await evaluate(position), { x: beforeDrag.x + 45, y: beforeDrag.y + 30 }, 'blank drag moves the view');
  assert.equal(await evaluate(`localStorage.getItem('deepmindgraph-document')`), savedBeforePan, 'panning does not edit the map');
  assert.deepEqual(runtimeErrors, []);
  console.log('Browser revision checks passed: Bootstrap, help, tree, type-to-edit, selection focus and panel rename.');
} finally {
  socket?.close();
  edge?.kill();
  server.kill();
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}

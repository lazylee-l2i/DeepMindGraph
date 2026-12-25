import { describe, expect, it } from 'vitest';
import DOMPurify from 'dompurify';
import mermaid from 'mermaid';
import { backupDoc,
  BACKUP_PREFIX, LEGACY_KEY, loadFromStorage, migrateLegacy, parseDocText, saveToStorage, serializeDoc, STORAGE_KEY,
} from './persistence';
import { createDefaultDoc, depthOf, isValidDoc, subtreeIds } from './doc';
import { toMermaid } from './mermaid';
import { BRANCH_COLORS, branchColor, readableTextColor } from './colors';
import { docOf, FakeStorage } from './testutil';

const backups = (s: FakeStorage) =>
  Array.from({ length: s.length }, (_, i) => s.key(i)!).filter((k) => k.startsWith(BACKUP_PREFIX));

describe('doc', () => {
  it('default doc is valid; depth and subtree helpers', () => {
    expect(isValidDoc(createDefaultDoc())).toBe(true);
    const d = docOf(['r', ['a', 'a1'], 'b']);
    expect(depthOf(d, 'a1')).toBe(2);
    expect(subtreeIds(d, 'a')).toEqual(['a', 'a1']);
  });

  it('rejects broken documents', () => {
    const d = docOf(['r', 'a']);
    expect(isValidDoc({ ...d, version: 1 })).toBe(false);
    expect(isValidDoc({ ...d, nodes: { ...d.nodes, a: { ...d.nodes.a!, parentId: 'zz' } } })).toBe(false);
    expect(isValidDoc({ ...d, nodes: { ...d.nodes, a: { ...d.nodes.a!, color: 'red' } } })).toBe(false);
    expect(isValidDoc({ ...d, nodes: { ...d.nodes, orphan: { ...d.nodes.a!, id: 'orphan', parentId: null } } })).toBe(false);
    expect(isValidDoc(null)).toBe(false);
  });
});

describe('persistence', () => {
  it('round-trips through save and load', () => {
    const s = new FakeStorage();
    const doc = docOf(['r', ['a', 'a1'], 'b']);
    doc.nodes.a!.color = '#aabbcc';
    expect(saveToStorage(s, doc)).toBe(true);
    expect(loadFromStorage(s)).toEqual({ doc, notice: null });
    expect(parseDocText(serializeDoc(doc))).toEqual(doc);
  });

  it('empty storage gives a default doc without notice', () => {
    const r = loadFromStorage(new FakeStorage());
    expect(r.notice).toBeNull();
    expect(isValidDoc(r.doc)).toBe(true);
  });

  it('corrupt data is backed up first and the backup survives later saves', () => {
    const s = new FakeStorage();
    s.setItem(STORAGE_KEY, '{not json');
    const now = new Date('2026-01-02T03:04:05.000Z');
    const r = loadFromStorage(s, now);
    expect(r.notice).toBe('recovered');
    expect(s.getItem(BACKUP_PREFIX + now.toISOString())).toBe('{not json');
    saveToStorage(s, r.doc);
    saveToStorage(s, docOf(['x', 'y']));
    expect(s.getItem(BACKUP_PREFIX + now.toISOString())).toBe('{not json');
    expect(loadFromStorage(s).notice).toBeNull();
  });

  it('structurally invalid v2 data is corrupt too; repeated loads do not duplicate the backup', () => {
    const s = new FakeStorage();
    s.setItem(STORAGE_KEY, JSON.stringify({ version: 2, title: '', rootId: 'q', nodes: {} }));
    expect(loadFromStorage(s).notice).toBe('recovered');
    expect(loadFromStorage(s, new Date(Date.now() + 5000)).notice).toBe('recovered');
    expect(backups(s)).toHaveLength(1);
  });

  const legacy = {
    title: 'Old',
    rootId: 'r',
    selectedId: 'a',
    nodes: {
      r: { id: 'r', parentId: null, children: ['a', 'b'], text: 'Central', color: '#dbeafe', size: 'large' },
      a: { id: 'a', parentId: 'r', children: [], text: 'A', color: '', size: 'small', offsets: { mindmap: { x: 1, y: 2 } } },
      b: { id: 'b', parentId: 'r', children: [], text: 'B', color: '', size: 'medium' },
    },
  };

  it('migrates the legacy key and leaves it in place', () => {
    const s = new FakeStorage();
    s.setItem(LEGACY_KEY, JSON.stringify(legacy));
    const { doc, notice } = loadFromStorage(s);
    expect(notice).toBe('migrated');
    expect(isValidDoc(doc)).toBe(true);
    expect(doc.title).toBe('Old');
    expect(doc.nodes.r).toMatchObject({ size: 'l', color: '#dbeafe', collapsed: false });
    expect(doc.nodes.a).toMatchObject({ size: 's', color: null });
    expect(doc.nodes.b!.size).toBe('m');
    expect('offsets' in doc.nodes.a!).toBe(false);
    expect(s.getItem(LEGACY_KEY)).not.toBeNull();
    expect(migrateLegacy(legacy)).toEqual(doc);
    expect(parseDocText(JSON.stringify(legacy))).toEqual(doc);
  });

  it('v2 key wins over the legacy key', () => {
    const s = new FakeStorage();
    s.setItem(LEGACY_KEY, JSON.stringify(legacy));
    saveToStorage(s, docOf(['only']));
    expect(loadFromStorage(s)).toMatchObject({ notice: null, doc: { rootId: 'only' } });
  });

  it('invalid legacy data is backed up', () => {
    const s = new FakeStorage();
    s.setItem(LEGACY_KEY, '[1,2');
    expect(loadFromStorage(s).notice).toBe('recovered');
    expect(backups(s)).toHaveLength(1);
    expect(s.getItem(backups(s)[0]!)).toBe('[1,2');
  });

  it('saveToStorage returns false when storage is full', () => {
    const s = new FakeStorage();
    s.quota = 0;
    expect(saveToStorage(s, docOf(['r']))).toBe(false);
  });

  it('parseDocText throws on garbage', () => {
    expect(() => parseDocText('nope')).toThrow();
    expect(() => parseDocText('{"version":2}')).toThrow();
  });
});

describe('mermaid', () => {
  // Mermaid needs DOMPurify hooks that only exist with a DOM; stub them so the real grammar still runs.
  const purify = DOMPurify as unknown as Record<string, unknown>;
  purify.addHook = () => {};
  purify.removeHook = () => {};
  purify.sanitize = (s: string) => s;

  it('emits mindmap syntax with indentation by depth and sequential ids', () => {
    const doc = docOf(['r', ['a', 'a1'], 'b']);
    expect(toMermaid(doc)).toBe('mindmap\n  root(("r"))\n    n1["a"]\n      n2["a1"]\n    n3["b"]\n');
  });

  it('neutralizes special characters and empty labels, and passes mermaid.parse', async () => {
    const nasty = 'a()[]{}"\'<>#&:;`|\\ %% ::icon(x)\nline2';
    const doc = docOf(['r', 'a', ['b', 'c'], 'd']);
    doc.nodes.r!.text = nasty;
    doc.nodes.a!.text = '"quoted" #1 &amp; <b>';
    doc.nodes.b!.text = '';
    doc.nodes.c!.text = '   ';
    doc.nodes.d!.text = nasty;
    const out = toMermaid(doc);
    expect(out).toContain('빈 노드');
    expect(out).toContain('#quot;quoted#quot; #35;1');
    expect(out.split('\n')).toHaveLength(7); // header + 5 nodes + trailing empty: newlines in labels did not leak
    expect(await mermaid.parse(out)).toBeTruthy();
  });

  it('parse really rejects broken input (sanity check of the harness)', async () => {
    await expect(mermaid.parse('mindmap\n  root((("x\n')).rejects.toThrow();
  });
});

describe('colors', () => {
  it('has 8 branch colors that wrap', () => {
    expect(BRANCH_COLORS).toHaveLength(8);
    expect(BRANCH_COLORS.every((c) => /^#[0-9A-F]{6}$/.test(c))).toBe(true);
    expect(branchColor(8)).toBe(BRANCH_COLORS[0]);
    expect(branchColor(-1)).toBe(BRANCH_COLORS[7]);
  });

  it('picks readable text', () => {
    expect(readableTextColor('#ffffff')).toBe('#1c1c1a');
    expect(readableTextColor('#000000')).toBe('#ffffff');
    expect(readableTextColor('#1c1c1a')).toBe('#ffffff');
    expect(readableTextColor('#E2A336')).toBe('#1c1c1a');
    expect(readableTextColor('#6E56CF')).toBe('#ffffff');
  });
});

describe('backupDoc', () => {
  it('stores a copy under a backup key and reports failure when storage throws', () => {
    const data = new Map<string, string>();
    const ok = {
      get length() { return data.size; },
      key: (i: number) => [...data.keys()][i] ?? null,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
      clear: () => data.clear(),
    } as Storage;
    expect(backupDoc(ok, createDefaultDoc())).toBe(true);
    expect([...data.keys()].some((k) => k.startsWith('deepmindgraph:backup:'))).toBe(true);
    const full = { ...ok, setItem: () => { throw new Error('quota'); }, length: 0 } as unknown as Storage;
    expect(backupDoc(full, createDefaultDoc())).toBe(false);
  });
});

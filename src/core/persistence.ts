import { createDefaultDoc, HEX_COLOR, isValidDoc, sanitizeDoc } from './doc';
import type { MindDoc, MindNode, NodeSize } from './types';

export const STORAGE_KEY = 'deepmindgraph:v2';
export const LEGACY_KEY = 'deepmindgraph-document';
export const BACKUP_PREFIX = 'deepmindgraph:backup:';

export function serializeDoc(doc: MindDoc): string {
  return JSON.stringify(doc, null, 2);
}

const LEGACY_SIZES: Record<string, NodeSize> = { small: 's', medium: 'm', large: 'l' };

/** Converts a v1 document (size words, '' colors, offsets, top-level selectedId) to v2. Throws if invalid. */
export function migrateLegacy(value: unknown): MindDoc {
  if (!value || typeof value !== 'object') throw new Error('Legacy document is not an object.');
  const v = value as Record<string, unknown>;
  if (!v.nodes || typeof v.nodes !== 'object' || typeof v.rootId !== 'string') throw new Error('Legacy document is malformed.');
  const src = v.nodes as Record<string, Record<string, unknown> | undefined>;
  const nodes: Record<string, MindNode> = {};
  for (const [key, n] of Object.entries(src)) {
    if (!n || typeof n !== 'object' || !Array.isArray(n.children) || typeof n.text !== 'string') {
      throw new Error('Legacy node is malformed.');
    }
    nodes[key] = {
      id: n.id as string,
      parentId: (n.parentId ?? null) as string | null,
      children: n.children as string[],
      text: n.text,
      color: typeof n.color === 'string' && HEX_COLOR.test(n.color) ? n.color : null,
      size: LEGACY_SIZES[n.size as string] ?? 'm',
      collapsed: false,
    };
  }
  const doc: MindDoc = {
    version: 2,
    title: typeof v.title === 'string' ? v.title : '',
    rootId: v.rootId,
    nodes,
  };
  if (!isValidDoc(doc)) throw new Error('Legacy document structure is invalid.');
  return doc;
}

/** Accepts v2 and v1 JSON text. Throws on any failure. */
export function parseDocText(text: string): MindDoc {
  const value: unknown = JSON.parse(text);
  if (value && typeof value === 'object' && (value as { version?: unknown }).version === 2) {
    if (!isValidDoc(value)) throw new Error('Document is invalid.');
    return sanitizeDoc(value);
  }
  return migrateLegacy(value);
}

/** Keeps the raw string under a backup key (reusing an identical earlier backup). Best effort; never throws. */
function backup(storage: Storage, raw: string, now: Date): boolean {
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(BACKUP_PREFIX) && storage.getItem(key) === raw) return true;
    }
    const base = BACKUP_PREFIX + now.toISOString();
    let key = base;
    for (let n = 2; storage.getItem(key) !== null; n++) key = `${base}#${n}`;
    storage.setItem(key, raw);
    return true;
  } catch {
    // Storage full or unavailable: the original value stays in place untouched.
    return false;
  }
}

/** Stores a serialized copy of `doc` under a fresh backup key. Returns false when it could not be stored. */
export function backupDoc(storage: Storage, doc: MindDoc, now: Date = new Date()): boolean {
  return backup(storage, serializeDoc(doc), now);
}

export function loadFromStorage(
  storage: Storage,
  now: Date = new Date(),
): { doc: MindDoc; notice: null | 'recovered' | 'migrated'; backupFailed?: boolean } {
  let raw: string | null = null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { doc: createDefaultDoc(), notice: null };
  }
  if (raw !== null) {
    try {
      return { doc: parseDocText(raw), notice: null };
    } catch {
      const ok = backup(storage, raw, now);
      return { doc: createDefaultDoc(), notice: 'recovered', backupFailed: !ok };
    }
  }
  let legacy: string | null = null;
  try {
    legacy = storage.getItem(LEGACY_KEY);
  } catch {
    legacy = null;
  }
  if (legacy !== null) {
    try {
      return { doc: migrateLegacy(JSON.parse(legacy)), notice: 'migrated' };
    } catch {
      const ok = backup(storage, legacy, now);
      return { doc: createDefaultDoc(), notice: 'recovered', backupFailed: !ok };
    }
  }
  return { doc: createDefaultDoc(), notice: null };
}

export function saveToStorage(storage: Storage, doc: MindDoc): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(doc));
    return true;
  } catch {
    return false;
  }
}

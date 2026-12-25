import type { MindDoc } from '../core';

/** localStorage can throw (blocked cookies, sandboxed frames). Returns null instead. */
export function getStorage(): Storage | null {
  try {
    const s = window.localStorage;
    s.getItem('deepmindgraph:probe'); // throws when storage is blocked
    return s;
  } catch {
    return null;
  }
}

/** Last document that rendered successfully, for the crash recovery screen. */
let lastGood: MindDoc | null = null;
export const setLastGood = (d: MindDoc) => void (lastGood = d);
export const getLastGood = () => lastGood;

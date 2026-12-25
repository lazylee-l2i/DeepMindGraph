import { useSyncExternalStore } from 'react';
import type { EditorSnapshot, MindStore } from '../core';

export function useSnapshot(store: MindStore): EditorSnapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

import type { MindDoc } from '../core';
import { parseDocText, serializeDoc } from '../core';

export function safeName(title: string): string {
  return title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim() || '마인드맵';
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function downloadText(text: string, name: string, type = 'text/plain'): void {
  downloadBlob(new Blob([text], { type: `${type};charset=utf-8` }), name);
}

interface FsWindow {
  showSaveFilePicker?: (o: unknown) => Promise<{ createWritable(): Promise<{ write(d: Blob): Promise<void>; close(): Promise<void> }> }>;
  showOpenFilePicker?: (o: unknown) => Promise<{ getFile(): Promise<File> }[]>;
}
const fs = () => window as unknown as FsWindow;
// Native pickers cannot be driven by automation, so use the download path there.
const useFsApi = () => !navigator.webdriver;

/** Returns true when saved, false when cancelled. */
export async function saveDocFile(doc: MindDoc): Promise<boolean> {
  const name = `${safeName(doc.title)}.dmg.json`;
  const text = serializeDoc(doc);
  if (useFsApi() && fs().showSaveFilePicker) {
    try {
      const h = await fs().showSaveFilePicker!({
        suggestedName: name,
        types: [{ description: 'DeepMindGraph', accept: { 'application/json': ['.json'] } }],
      });
      const w = await h.createWritable();
      await w.write(new Blob([text], { type: 'application/json' }));
      await w.close();
      return true;
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return false;
      throw e;
    }
  }
  downloadText(text, name, 'application/json');
  return true;
}

/** Returns the parsed document, or null when cancelled. Throws on invalid files. */
export async function openDocFile(): Promise<MindDoc | null> {
  let file: File | null = null;
  if (useFsApi() && fs().showOpenFilePicker) {
    try {
      const [h] = await fs().showOpenFilePicker!({
        types: [{ description: 'DeepMindGraph', accept: { 'application/json': ['.json'] } }],
      });
      file = h ? await h.getFile() : null;
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return null;
      throw e;
    }
  } else {
    file = await new Promise<File | null>((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.onchange = () => resolve(input.files?.[0] ?? null);
      input.oncancel = () => resolve(null);
      input.click();
    });
  }
  if (!file) return null;
  return parseDocText(await file.text());
}

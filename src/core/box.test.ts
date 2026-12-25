import { describe, expect, it } from 'vitest';
import { isValidDoc, sanitizeDoc } from './doc';
import { migrateLegacy, parseDocText, serializeDoc } from './persistence';
import { createStore } from './store';
import { docOf } from './testutil';
import type { MindDoc, NodeBox } from './types';

const boxOf = (s: ReturnType<typeof createStore>, id = 'a') => s.getSnapshot().doc.nodes[id]!.box;
const make = () => createStore(docOf(['r', 'a']));
const withBox = (box: unknown): MindDoc => {
  const doc = docOf(['r', 'a']);
  doc.nodes.a!.box = box as NodeBox;
  return doc;
};

describe('setStyle box', () => {
  it('rounds and clamps to the limits', () => {
    const s = make();
    s.setStyle('a', { box: { w: 100.4, h: 50.6 } });
    expect(boxOf(s)).toEqual({ w: 100, h: 51 });
    s.setStyle('a', { box: { w: 1, h: 9999 } });
    expect(boxOf(s)).toEqual({ w: 40, h: 480 });
    s.setStyle('a', { box: { w: 9999, h: -5 } });
    expect(boxOf(s)).toEqual({ w: 640, h: 24 });
  });

  it('records nothing for an unchanged or non-finite box', () => {
    const s = make();
    expect(s.setStyle('a', { box: null }).changed).toBe(false);
    s.setStyle('a', { box: { w: 100, h: 50 } });
    expect(s.setStyle('a', { box: { w: 100.2, h: 49.8 } }).changed).toBe(false);
    expect(s.setStyle('a', { box: { w: NaN, h: 50 } }).changed).toBe(false);
    expect(s.setStyle('a', { box: { w: 100, h: Infinity } }).changed).toBe(false);
    expect(s.undoDepth()).toBe(1);
  });

  it('null removes the field; undo and redo are one step each', () => {
    const s = make();
    s.setStyle('a', { box: { w: 100, h: 50 } });
    s.setStyle('a', { box: null });
    expect('box' in s.getSnapshot().doc.nodes.a!).toBe(false);
    s.undo();
    expect(boxOf(s)).toEqual({ w: 100, h: 50 });
    s.undo();
    expect('box' in s.getSnapshot().doc.nodes.a!).toBe(false);
    s.redo();
    expect(boxOf(s)).toEqual({ w: 100, h: 50 });
  });

  it('keeps color and size changes working alongside a box', () => {
    const s = make();
    s.setStyle('a', { box: { w: 100, h: 50 } });
    s.setStyle('a', { size: 'l' });
    expect(s.getSnapshot().doc.nodes.a).toMatchObject({ size: 'l', box: { w: 100, h: 50 } });
  });
});

describe('box in documents', () => {
  it('survives a serialize/parse round trip', () => {
    const doc = withBox({ w: 120, h: 60 });
    expect(parseDocText(serializeDoc(doc))).toEqual(doc);
  });

  it.each([null, 5, 'x', {}, { w: 100 }, { w: '100', h: 50 }, { w: null, h: 50 }])(
    'drops an invalid box (%j) without rejecting the document',
    (bad) => {
      const doc = withBox(bad);
      expect(isValidDoc(doc)).toBe(true);
      for (const out of [parseDocText(JSON.stringify(doc)), sanitizeDoc(doc), createStore(doc).getSnapshot().doc]) {
        expect('box' in out.nodes.a!).toBe(false);
      }
    },
  );

  it('clamps finite out-of-range values on parse, load and createStore', () => {
    const doc = withBox({ w: 5000, h: 1.2 });
    expect(parseDocText(JSON.stringify(doc)).nodes.a!.box).toEqual({ w: 640, h: 24 });
    const s = createStore(docOf(['r']));
    s.load(doc);
    expect(s.getSnapshot().doc.nodes.a!.box).toEqual({ w: 640, h: 24 });
    expect(doc.nodes.a!.box).toEqual({ w: 5000, h: 1.2 });
  });

  it('legacy documents load without a box', () => {
    const doc = migrateLegacy({
      rootId: 'r',
      nodes: { r: { id: 'r', parentId: null, children: [], text: 'root', size: 'medium', box: { w: 1, h: 1 } } },
    });
    expect('box' in doc.nodes.r!).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { wrap } from './wrap';

/** One unit per grapheme. */
const width = (s: string) => Array.from(new Intl.Segmenter().segment(s)).length;
const lines = (text: string, max: number) => wrap(text, max, width).lines;

describe('wrap', () => {
  it.each([
    'a  double   spaced line that wraps',
    '  indented and trailing   ',
    'one\n\ntwo\n',
    'https://example.com/a/b?q=1&r=2',
    '这是一个很长的中文句子，用来确认换行。',
    '👨‍👩‍👧‍👦'.repeat(7),
    '',
  ])('loses no character of %j at any width', (text) => {
    for (let max = 1; max <= 20; max++) {
      const r = wrap(text, max, width);
      expect(r.lines.map((l, i) => l + r.gaps[i]).join('')).toBe(text);
    }
  });

  it('breaks at spaces first, so Korean words stay whole', () => {
    expect(lines('마인드맵을 만들 수 있는 편집기', 8)).toEqual(['마인드맵을 만들', '수 있는 편집기']);
  });

  it('breaks long words after hyphens and slashes, keeping "//" together', () => {
    expect(lines('aaaa-bbbb-cccc', 6)).toEqual(['aaaa-', 'bbbb-', 'cccc']);
    expect(lines('http://host/path', 8)).toEqual(['http://', 'host/', 'path']);
  });

  it('breaks CJK anywhere except before closing punctuation', () => {
    expect(lines('中文中文，中文', 4)).toEqual(['中文中', '文，中文']);
  });

  it('never splits a grapheme', () => {
    expect(lines('👨‍👩‍👧‍👦👨‍👩‍👧‍👦👨‍👩‍👧‍👦', 2)).toEqual(['👨‍👩‍👧‍👦👨‍👩‍👧‍👦', '👨‍👩‍👧‍👦']);
  });
});

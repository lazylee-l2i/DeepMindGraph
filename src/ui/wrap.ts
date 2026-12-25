/**
 * The only place that decides where label lines break: layout, the on-screen label and image export
 * all use its result (the label renders these lines with browser wrapping turned off).
 */
export interface Wrapped {
  /** Text of each line, without the whitespace consumed by the break after it. */
  lines: string[];
  /** Whitespace consumed after each line ('\n' for a hard break). lines[i] + gaps[i], joined, is the input. */
  gaps: string[];
}

// Han and kana may break between any two characters; Hangul is left out so Korean breaks at spaces.
const CJK = /[\u2E80-\u2FFF\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
/** A line may end after these. */
const BREAK_AFTER = /[-/?&\u2010\u2014\u3001\u3002\uFF0C\uFF0E\uFF01\uFF1F\uFF1A\uFF1B\u3009\u300B\u300D\u300F\u3011\uFF09]/;
/** A line must not start with these. */
const NO_BREAK_BEFORE = /[-/?&!.,:;)\]}\u3001\u3002\uFF0C\uFF0E\uFF01\uFF1F\uFF1A\uFF1B\u3009\u300B\u300D\u300F\u3011\uFF09\u30FB\u30FC\u3041\u3043\u3045\u3047\u3049\u3063\u3083\u3085\u3087\u30A1\u30A3\u30A5\u30A7\u30A9\u30C3\u30E3\u30E5\u30E7]/;
/** ...nor end with these. */
const NO_BREAK_AFTER = /[([{\u3008\u300A\u300C\u300E\u3010\uFF08]/;

const segmenter = new Intl.Segmenter();
const graphemes = (s: string) => Array.from(segmenter.segment(s), (x) => x.segment);

/** Splits a space-free word at its preferred break points. */
function chunks(word: string): string[] {
  const out: string[] = [];
  let prev = '';
  for (const g of graphemes(word)) {
    const canBreak =
      prev !== '' && !NO_BREAK_BEFORE.test(g) && !NO_BREAK_AFTER.test(prev) && (BREAK_AFTER.test(prev) || CJK.test(prev) || CJK.test(g));
    if (canBreak || !out.length) out.push(g);
    else out[out.length - 1] += g;
    prev = g;
  }
  return out;
}

/** Greedy wrap: at spaces first, then at preferred points inside a long word, then between graphemes. */
export function wrap(text: string, maxW: number, widthOf: (s: string) => number): Wrapped {
  const lines: string[] = [];
  const gaps: string[] = [];
  const fits = (s: string) => widthOf(s) <= maxW;
  const paragraphs = text.split('\n');
  paragraphs.forEach((para, p) => {
    let line = '';
    const push = (gap: string) => {
      lines.push(line);
      gaps.push(gap);
      line = '';
    };
    // each token is a word with the spaces before it; a paragraph's leading spaces stay on its first line
    const tokens = para.match(/ *[^ ]+/g) ?? [];
    for (const token of tokens) {
      const word = token.trimStart();
      const space = token.slice(0, token.length - word.length);
      if (fits(line + token)) {
        line += token;
        continue;
      }
      if (line) push(space);
      else line = space;
      if (fits(line + word)) {
        line += word;
        continue;
      }
      for (const chunk of chunks(word)) {
        if (fits(line + chunk)) {
          line += chunk;
          continue;
        }
        if (line.trim()) push('');
        if (fits(line + chunk)) {
          line += chunk;
          continue;
        }
        for (const g of graphemes(chunk)) {
          if (line && !fits(line + g)) push('');
          line += g;
        }
      }
    }
    const trailing = para.slice(tokens.join('').length);
    push(trailing + (p < paragraphs.length - 1 ? '\n' : ''));
  });
  return { lines, gaps };
}

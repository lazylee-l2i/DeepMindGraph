export const BRANCH_COLORS: string[] = [
  '#E5484D',
  '#0090FF',
  '#E2A336',
  '#6E56CF',
  '#30A46C',
  '#D6409F',
  '#12A594',
  '#F76B15',
];

export function branchColor(index: number): string {
  const n = BRANCH_COLORS.length;
  return BRANCH_COLORS[((Math.trunc(index) % n) + n) % n]!;
}

const DARK_TEXT = '#1c1c1a';

function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 1;
  const v = parseInt(m[1]!, 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((v >> 16) & 255) + 0.7152 * lin((v >> 8) & 255) + 0.0722 * lin(v & 255);
}

/** Picks whichever of white / dark text has the higher WCAG contrast on the given background. */
export function readableTextColor(hex: string): '#ffffff' | '#1c1c1a' {
  const l = luminance(hex);
  const contrastWhite = 1.05 / (l + 0.05);
  const contrastDark = (l + 0.05) / (luminance(DARK_TEXT) + 0.05);
  return contrastDark >= contrastWhite ? DARK_TEXT : '#ffffff';
}

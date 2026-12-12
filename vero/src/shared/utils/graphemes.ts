/** Removes the last character the user sees (a whole emoji, even with skin tones / ZWJ). */
export function dropLastGrapheme(text: string): string {
  const Seg = (Intl as any).Segmenter;
  if (Seg) {
    const parts = Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(text), (x: any) => x.segment as string);
    return parts.slice(0, -1).join('');
  }
  return Array.from(text).slice(0, -1).join('');
}

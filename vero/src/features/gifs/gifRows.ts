/** Lays out the GIF picker: pairs of GIFs, with sponsored slots as full-width rows (pure, testable). */

export interface RowGif {
  id: string;
}

export interface RowAd {
  key: string;
  index: number;
}

export type Row<G extends RowGif, A extends RowAd> = { kind: 'gifs'; key: string; gifs: G[] } | { kind: 'ad'; key: string; ad: A };

/** Rows of `perRow` items, with each ad placed before the item it preceded in the provider's results. */
export function buildRows<G extends RowGif, A extends RowAd>(items: G[], ads: A[], perRow = 2): Row<G, A>[] {
  const rows: Row<G, A>[] = [];
  const pending = [...ads].sort((a, b) => a.index - b.index);
  let pair: G[] = [];
  const flush = () => {
    if (pair.length) rows.push({ kind: 'gifs', key: pair.map((g) => g.id).join('|'), gifs: pair });
    pair = [];
  };
  items.forEach((item, i) => {
    while (pending.length && pending[0].index <= i) {
      flush();
      const ad = pending.shift()!;
      rows.push({ kind: 'ad', key: ad.key, ad });
    }
    pair.push(item);
    if (pair.length === perRow) flush();
  });
  flush();
  return rows;
}

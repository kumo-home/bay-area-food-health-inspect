import uFuzzy from '@leeoniya/ufuzzy';
import type { Place } from './types';

// Each word allows one-letter error: extra, missing, wrong, or swapped two letters. Matches only at
// word start.
const fuzzy = new uFuzzy({ intraMode: 1, interLft: 1 });

/** Remove case, accents, and apostrophes, and keep each character's original position to mark matches. */
function fold(text: string): { s: string; at: number[] } {
  let s = '';
  const at: number[] = [];
  let i = 0;
  for (const ch of text) {
    for (const c of ch.normalize('NFD').replace(/[\p{M}'’]/gu, '').toLowerCase()) {
      s += c;
      for (let k = 0; k < c.length; k++) at.push(i);
    }
    i += ch.length;
  }
  return { s, at };
}

const split = (query: string) => fold(query).s.split(/\s+/).filter(Boolean);

// The list is immutable. Indexing happens on first search; after a list change, the old index is
// automatically released.
const indexes = new WeakMap<Place[], string[]>();

/** Search exactly first; only fall back to spelling-similar results if no exact match is found, and
 * near will be true */
export function searchPlaces(places: Place[], query: string): { places: Place[]; near: boolean } {
  const words = split(query);
  if (!words.length) return { places, near: false };
  let texts = indexes.get(places);
  if (!texts) {
    // Index only includes text; original indices are retained for highlighting when visible.
    texts = places.map((p) => `${p.name} ${p.where}${p.group ? ` ${p.group.name} ${p.unit}` : ''}`.normalize('NFD').replace(/[\p{M}'’]/gu, '').toLowerCase());
    indexes.set(places, texts);
  }
  const exact = places.filter((_, i) => words.every((w) => texts[i]!.includes(w)));
  if (exact.length) return { places: exact, near: false };
  const hits = words.map((w) => new Set(fuzzy.filter(texts, w) ?? []));
  const near = places.filter((_, i) => hits.every((h) => h.has(i)));
  return { places: near, near: near.length > 0 };
}

export interface Piece { text: string; hit: boolean }

/** Split text into matching and non-matching segments */
export function pieces(text: string, query: string, near: boolean): Piece[] {
  const words = split(query);
  if (!words.length) return [{ text, hit: false }];
  const { s, at } = fold(text);
  const on = new Array<boolean>(text.length).fill(false);
  const mark = (from: number, to: number) => {
    if (to > from) on.fill(true, at[from], to < at.length ? at[to] : text.length);
  };
  for (const w of words) {
    if (near) {
      const idx = fuzzy.filter([s], w);
      const ranges = idx?.length ? fuzzy.info(idx, [s], w).ranges[0] : null;
      for (let i = 0; ranges && i < ranges.length; i += 2) mark(ranges[i]!, ranges[i + 1]!);
    } else {
      for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + w.length)) mark(i, i + w.length);
    }
  }
  const out: Piece[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = out.at(-1);
    if (last && last.hit === on[i]) last.text += text[i];
    else out.push({ text: text[i]!, hit: on[i]! });
  }
  return out;
}

import uFuzzy from '@leeoniya/ufuzzy';
import type { Place } from './types';

// 每个词允许错一个字母：多打、少打、打错或两个字母颠倒。只在词头开始匹配
const fuzzy = new uFuzzy({ intraMode: 1, interLft: 1 });

/** 去掉大小写、重音和撇号，并记住每个字在原文的位置，用来标出匹配的字 */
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

// 名单是不可变的。首次搜索时才建索引，换名单后旧索引能随它一起释放。
const indexes = new WeakMap<Place[], string[]>();

/** 先按原样找；一家都没有时才放宽到拼写相近的，near 会是 true */
export function searchPlaces(places: Place[], query: string): { places: Place[]; near: boolean } {
  const words = split(query);
  if (!words.length) return { places, near: false };
  let texts = indexes.get(places);
  if (!texts) {
    // 索引只需要文字，原文下标留到可见行高亮时再算。
    texts = places.map((p) => `${p.name} ${p.where}`.normalize('NFD').replace(/[\p{M}'’]/gu, '').toLowerCase());
    indexes.set(places, texts);
  }
  const exact = places.filter((_, i) => words.every((w) => texts[i]!.includes(w)));
  if (exact.length) return { places: exact, near: false };
  const hits = words.map((w) => new Set(fuzzy.filter(texts, w) ?? []));
  const near = places.filter((_, i) => hits.every((h) => h.has(i)));
  return { places: near, near: near.length > 0 };
}

export interface Piece { text: string; hit: boolean }

/** 把一段文字切成匹配和不匹配的小段 */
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

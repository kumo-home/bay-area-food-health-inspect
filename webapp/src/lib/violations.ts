import table from '../data/violations.json';
import type { Violation } from './types';

/** These translations cover standard county titles and phrases only. They are unofficial and exclude
 * free-form notes. */
const items = table.items as Record<string, string>;
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const titles = new Map(Object.entries(table.titles).map(([en, zh]) => [plain(en), typeof zh === 'number' ? items[zh]! : zh]));
const CLOSED = 'IMMEDIATE HEALTH PERMIT SUSPENSION AND CLOSURE';

/** Return a Chinese title. Label category-only matches explicitly and return null if neither matches. */
export function zhTitle(v: Violation): string | null {
  const hit = titles.get(plain(v.description?.startsWith(CLOSED) ? CLOSED : v.description ?? ''));
  if (hit) return hit;
  // Santa Clara's K07 is inspection form item 7; the title is fixed.
  const k = /^K(\d\d)$/.exec(v.code ?? '');
  if (k && items[Number(k[1])]) return items[Number(k[1])]!;
  const item = v.form_item && items[v.form_item.item];
  // Marin has no title; description is just the category name.
  return item ? (v.description === v.form_item!.title ? item : `类别：${item}`) : null;
}

const TYPES: [RegExp, string][] = [
  [/^routine( inspection)?$/i, '例行检查'],
  [/^(follow-?up( inspection)?|re-?inspection)$/i, '复查'],
  [/^risk factor inspection$/i, '风险因素检查'],
  [/^critical risk inspection$/i, '重点风险检查'],
  [/^complaint( inspection)?$/i, '投诉检查'],
];
/** Check type in Chinese; unknown terms displayed as-is */
export const zhType = (type: string) => TYPES.find(([re]) => re.test(type.trim()))?.[1] ?? type;

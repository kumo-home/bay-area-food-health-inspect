import table from '../data/violations.json';
import type { Violation } from './types';

/** 各县的违规标题和标准句是固定说法，对照表是自己翻的，不是官方译文。检查员手写的备注不在里面 */
const items = table.items as Record<string, string>;
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const titles = new Map(Object.entries(table.titles).map(([en, zh]) => [plain(en), typeof zh === 'number' ? items[zh]! : zh]));
const CLOSED = 'IMMEDIATE HEALTH PERMIT SUSPENSION AND CLOSURE';

/** 中文标题。只对得上检查表的类别时写明是类别，因为那不是这句话的翻译。都对不上返回 null */
export function zhTitle(v: Violation): string | null {
  const hit = titles.get(plain(v.description?.startsWith(CLOSED) ? CLOSED : v.description ?? ''));
  if (hit) return hit;
  // Santa Clara 的 K07 就是检查表第 7 项，标题也是固定的
  const k = /^K(\d\d)$/.exec(v.code ?? '');
  if (k && items[Number(k[1])]) return items[Number(k[1])]!;
  const item = v.form_item && items[v.form_item.item];
  // Marin 没有标题，description 就是类别名
  return item ? (v.description === v.form_item!.title ? item : `类别：${item}`) : null;
}

const TYPES: [RegExp, string][] = [
  [/^routine( inspection)?$/i, '例行检查'],
  [/^(follow-?up( inspection)?|re-?inspection)$/i, '复查'],
  [/^risk factor inspection$/i, '风险因素检查'],
  [/^critical risk inspection$/i, '重点风险检查'],
  [/^complaint( inspection)?$/i, '投诉检查'],
];
/** 检查类型的中文；不认识的原样显示 */
export const zhType = (type: string) => TYPES.find(([re]) => re.test(type.trim()))?.[1] ?? type;

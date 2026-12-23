import { describe, expect, it } from 'vitest';
import { pieces, searchPlaces } from './search';
import type { Place } from './types';

const place = (name: string, where = 'San Jose') => ({ key: name, name, where }) as Place;
const all = [place('King Tully Shell', '1698 Tully Rd, San Jose'), place("McDonald's", 'Sunnyvale'), place('Pho Hoa'), place('Café Réveille', 'San Francisco'), place('示例面馆')];
const find = (q: string) => {
  const r = searchPlaces(all, q);
  return [r.places.map((p) => p.name), r.near];
};
const hit = (text: string, q: string, near = false) => pieces(text, q, near).filter((p) => p.hit).map((p) => p.text);

describe('搜索', () => {
  it('先按原样匹配，每个词都要出现', () => {
    expect(find('tully jose')).toEqual([['King Tully Shell'], false]);
    expect(find('面馆')).toEqual([['示例面馆'], false]);
    expect(find('  ')[0]).toHaveLength(5);
  });
  it('撇号和重音不影响', () => {
    expect(find('mcdonalds')).toEqual([["McDonald's"], false]);
    expect(find('cafe reveille')).toEqual([['Café Réveille'], false]);
  });
  it('一家都没有时才找拼写相近的', () => {
    expect(find('mcdonlds')).toEqual([["McDonald's"], true]);
    expect(find('sunyvale')).toEqual([["McDonald's"], true]);
    expect(find('tulyl shell')).toEqual([['King Tully Shell'], true]);
    expect(find('zzzzz')).toEqual([[], false]);
    expect(find('拉面')).toEqual([[], false]);
  });
  it('标出匹配的字，用原文的写法', () => {
    expect(hit("McDonald's of Tully", 'mcdonalds')).toEqual(["McDonald's"]);
    expect(hit('Café Réveille', 'reve')).toEqual(['Réve']);
    expect(hit('King Tully Shell', 'tuly', true).join('')).toMatch(/^Tully?$/);
    expect(pieces('Pho Hoa', 'pho', false).map((p) => p.text).join('')).toBe('Pho Hoa');
  });
});

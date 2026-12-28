import type { Columns, Picked, RatedRow } from './types';

const START = Date.UTC(2000, 0, 1);

/** Turn the columns of server/ratings.py back into rows. Both sides are tested with tests/columns_case.json. */
export function unpack<T extends { columns: Columns }>({ columns: c, ...rest }: T): Omit<T, 'columns'> & { shops: RatedRow[] } {
  const days = new Map<number, string>();
  const date = (n: number) => {
    let text = days.get(n);
    if (!text) days.set(n, text = new Date(START + n * 864e5).toISOString().slice(0, 10));
    return text;
  };
  const day = (n: number | null) => (n === null ? null : date(n));
  const from = <V>(p: Picked<V>, i: number) => p.values[p.at[i]!]!;
  let lat = 0;
  let lng = 0;
  const shops = Array.from({ length: c.count }, (_, i): RatedRow => {
    const north = c.lats[i]!;
    const east = c.lngs[i]!;
    const last = day(c.last[i]!);
    return [
      c.prefix + c.ids[i], c.names[i]!, c.streets[i]!, from(c.cities, i), from(c.zips, i),
      north === null ? null : (lat += north) / 1e5, east === null ? null : (lng += east) / 1e5, from(c.signs, i),
      c.points[i]!, c.routine[i] === -1 ? last : day(c.routine[i]!), last, from(c.results, i),
      c.found[i]!.map(([d, ...more]) => [date(d), ...more]), day(c.passed[i]!), from(c.types, i), from(c.basis, i), c.groups[i]!, from(c.units, i),
    ];
  });
  return { ...rest, shops };
}

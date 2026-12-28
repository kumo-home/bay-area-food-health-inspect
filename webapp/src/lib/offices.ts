import { type Street, street } from './directory';
import { milesTo, type Near } from './near';
import type { Shop } from './types';

export type OfficeRow = [code: string, name: string, address: string, city: string, lat: number, lng: number, ...also: string[]];
export interface Office {
  company: string;
  title: string;
  /** What a registration may call the building: SEA112, Doppler, Building 16 */
  calls: string[];
  address: string;
  city: string;
  lat: number;
  lng: number;
  /** Other buildings in the table have the same address, so a registration there may be in any of them */
  shared: boolean;
}
export interface OfficeHits {
  /** The text is a building code such as SEA42 or Building 16 */
  code: boolean;
  /** The text is only like a building's name: 'part' of it (lowflying), or 'typo' (lowflyng hawk) */
  loose?: 'part' | 'typo';
  list: Office[];
}

const COMPANIES: Record<string, { name: string; words: string }> = {
  amazon: { name: 'Amazon', words: 'amazon(?![a-z])|亚马逊' },
  microsoft: { name: 'Microsoft', words: '(?:microsoft|msft|ms)(?![a-z])|微软' },
  google: { name: 'Google', words: 'google(?![a-z])|谷歌' },
  meta: { name: 'Meta', words: '(?:meta|facebook)(?![a-z])|脸书' },
  apple: { name: 'Apple', words: 'apple(?![a-z])|苹果' },
  linkedin: { name: 'LinkedIn', words: 'linked-?in(?![a-z])|领英' },
  nvidia: { name: 'NVIDIA', words: 'nvidia(?![a-z])|英伟达' },
};
/** SEA42 and re:Invent are typed as "sea 42", "SEA-42", "reinvent" */
const tight = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** IL4 is IL04 */
const plainCode = (s: string) => tight(s).replace(/(?<=^[a-z]+)0+(?=\d)/, '');
/** Google writes the site in front: US-MTV-43, MTV-CL3 */
const SITE = /^(?:us[\s-]*)?(?:(?:mtv|svl)[\s-]*|(?:sfo|sjc|pao|sbo)[\s-]+)(?=[a-z]*\d)/;
const NONE: OfficeHits = { code: false, list: [] };

const toOffice = (company: string, [code, name, address, city, lat, lng, ...also]: OfficeRow, rows: OfficeRow[]): Office => ({
  company: COMPANIES[company]!.name, address, city, lat, lng,
  shared: !!address && rows.filter((r) => r[2] === address && r[3] === city).length > 1,
  calls: [/^\d/.test(code) ? `Building ${code}` : code, name, ...also].filter(Boolean),
  title: /^\d/.test(code) ? `Building ${code}` : [code, name].filter(Boolean).join(' · '),
});

/** Office buildings by code or nickname. Runs in the browser; nothing is sent. */
export function findOffices(offices: Record<string, OfficeRow[]>, text: string, max = 5): OfficeHits {
  let rest = text.trim().toLowerCase();
  let company = '';
  for (const [id, { words }] of Object.entries(COMPANIES)) {
    const cut = rest.replace(new RegExp(`^(?:${words})[\\s:·-]*`), '');
    if (cut !== rest) [company, rest] = [id, cut];
  }
  // SFO12 and SJC13 are Amazon's own codes; "SFO 12" is one of them too.
  const site = rest.replace(SITE, '');
  if ((!company || company === 'google') && site !== rest && offices.google && !/^(?:sfo|sjc)[\s-]*\d/.test(rest)) [company, rest] = ['google', site];
  const typed = tight(rest);
  if (typed.length < 2 && !(company && typed)) return NONE;
  const rows = Object.entries(offices).filter(([id]) => !company || id === company).flatMap(([id, list]) => list.map((row) => ({ id, row })));
  const pick = (test: (row: OfficeRow) => boolean) => rows.filter(({ row }) => test(row)).slice(0, max).map(({ id, row }) => toOffice(id, row, offices[id]!));

  // Microsoft, Google and LinkedIn number their buildings, Meta says both MPK21 and Building 21.
  // A bare number means one only after the company's name.
  const number = /^(?:building|bldg|b)?0*(\d{1,4})(?:号楼?|栋|楼)?$/.exec(typed)?.[1];
  if (number && (company || !/^\d+$/.test(typed))) {
    const list = pick((r) => r[0] === number || r.includes(`Building ${number}`, 6));
    if (list.length) return { code: true, list };
  }
  if (/^[a-z]{1,5}\d+$/.test(typed) && typed.length > 2) {
    const same = pick((r) => plainCode(r[0]) === plainCode(typed));
    // SEA4 could still become SEA41, SEA42…
    const list = same.length ? same : pick((r) => tight(r[0]).startsWith(typed));
    if (list.length) return { code: same.length > 0, list };
  }
  const names = (r: OfficeRow) => [r[1], ...(r.slice(6) as string[])].filter(Boolean).map(tight);
  // Apple Park has the company in its name.
  const whole = tight(text);
  const same = pick((r) => names(r).some((n) => n === typed || n === whole));
  // Tantau 5 is as clear as a code.
  if (same.length) return { code: /[a-z]\d+$/.test(typed), list: same };

  // Codes and street numbers stay strict: SEA999 is not a slip for another building.
  if (/^\d|^[a-z]{1,5}\d+$/.test(typed) || typed.length < (company ? 1 : 3) || (!company && COMMON.has(typed))) return NONE;
  const start = pick((r) => names(r).some((n) => n.startsWith(typed)));
  if (start.length) return { code: false, loose: 'part', list: start };
  if (whole.length < 4) return NONE;
  // "Meta San Francisco" is in the table for those who write the company, not for "san francisco".
  const own = (r: OfficeRow) => [r[1], ...(r.slice(6) as string[])].filter((n) => n && (company || !BRANDED.test(n)));
  const inner = typed.length < 3 ? [] : pick((r) => own(r).some((n) => n.split(/[^\p{L}\p{N}]+/u).some((_, i, words) => i > 0 && words.slice(i).join('').toLowerCase().startsWith(typed)) || (typed.length > 5 && tight(n).includes(typed))));
  if (inner.length) return { code: false, loose: 'part', list: inner };
  const typo = pick((r) => own(r).some((n) => slip(typed, tight(n)) || (company && slip(whole, tight(n)))));
  return typo.length ? { code: false, loose: 'typo', list: typo } : NONE;
}

/** Whether the buildings go above or below the shops and address suggestions, given the names of those. A full code
 * is unmistakable. A nickname may also be a restaurant: those with that very name go first, those merely
 * spelled alike do not. If a shop has the very word, it was no slip: Charlie is not Charleston. */
export function officeLeads({ code, loose }: OfficeHits, text: string, names: string[]): 'first' | 'after' | 'hidden' {
  if (code) return 'first';
  const typed = tight(text);
  if (names.some((n) => tight(n).includes(typed))) return loose === 'typo' ? 'hidden' : 'after';
  return loose === 'typo' && names.length ? 'after' : 'first';
}

/** Words that say nothing about which building is meant */
const COMMON = new Set('the,and,one,bay,san,los,new,buil,build,buildi,buildin,building,studio,stud,studi,park,city,center,tower,plaza,campus,north,south,east,west,block,valley,santa,station,meeting,apple'.split(','));
const BRANDED = new RegExp(`^(?:${Object.values(COMPANIES).map((c) => c.words).join('|')})`, 'i');

/** One or two letters wrong, missing, doubled or swapped in a name, or in as much of it as is typed.
 * The first letter and all digits must be right: Tantau 6 is not Tantau 5. */
function slip(typed: string, name: string): boolean {
  const allowed = typed.length < 5 ? 0 : typed.length < 8 ? 1 : 2;
  const digits = (s: string) => s.replace(/\D/g, '');
  // "Primer" goes on past Prime: another word, not a slip.
  if (!allowed || typed[0] !== name[0] || typed.startsWith(name)) return false;
  let before: number[] = [];
  let row = Array.from({ length: name.length + 1 }, (_, j) => j);
  for (let i = 1; i <= typed.length; i++) {
    const next = [i];
    for (let j = 1; j <= name.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + Number(typed[i - 1] !== name[j - 1]));
      if (i > 1 && j > 1 && typed[i - 1] === name[j - 2] && typed[i - 2] === name[j - 1]) next[j] = Math.min(next[j]!, before[j - 2]! + 1);
    }
    [before, row] = [row, next];
  }
  // Half a name must be long enough to tell: "lowflyng", not "dayto" for Day 1.
  return row.some((d, j) => d <= allowed && digits(typed) === digits(name.slice(0, j)) && (j === name.length || (typed.length > 6 && d < 2)));
}

/** Name of the place on the search bar and above the list, which cuts it at the first comma */
export const officeLabel = (o: Office) => (/^[A-Z]{3}\d/.test(o.title) || o.title.startsWith(o.company) ? o.title.replace(' · ', ' ') : `${o.company} ${o.title.replace(' · ', ' ')}`).replace(',', '');
export const nearOffice = (o: Office, miles: number): Near => ({ label: officeLabel(o), lat: o.lat, lng: o.lng, miles, me: false });

const NEAR_MILES = 0.3;

/** Registered places in an office building: those at its address, plus those named after it, because a
 * cafeteria may be registered next door or the table may lack the address. */
export function shopsIn<T extends Pick<Shop, 'name' | 'address' | 'city' | 'lat' | 'lng'>>(o: Office, list: T[]): T[] {
  const at = o.address ? street(o.address) : null;
  const company = new RegExp(`\\b(?:${COMPANIES[o.company.toLowerCase()]!.words})`, 'i');
  // BUILDING 40/41 is in both.
  const calls = o.calls.map((c) => new RegExp(`(?<![\\p{L}\\p{N}])${c.replace(/^Building (?=\d)/, 'Building@').replace(/[^\p{L}\p{N}]+/gu, '[^\\p{L}\\p{N}]*').replace(/(?<=[A-Z])(?=\d)/, '[ -]?').replace('Building[^\\p{L}\\p{N}]*', 'Building[^\\p{L}\\p{N}]*(?:\\d+/)?')}(?![\\p{L}\\p{N}])`, 'iu'));
  // The county leaves Microsoft's name out: BUILDING 16
  const numbered = o.company === 'Microsoft' && /^Building \d/.test(o.title);
  // One street number for several buildings: 1600 AMPHITHEATRE PY 41, B41 - MK 3
  const unit = / Bldg (\w+)$/.exec(o.address)?.[1];
  const inUnit = unit && [new RegExp(`\\b(?:B|BLDG|BUILDING)[ .#-]*${unit}\\b`, 'i'), new RegExp(`[A-Z]\\.? (?:BLDG )?#?${unit}$`, 'i')] as const;
  return list.filter(({ name, address, city, lat, lng }) => {
    const sameCity = city.toLowerCase() === o.city.toLowerCase();
    const near = lat != null && milesTo(o, { lat, lng }) <= NEAR_MILES;
    const s = at && address.includes(at.number) ? street(address) : null;
    // The county puts some addresses on the wrong spot, so the same address in the same city is enough.
    if ((sameCity || near) && s && s.number === at!.number && sameStreet(s) && (!inUnit || inUnit[0].test(name) || inUnit[1].test(address))) return true;
    // A few registrations have no position; their city must do.
    if (lat == null ? !sameCity : !near) return false;
    return (company.test(name) || (numbered && /^(?:MS )?BUILDING \d/i.test(name))) && calls.some((c) => c.test(name));
  });

  function sameStreet(s: Street) {
    const core = (x: Street) => x.core.replace(/^FACEBOOK$/, 'META'); // Facebook Way is Meta Way now
    return core(s) === core(at!) && (!s.way || !at!.way || s.way === at!.way) && (!s.suffix || !at!.suffix || s.suffix === at!.suffix);
  }
}

/** Offices register every coffee corner. The places where people eat go first. */
const MINOR = /\b(?:MK ?#?\d*|\w*MICRO ?-?KIT\w*|MICRO|MICROKITCHEN|BREAK ?(?:ROOM|AREA|RM)S?|PANTRY|STORAGE|KITCHENETTE|COFFEE (?:STATION|POINT|CORNER|NOOK)|PLATING|INREACH|CATERING|BOH)\b/i;
export const mealsFirst = <T extends Pick<Shop, 'name'>>(list: T[]): T[] => [...list.filter((s) => !MINOR.test(s.name)), ...list.filter((s) => MINOR.test(s.name))];

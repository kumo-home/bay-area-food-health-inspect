import { t } from './lang';
import type { Place, RatedRow, ShopType, TypeBasis } from './types';

export const SHOP_TYPES: ShopType[] = ['eat', 'canteen', 'lounge', 'corner', 'market', 'other'];

export const shopTypeName = (type: ShopType) => ({
  eat: t('餐饮', 'Restaurants'),
  canteen: t('食堂', 'Cafeteria'),
  lounge: t('机场休息室', 'Airport lounge'),
  corner: t('便利店', 'Convenience'),
  market: t('超市杂货', 'Grocery'),
  other: t('其他', 'Other'),
})[type];

/** What a type covers, for the detail */
const covers = (type: ShopType) => ({
  eat: '',
  canteen: t('公司、学校、医院、养老和公益机构', 'company, school, hospital, senior or charity'),
  lounge: t('凭会员、舱位或信用卡进入', 'for members, premium tickets or certain cards'),
  corner: t('含加油站和酒铺', 'incl. gas stations and liquor stores'),
  market: t('含店里的熟食、面包等柜台', 'incl. counters inside'),
  other: t('药店、影院、自动售货、宴席承办等', 'drugstores, cinemas, vending, catering'),
})[type];

const basisText = (basis: TypeBasis) => ({
  county: t('按县里登记的类别', 'from the county’s own class'),
  name: t('按店名推测，可能不准', 'guessed from the name, may be wrong'),
  snap: t('按联邦食品券（SNAP）商店名单', 'from the federal list of stores that accept SNAP'),
})[basis];

/** Worth a word in lists: most shops are restaurants, and Other says nothing. */
export const listedType = (type: ShopType | undefined) => (type && type !== 'eat' && type !== 'other' ? shopTypeName(type) : '');

/** Where the type of a shop comes from */
export function shopTypeText([type, basis]: [ShopType, TypeBasis]): string {
  const more = covers(type);
  return t(`类型：${shopTypeName(type)}${more && `（${more}）`}，${basisText(basis)}。`, `Type: ${shopTypeName(type)}${more && ` (${more})`}, ${basisText(basis)}.`)
    // The county puts restaurants and company cafeterias in one class.
    + (type === 'eat' ? t('县里不单列公司食堂，可能有没认出来的。', ' The county does not list company cafeterias separately, so some may be among these.') : '');
}

export const filterTypes = (places: Place[], picked: ShopType[]) => (picked.length ? places.filter((p) => !!p.type && picked.includes(p.type)) : places);

export function shopTypeCounts(places: Place[]): Map<ShopType, number> {
  const out = new Map<ShopType, number>();
  for (const { type } of places) if (type) out.set(type, (out.get(type) ?? 0) + 1);
  return out;
}

/** Type and basis of one shop, also for shops opened from a search or a link */
export const typeIn = (rows: RatedRow[], id: string): [ShopType, TypeBasis] | undefined => {
  const row = rows.find((r) => id.endsWith(`:${r[0]}`));
  return row?.[14] && [row[14], row[15]];
};

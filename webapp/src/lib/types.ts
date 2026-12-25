export type Kind = 'closure' | 'conditional_pass' | 'pass' | 'unknown';

export interface County {
  id: string;
  name: string;
  has_score: boolean;
  recent: boolean;
  note: string;
  portal: string;
}

export interface Meta {
  /** 服务的版本。旧版 server.py 没有这一项 */
  version?: number;
  demo: boolean;
  counties: County[];
  local_csv: boolean;
  /** 本机的 .env 里有没有 Google key。没有就由访客自己填，部署在网上的版本一律没有 */
  has_key: boolean;
  /** 服务器上有 Esri 的 key，可以边打边提示地址。旧版 server.py 没有这一项 */
  suggest?: boolean;
  /** 能查黄红牌名单以外的店。旧版 server.py 没有这一项 */
  find?: boolean;
  /** 能给出全部店名和地址的县，用来提示 */
  directory?: string[];
}

/** 官方登记的一家店。id 为空的来自 Overture 地点数据，点开时要先到县里对上编号 */
export interface Shop {
  id: string;
  county: string;
  name: string;
  address: string;
  city: string;
  zip: string;
  lat: number | null;
  lng: number | null;
  /** 最近一次检查的年月或日期，有的县没有 */
  last: string;
  /** 店名来自地图数据：2 县里这个地址登记的是别的名字，3 县里这个地址没有登记，4 同 2 但地图没有确认它还在营业 */
  sign?: number;
  /** 搜的是这个新名字，登记的是品牌改名前的旧名 */
  now?: string;
}

export interface FindItem {
  id: string;
  county: string;
  name: string;
  address: string;
  city: string;
  postal_code: string;
  lat: number | null;
  lng: number | null;
  last: string | null;
  /** 许可证已经关闭 */
  closed?: boolean;
  /** 名字和要找的那家对得上 */
  same?: boolean;
}

export interface FindResult {
  county: string;
  status: string;
  items: FindItem[];
  more: boolean;
  /** 没有同名的，这些只是名字相近 */
  near: boolean;
}

export interface Directory {
  rows: [id: string, name: string, address: string, city: string, zip: string, lat: number | null, lng: number | null, last: string][];
}

/** 一次黄/红牌检查查到的问题归成的几类，规则在 server/events.py */
export type EventType = 'sewage' | 'roach' | 'rodent' | 'pest' | 'fly' | 'water' | 'food' | 'temp' | 'permit' | 'sanitize' | 'hands' | 'other';

export interface RecentEvent {
  date: string | null;
  result: Kind;
  score: number | null;
  /** 主要的在前，归不进去时为空。没查到明细时没有这一项 */
  types?: EventType[];
}

export interface RecentItem {
  id: string;
  county: string;
  name: string;
  address: string | null;
  city: string | null;
  /** 旧金山不公布邮编 */
  postal_code?: string | null;
  /** 这家店在 90 天内的每次黄/红牌检查，从新到旧 */
  events: RecentEvent[];
  link: string;
  lat: number | null;
  lng: number | null;
  approx: boolean;
  passed_on: string | null;
}

export interface RecentResponse {
  county: string;
  status: string;
  truncated: boolean;
  since: string;
  latest_inspection_date: string | null;
  later_checked: boolean;
  saved_at: number | null;
  stale: boolean;
  refresh_failed: boolean;
  /** 事件类型有没有查到。旧版 server.py 没有这一项 */
  types_checked?: boolean;
  /** 这是全部历史，不只是最近 90 天 */
  all?: boolean;
  items: RecentItem[];
}

export type RecentState = { phase: 'loading' } | { phase: 'error'; outdated?: boolean } | { phase: 'ready'; refreshing: boolean; data: RecentResponse };

export interface Estimate {
  score: number | null;
  low?: number;
  high?: number;
  basis?: 'marked' | 'inferred';
  reason?: string;
}

export interface Violation {
  code: string | null;
  description: string | null;
  critical: boolean | null;
  comment: string | null;
  /** 对应的检查表项目，对不上时为 null */
  form_item?: { item: number; title: string } | null;
}

export interface Inspection {
  inspection_id: string;
  date: string | null;
  type: string | null;
  result: Kind;
  score: number | null;
  estimate: Estimate | null;
  comment: string | null;
  /** 黄/红牌检查的问题类型，明细没读到时没有 */
  types?: EventType[];
  violations: Violation[] | null;
  report_url: string | null;
}

export interface Health {
  status: string;
  message: string | null;
  restaurant: { name?: string; address?: string; city?: string; postal_code?: string | null; county?: string; latitude?: number | null; longitude?: number | null } | null;
  inspections: Inspection[];
  /** 坐标是按地址估的 */
  approx?: boolean;
  /** 向官方取到这份记录的时间 */
  fetched_at?: string | null;
  /** 官方网站连不上，这是以前存下的记录 */
  stale?: boolean;
  source_links: { date: string | null; kind: string; url: string }[];
}

export interface VisitedPlace {
  key: string;
  /** 用户从登记的店里选的，带官方编号，不用再按店名匹配 */
  id?: string;
  name: string;
  street: string;
  city: string;
  address: string;
  lat: number | null;
  lng: number | null;
  visits: number;
  last_visit: string;
}

export interface ImportResult {
  /** 还没有店名的地点数 */
  unresolved: number;
  places: VisitedPlace[];
}

/** 一个 place ID 的公开信息。地点已经不存在时 name 为空、food 为 null */
export interface PlaceName {
  name: string;
  address: string;
  food: boolean | null;
}

export interface NamesResult {
  names: Record<string, PlaceName>;
  errors: number;
  /** 查不下去的原因 */
  note?: string;
}

export interface Lookup {
  status: string;
  county?: string;
  note?: string;
  link?: string;
  id?: string;
  date?: string | null;
  result?: Kind;
  score?: number | null;
  score_date?: string | null;
  estimate?: Estimate | null;
  estimate_date?: string | null;
  checked?: number;
  problems?: number;
  /** 查到的几次黄/红牌，从新到旧 */
  events?: RecentEvent[];
  candidates?: Candidate[];
}

/** 名字对不上时，同一地址或同名的登记门店，由用户自己选 */
export interface Candidate {
  id: string;
  name: string;
  address: string;
}

/** unavailable：查询服务连不上；refused：Esri 不接受这个 key 或额度用完。都不等于没有这个地址 */
export type AddressStatus = 'ok' | 'unavailable' | 'refused';
export interface Suggestion { text: string; key: string }
export interface AddressHit { label: string; zip: string; lat: number; lng: number }
export interface AddressResult {
  status: AddressStatus;
  hits: AddressHit[];
}

export interface PlaceEvent {
  /** 查到的所有类型。第一个画在最前面的卡片上，来自最近一次；其余叠在后面 */
  types: EventType[];
  /** 每次黄/红牌检查，从新到旧 */
  visits: { date: string | null; result: Kind; types: EventType[] }[];
  /** 图标和摘要说的是哪一次检查。平时是最近一次，按类型筛选时是查到那一类的一次 */
  date: string | null;
  /** 近 90 天查到、还没看到后续通过，图标带红光 */
  live: boolean;
}

/** 列表和地图共用的一家店 */
export interface Place {
  key: string;
  /** 官方门店编号；没有就不能查明细 */
  id: string | null;
  name: string;
  where: string;
  /** 官方登记的五位邮编。没有就空着，不猜 */
  zip: string;
  /** 按地点找店时的距离，比如“0.4 英里” */
  away?: string;
  county: string;
  lat: number | null;
  lng: number | null;
  approx: boolean;
  kind: Kind;
  /** 图标里的数字：官方分数，或带 ≈ 的估算分 */
  badge: string;
  guess: boolean;
  /** 之后的检查已通过 */
  passedOn: string | null;
  /** 现在通过，但近几次有过黄/红牌 */
  past: boolean;
  /** 牌色，比如“黄牌”，显示成小标签。没查到结果时为空 */
  tag: string;
  /** 检查日期、分数等一行摘要 */
  summary: string;
  extra: string;
  warning: string;
  link: string;
  candidates: Candidate[];
  /** 还没查，或上次没查成，可以在明细里单独查 */
  ask?: 'first' | 'again';
  /** 只有事件视图里的店才有 */
  event?: PlaceEvent;
}

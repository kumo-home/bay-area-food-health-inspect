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
  /** Service version. The old server.py did not have this. */
  version?: number;
  demo: boolean;
  counties: County[];
  local_csv: boolean;
  /** Does the local .env have a Google key? If not, let visitors enter it; the online version has no
   * Google key. */
  has_key: boolean;
  /** ESRI key available on server for real-time address suggestions. Old server.py lacked this feature. */
  suggest?: boolean;
  /** Can check restaurants beyond the yellow and red placard lists. Old version of server.py didn't have
   * this feature. */
  find?: boolean;
  /** County with all restaurant names and addresses to prompt */
  directory?: string[];
}

/** An officially registered restaurant. Overture location data with id null; when opened, must first
 * match the restaurant number in the county. */
export interface Shop {
  id: string;
  county: string;
  name: string;
  address: string;
  city: string;
  zip: string;
  lat: number | null;
  lng: number | null;
  /** Most recent inspection date or month, some counties missing */
  last: string;
  /** Restaurant names come from map data: in 2 counties, the address lists a different name; in 3
   * counties, no name is listed; in 4 counties, same as 2, but the map doesn't confirm it's still
   * operating. */
  sign?: number;
  /** Search uses the new name; registration uses the old name from before the brand change. */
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
  /** License is closed */
  closed?: boolean;
  /** Name matches the one we're looking for */
  same?: boolean;
}

export interface FindResult {
  county: string;
  status: string;
  items: FindItem[];
  more: boolean;
  /** No duplicates; just similar names */
  near: boolean;
}

export interface Directory {
  rows: [id: string, name: string, address: string, city: string, zip: string, lat: number | null, lng: number | null, last: string][];
}

/** Categories of violations found during yellow/red placard inspections, rules defined in server/events.py */
export type EventType = 'sewage' | 'roach' | 'rodent' | 'pest' | 'fly' | 'water' | 'food' | 'temp' | 'permit' | 'sanitize' | 'hands' | 'other';

export interface RecentEvent {
  date: string | null;
  result: Kind;
  score: number | null;
  /** Main data comes first; if not available, field is empty. No detail found means no entry. */
  types?: EventType[];
}

export interface RecentItem {
  id: string;
  county: string;
  name: string;
  address: string | null;
  city: string | null;
  /** San Francisco doesn't publish ZIP codes */
  postal_code?: string | null;
  /** Each yellow/red placard violation for this store in the last 90 days, newest first */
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
  /** Is event type being checked? The old version of server.py didn't have this. */
  types_checked?: boolean;
  /** This is all historical data, not just the last 90 days */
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
  /** Null if inspection checklist item does not match */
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
  /** Types of issues for yellow/red placard inspections; details not loaded yet */
  types?: EventType[];
  violations: Violation[] | null;
  report_url: string | null;
}

export interface Health {
  status: string;
  message: string | null;
  restaurant: { name?: string; address?: string; city?: string; postal_code?: string | null; county?: string; latitude?: number | null; longitude?: number | null } | null;
  inspections: Inspection[];
  /** Each yellow/red placard inspection found is more recent than inspections. Old server doesn't provide */
  events?: Pick<RecentEvent, 'date' | 'result' | 'types'>[];
  /** Coordinates are estimated from addresses. */
  approx?: boolean;
  /** Time when record was retrieved from official source */
  fetched_at?: string | null;
  /** Can't reach the official website. This is from previous records. */
  stale?: boolean;
  source_links: { date: string | null; kind: string; url: string }[];
}

export interface VisitedPlace {
  key: string;
  /** Users select restaurants from registered list with official IDs, no need to match by restaurant name. */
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
  /** Number of locations without a restaurant name */
  unresolved: number;
  places: VisitedPlace[];
}

/** Public info for a place ID. Name is empty and food is null if the location no longer exists. */
export interface PlaceName {
  name: string;
  address: string;
  food: boolean | null;
}

export interface NamesResult {
  names: Record<string, PlaceName>;
  errors: number;
  /** Reasons we can't drill down */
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
  /** Several yellow/red placards found, latest to oldest */
  events?: RecentEvent[];
  candidates?: Candidate[];
}

/** When names don't match, for restaurants at the same address or with the same name, let the user choose. */
export interface Candidate {
  id: string;
  name: string;
  address: string;
}

/** unavailable: service connection failed; refused: Esri rejected the key or quota exhausted. Neither
 * means the address doesn't exist. */
export type AddressStatus = 'ok' | 'unavailable' | 'refused';
export interface Suggestion { text: string; key: string }
export interface AddressHit { label: string; zip: string; lat: number; lng: number }
export interface AddressResult {
  status: AddressStatus;
  hits: AddressHit[];
}

export interface PlaceEvent {
  /** All detected types. The first one shown on the front card comes from the most recent inspection;
   * others stack behind. */
  types: EventType[];
  /** Each yellow/red placard inspection, newest to oldest */
  visits: { date: string | null; result: Kind; types: EventType[] }[];
  /** The icon and summary show the most recent inspection. When filtered by type, it shows one inspection
   * of that type. */
  date: string | null;
  /** Within 90 days inspected, no follow-up passed; icon has red light */
  live: boolean;
}

/** Same restaurant listed on both the list and map */
export interface Place {
  key: string;
  /** Official store ID; no ID means no details */
  id: string | null;
  name: string;
  where: string;
  /** Officially registered five-digit ZIP code. Leave blank if not available. */
  zip: string;
  /** Distance from location, e.g. '0.4 miles' */
  away?: string;
  county: string;
  lat: number | null;
  lng: number | null;
  approx: boolean;
  kind: Kind;
  /** Numbers in icons: official score, or estimated score with ≈ */
  badge: string;
  guess: boolean;
  /** Next inspection completed */
  passedOn: string | null;
  /** Currently passed, but recently had yellow/red placards */
  past: boolean;
  /** Placard color, e.g. 'Yellow Placard', shown as a small badge. No result shown as empty. */
  tag: string;
  /** Inspection date, score, etc. — one-line summary */
  summary: string;
  extra: string;
  warning: string;
  link: string;
  candidates: Candidate[];
  /** Not inspected yet, or last check failed—inspect individually in details. */
  ask?: 'first' | 'again';
  /** Only restaurants in event view have entries. */
  event?: PlaceEvent;
}

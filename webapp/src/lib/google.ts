/** Use the visitor's own key to query Google for restaurant names. The browser queries directly; the
 * key and location ID never pass through this server. Field definitions and 'is food service' rules
 * match tools/timeline-restaurants/timeline_restaurants.py. Update one, update the other. */
import { t } from './lang';
import type { NamesResult, PlaceName } from './types';

/** Everything is within Pro plan, don't add more expensive fields */
const FIELDS = 'displayName,formattedAddress,types,primaryType';
const WORKERS = 4;
const FOOD = new Set(['restaurant', 'meal_takeaway', 'meal_delivery', 'cafe', 'bakery', 'bar', 'coffee_shop', 'tea_house', 'dessert_shop', 'dessert_restaurant', 'food_court', 'fast_food_restaurant', 'dim_sum_restaurant', 'hot_pot_restaurant', 'noodle_shop', 'sandwich_shop', 'ice_cream_shop', 'juice_shop', 'donut_shop', 'bagel_shop', 'confectionery', 'chocolate_shop', 'candy_store', 'diner', 'bar_and_grill', 'pub', 'wine_bar', 'cafeteria', 'deli', 'brunch_restaurant', 'breakfast_restaurant', 'acai_shop', 'cat_cafe', 'dog_cafe']);

interface Raw { displayName?: { text?: string }; formattedAddress?: string; primaryType?: string; types?: string[] }

/** Commercial and supermarket types often include food services, so check primaryType first. */
export function isFood({ primaryType, types = [] }: Raw): boolean {
  return (primaryType ? [primaryType] : types).some((x) => FOOD.has(x) || x.endsWith('_restaurant'));
}

/** Paste from clipboard often includes spaces and newlines. Don't send anything that clearly isn't a
 * key; Google decides what's valid. */
export const cleanKey = (text: string) => /^[\w.-]{20,200}$/.exec(text.trim())?.[0] ?? '';

/** Error occurs at any location and doesn't improve with further questioning. */
class KeyError extends Error {}

function refusal(status: number, body: any): KeyError | null {
  const reason: string = body?.error?.details?.find((d: any) => d?.reason)?.reason ?? '';
  if (reason === 'API_KEY_INVALID') return new KeyError(t('Google 不认这个 key，请检查有没有复制完整。', 'Google does not accept this key. Check that you copied all of it.'));
  if (reason === 'SERVICE_DISABLED' || reason === 'API_KEY_SERVICE_BLOCKED') return new KeyError(t('这个 key 还不能用 Places API (New)。请在 Google Cloud 里启用它，并在 key 的 API 限制里允许它。', 'This key cannot use Places API (New) yet. Enable it in Google Cloud and allow it in the key’s API restrictions.'));
  if (reason === 'API_KEY_HTTP_REFERRER_BLOCKED') return new KeyError(t(`这个 key 不允许从本站使用。请在 key 的网站限制里加上 ${location.origin}/*`, `This key does not allow this site. Add ${location.origin}/* to its website restrictions.`));
  if (reason === 'BILLING_DISABLED') return new KeyError(t('这个 key 所在的 Google Cloud 项目没有开通结算。', 'Billing is not enabled for this key’s Google Cloud project.'));
  if (status === 429) return new KeyError(t('这个 key 的用量到上限了，请晚一点再试。', 'This key has reached its usage limit. Please try again later.'));
  if (status === 401 || status === 403) return new KeyError(t('Google 拒绝了这个 key，请检查它的限制和结算设置。', 'Google refused this key. Check its restrictions and billing.'));
  return null;
}

async function ask(id: string, key: string, signal?: AbortSignal): Promise<PlaceName | null> {
  const r = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(id)}?languageCode=en`, {
    headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELDS }, signal, credentials: 'omit', cache: 'no-store',
    referrerPolicy: 'origin', // key: when website limit applies, Google sees which website; only domain
  });
  const body = await r.json().catch(() => null);
  if (r.ok && body) return { name: body.displayName?.text ?? '', address: body.formattedAddress ?? '', food: isFood(body) };
  const refused = refusal(r.status, body);
  if (refused) throw refused;
  // Location no longer exists; asking again won't help.
  return r.status === 400 || r.status === 404 ? { name: '', address: '', food: null } : null;
}

/** Location ID -> Restaurant Name. Result stays in memory only: Google's terms prohibit long-term storage. */
export async function askNames(ids: string[], key: string, signal?: AbortSignal): Promise<NamesResult> {
  const names: NamesResult['names'] = {};
  const todo = [...ids];
  let errors = 0;
  let note: string | undefined;
  const worker = async () => {
    for (let id = todo.shift(); id !== undefined && errors < 3 && !note; id = todo.shift()) {
      const got = await ask(id, key, signal).catch((e) => {
        if (signal?.aborted) throw e;
        if (e instanceof KeyError) note = e.message; // Keep existing records as is
        return null;
      });
      if (got) names[id] = got;
      else if (!note) errors++;
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  return { names, errors, note };
}

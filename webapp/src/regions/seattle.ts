import { t } from '../lib/lang';
import { titles } from './seattle-titles';
import { chains, GONE, LANDMARKS, townLibraries } from './seattle-landmarks';
import { OFFICES } from './seattle-offices';

export { default as placesUrl } from '../data/seattle-places.json?url';
export { default as zipsUrl } from '../data/seattle-zips.json?url';

export const id = 'seattle';
export const rated: boolean = true;
export const closures: string = 'https://www.kingcounty.gov/closures';
export const quadrants: boolean = true;
export const storage = 'seattle:';

export const name = () => t('西雅图地区', 'the Seattle area');
export const title = () => t('西雅图餐厅卫生检查地图', 'Seattle restaurant inspection map');
export const heading = () => t('西雅图餐厅卫生检查', 'Seattle inspections');
export const state = 'WA';
export const hint = 'Seattle';

export const view: [[number, number], [number, number]] = [[-122.45, 47.45], [-122.05, 47.75]];
/** King County: south to Enumclaw, north to Bothell, east to Snoqualmie Pass */
export const area = { south: 47.05, north: 47.82, west: -122.6, east: -121 };

export const landmarks = { known: LANDMARKS, gone: GONE, chains, townLibraries };

export const offices = OFFICES;

export { titles };

export const covered = () => t(' King County ', 'King County');
export const sites = () => t(' King County 的官方网站', 'the King County site');
export const nothingFound = () => t('没有找到登记。可能登记的是公司名，可以改搜地址；新开的店也可能还没有公开记录。这里只能查 King County，不含 Everett、Tacoma 和 Bremerton 一带。', 'No registration found. It may be under a company name, so try the address. New places may not be published yet. Only King County is covered, not the areas around Everett, Tacoma and Bremerton.');
export const unregistered = () => t('可能登记的是公司名，或者不在 King County。可以按店名再找。', 'They may be registered under a company name, or be outside King County. You can search by name.');

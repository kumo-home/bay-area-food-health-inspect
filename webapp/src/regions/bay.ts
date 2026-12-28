import { t } from '../lib/lang';
import { OFFICES } from './bay-offices';
import { chains, GONE, LANDMARKS, townLibraries } from './bay-landmarks';

export { default as placesUrl } from '../data/places.json?url';
export { default as zipsUrl } from '../data/zips.json?url';

export const id = 'bay_area';
export const rated: boolean = false;
export const closures: string = '';
export const quadrants: boolean = false;
/** Empty: these keys were in use before there were regions. */
export const storage = '';

export const name = () => t('湾区', 'the Bay Area');
export const title = () => t('湾区餐厅卫生检查地图', 'Bay Area restaurant inspection map');
export const heading = () => t('湾区餐厅卫生检查', 'Bay Area inspections');
export const state = 'CA';
export const hint = 'Bay Area';

export const view: [[number, number], [number, number]] = [[-122.62, 37.2], [-121.75, 38.02]];
/** South to Gilroy, north to Santa Rosa / Napa, east to Livermore / Tracy */
export const area = { south: 36.95, north: 38.6, west: -123.1, east: -121.2 };

export const landmarks = { known: LANDMARKS, gone: GONE, chains, townLibraries };

export const offices = OFFICES;

export const titles = {}; // In data/violations.json

export const covered = () => t('六个县', 'six counties');
export const sites = () => t('六个县的官方网站', 'the six county sites');
export const nothingFound = () => t('没有找到登记。可能登记的是公司名，可以改搜地址；新开的店也可能还没有公开记录，Alameda 只公开查出过违规的店。Berkeley 和六个县以外的店这里查不到。', 'No registration found. It may be under a company name, so try the address. New places may not be published yet, and Alameda only publishes places with violations. Berkeley and places outside the six counties are not covered.');
export const unregistered = () => t('可能登记的是公司名，或者那个城市的检查不在公开数据里（例如 Berkeley）。可以按店名再找。', 'They may be registered under a company name, or the city’s inspections may not be in the public data (Berkeley, for example). You can search by name.');

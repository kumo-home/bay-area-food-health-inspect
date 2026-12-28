/** Every map this project builds. Each is its own build, chosen with the REGION environment variable.
 * vite.config.ts reads this file, so keep it free of imports. The path is also in server/regions.py and
 * vercel.json; test_cloud.py checks that they agree. id: the same as in the region's
 * own file. big: the county whose list of every shop is worth
 * downloading before the page's code has loaded. */
export const REGIONS = {
  bay: { id: 'bay_area', path: '/sf-bay-area/', title: '湾区餐厅卫生检查地图', big: '' },
  seattle: { id: 'seattle', path: '/seattle/', title: '西雅图餐厅卫生检查地图', big: 'king' },
};

/** Old links at the site root belong to this one. */
export const DEFAULT: keyof typeof REGIONS = 'bay';

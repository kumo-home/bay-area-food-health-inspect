// vite.config.ts reads this file too, so keep it free of imports.

/** Update the API version in this web page to match the one in server.py's API_VERSION. */
export const API_VERSION = 12;

/** With version, after upgrade you'll no longer get old-format lists from CDN */
export const recentPath = (county: string) => `/api/recent?county=${county}&v=${API_VERSION}`;

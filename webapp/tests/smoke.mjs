/**
 * Open the built maps in a real Chrome with fictional data: the list appears, a shop opens, and no
 * script fails. Unit tests cannot see a page that renders blank. Run `npm run build` first.
 *
 *   npm run smoke                 uses the Chrome installed on this computer
 *
 * Every other site is blocked, so no county, map or address service is contacted.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const SERVER = fileURLToPath(new URL('../server/server.py', import.meta.url));
const DESKTOP = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
// Fictional shops from webapp/server/demo.py.
const PAGES = [
  { path: '/sf-bay-area/', shop: '示例火锅', locale: 'zh-CN', view: DESKTOP },
  { path: '/sf-bay-area/', shop: '示例火锅', locale: 'en-US', view: PHONE },
  { path: '/seattle/', shop: '示例河粉', locale: 'zh-CN', view: PHONE },
  { path: '/seattle/', shop: '示例河粉', locale: 'en-US', view: DESKTOP },
  { path: '/', locale: 'zh-CN', view: DESKTOP },
];
const WAIT = 15_000;

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

async function up(url) {
  for (let i = 0; i < 100; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('The demo server did not start.');
}

async function visit(browser, base, { path, shop, locale, view }) {
  const context = await browser.newContext({ ...view, locale });
  const errors = [];
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route((url) => url.origin !== base, (route) => route.abort());
    page.on('response', (r) => r.status() >= 400 && errors.push(`HTTP ${r.status()} ${new URL(r.url()).pathname}`));
    await page.goto(base + path);
    if (shop) {
      await page.locator('canvas').first().waitFor();
      await page.getByText(shop, { exact: true }).first().click();
      await page.waitForURL(/[?&]shop=/);
      await page.getByRole('heading', { name: shop }).first().waitFor();
    } else {
      await page.getByRole('heading', { level: 1 }).first().waitFor();
    }
    await page.waitForTimeout(500); // Let effects that follow the opening run.
  } catch (e) {
    errors.push(e.message.split('\n')[0]);
  } finally {
    await context.close();
  }
  return errors;
}

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.env.PYTHON ?? 'python3', [SERVER, '--demo', '--no-open', '--port', String(port)], { stdio: 'ignore' });
let browser;
let failed = false;
try {
  await up(`${base}/api/meta`);
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'], chromiumSandbox: !process.env.CI });
  for (const target of PAGES) {
    const errors = await visit(browser, base, target);
    failed ||= errors.length > 0;
    const name = `${target.path} ${target.locale} ${target.view === PHONE ? 'phone' : 'desktop'}`;
    console.log(errors.length ? `FAILED ${name}\n  ${errors.join('\n  ')}` : `ok ${name}`);
  }
} finally {
  await browser?.close();
  server.kill();
}
process.exitCode = failed ? 1 : 0;

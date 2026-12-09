// The overlay's window shows only its own page (see 'overlay window' in
// main.js) and the IPC channels answer only that page (see 'IPC').
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { launch, startServer, site, list } = require('./helpers');

let server;
test.beforeAll(async () => { server = await startServer(); });
test.afterAll(async () => { await server.close(); });

let o;
test.afterEach(async () => { await o?.close(); o = null; });

const PRELOAD = path.join(__dirname, '..', '..', 'preload.js');
const logText = () => fs.readFileSync(path.join(o.dir, 'overlay.log'), 'utf8');
const windowCount = () => o.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);

test('the overlay page cannot be navigated away nor open windows', async () => {
  o = await launch();
  const { page } = o;
  const start = page.url();
  expect(start).toMatch(/\/index\.html$/);

  await page.evaluate((url) => { location.href = url; }, server.url('/Elsewhere'));
  await expect.poll(logText).toContain('overlay page: navigation blocked');
  expect(page.url()).toBe(start);
  // The page still works and still reaches the main process.
  const state = await page.evaluate(() => window.overlay.loadState());
  expect(state.version).toBeTruthy();

  expect(await page.evaluate((url) => window.open(url), server.url('/Popup'))).toBeNull();
  await expect.poll(logText).toContain('overlay page: new window blocked');
  expect(await windowCount()).toBe(1);

  // A "#" link of the page changes only the fragment: still the overlay page.
  await page.evaluate(() => { location.hash = 'x'; });
  expect((await page.evaluate(() => window.overlay.loadState())).version).toBeTruthy();
});

test('another page with the bridge is refused by every channel', async () => {
  const a = site(server.url('/Kept'), 'Kept');
  o = await launch({ prefs: { lists: [list(null, [a])] } });
  const before = o.savedPrefs().lists;

  const result = await o.app.evaluate(async ({ BrowserWindow }, { url, preload }) => {
    const w = new BrowserWindow({ show: false, webPreferences: { preload } });
    await w.loadURL(url);
    const r = await w.webContents.executeJavaScript(`(async () => {
      const outcome = (p) => p.then(() => 'answered', () => 'refused');
      return {
        bridge: typeof window.overlay,
        load: await outcome(window.overlay.loadState()),
        save: await outcome(window.overlay.saveLists([])),
        cookies: await outcome(window.overlay.clearCookies('example.com')),
      };
    })()`);
    await w.webContents.executeJavaScript(`window.overlay.logAction('from another page')`);
    await new Promise((resolve) => setTimeout(resolve, 200));
    w.destroy();
    return r;
  }, { url: server.url('/Foreign'), preload: PRELOAD });

  expect(result).toEqual({ bridge: 'object', load: 'refused', save: 'refused', cookies: 'refused' });
  expect(o.savedPrefs().lists).toEqual(before);
  await expect.poll(logText).toContain('ipc: lists:save refused, not from the overlay page');
  expect(logText()).toContain('ipc: log:action refused, not from the overlay page');
  expect(logText()).not.toContain('from another page');
  // The overlay page itself is still answered.
  expect((await o.page.evaluate(() => window.overlay.loadState())).lists).toEqual(before);
});

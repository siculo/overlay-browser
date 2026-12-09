// The site pages' webviews (see 'site pages: webviews and navigation' in
// main.js): always the options of a plain web page, only http(s)
// addresses, never navigating to local files.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { test, expect } = require('@playwright/test');
const { launch, startServer, site, list } = require('./helpers');

let server;
test.beforeAll(async () => { server = await startServer(); });
test.afterAll(async () => { await server.close(); });

let o;
test.afterEach(async () => { await o?.close(); o = null; });

const logText = () => fs.readFileSync(path.join(o.dir, 'overlay.log'), 'utf8');
const webviewUrls = () => o.app.evaluate(({ webContents }) =>
  webContents.getAllWebContents().filter((w) => w.getType() === 'webview').map((w) => w.getURL()));

// Adds to the overlay's page a <webview> with the given attributes, as
// a script of the page could.
const addWebview = (attributes) => o.page.evaluate((attrs) => {
  const wv = document.createElement('webview');
  for (const [k, v] of Object.entries(attrs)) wv.setAttribute(k, v);
  document.body.append(wv);
}, attributes);

test('a webview gets no preload nor Node, whatever its attributes', async () => {
  o = await launch();
  const preload = path.join(o.dir, 'injected-preload.js');
  fs.writeFileSync(preload, "require('electron').contextBridge.exposeInMainWorld('injected', true);");
  const url = server.url('/Injected');
  await addWebview({ src: url, preload: pathToFileURL(preload).href, nodeintegration: '', webpreferences: 'contextIsolation=no, sandbox=no' });
  const seen = await o.inSite(url, () => ({ injected: typeof window.injected, require: typeof require, process: typeof process }));
  expect(seen).toEqual({ injected: 'undefined', require: 'undefined', process: 'undefined' });
});

test('a webview on a local address is refused', async () => {
  o = await launch();
  await addWebview({ src: pathToFileURL(path.join(o.dir, 'prefs.json')).href });
  await expect.poll(logText).toContain('site page: webview refused (not an http(s) address)');
  expect(await webviewUrls()).toEqual([]);
});

// Chromium already refuses a script's navigation from a web page to a
// file: (will-navigate is not even emitted); a file dropped on the page is
// let through, and a drop cannot be simulated. The navigation is
// therefore announced to the page's webContents as Chromium would, to
// check what the app's handler does with it.
test('a site page does not navigate to a local file', async () => {
  const url = server.url('/Start');
  o = await launch({ prefs: { lists: [list(null, [site(url, 'Start')])] } });
  await o.page.locator('#tabs .tab').first().click();
  await o.inSite(url, () => true);
  const prevented = await o.app.evaluate(({ webContents }, { prefix, targets }) => {
    const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview' && w.getURL().startsWith(prefix));
    return targets.map((target) => {
      let blocked = false;
      wc.emit('will-navigate', { preventDefault: () => { blocked = true; } }, target);
      return blocked;
    });
  }, { prefix: url, targets: [pathToFileURL(path.join(o.dir, 'prefs.json')).href, 'view-source:' + url, server.url('/Next'), 'steam://run/1'] });
  expect(prevented).toEqual([true, true, false, false]);
  await expect.poll(logText).toContain('site page: navigation to a local address blocked');
});

// Titles and favicons downloaded by the main process (fetchTitle,
// fetchIcon in main.js): http(s) only, and never more than their limit
// read. A server of its own, which counts what it actually sends.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { pathToFileURL } = require('url');
const { test, expect } = require('@playwright/test');
const { launch } = require('./helpers');

const MB = 1024 * 1024;
const HUGE = 50 * MB;
let server;
let base;
let sent = 0;   // bytes of /huge actually written before the client stopped
const cookies = {}; // the Cookie header each path received last

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    cookies[req.url] = req.headers.cookie ?? '';
    if (req.url === '/page') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<!doctype html><title>Titled</title>');
    } else if (req.url === '/huge') {
      // A page of 50 MB, written as fast as the client reads it.
      res.writeHead(200, { 'Content-Type': 'text/html' });
      sent = 0;
      const chunk = Buffer.alloc(64 * 1024, 'x');
      res.write('<!doctype html><title>Huge</title><body>');
      const pump = () => {
        while (sent < HUGE && !res.destroyed) {
          sent += chunk.length;
          if (!res.write(chunk)) return res.once('drain', pump);
        }
        if (!res.destroyed) res.end();
      };
      pump();
    } else if (req.url === '/icon.png' || req.url === '/big.png') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(Buffer.alloc(req.url === '/big.png' ? 2 * MB : 100, 1));
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); });

let o;
test.afterEach(async () => { await o?.close(); o = null; });

const call = (name, url) => o.page.evaluate(({ name, url }) => window.overlay[name](url), { name, url });

test('titles and favicons are read from http(s) addresses only', async () => {
  o = await launch();
  // A local page with a title, and a local image.
  fs.writeFileSync(path.join(o.dir, 'local.html'), '<!doctype html><title>Local</title>');
  fs.writeFileSync(path.join(o.dir, 'local.png'), Buffer.alloc(100, 1));
  expect(await call('fetchTitle', pathToFileURL(path.join(o.dir, 'local.html')).href)).toBeNull();
  expect(await call('fetchIcon', pathToFileURL(path.join(o.dir, 'local.png')).href)).toBeNull();
  expect(await call('fetchTitle', `${base}/page`)).toBe('Titled');
  expect(await call('fetchIcon', `${base}/icon.png`)).toMatch(/^data:image\/png;base64,/);
});

test('a huge page or favicon is not downloaded whole', async () => {
  o = await launch();
  expect(await call('fetchTitle', `${base}/huge`)).toBe('Huge');
  // Some megabytes may be in the buffers when the request is cancelled.
  await expect.poll(() => sent).toBeLessThan(HUGE / 2);
  expect(await call('fetchIcon', `${base}/big.png`)).toBeNull();
});

// The title of a site being added is read without the user's cookies (the
// site is not open yet); the favicon, of a page already open, with them.
test('titles are read without the cookies of the site pages, favicons with them', async () => {
  o = await launch();
  await o.app.evaluate(({ session }, url) => session.defaultSession.cookies.set({ url, name: 'login', value: 'secret' }), base);
  expect(await call('fetchTitle', `${base}/page`)).toBe('Titled');
  expect(cookies['/page']).toBe('');
  expect(await call('fetchIcon', `${base}/icon.png`)).toMatch(/^data:image\/png;base64,/);
  expect(cookies['/icon.png']).toBe('login=secret');
});

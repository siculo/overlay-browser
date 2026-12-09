const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { userDataDir, seedDevData } = require('../../data-dir');

test('userDataDir: packages, development and tests have their own folder', () => {
  const appData = path.join('/home', 'u', '.config');
  assert.equal(userDataDir({ appData, packaged: true }), path.join(appData, 'overlay-browser'));
  assert.equal(userDataDir({ appData, packaged: false }), path.join(appData, 'overlay-browser-dev'));
  assert.equal(userDataDir({ appData, packaged: false, testDir: 'tmp/t1' }), path.resolve('tmp/t1'));
  assert.equal(userDataDir({ appData, packaged: true, testDir: 'tmp/t1' }), path.resolve('tmp/t1'));
});

test('seedDevData: only prefs.json, only the first time', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-datadir-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const real = path.join(root, 'overlay-browser');
  const dev = path.join(root, 'overlay-browser-dev');
  fs.mkdirSync(real);
  fs.writeFileSync(path.join(real, 'prefs.json'), '{"lists":[]}');
  fs.writeFileSync(path.join(real, 'Cookies'), 'cookies');

  assert.equal(seedDevData(dev, real), true);
  assert.deepEqual(fs.readdirSync(dev), ['prefs.json']);
  assert.equal(fs.readFileSync(path.join(dev, 'prefs.json'), 'utf8'), '{"lists":[]}');

  // Afterwards the folders are independent.
  fs.writeFileSync(path.join(dev, 'prefs.json'), '{"lists":[1]}');
  fs.writeFileSync(path.join(real, 'prefs.json'), '{"lists":[2]}');
  assert.equal(seedDevData(dev, real), false);
  assert.equal(fs.readFileSync(path.join(dev, 'prefs.json'), 'utf8'), '{"lists":[1]}');
});

test('seedDevData: without a packaged app installed, an empty folder', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-datadir-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dev = path.join(root, 'overlay-browser-dev');
  assert.equal(seedDevData(dev, path.join(root, 'overlay-browser')), false);
  assert.deepEqual(fs.readdirSync(dev), []);
});

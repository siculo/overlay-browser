const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { listSources, readSource, readHtmlFile, parseHtml, toHtml, errorReason } = require('../../bookmarks');

const tmpDir = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const write = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
};

// ---------- HTML ----------

const NETSCAPE = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1" PERSONAL_TOOLBAR_FOLDER="true">Toolbar</H3>
    <DL><p>
        <DT><A HREF="https://wiki.example.com/" ADD_DATE="1">Wiki &amp; more</A>
        <DT><A HREF="javascript:alert(1)">Bookmarklet</A>
        <DT><H3>Nested</H3>
        <DL><p>
            <DT><A HREF='http://calc.example.org/x?a=1&amp;b=2'>Calc</A>
        </DL><p>
        <DT><H3>Empty</H3>
        <DL><p>
            <DT><A HREF="file:///etc/passwd">Local</A>
        </DL><p>
    </DL><p>
    <DT><A HREF=https://loose.example.net>&#x4E2D;&#25991; &lt;b&gt;</A>
</DL><p>
`;

test('parseHtml: folders, toolbar root, entities, only web addresses, empty folders dropped', () => {
  assert.deepEqual(parseHtml(NETSCAPE), [
    {
      title: 'Toolbar', root: 'bar', children: [
        { title: 'Wiki & more', url: 'https://wiki.example.com/' },
        { title: 'Nested', children: [{ title: 'Calc', url: 'http://calc.example.org/x?a=1&b=2' }] },
      ],
    },
    { title: '中文 <b>', url: 'https://loose.example.net' },
  ]);
});

test('parseHtml: garbage gives an empty tree', () => {
  assert.deepEqual(parseHtml(''), []);
  assert.deepEqual(parseHtml('<html><body>no bookmarks</body></html>'), []);
  assert.deepEqual(parseHtml('</DL></DL><A HREF="https://a.example">A</A>'), [{ title: 'A', url: 'https://a.example' }]);
});

test('toHtml: null when there is nothing to export', () => {
  assert.equal(toHtml(null), null);
  assert.equal(toHtml([]), null);
  assert.equal(toHtml([{ title: 'L', sites: [{ title: 'x', url: 'ftp://x' }] }]), null);
});

test('toHtml -> parseHtml round trip, escaping, non-web sites skipped', () => {
  const html = toHtml([
    { title: 'General', sites: [{ title: 'A "quoted" <site>', url: 'https://a.example/?q=1&r=2' }, { title: '', url: 'http://b.example/' }] },
    { title: 'Empty', sites: [] },
    { title: 'Game & Co', sites: [{ title: 'Bad', url: 'javascript:0' }, { title: 'Wiki', url: 'https://w.example/' }] },
    null,
  ]);
  assert.match(html, /^<!DOCTYPE NETSCAPE-Bookmark-file-1>/);
  assert.deepEqual(parseHtml(html), [
    {
      title: 'General', children: [
        { title: 'A "quoted" <site>', url: 'https://a.example/?q=1&r=2' },
        { title: 'http://b.example/', url: 'http://b.example/' },
      ],
    },
    { title: 'Game & Co', children: [{ title: 'Wiki', url: 'https://w.example/' }] },
  ]);
});

test('readHtmlFile reads a file from disk', (t) => {
  const file = path.join(tmpDir(t), 'b.html');
  write(file, NETSCAPE);
  assert.deepEqual(readHtmlFile(file), parseHtml(NETSCAPE));
});

// ---------- Chromium ----------

const chromiumBookmarks = (name) => ({
  roots: {
    bookmark_bar: { type: 'folder', name: 'Bar', children: [{ type: 'url', name: name, url: 'https://bar.example/' }] },
    other: { type: 'folder', name: 'Other', children: [
      { type: 'folder', name: 'Sub', children: [{ type: 'url', name: 'S', url: 'https://sub.example/' }] },
      { type: 'url', name: 'Chrome page', url: 'chrome://settings' },
    ] },
    synced: { type: 'folder', name: 'Mobile', children: [] },
    custom_root: {
      speedDial: { type: 'folder', name: 'Speed Dials', children: [{ type: 'url', name: 'Dial', url: 'https://dial.example/' }] },
      trash: { type: 'folder', name: 'Trash', children: [{ type: 'url', name: 'T', url: 'https://trash.example/' }] },
    },
  },
});

test('Chromium: profiles named from Local State, Default first, bookmarks read', (t) => {
  const dir = tmpDir(t);
  const chrome = path.join(dir, 'chrome');
  write(path.join(chrome, 'Local State'), { profile: { info_cache: { Default: { name: 'Personal' }, 'Profile 2': { name: 'Work' } } } });
  write(path.join(chrome, 'Profile 10', 'Bookmarks'), chromiumBookmarks('p10'));
  write(path.join(chrome, 'Profile 2', 'Bookmarks'), chromiumBookmarks('p2'));
  write(path.join(chrome, 'Default', 'Bookmarks'), chromiumBookmarks('def'));
  fs.mkdirSync(path.join(chrome, 'Profile 3'));            // no bookmarks: skipped
  write(path.join(chrome, 'System Profile', 'Bookmarks'), chromiumBookmarks('sys')); // not a user profile

  const { sources, denied } = listSources([
    { browser: 'Chrome', engine: 'chromium', dir: chrome },
    { browser: 'Missing', engine: 'chromium', dir: path.join(dir, 'nope') },
  ]);
  assert.deepEqual(denied, []);
  assert.deepEqual(sources.map((s) => [s.id, s.browser, s.profile]), [
    ['0', 'Chrome', 'Personal'], ['1', 'Chrome', 'Work'], ['2', 'Chrome', 'Profile 10'],
  ]);
  assert.deepEqual(readSource(sources[0]), [
    { title: 'Bar', root: 'bar', children: [{ title: 'def', url: 'https://bar.example/' }] },
    { title: 'Other', root: 'other', children: [{ title: 'Sub', children: [{ title: 'S', url: 'https://sub.example/' }] }] },
    { title: 'Speed Dials', children: [{ title: 'Dial', url: 'https://dial.example/' }] },
  ]);
});

test('Chromium: account bookmarks (AccountBookmarks) read with the profile\'s own, also alone', (t) => {
  const dir = tmpDir(t);
  const chrome = path.join(dir, 'chrome');
  const account = (name) => ({ roots: {
    bookmark_bar: { type: 'folder', name: 'Bar', children: [{ type: 'url', name, url: 'https://account.example/' }] },
    other: { type: 'folder', name: 'Other', children: [] },
  } });
  write(path.join(chrome, 'Default', 'Bookmarks'), chromiumBookmarks('def'));
  write(path.join(chrome, 'Default', 'AccountBookmarks'), account('acc'));
  write(path.join(chrome, 'Default', 'EncryptedBookmarks2'), 'v20...');
  write(path.join(chrome, 'Profile 1', 'AccountBookmarks'), account('only'));

  const { sources, empty } = listSources([{ browser: 'Chrome', engine: 'chromium', dir: chrome }]);
  assert.deepEqual(empty, []);
  assert.deepEqual(sources.map((s) => [s.profile, path.relative(chrome, s.file)]), [
    ['Default', path.join('Default', 'Bookmarks')], ['Profile 1', path.join('Profile 1', 'Bookmarks')],
  ]);
  // The account's first, in the same top folders.
  assert.deepEqual(readSource(sources[0]), [
    { title: 'Bar', root: 'bar', children: [
      { title: 'acc', url: 'https://account.example/' }, { title: 'def', url: 'https://bar.example/' },
    ] },
    { title: 'Other', root: 'other', children: [{ title: 'Sub', children: [{ title: 'S', url: 'https://sub.example/' }] }] },
    { title: 'Speed Dials', children: [{ title: 'Dial', url: 'https://dial.example/' }] },
  ]);
  assert.deepEqual(readSource(sources[1]), [
    { title: 'Bar', root: 'bar', children: [{ title: 'only', url: 'https://account.example/' }] },
  ]);
  // Both files gone since the list was made: the error of the missing file.
  fs.rmSync(path.join(chrome, 'Profile 1'), { recursive: true });
  assert.throws(() => readSource(sources[1]), { code: 'ENOENT' });
});

test('Chromium: profiles with only encrypted bookmarks are reported as such', (t) => {
  const dir = tmpDir(t);
  write(path.join(dir, 'chrome', 'Default', 'EncryptedBookmarks2'), 'v20...');
  write(path.join(dir, 'chrome', 'Profile 1', 'EncryptedAccountBookmarks2'), 'v20...');
  const { sources, empty } = listSources([{ browser: 'Chrome', engine: 'chromium', dir: path.join(dir, 'chrome') }]);
  assert.deepEqual(sources, []);
  assert.deepEqual(empty, [{ browser: 'Chrome', install: null, reason: 'only encrypted bookmarks' }]);
});

test('Chromium: profile folders with other names from Local State; notes on profiles and files', (t) => {
  const dir = tmpDir(t);
  const chrome = path.join(dir, 'chrome');
  write(path.join(chrome, 'Local State'), { profile: { info_cache: {
    Default: { name: 'Personal' },
    'Profile 1': { name: 'Gone' },        // listed, no folder
    Gaming: { name: 'Games' },            // created with --profile-directory
    '../outside': { name: 'Bad' },        // not a folder name: never used
  } } });
  write(path.join(chrome, 'Default', 'Bookmarks'), chromiumBookmarks('def'));
  write(path.join(chrome, 'Default', 'EncryptedBookmarks2'), 'v20 encrypted');
  write(path.join(chrome, 'Default', 'AccountBookmarks'), '{ not json');
  write(path.join(chrome, 'Gaming', 'Bookmarks'), chromiumBookmarks('game'));
  write(path.join(chrome, 'Profile 4', 'EncryptedBookmarks2'), 'v11...');
  write(path.join(dir, 'outside', 'Bookmarks'), chromiumBookmarks('out'));
  // A plain file no longer updated: older than its encrypted copy.
  const old = new Date(Date.now() - 3600 * 1000);
  fs.utimesSync(path.join(chrome, 'Default', 'Bookmarks'), old, old);

  const { sources, notes, empty } = listSources([{ browser: 'Chrome', engine: 'chromium', dir: chrome }]);
  assert.deepEqual(sources.map((s) => s.profile), ['Personal', 'Games']);
  assert.deepEqual(empty, []);
  assert.deepEqual(notes.map((n) => n.note), [
    'Local State: 4 profiles, 1 in folders with other names, 2 without folder',
    'profile 1 of 3: AccountBookmarks, Bookmarks, EncryptedBookmarks2 (v20)',
    'profile 1 of 3: Bookmarks older than EncryptedBookmarks2',
    'profile 1 of 3: AccountBookmarks cannot be read (invalid JSON)',
    'profile 2 of 3: EncryptedBookmarks2 (v11)',
    'profile 3 of 3: Bookmarks',
  ]);
  assert.ok(notes.every((n) => n.browser === 'Chrome' && n.install === null));
});

test('Chromium: notes without Local State, or when it cannot be read', (t) => {
  const dir = tmpDir(t);
  fs.mkdirSync(path.join(dir, 'a', 'Default'), { recursive: true });
  write(path.join(dir, 'b', 'Local State'), 'garbage');
  const { notes } = listSources([
    { browser: 'A', engine: 'chromium', dir: path.join(dir, 'a') },
    { browser: 'B', engine: 'chromium', dir: path.join(dir, 'b') },
  ]);
  assert.deepEqual(notes.map((n) => `${n.browser}: ${n.note}`), [
    'A: no Local State',
    'A: profile 1 of 1: no bookmark files',
    'B: Local State cannot be read (invalid JSON)',
  ]);
});

test('listSources: browsers without any data folder, with or without their program', (t) => {
  const dir = tmpDir(t);
  write(path.join(dir, 'chrome.exe'), '');
  write(path.join(dir, 'edge', 'Default', 'Bookmarks'), chromiumBookmarks('e'));
  const { missing } = listSources([
    { browser: 'Edge', engine: 'chromium', dir: path.join(dir, 'edge'), programs: [path.join(dir, 'msedge.exe')] },
    { browser: 'Chrome', engine: 'chromium', dir: path.join(dir, 'chrome'), programs: [path.join(dir, 'none.exe')] },
    { browser: 'Chrome', engine: 'chromium', dir: path.join(dir, 'chrome-flatpak'), install: 'Flatpak', programs: [path.join(dir, 'chrome.exe')] },
    { browser: 'brave', engine: 'chromium', dir: path.join(dir, 'brave') },
    { browser: 'Firefox', engine: 'firefox', dir: path.join(dir, 'ff', '*') },
  ]);
  assert.deepEqual(missing, [
    { browser: 'brave', program: false },
    { browser: 'Chrome', program: true },
    { browser: 'Firefox', program: false },
  ]);
});

test('errorReason: no paths nor file contents', () => {
  let jsonErr;
  try { JSON.parse('{"secret": https://private.example/'); } catch (err) { jsonErr = err; }
  assert.equal(errorReason(jsonErr), 'invalid JSON');
  const fsErr = Object.assign(new Error("ENOENT: no such file or directory, open 'C:\\Users\\me\\Bookmarks'"), { code: 'ENOENT' });
  assert.equal(errorReason(fsErr), 'ENOENT');
  assert.equal(errorReason(Object.assign(new Error('x'), { code: 'ERR_SQLITE_ERROR', errstr: 'database is locked' })),
    'ERR_SQLITE_ERROR (database is locked)');
});

test('Chromium: single-profile folder (old Opera), one profile has no name', (t) => {
  const dir = tmpDir(t);
  write(path.join(dir, 'opera', 'Bookmarks'), chromiumBookmarks('o'));
  const { sources } = listSources([{ browser: 'Opera', engine: 'chromium', dir: path.join(dir, 'opera') }]);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].profile, null);
});

test('listSources: browsers sorted by name, unknown engines ignored', (t) => {
  const dir = tmpDir(t);
  for (const b of ['vivaldi', 'brave', 'edge']) write(path.join(dir, b, 'Default', 'Bookmarks'), chromiumBookmarks(b));
  const { sources } = listSources([
    { browser: 'Vivaldi', engine: 'chromium', dir: path.join(dir, 'vivaldi') },
    { browser: 'brave', engine: 'chromium', dir: path.join(dir, 'brave') },
    { browser: 'Edge', engine: 'chromium', dir: path.join(dir, 'edge') },
    { browser: 'Other', engine: 'safari', dir },
  ]);
  assert.deepEqual(sources.map((s) => s.browser), ['brave', 'Edge', 'Vivaldi']);
});

// ---------- Firefox ----------

function makePlaces(file) {
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT);
    CREATE TABLE moz_bookmarks (id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, position INTEGER, title TEXT, guid TEXT);
    INSERT INTO moz_places VALUES (1, 'https://fx-bar.example/'), (2, 'https://fx-menu.example/'), (3, 'place:sort=8'), (4, 'https://fx-sub.example/');
    INSERT INTO moz_bookmarks VALUES
      (1, 2, NULL, 0, 0, '', 'root________'),
      (2, 2, NULL, 1, 0, 'menu', 'menu________'),
      (3, 2, NULL, 1, 1, 'toolbar', 'toolbar_____'),
      (4, 2, NULL, 1, 2, 'unfiled', 'unfiled_____'),
      (10, 1, 1, 3, 1, 'Bar site', 'a1'),
      (11, 3, NULL, 3, 0, NULL, 'a2'),
      (12, 2, NULL, 3, 2, 'Folder', 'a3'),
      (13, 1, 4, 12, 0, 'Sub site', 'a4'),
      (14, 1, 2, 2, 0, 'Menu site', 'a5'),
      (15, 1, 3, 4, 0, 'Smart', 'a6');
  `);
  db.close();
}

test('Firefox: profiles.ini, relative and absolute paths, places.sqlite read', (t) => {
  const dir = tmpDir(t);
  const ff = path.join(dir, 'firefox');
  const abs = path.join(dir, 'elsewhere', 'abs.profile');
  makePlaces(path.join(ff, 'Profiles', 'rel.default', 'places.sqlite'));
  makePlaces(path.join(abs, 'places.sqlite'));
  write(path.join(ff, 'profiles.ini'), [
    '[General]', 'StartWithLastProfile=1', '',
    '[Profile0]', 'Name=default', 'IsRelative=1', 'Path=Profiles/rel.default', '',
    '[Profile1]', 'Name=other', 'IsRelative=0', `Path=${abs}`, '',
    '[Profile2]', 'Name=gone', 'IsRelative=1', 'Path=Profiles/missing', '',
    '[Install123]', 'Default=Profiles/rel.default', '',
  ].join('\r\n'));

  const { sources } = listSources([{ browser: 'Firefox', engine: 'firefox', dir: ff }]);
  assert.deepEqual(sources.map((s) => s.profile), ['default', 'other']);
  const expected = [
    { title: 'toolbar', root: 'bar', children: [
      { title: 'Bar site', url: 'https://fx-bar.example/' },
      { title: 'Folder', children: [{ title: 'Sub site', url: 'https://fx-sub.example/' }] },
    ] },
    { title: 'menu', root: 'menu', children: [{ title: 'Menu site', url: 'https://fx-menu.example/' }] },
  ];
  assert.deepEqual(readSource(sources[0]), expected);
  assert.deepEqual(readSource(sources[1]), expected);
});

test('Firefox: Microsoft Store folders matched with "*", case ignored, each a source', (t) => {
  const dir = tmpDir(t);
  const pkg = (name) => path.join(dir, 'Packages', name, 'LocalCache', 'Roaming', 'Mozilla', 'Firefox');
  for (const name of ['Mozilla.Firefox_n80bbvh6b1yt2', 'mozilla.firefox_other']) {
    makePlaces(path.join(pkg(name), 'Profiles', 'x.default-release', 'places.sqlite'));
    write(path.join(pkg(name), 'profiles.ini'), '[Profile0]\nName=default-release\nIsRelative=1\nPath=Profiles/x.default-release\n');
  }
  write(path.join(dir, 'Packages', 'Mozilla.FirefoxBeta_x', 'LocalCache', 'Roaming', 'Mozilla', 'Firefox', 'profiles.ini'), '');
  write(path.join(dir, 'Packages', 'Mozilla.Firefox_file'), 'not a folder');

  const { sources, empty } = listSources([
    { browser: 'Firefox', engine: 'firefox', dir: path.join(dir, 'Packages', 'Mozilla.Firefox_*', 'LocalCache', 'Roaming', 'Mozilla', 'Firefox'), install: 'Microsoft Store' },
    { browser: 'Missing', engine: 'firefox', dir: path.join(dir, 'Nope', 'Mozilla.Firefox_*', 'Firefox') },
  ]);
  assert.deepEqual(sources.map((s) => s.file).sort(), [
    path.join(pkg('Mozilla.Firefox_n80bbvh6b1yt2'), 'Profiles', 'x.default-release', 'places.sqlite'),
    path.join(pkg('mozilla.firefox_other'), 'Profiles', 'x.default-release', 'places.sqlite'),
  ].sort());
  assert.deepEqual(sources.map((s) => s.profile), ['default-release', 'default-release']);
  assert.deepEqual(empty, []);
  assert.equal(readSource(sources[0])[0].root, 'bar');
});

test('listSources: a profile listed by two installations is one source', (t) => {
  const dir = tmpDir(t);
  const profile = path.join(dir, 'shared.profile');
  makePlaces(path.join(profile, 'places.sqlite'));
  for (const ff of ['a', 'b']) write(path.join(dir, ff, 'profiles.ini'), `[Profile0]\nName=shared\nIsRelative=0\nPath=${profile}\n`);
  const { sources } = listSources([
    { browser: 'Firefox', engine: 'firefox', dir: path.join(dir, 'a') },
    { browser: 'Firefox', engine: 'firefox', dir: path.join(dir, 'b') },
  ]);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].profile, null);
});

test('listSources: data folders without bookmarks are reported with the reason', (t) => {
  const dir = tmpDir(t);
  fs.mkdirSync(path.join(dir, 'noini'));
  write(path.join(dir, 'nosection', 'profiles.ini'), '[General]\nStartWithLastProfile=1\n');
  write(path.join(dir, 'noplaces', 'profiles.ini'), '[Profile0]\nName=p\nIsRelative=1\nPath=Profiles/p\n');
  fs.mkdirSync(path.join(dir, 'edge', 'Default'), { recursive: true });
  const { sources, empty } = listSources([
    { browser: 'Firefox', engine: 'firefox', dir: path.join(dir, 'noini') },
    { browser: 'Firefox', engine: 'firefox', dir: path.join(dir, 'nosection'), install: 'Microsoft Store' },
    { browser: 'Zen', engine: 'firefox', dir: path.join(dir, 'noplaces') },
    { browser: 'Edge', engine: 'chromium', dir: path.join(dir, 'edge') },
    { browser: 'Missing', engine: 'firefox', dir: path.join(dir, 'nope') },
  ]);
  assert.deepEqual(sources, []);
  assert.deepEqual(empty, [
    { browser: 'Firefox', install: null, reason: 'no profiles.ini' },
    { browser: 'Firefox', install: 'Microsoft Store', reason: 'no profile in profiles.ini' },
    { browser: 'Zen', install: null, reason: 'no profile with places.sqlite' },
    { browser: 'Edge', install: null, reason: 'no profile with Bookmarks' },
  ]);
});

// ---------- Firefox profile groups ----------

// A profile group's database, as Firefox's profile manager writes it.
function makeGroup(file, profiles) {
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE Profiles (id INTEGER NOT NULL, path TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    avatar TEXT NOT NULL, themeId TEXT NOT NULL, themeFg TEXT NOT NULL, themeBg TEXT NOT NULL, PRIMARY KEY(id))`);
  const insert = db.prepare("INSERT INTO Profiles VALUES (?, ?, ?, '', '', '', '')");
  profiles.forEach(([p, name], i) => insert.run(i + 1, p, name));
  return db;
}

test('Firefox: the profiles of a profile group, only in its database, named as there', (t) => {
  const dir = tmpDir(t);
  const ff = path.join(dir, 'firefox');
  const abs = path.join(dir, 'elsewhere', 'abs.profile');
  for (const p of ['orig.default-release', 'new.Profile 1', 'old.default', 'unused.Unused']) {
    makePlaces(path.join(ff, 'Profiles', p, 'places.sqlite'));
  }
  makePlaces(path.join(abs, 'places.sqlite'));
  write(path.join(ff, 'profiles.ini'), [
    '[Profile0]', 'Name=default-release', 'IsRelative=1', 'Path=Profiles/orig.default-release', 'StoreID=abc123', 'ShowSelector=1', '',
    '[Profile1]', 'Name=default', 'IsRelative=1', 'Path=Profiles/old.default', 'Default=1', '',
  ].join('\n'));
  // Windows writes "\" in path; a profile with no places.sqlite is left out.
  const db = makeGroup(path.join(ff, 'Profile Groups', 'abc123.sqlite'), [
    ['Profiles\\orig.default-release', 'Original profile'],
    ['Profiles\\new.Profile 1', 'Work'],
    [abs, 'Absolute'],
    ['Profiles/missing', 'Missing'],
  ]);
  // Created by Firefox for everyone, but not named in profiles.ini: not read.
  makeGroup(path.join(ff, 'Profile Groups', 'other.sqlite'), [['Profiles/unused.Unused', 'Unused']]).close();
  // The database left open in WAL mode, the rows in its -wal, as Firefox does.
  db.exec('PRAGMA wal_autocheckpoint = 0; PRAGMA journal_mode = WAL;');
  db.exec("UPDATE Profiles SET name = 'Work (renamed)' WHERE id = 2");
  let result;
  try { result = listSources([{ browser: 'Firefox', engine: 'firefox', dir: ff }]); } finally { db.close(); }
  const { sources, problems } = result;
  assert.deepEqual(sources.map((s) => s.profile), ['Original profile', 'default', 'Work (renamed)', 'Absolute']);
  assert.equal(sources[2].file, path.join(ff, 'Profiles', 'new.Profile 1', 'places.sqlite'));
  assert.deepEqual(problems, []);
});

test('Firefox: a profile group that cannot be read leaves the profiles of profiles.ini', (t) => {
  const dir = tmpDir(t);
  const ff = path.join(dir, 'firefox');
  makePlaces(path.join(ff, 'Profiles', 'a.default', 'places.sqlite'));
  write(path.join(ff, 'profiles.ini'), '[Profile0]\nName=default\nIsRelative=1\nPath=Profiles/a.default\nStoreID=bad\n');
  write(path.join(ff, 'Profile Groups', 'bad.sqlite'), 'not a database');
  const { sources, problems } = listSources([{ browser: 'Firefox', engine: 'firefox', dir: ff, install: 'Snap' }]);
  assert.equal(sources.length, 1);
  assert.deepEqual(problems, [{ browser: 'Firefox', install: 'Snap', problem: 'profile group cannot be read' }]);
});

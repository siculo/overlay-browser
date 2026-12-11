// Bookmarks of the installed browsers and of HTML bookmark files, for the
// import into a site list, and the export of the lists as an HTML bookmark
// file. Nothing is ever written to the browsers' data.
//
// Where the browsers keep their data comes from the platform module
// (bookmarkStores, see platform/index.js); here it is turned into sources,
// one per browser profile, and read:
//   - Chromium browsers (Chrome, Edge, Brave, Vivaldi, Opera...): the
//     Bookmarks JSON file of each profile, and AccountBookmarks, where
//     Chrome keeps the bookmarks of the Google account the user is signed
//     in to without sync; the profile names are in the Local State file of
//     the user data folder. Chrome also writes encrypted copies of both
//     (EncryptedBookmarks2, EncryptedAccountBookmarks2; on Windows with
//     "v20" app-bound encryption, which other apps cannot read): they are
//     not read, only noted in the log when they are all a browser has.
//   - Firefox and its derivatives: the places.sqlite database of each
//     profile (profiles.ini lists them, and the database of each profile
//     group of Firefox's profile manager). Firefox keeps it open and writes
//     its recent changes to places.sqlite-wal: both are copied to a
//     temporary folder and the copy is read with node:sqlite (included in
//     Electron), so a running Firefox is neither disturbed nor blocking.
//   - HTML files in the Netscape bookmark format, which every browser
//     exports (also Safari, whose own bookmarks need permissions).
//
// The system can forbid reading a browser's data even though the folder
// is there (macOS protects other apps' data unless the app has Full Disk
// Access): such browsers are reported as denied, not left out silently.
//
// The result is a tree of nodes:
//   folder: { title, children, root? }   root: 'bar', 'menu', 'other' or
//                                        'mobile' for the browser's own
//                                        top folders (named by the page)
//   bookmark: { title, url }
// Only http(s) bookmarks are kept, and folders that end up empty are dropped.

const fs = require('fs');
const os = require('os');
const path = require('path');

const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
// Errors of a folder or file that exists but cannot be read.
const isDenied = (err) => err?.code === 'EPERM' || err?.code === 'EACCES';
const isWebUrl = (url) => typeof url === 'string' && /^https?:\/\//i.test(url);

// ---------- sources ----------

// The bookmark files of a Chromium profile folder: its own and those of
// the account it is signed in to (see readChromium), and their encrypted
// copies, which are not read.
const CHROMIUM_FILES = ['Bookmarks', 'AccountBookmarks'];
const CHROMIUM_ENCRYPTED = ['EncryptedBookmarks2', 'EncryptedAccountBookmarks2'];
const CHROMIUM_COPIES = CHROMIUM_FILES.map((f, i) => [f, CHROMIUM_ENCRYPTED[i]]);
// A plain file older than its encrypted copy by more than this is no
// longer updated (Chrome writes the two together).
const STALE_MS = 60 * 1000;
const hasAny = (dir, files) => files.some((f) => exists(path.join(dir, f)));
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const mtime = (p) => { try { return fs.statSync(p).mtimeMs; } catch { return null; } };

// Why a file could not be read, for the log: never the message of a file
// system error (it has the path) nor of a JSON one (it quotes the text).
function errorReason(err) {
  if (err instanceof SyntaxError) return 'invalid JSON';
  if (err?.code) return err.errstr ? `${err.code} (${err.errstr})` : err.code;
  return err?.stack || String(err);
}

// The first bytes of an encrypted Chromium file, which name its format:
// v10 (Windows DPAPI, macOS Keychain, Linux fixed key), v11 (Linux
// keyring), v20 (Windows app-bound encryption, unreadable by other apps).
function encryptionPrefix(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(3);
    const n = fs.readSync(fd, buf, 0, 3, 0);
    const prefix = buf.subarray(0, n).toString('latin1');
    return /^v\d\d$/.test(prefix) ? prefix : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// What a Chromium profile folder has, for the log: its bookmark files (by
// the names Chromium gives them; encrypted ones with their format), the
// plain files older than their encrypted copy, those that cannot be read.
function chromiumFiles(dir) {
  let names;
  try { names = fs.readdirSync(dir); } catch { names = []; }
  const files = names.filter((n) => /bookmark/i.test(n) && /^[\w.-]+$/.test(n)).sort()
    .map((n) => {
      const prefix = /^Encrypted/.test(n) ? encryptionPrefix(path.join(dir, n)) : null;
      return prefix ? `${n} (${prefix})` : n;
    });
  const problems = [];
  for (const [plain, encrypted] of CHROMIUM_COPIES) {
    const p = mtime(path.join(dir, plain)), e = mtime(path.join(dir, encrypted));
    if (p !== null && e !== null && p < e - STALE_MS) problems.push(`${plain} older than ${encrypted}`);
  }
  for (const f of CHROMIUM_FILES) {
    if (!exists(path.join(dir, f))) continue;
    try { readJson(path.join(dir, f)); } catch (err) { problems.push(`${f} cannot be read (${errorReason(err)})`); }
  }
  return { files, problems };
}

const isNumberedProfile = (n) => n === 'Default' || /^Profile \d+$/.test(n);
const byProfileNumber = (a, b) => (a === 'Default' ? -1 : b === 'Default' ? 1 : Number(a.slice(8)) - Number(b.slice(8)));
// A profile folder name from Local State that can be used as such.
const isFolderName = (n) => n !== '' && n !== '.' && n !== '..' && !/[\\/:]/.test(n);

// Chromium: the profiles of a user data folder that have bookmarks, named
// as in the browser (Local State), the default one first, { profiles,
// reason, notes }: reason as for Firefox; notes, for the log, describe
// the profiles (numbered, never named) and their bookmark files. The
// profile folders are Default and Profile <n>, and those Local State
// lists with other names (created with --profile-directory). A source's
// file is the profile's Bookmarks file, also when only AccountBookmarks is
// there. Older Opera versions keep a single profile in the folder itself.
function chromiumProfiles(dir) {
  const notes = [];
  const describe = (label, d) => {
    const { files, problems } = chromiumFiles(d);
    notes.push(`${label}: ${files.length ? files.join(', ') : 'no bookmark files'}`);
    for (const p of problems) notes.push(`${label}: ${p}`);
  };
  if (hasAny(dir, CHROMIUM_FILES)) {
    describe('profile 1 of 1', dir);
    return { profiles: [{ profile: null, file: path.join(dir, 'Bookmarks') }], notes };
  }
  let info = null;
  const state = path.join(dir, 'Local State');
  try {
    const cache = readJson(state).profile?.info_cache;
    info = cache && typeof cache === 'object' ? cache : {};
  } catch (err) {
    notes.push(exists(state) ? `Local State cannot be read (${errorReason(err)})` : 'no Local State');
  }
  let names;
  try { names = fs.readdirSync(dir); } catch (err) { if (isDenied(err)) throw err; names = []; }
  const listed = Object.keys(info ?? {});
  const others = listed.filter((n) => !isNumberedProfile(n) && isFolderName(n));
  const folders = [
    ...names.filter(isNumberedProfile).sort(byProfileNumber),
    ...others.filter((n) => isDir(path.join(dir, n))).sort(),
  ];
  if (info) {
    const missing = listed.filter((n) => !isFolderName(n) || !isDir(path.join(dir, n))).length;
    notes.push(`Local State: ${listed.length} ${listed.length === 1 ? 'profile' : 'profiles'}` +
      (others.length ? `, ${others.length} in folders with other names` : '') +
      (missing ? `, ${missing} without folder` : ''));
  }
  folders.forEach((n, i) => describe(`profile ${i + 1} of ${folders.length}`, path.join(dir, n)));
  const profiles = folders
    .filter((n) => hasAny(path.join(dir, n), CHROMIUM_FILES))
    .map((n) => ({ profile: info?.[n]?.name || n, file: path.join(dir, n, 'Bookmarks') }));
  const encrypted = [dir, ...folders.map((n) => path.join(dir, n))].some((d) => hasAny(d, CHROMIUM_ENCRYPTED));
  return { profiles, reason: encrypted ? 'only encrypted bookmarks' : 'no profile with Bookmarks', notes };
}

// Firefox: the profiles that have bookmarks, { profiles, reason, problems }:
// when there are none, `reason` says why; `problems` lists what could not
// be read; both for the diagnostic log.
//
// The profiles are those of profiles.ini, plus those of the profile groups
// of Firefox's profile manager: a profile of profiles.ini with a StoreID
// belongs to a group, whose profiles are in the Profiles table (path, name)
// of "Profile Groups/<StoreID>.sqlite"; those created with the profile
// manager are only there. path is relative to the data folder (with "\"
// on Windows) or absolute; name is the one Firefox shows. Firefox creates
// the database even for those who never use the profile manager: only the
// groups named in profiles.ini are read.
function firefoxProfiles(dir) {
  let ini;
  try { ini = fs.readFileSync(path.join(dir, 'profiles.ini'), 'utf8'); } catch (err) {
    if (isDenied(err)) throw err;
    return { profiles: [], reason: 'no profiles.ini' };
  }
  const sections = [];
  let cur = null;
  for (const line of ini.split(/\r?\n/)) {
    const head = line.match(/^\s*\[(.+)\]\s*$/);
    if (head) { cur = { section: head[1] }; sections.push(cur); continue; }
    const kv = line.match(/^\s*([^=]+?)\s*=\s*(.*?)\s*$/);
    if (kv && cur) cur[kv[1]] = kv[2];
  }
  const listed = sections.filter((s) => /^Profile\d+$/.test(s.section) && s.Path);
  if (!listed.length) return { profiles: [], reason: 'no profile in profiles.ini' };
  const profiles = listed.map((s) => {
    const p = s.IsRelative === '0' ? s.Path : path.join(dir, s.Path);
    return { profile: s.Name || path.basename(p), dir: p };
  });
  const problems = [];
  for (const id of new Set(listed.map((s) => s.StoreID).filter((id) => /^[\w-]+$/.test(id ?? '')))) {
    const db = path.join(dir, 'Profile Groups', `${id}.sqlite`);
    if (!exists(db)) continue;
    let rows;
    try {
      rows = queryCopy(db, 'SELECT path, name FROM Profiles ORDER BY id');
    } catch {
      problems.push('profile group cannot be read');
      continue;
    }
    for (const r of rows) {
      if (typeof r.path !== 'string' || !r.path) continue;
      const rel = r.path.replace(/\\/g, '/');
      const p = path.isAbsolute(rel) ? rel : path.join(dir, rel);
      const name = typeof r.name === 'string' && r.name ? r.name : null;
      const known = profiles.find((x) => path.resolve(x.dir) === path.resolve(p));
      if (known) known.profile = name ?? known.profile;
      else profiles.push({ profile: name ?? path.basename(p), dir: p });
    }
  }
  return {
    profiles: profiles
      .map((x) => ({ profile: x.profile, file: path.join(x.dir, 'places.sqlite') }))
      .filter((x) => exists(x.file)),
    reason: 'no profile with places.sqlite',
    problems,
  };
}

// The folders a store stands for: its dir as is, or, when a part of it
// has a "*" (any characters, case ignored: a Microsoft Store package
// folder named after its publisher, Mozilla.Firefox_<publisher id>), every
// existing folder it matches.
function expandDir(dir) {
  if (!dir.includes('*')) return [dir];
  let dirs = [''];
  for (const part of path.resolve(dir).split(/[\\/]+/)) {
    if (!part.includes('*')) { dirs = dirs.map((d) => (d ? path.join(d, part) : part + path.sep)); continue; }
    const re = new RegExp(`^${part.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i');
    dirs = dirs.flatMap((d) => {
      let names;
      try { names = fs.readdirSync(d, { withFileTypes: true }); } catch { return []; }
      return names.filter((n) => n.isDirectory() && re.test(n.name)).map((n) => path.join(d, n.name)).sort();
    });
  }
  return dirs;
}

// The sources found on this system, { sources, denied, empty, problems,
// notes, missing }: the sources are { id, browser, profile, engine, file },
// `profile` null when the browser has only one profile; `denied` names
// the browsers whose data the system does not let us read. For the
// diagnostic log (install: the store's, e.g. 'Microsoft Store', or null):
// `empty` lists the data folders found without any bookmarks to read,
// { browser, install, reason }; `problems` what could not be read in a
// data folder whose other profiles are still listed, { browser, install,
// problem }; `notes` what the data folders have, { browser, install,
// note }; `missing` the browsers none of whose data folders exist,
// { browser, program }, program true when one of the programs a store
// gives (`programs`: the browser's executables) exists.
function listSources(stores) {
  const sources = [];
  const denied = new Set();
  const empty = [];
  const problems = [];
  const notes = [];
  const files = new Set();
  const found = new Set();      // browsers with a data folder
  const programs = new Map();   // browser -> one of its programs exists
  for (const { browser, engine, dir, install = null, programs: exes = [] } of stores) {
    if (engine !== 'chromium' && engine !== 'firefox') continue;
    programs.set(browser, programs.get(browser) || exes.some(exists));
    for (const d of expandDir(dir)) {
      if (!exists(d)) continue;
      found.add(browser);
      let result;
      try {
        result = engine === 'chromium'
          ? chromiumProfiles(d)
          : firefoxProfiles(d);
      } catch (err) {
        if (!isDenied(err)) throw err;
        denied.add(browser);
        continue;
      }
      for (const note of result.notes ?? []) notes.push({ browser, install, note });
      for (const problem of result.problems ?? []) problems.push({ browser, install, problem });
      if (!result.profiles.length) empty.push({ browser, install, reason: result.reason });
      for (const p of result.profiles) {
        // A profile listed by two installations (absolute paths) once.
        const key = path.resolve(p.file);
        if (files.has(key)) continue;
        files.add(key);
        sources.push({ browser, engine, profile: p.profile, file: p.file });
      }
    }
  }
  // In alphabetical order of the browser (sort is stable: each browser's
  // profiles keep their order, the default one first).
  sources.sort((a, b) => a.browser.localeCompare(b.browser, undefined, { sensitivity: 'base' }));
  // The same browser can be installed more than once (e.g. Snap and
  // Flatpak): its profiles are told apart by name only if there are several.
  const count = new Map();
  for (const s of sources) count.set(s.browser, (count.get(s.browser) ?? 0) + 1);
  return {
    sources: sources.map((s, i) => ({
      id: String(i),
      ...s,
      profile: count.get(s.browser) > 1 ? s.profile : null,
    })),
    // Not when another installation of the same browser can be read.
    denied: [...denied].filter((b) => !count.has(b)).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })),
    empty,
    problems,
    notes,
    missing: [...programs.keys()].filter((b) => !found.has(b)).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
      .map((browser) => ({ browser, program: programs.get(browser) })),
  };
}

// ---------- reading ----------

// Drops what cannot be imported: non-web addresses, empty folders.
function prune(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.children) {
      const children = prune(n.children);
      if (children.length) out.push({ ...n, children });
    } else if (isWebUrl(n.url)) {
      out.push({ title: n.title || '', url: n.url });
    }
  }
  return out;
}

const CHROMIUM_ROOTS = [['bookmark_bar', 'bar'], ['other', 'other'], ['synced', 'mobile']];
// Opera's own top folders (in roots.custom_root), named by Opera itself in
// the user's language; its trash and pinboards are left out.
const OPERA_ROOTS = ['speedDial', 'unsorted', 'userRoot'];

// A Chromium profile's bookmarks: those of the Google account it is
// signed in to without sync (AccountBookmarks, next to the Bookmarks
// file), then its own (Bookmarks). Chrome shows the two together, so each
// top folder (bar, other, mobile) has the children of both. Either file
// can be missing, not both.
function readChromium(file) {
  const files = [path.join(path.dirname(file), 'AccountBookmarks'), file].filter(exists);
  if (!files.length) readJson(file);   // throws the error of the missing file
  const all = files.map((f) => readJson(f).roots ?? {});
  const convert = (n) => (n.type === 'folder'
    ? { title: n.name || '', children: (n.children ?? []).map(convert) }
    : { title: n.name || '', url: n.url });
  return prune([
    ...CHROMIUM_ROOTS.filter(([key]) => all.some((r) => r[key])).map(([key, root]) => {
      const folders = all.map((r) => r[key]).filter(Boolean).map(convert);
      return { title: folders[0].title, root, children: folders.flatMap((f) => f.children ?? []) };
    }),
    ...all.flatMap((roots) => {
      const custom = roots.custom_root ?? {};
      return OPERA_ROOTS.filter((key) => custom[key]?.type === 'folder').map((key) => convert(custom[key]));
    }),
  ]);
}

const FIREFOX_ROOTS = [['toolbar_____', 'bar'], ['menu________', 'menu'], ['unfiled_____', 'other'], ['mobile______', 'mobile']];

// The rows of a query on a copy of an SQLite database of Firefox (with its
// -wal, where Firefox writes its recent changes): Firefox keeps the
// database open, and is neither disturbed nor blocking.
function queryCopy(file, sql) {
  const { DatabaseSync } = require('node:sqlite');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-browser-bookmarks-'));
  let db;
  try {
    const copy = path.join(tmp, 'copy.sqlite');
    fs.copyFileSync(file, copy);
    if (exists(file + '-wal')) fs.copyFileSync(file + '-wal', copy + '-wal');
    // Not read-only: opening applies the -wal copy to the database.
    db = new DatabaseSync(copy);
    return db.prepare(sql).all();
  } finally {
    try { db?.close(); } catch { /* already closed */ }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function readFirefox(file) {
  const rows = queryCopy(file,
    `SELECT b.id, b.type, b.parent, b.title, b.guid, p.url
       FROM moz_bookmarks b LEFT JOIN moz_places p ON p.id = b.fk
      ORDER BY b.parent, b.position`);
  const children = new Map();   // parent id -> rows
  for (const r of rows) {
    if (!children.has(r.parent)) children.set(r.parent, []);
    children.get(r.parent).push(r);
  }
  // type 1: bookmark, 2: folder, 3: separator
  const convert = (r) => (r.type === 2
    ? { title: r.title || '', children: (children.get(r.id) ?? []).map(convert) }
    : { title: r.title || '', url: r.type === 1 ? r.url : null });
  const byGuid = new Map(rows.map((r) => [r.guid, r]));
  return prune(FIREFOX_ROOTS
    .filter(([guid]) => byGuid.has(guid))
    .map(([guid, root]) => ({ ...convert(byGuid.get(guid)), root })));
}

function readSource(source) {
  return source.engine === 'firefox' ? readFirefox(source.file) : readChromium(source.file);
}

// ---------- HTML files ----------
//
// Netscape bookmark format: <DT><H3>folder</H3> followed by its <DL> ...
// </DL>, <DT><A HREF="...">bookmark</A>. Browsers write it loosely (tags
// left open), so it is scanned for these tags only.

function decodeEntities(s) {
  return s
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => {
      const k = e.toLowerCase();
      if (k[0] === '#') {
        const code = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
        try { return String.fromCodePoint(code); } catch { return m; }
      }
      return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[k];
    })
    .trim();
}

const attr = (attrs, name) => {
  const m = attrs.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3]) : null;
};

function parseHtml(text) {
  const top = { children: [] };
  const stack = [top];
  let pending = null;   // folder whose <DL> has not been seen yet
  const re = /<h3\b([^>]*)>([\s\S]*?)<\/h3>|<a\b([^>]*)>([\s\S]*?)<\/a>|<(\/?)dl\b[^>]*>/gi;
  let m;
  while ((m = re.exec(text))) {
    const parent = stack[stack.length - 1];
    if (m[2] !== undefined) {
      const folder = { title: decodeEntities(m[2]), children: [] };
      if (/\bPERSONAL_TOOLBAR_FOLDER\s*=\s*"?true/i.test(m[1])) folder.root = 'bar';
      parent.children.push(folder);
      pending = folder;
    } else if (m[4] !== undefined) {
      parent.children.push({ title: decodeEntities(m[4]), url: attr(m[3], 'href') });
      pending = null;
    } else if (m[5] === '/') {
      if (stack.length > 1) stack.pop();
    } else {
      // A <DL> opens the folder just named; any other (the file's outermost
      // one) keeps adding to the current folder, until its </DL>.
      stack.push(pending ?? parent);
      pending = null;
    }
  }
  return prune(top.children);
}

function readHtmlFile(file) {
  return parseHtml(fs.readFileSync(file, 'utf8'));
}

// The export: one folder per site list, [{ title, sites: [{ title, url }] }]
// (from the page: anything else is skipped), in the same format. Returns
// null if there is nothing to export.
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function toHtml(folders) {
  if (!Array.isArray(folders)) return null;
  const now = Math.floor(Date.now() / 1000);
  const lines = [];
  for (const f of folders) {
    const sites = (Array.isArray(f?.sites) ? f.sites : []).filter((s) => isWebUrl(s?.url));
    if (!sites.length) continue;
    lines.push(`    <DT><H3 ADD_DATE="${now}" LAST_MODIFIED="${now}">${escapeHtml(f.title ?? '')}</H3>`, '    <DL><p>');
    for (const s of sites) lines.push(`        <DT><A HREF="${escapeHtml(s.url)}" ADD_DATE="${now}">${escapeHtml(s.title || s.url)}</A>`);
    lines.push('    </DL><p>');
  }
  if (!lines.length) return null;
  return [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- This is an automatically generated file.',
    '     It will be read and overwritten.',
    '     DO NOT EDIT! -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
    ...lines,
    '</DL><p>',
    '',
  ].join('\n');
}

module.exports = { isDenied, errorReason, listSources, readSource, readHtmlFile, parseHtml, toHtml };

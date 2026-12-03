// Name of a Linux application from its desktop entry (the `.desktop` files
// of the XDG specification), as the menus and the window list show it:
// X11 windows carry no application name, only their class (WM_CLASS) and,
// through their process, the executable.
//
// The entry of a window is found as window managers do, in this order:
// - `StartupWMClass` equal to the window's class or instance (VS Code,
//   JetBrains IDEs);
// - Steam games: `Exec=steam steam://rungameid/<AppID>` (the shortcuts Steam
//   creates);
// - the entry's id (file name without `.desktop`) equal to the class or
//   instance (firefox.desktop);
// - the first program of `Exec` equal to the process's executable (gedit in
//   org.gnome.gedit.desktop), except interpreters and launchers, which
//   would match any program they run.
// Among entries matching the same way, the ones shown in the menus come
// before the hidden ones (`NoDisplay`, e.g. URL handlers).
//
// Name: `Name[ll_CC]`, `Name[ll]` in the system language, else `Name`.

const fs = require('fs');
const path = require('path');
const os = require('os');

// Programs that run other programs: their name says nothing of the application.
const LAUNCHERS = /^(env|sh|bash|dash|zsh|python[\d.]*|perl|ruby|node|electron\d*|java|javaw|mono|wine\d*|wine64|proton|flatpak|snap|steam|gtk-launch|xdg-open|gio|exo-open|kioclient\d*|pkexec|sudo|nice|ionice|bwrap|firejail)$/;

const baseName = (p) => p.slice(p.lastIndexOf('/') + 1);

// Languages to look for in Name[...], most specific first: from LC_ALL,
// LC_MESSAGES, LANG (e.g. "it_IT.UTF-8" -> it_IT, it).
function systemLanguages(env = process.env) {
  const locale = env.LC_ALL || env.LC_MESSAGES || env.LANG || '';
  const m = locale.match(/^([a-z]{2,3})(_[A-Z]{2})?/);
  if (!m) return [];
  return m[2] ? [m[1] + m[2], m[1]] : [m[1]];
}

// The [Desktop Entry] group of a desktop file: { name, exec, wmClass,
// noDisplay }; null if it is not an application or has no name.
function parseDesktopEntry(text, languages = []) {
  const keys = {};
  let inEntry = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('[')) {
      if (inEntry) break;   // the groups after it (actions) are not the application
      inEntry = line === '[Desktop Entry]';
      continue;
    }
    if (!inEntry) continue;
    const eq = line.indexOf('=');
    if (eq > 0) keys[line.slice(0, eq).trim()] ??= line.slice(eq + 1).trim();
  }
  if ((keys.Type ?? 'Application') !== 'Application' || keys.Hidden === 'true') return null;
  const name = languages.map((l) => keys[`Name[${l}]`]).find(Boolean) || keys.Name;
  if (!name) return null;
  return {
    name,
    exec: keys.Exec || null,
    wmClass: keys.StartupWMClass || null,
    noDisplay: keys.NoDisplay === 'true',
  };
}

// Words of an Exec line (quotes removed), without `env` and its VAR=value.
function execWords(exec) {
  const words = [...exec.matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
  let i = 0;
  if (words[i] === 'env') {
    i++;
    while (words[i] && (words[i].startsWith('-') || /^\w+=/.test(words[i]))) {
      // Options with a value: -u NAME, -C DIR.
      if (/^(-u|--unset|-C|--chdir)$/.test(words[i])) i++;
      i++;
    }
  }
  return words.slice(i);
}

// Executable named first in Exec, if not an interpreter or launcher.
function execProgram(exec) {
  const first = execWords(exec)[0];
  const name = first && baseName(first);
  return name && !LAUNCHERS.test(name) ? name : null;
}

// Steam AppID of a Steam shortcut.
const execSteamAppId = (exec) => exec.match(/steam:\/\/(?:rungameid|run)\/(\d+)/)?.[1] ?? null;

// The name of the application of a window, from a list of entries
// ({ id, name, exec, wmClass, noDisplay }, in order of precedence);
// null if none matches. `exe` is ignored for applications run by a runtime
// (the caller passes null).
function findAppName(entries, { wmClass = [], exe = null, steamAppId = null } = {}) {
  const classes = wmClass.filter(Boolean).map((c) => c.toLowerCase());
  const tests = [
    (e) => e.wmClass && classes.includes(e.wmClass.toLowerCase()),
    (e) => steamAppId && e.exec && execSteamAppId(e.exec) === String(steamAppId),
    (e) => classes.includes(e.id.toLowerCase()),
    (e) => exe && e.exec && execProgram(e.exec) === exe,
  ];
  for (const t of tests) {
    const found = entries.filter(t);
    const entry = found.find((e) => !e.noDisplay) ?? found[0];
    if (entry) return entry.name;
  }
  return null;
}

// Folders holding desktop entries, user's first: $XDG_DATA_HOME,
// $XDG_DATA_DIRS, and those of Flatpak and Snap even when missing from it.
function applicationDirs(env = process.env) {
  const home = os.homedir();
  const dataHome = env.XDG_DATA_HOME || path.join(home, '.local/share');
  const dataDirs = (env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(Boolean);
  const dirs = [dataHome, ...dataDirs,
    path.join(home, '.local/share/flatpak/exports/share'), '/var/lib/flatpak/exports/share',
    '/var/lib/snapd/desktop'].map((d) => path.join(d, 'applications'));
  return [...new Set(dirs)];
}

// Desktop entries of the given folders and their subfolders. The id of an
// entry in a subfolder has '-' for '/' (wine/Programs/x.desktop ->
// wine-Programs-x); of two entries with the same id the first folder wins.
function readEntries(dirs, languages) {
  const entries = new Map();
  const walk = (dir, prefix) => {
    let items;
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const item of items) {
      const file = path.join(dir, item.name);
      if (item.isDirectory()) walk(file, prefix + item.name + '-');
      else if (item.name.endsWith('.desktop')) {
        const id = prefix + item.name.slice(0, -'.desktop'.length);
        if (entries.has(id)) continue;
        let text;
        try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
        const entry = parseDesktopEntry(text, languages);
        if (entry) entries.set(id, { id, ...entry });
      }
    }
  };
  for (const dir of dirs) walk(dir, '');
  return [...entries.values()];
}

// Entries read once, read again when a folder changes (an application
// installed or removed: the folder's modification time).
function createDesktopEntries({ dirs = applicationDirs(), languages = systemLanguages() } = {}) {
  let entries = null;
  let stamp = null;
  const stampOf = () => dirs.map((d) => { try { return fs.statSync(d).mtimeMs; } catch { return 0; } }).join(':');
  return {
    appName(window) {
      const now = stampOf();
      if (!entries || now !== stamp) {
        entries = readEntries(dirs, languages);
        stamp = now;
      }
      return findAppName(entries, window);
    },
  };
}

module.exports = { systemLanguages, parseDesktopEntry, execProgram, findAppName, applicationDirs, readEntries, createDesktopEntries };

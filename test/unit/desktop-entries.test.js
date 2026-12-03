const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  systemLanguages, parseDesktopEntry, execProgram, findAppName, readEntries, createDesktopEntries,
} = require('../../platform/desktop-entries');

const FIREFOX = `[Desktop Entry]
Version=1.0
Name=Firefox Web Browser
Name[it]=Firefox Browser Web
Exec=firefox %u
Type=Application

[Desktop Action new-window]
Name=Open a New Window
Name[it]=Apri una nuova finestra
Exec=firefox -new-window
`;

test('systemLanguages: from LC_ALL, LC_MESSAGES, LANG', () => {
  assert.deepEqual(systemLanguages({ LANG: 'it_IT.UTF-8' }), ['it_IT', 'it']);
  assert.deepEqual(systemLanguages({ LC_MESSAGES: 'de_DE.UTF-8', LANG: 'it_IT.UTF-8' }), ['de_DE', 'de']);
  assert.deepEqual(systemLanguages({ LC_ALL: 'fr', LANG: 'it_IT.UTF-8' }), ['fr']);
  assert.deepEqual(systemLanguages({ LANG: 'C.UTF-8' }), []);
  assert.deepEqual(systemLanguages({}), []);
});

test('parseDesktopEntry: the name in the system language, the actions ignored', () => {
  assert.deepEqual(parseDesktopEntry(FIREFOX, ['it_IT', 'it']),
    { name: 'Firefox Browser Web', exec: 'firefox %u', wmClass: null, noDisplay: false });
  assert.equal(parseDesktopEntry(FIREFOX, ['de_DE', 'de']).name, 'Firefox Web Browser');
  assert.equal(parseDesktopEntry(FIREFOX).name, 'Firefox Web Browser');
});

test('parseDesktopEntry: StartupWMClass, NoDisplay; not applications, hidden or nameless entries', () => {
  const e = parseDesktopEntry('[Desktop Entry]\nName=Visual Studio Code\nExec=/usr/share/code/code %F\nStartupWMClass=com.microsoft.VSCode\nNoDisplay=true\n');
  assert.deepEqual(e, { name: 'Visual Studio Code', exec: '/usr/share/code/code %F', wmClass: 'com.microsoft.VSCode', noDisplay: true });
  assert.equal(parseDesktopEntry('[Desktop Entry]\nType=Link\nName=Site\nURL=https://example.com\n'), null);
  assert.equal(parseDesktopEntry('[Desktop Entry]\nName=Removed\nHidden=true\n'), null);
  assert.equal(parseDesktopEntry('[Desktop Entry]\nExec=x\n'), null);
  assert.equal(parseDesktopEntry('[Other]\nName=X\n'), null);
});

test('execProgram: the first program, not interpreters and launchers', () => {
  assert.equal(execProgram('firefox %u'), 'firefox');
  assert.equal(execProgram('/usr/share/code/code --new-window %F'), 'code');
  assert.equal(execProgram('"/opt/My App/myapp" %U'), 'myapp');
  assert.equal(execProgram('env GDK_BACKEND=x11 -u FOO gedit %U'), 'gedit');
  for (const exec of ['steam steam://rungameid/2198150', 'python3 /opt/tool.py', 'sh -c "x"', 'flatpak run org.app.App', 'env WINEPREFIX=/w wine start.exe']) {
    assert.equal(execProgram(exec), null, exec);
  }
});

const entries = [
  { id: 'firefox', name: 'Firefox', exec: 'firefox %u', wmClass: null, noDisplay: false },
  { id: 'com.microsoft.VSCode', name: 'Visual Studio Code', exec: '/usr/share/code/code %F', wmClass: 'com.microsoft.VSCode', noDisplay: false },
  { id: 'org.gnome.gedit', name: 'Text Editor', exec: 'gedit %U', wmClass: null, noDisplay: false },
  { id: 'gitkraken-url-handler', name: 'GitKraken URL', exec: 'gitkraken %U', wmClass: null, noDisplay: true },
  { id: 'gitkraken-launcher', name: 'GitKraken', exec: 'gitkraken', wmClass: null, noDisplay: false },
  { id: 'Tiny Glade', name: 'Tiny Glade', exec: 'steam steam://rungameid/2198150', wmClass: null, noDisplay: false },
  { id: 'jetbrains-idea-38adee5b', name: 'IntelliJ IDEA', exec: '"/opt/idea/bin/idea" %u', wmClass: 'jetbrains-idea', noDisplay: false },
  { id: 'python-tool', name: 'Python Tool', exec: 'python3 /opt/tool.py', wmClass: null, noDisplay: false },
];

test('findAppName: by StartupWMClass, Steam AppID, entry id, executable', () => {
  // Firefox: class "firefox", instance "Navigator".
  assert.equal(findAppName(entries, { wmClass: ['Navigator', 'firefox'], exe: 'firefox' }), 'Firefox');
  assert.equal(findAppName(entries, { wmClass: ['code', 'Code'], exe: 'code' }), 'Visual Studio Code');
  assert.equal(findAppName(entries, { wmClass: ['com.microsoft.vscode', 'com.microsoft.VSCode'], exe: 'electron' }), 'Visual Studio Code');
  assert.equal(findAppName(entries, { wmClass: ['jetbrains-idea', 'jetbrains-idea'], exe: null }), 'IntelliJ IDEA');
  assert.equal(findAppName(entries, { wmClass: ['gedit', 'Gedit'], exe: 'gedit' }), 'Text Editor');
  assert.equal(findAppName(entries, { wmClass: ['steam_app_2198150', 'steam_app_2198150'], exe: 'game.exe', steamAppId: '2198150' }), 'Tiny Glade');
  // Entries shown in the menus come first.
  assert.equal(findAppName(entries, { wmClass: ['x'], exe: 'gitkraken' }), 'GitKraken');
});

test('findAppName: nothing for unknown windows, runtimes and interpreters', () => {
  assert.equal(findAppName(entries, { wmClass: ['game.exe', 'game.exe'], exe: 'game.exe' }), null);
  assert.equal(findAppName(entries, { wmClass: [], exe: 'python3' }), null);
  assert.equal(findAppName(entries, {}), null);
  assert.equal(findAppName([], { wmClass: ['firefox'], exe: 'firefox' }), null);
});

test('readEntries / createDesktopEntries: user folder first, subfolders, read again after a change', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-entries-'));
  try {
    const user = path.join(root, 'user'), system = path.join(root, 'system');
    fs.mkdirSync(path.join(user, 'wine/Programs'), { recursive: true });
    fs.mkdirSync(system);
    fs.writeFileSync(path.join(system, 'firefox.desktop'), FIREFOX);
    fs.writeFileSync(path.join(user, 'firefox.desktop'), '[Desktop Entry]\nName=My Firefox\nExec=firefox\n');
    fs.writeFileSync(path.join(user, 'wine/Programs/Game.desktop'), '[Desktop Entry]\nName=Game\nExec=env WINEPREFIX=/w wine start.exe\n');
    fs.writeFileSync(path.join(user, 'notes.txt'), 'x');
    const read = readEntries([user, path.join(root, 'missing'), system], ['it']);
    assert.deepEqual(read.map((e) => [e.id, e.name]).sort(), [['firefox', 'My Firefox'], ['wine-Programs-Game', 'Game']]);

    const desktop = createDesktopEntries({ dirs: [system], languages: ['it'] });
    assert.equal(desktop.appName({ wmClass: ['gimp'], exe: 'gimp' }), null);
    fs.writeFileSync(path.join(system, 'gimp.desktop'), '[Desktop Entry]\nName=GIMP\nExec=gimp %U\n');
    // The folder's modification time changes: entries read again.
    fs.utimesSync(system, new Date(), new Date(Date.now() + 5000));
    assert.equal(desktop.appName({ wmClass: ['gimp'], exe: 'gimp' }), 'GIMP');
    assert.equal(desktop.appName({ wmClass: ['Navigator', 'firefox'], exe: 'firefox' }), 'Firefox Browser Web');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

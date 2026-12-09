const { test } = require('node:test');
const assert = require('node:assert/strict');
const { shownFileName, isRunnableFile } = require('../../downloads');

test('shownFileName: without hidden characters, long names cut keeping the extension', () => {
  assert.equal(shownFileName('map.zip'), 'map.zip');
  // A right-to-left override would show "photoexe.jpg".
  assert.equal(shownFileName('photo‮gpj.exe'), 'photogpj.exe');
  assert.equal(shownFileName('a\u0000b​c.pdf'), 'abc.pdf');
  assert.equal(shownFileName(''), 'download');
  assert.equal(shownFileName(undefined), 'download');
  const long = shownFileName(`${'x'.repeat(300)}.exe`);
  assert.equal(long.length, 100);
  assert.ok(long.endsWith('….exe'));
});

test('isRunnableFile: programs, scripts, installers and shortcuts', () => {
  for (const name of ['setup.exe', 'SETUP.EXE', 'run.bat', 'x.ps1', 'a.lnk', 'b.hta', 'c.js', 'd.msi',
    'e.dmg', 'f.pkg', 'g.command', 'h.app', 'i.sh', 'j.AppImage', 'k.deb', 'l.desktop', 'm.jar',
    'setup.exe.', 'setup.exe ', 'photo‮gpj.exe', 'map.zip.exe']) {
    assert.equal(isRunnableFile(name), true, name);
  }
  for (const name of ['map.zip', 'guide.pdf', 'save.dat', 'image.png', 'notes.txt', 'exe', '.exe', 'data.json',
    'setup.exe.zip']) {
    assert.equal(isRunnableFile(name), false, name);
  }
});

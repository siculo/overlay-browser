const { test } = require('node:test');
const assert = require('node:assert/strict');
const { permissionDecision, permissionGranted, linkScheme, requestingHost } = require('../../permissions');

test('fullscreen and writing to the clipboard are granted', () => {
  assert.equal(permissionDecision('fullscreen'), 'allow');
  assert.equal(permissionDecision('clipboard-sanitized-write'), 'allow');
  assert.equal(permissionGranted('fullscreen'), true);
  assert.equal(permissionGranted('clipboard-sanitized-write'), true);
});

test('everything else is denied, also permissions unknown today', () => {
  for (const p of ['media', 'geolocation', 'notifications', 'clipboard-read', 'display-capture', 'midi', 'midiSysex',
    'pointerLock', 'keyboardLock', 'fileSystem', 'idle-detection', 'window-management', 'storage-access',
    'top-level-storage-access', 'speaker-selection', 'mediaKeySystem', 'hid', 'serial', 'usb', 'unknown', 'new-one']) {
    assert.equal(permissionDecision(p), 'deny', p);
    assert.equal(permissionGranted(p), false, p);
  }
  assert.equal(permissionGranted('openExternal'), false);
});

test('a link to another application is confirmed by the user', () => {
  assert.equal(permissionDecision('openExternal', { externalURL: 'steam://run/123' }), 'ask');
  assert.equal(permissionDecision('openExternal', { externalURL: 'mailto:someone@example.com' }), 'ask');
  assert.equal(permissionDecision('openExternal', { externalURL: 'Discord://invite' }), 'ask');
});

test('links to files, network shares and dangerous handlers are denied without asking', () => {
  for (const url of ['file:///etc/passwd', 'smb://server/share', 'SMB://server/share', 'search-ms:query=x',
    'ms-msdt:/id', 'https://example.com', 'javascript:alert(1)', 'not a link', '', undefined]) {
    assert.equal(permissionDecision('openExternal', { externalURL: url }), 'deny', String(url));
  }
  assert.equal(permissionDecision('openExternal'), 'deny');
  assert.equal(permissionDecision('openExternal', null), 'deny');
});

test('scheme and host shown in the confirmation', () => {
  assert.equal(linkScheme('Steam://run/1'), 'steam');
  assert.equal(linkScheme('mailto:a@b.c'), 'mailto');
  assert.equal(linkScheme('nothing'), null);
  assert.equal(requestingHost('https://wiki.example.com:8443/page?x=1'), 'wiki.example.com:8443');
  assert.equal(requestingHost('file:///index.html'), '');
  assert.equal(requestingHost(undefined), '');
});

// The files the site pages download (main.js, 'downloads'): the name shown
// in the confirmation, and the kinds of file that can start a program.

// Characters that change how a name reads without being seen: control
// characters and the bidirectional marks and overrides ("photo‮gpj.exe"
// would read "photoexe.jpg").
const HIDDEN = /[\u0000-\u001f\u007f​-‏‪-‮⁠-⁩﻿]/g;
const MAX_NAME = 100;

// The file's name as the confirmation shows it: without hidden characters,
// at most MAX_NAME characters with its extension kept.
function shownFileName(name) {
  const clean = String(name ?? '').replace(HIDDEN, '').trim() || 'download';
  if (clean.length <= MAX_NAME) return clean;
  const ext = extension(clean);
  const keep = ext ? `.${ext}` : '';
  return `${clean.slice(0, MAX_NAME - keep.length - 1)}…${keep}`;
}

// Programs, scripts, installers and shortcuts on Windows, macOS and Linux.
const RUNNABLE = new Set([
  // Windows
  'exe', 'com', 'scr', 'pif', 'msi', 'msp', 'msix', 'msixbundle', 'appx', 'appxbundle', 'bat', 'cmd',
  'ps1', 'psm1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'hta', 'cpl', 'msc', 'lnk', 'url', 'reg',
  'inf', 'scf', 'application', 'appref-ms', 'jar', 'dll', 'sys', 'iso', 'img', 'vhd', 'vhdx',
  // macOS
  'app', 'dmg', 'pkg', 'mpkg', 'command', 'tool', 'terminal', 'workflow', 'scpt', 'applescript',
  // Linux and Unix
  'sh', 'bash', 'zsh', 'csh', 'run', 'bin', 'appimage', 'deb', 'rpm', 'desktop', 'flatpakref', 'snap',
  // Interpreted
  'py', 'pyw', 'pl', 'rb', 'php',
]);

// Last extension, lower case; Windows ignores the dots and spaces at the
// end of a name ("setup.exe." runs as setup.exe).
function extension(name) {
  const trimmed = String(name ?? '').replace(HIDDEN, '').replace(/[. ]+$/, '');
  const dot = trimmed.lastIndexOf('.');
  return dot > 0 ? trimmed.slice(dot + 1).toLowerCase() : '';
}

const isRunnableFile = (name) => RUNNABLE.has(extension(name));

module.exports = { shownFileName, isRunnableFile };

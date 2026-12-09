// The app's data folder (userData: preferences, sessions, cookies, log).
// The packages use `overlay-browser`, the app run from the sources
// (`npm start`) `overlay-browser-dev`: the packages encrypt the cookies
// (Electron fuses, see docs/build.md), which the Electron of node_modules
// cannot read, and the two would otherwise share them. The UI tests give
// their own folder.
const fs = require('fs');
const path = require('path');

const DATA_DIR = 'overlay-browser';
const DEV_DATA_DIR = 'overlay-browser-dev';

// `appData`: app.getPath('appData'); `packaged`: app.isPackaged;
// `testDir`: the folder given by a UI test, or null.
function userDataDir({ appData, packaged, testDir = null }) {
  if (testDir) return path.resolve(testDir);
  return path.join(appData, packaged ? DATA_DIR : DEV_DATA_DIR);
}

// First run from the sources: the development folder starts with the
// preferences of the packaged app (lists, settings), nothing else (no
// cookies nor browsing data). Only when the folder does not exist yet:
// afterwards the two folders are independent. Returns true if copied.
function seedDevData(devDir, packagedDir) {
  if (fs.existsSync(devDir)) return false;
  fs.mkdirSync(devDir, { recursive: true });
  const prefs = path.join(packagedDir, 'prefs.json');
  if (!fs.existsSync(prefs)) return false;
  fs.copyFileSync(prefs, path.join(devDir, 'prefs.json'));
  return true;
}

module.exports = { userDataDir, seedDevData };

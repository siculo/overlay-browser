// Checks that the Electron fuses of the packages built in dist/ are those
// set in package.json (build.electronFuses, written by electron-builder
// when packaging). Run after a build (`npm run check:fuses`, and in the
// release workflow): the fuses exist only in the packaged executable, the
// tests run on the Electron of node_modules.
const fs = require('fs');
const path = require('path');

// The config key as named by @electron/fuses (runAsNode -> RunAsNode).
const fuseName = (key) => key[0].toUpperCase() + key.slice(1);

// What differs between `config` (package.json's build.electronFuses) and
// `wire` (getCurrentFuseWire of a package: fuse index -> state). `options`:
// FuseV1Options (name -> index), `states`: FuseState (ENABLE, DISABLE...).
// Returns [{ fuse, expected, actual }], empty if all match.
function fuseMismatches(config, wire, options, states) {
  const out = [];
  for (const [key, expected] of Object.entries(config)) {
    const index = options[fuseName(key)];
    if (index === undefined) {
      out.push({ fuse: key, expected, actual: 'unknown fuse' });
      continue;
    }
    const state = wire[index];
    const actual = state === states.ENABLE ? true : state === states.DISABLE ? false : 'not set';
    if (actual !== expected) out.push({ fuse: key, expected, actual });
  }
  return out;
}

// The packaged executables electron-builder leaves in `dist` (the folders
// the installers are made from).
function builtExecutables(dist, productName, executableName) {
  const candidates = [
    path.join(dist, 'linux-unpacked', executableName),
    path.join(dist, 'win-unpacked', `${productName}.exe`),
    ...['mac', 'mac-arm64', 'mac-x64', 'mac-universal'].map((d) => path.join(dist, d, `${productName}.app`)),
  ];
  return candidates.filter((p) => fs.existsSync(p));
}

async function main() {
  const { getCurrentFuseWire, FuseV1Options } = require('@electron/fuses');
  const { FuseState } = require('@electron/fuses/dist/constants');
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const config = pkg.build?.electronFuses ?? {};
  const executables = builtExecutables(path.join(root, 'dist'), pkg.build.productName, pkg.build.executableName ?? pkg.name);
  if (!executables.length) {
    console.error('check-fuses: no package in dist/, build one first');
    process.exit(1);
  }
  let failed = false;
  for (const exe of executables) {
    const mismatches = fuseMismatches(config, await getCurrentFuseWire(exe), FuseV1Options, FuseState);
    for (const m of mismatches) console.error(`${exe}: ${m.fuse} is ${m.actual}, expected ${m.expected}`);
    if (mismatches.length) failed = true;
    else console.log(`${exe}: fuses as in package.json`);
  }
  process.exit(failed ? 1 : 0);
}

if (require.main === module) main().catch((err) => { console.error(err); process.exit(1); });

module.exports = { fuseMismatches, builtExecutables };

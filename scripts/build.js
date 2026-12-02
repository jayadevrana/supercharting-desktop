'use strict';
// One electron-builder run per architecture, so each installer holds a single arch and has a clear name.
// 32-bit Windows uses Electron 43 (the last major with a win32-ia32 build, still inside Electron's support window).
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const plat = process.argv[2];
const runs = plat === 'win'
  ? [['--win', '--x64'], ['--win', '--arm64'], ['--win', '--ia32', '-c.electronVersion=43.8.13']]
  : [['--linux', '--x64'], ['--linux', '--arm64']];
const dist = path.join(__dirname, '..', 'dist'), keep = path.join(__dirname, '..', 'release');
fs.mkdirSync(keep, { recursive: true });
for (const args of runs) {
  fs.rmSync(dist, { recursive: true, force: true });
  execFileSync(process.execPath, [require.resolve('electron-builder/cli.js'), ...args, '--publish', 'never'], { stdio: 'inherit' });
  for (const f of fs.readdirSync(dist)) if (/\.(exe|AppImage|deb|blockmap|yml)$/.test(f) && f !== 'builder-debug.yml') {
    // latest*.yml: keep the x64 copy (the update check reads only the version from it)
    if (/^latest/.test(f) && fs.existsSync(path.join(keep, f)) && !args.includes('--x64')) continue;
    fs.copyFileSync(path.join(dist, f), path.join(keep, f));
  }
}

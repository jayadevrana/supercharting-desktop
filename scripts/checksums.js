'use strict';
// Writes dist/SHA256SUMS.txt for every release file (installers, portables, AppImages, debs).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const dir = path.join(__dirname, '..', 'release');
const files = fs.readdirSync(dir).filter((f) => /\.(exe|AppImage|deb)$/.test(f)).sort();
const lines = files.map((f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, f))).digest('hex') + '  ' + f);
fs.writeFileSync(path.join(dir, 'SHA256SUMS.txt'), lines.join('\n') + '\n');
console.log(lines.join('\n'));

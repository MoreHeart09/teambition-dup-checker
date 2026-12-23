const fs = require('node:fs');
const crypto = require('node:crypto');
const hash = crypto.createHash('sha256').update(fs.readFileSync('Teambition.zip')).digest('hex');
const tag = 'v' + require('../manifest.json').version;
const cmd = fs.readFileSync('install.cmd','utf8');
const marker = "$tag='latest'; $sha='';";
if (!cmd.includes(marker)) throw Error('Installer template changed');
fs.writeFileSync('install.cmd', cmd.replace(marker, "$tag='"+tag+"'; $sha='"+hash+"';"));

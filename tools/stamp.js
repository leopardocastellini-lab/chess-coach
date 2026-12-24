// Writes the list of app files and a version made from their contents into sw.js.
//   node tools/stamp.js          update sw.js
//   node tools/stamp.js --check  fail if sw.js is out of date (used by npm test)
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const walk = (d) => readdirSync(root + d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}${e.name}/`) : [`${d}${e.name}`]));
const files = ['index.html', 'manifest.webmanifest', ...['css/', 'data/', 'js/', 'icons/', 'vendor/'].flatMap(walk)].filter((f) => !/(LICENSE|Copying\.txt|package\.json|\.ico)$/.test(f)).sort();
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(/\.(html|css|js|json|svg|webmanifest)$/.test(f) ? readFileSync(root + f, 'utf8').replace(/\r\n/g, '\n') : readFileSync(root + f));
const old = readFileSync(root + 'sw.js', 'utf8').replace(/\r\n/g, '\n');
const next = old.replace(/const VERSION = '.*';/, `const VERSION = '${hash.digest('hex').slice(0, 12)}';`).replace(/const FILES = \[[\s\S]*?\];/, `const FILES = ${JSON.stringify(['./', ...files], null, 1).replace(/\n\s*/g, ' ')};`);
if (process.argv.includes('--check')) { if (next !== old) { console.log('sw.js is out of date: run  node tools/stamp.js'); process.exit(1); } console.log('sw.js is up to date'); }
else { writeFileSync(root + 'sw.js', next); console.log(`${files.length} files, ${/VERSION = '(.*)'/.exec(next)[1]}`); }

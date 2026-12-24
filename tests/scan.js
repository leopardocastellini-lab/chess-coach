// Reads raw pixel files made by scan-files.py and prints the boards:  node tests/scan.js file.rgba…
import { readFileSync } from 'node:fs';
import { loadNet } from '../js/net.js';
import { scanPixels } from '../js/scan-worker.js';
const b = readFileSync(new URL('../vendor/fenshot/chess-tiles-v2.bin', import.meta.url));
const net = loadNet(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
export async function scanFile(f) { const [, w, h] = /_(\d+)x(\d+)\.rgba$/.exec(f); const d = readFileSync(f); return scanPixels(new Uint8ClampedArray(d.buffer, d.byteOffset, d.length), +w, +h, net); }
if (process.argv[1].endsWith('scan.js')) for (const f of process.argv.slice(2)) {
  const t = performance.now(), s = await scanFile(f);
  console.log(f.split(/[\\/]/).pop(), s ? `${s.rows.join('/')} reliable=${s.reliable} whiteBelow=${s.whiteBelow} worst=${Math.min(...s.sure).toFixed(2)} lit=${s.lit.map((i) => `r${i >> 3}c${i & 7}`)} mover=${s.mover}` : 'NO BOARD', `${Math.round(performance.now() - t)}ms`);
}

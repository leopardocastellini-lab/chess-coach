// In finished games: every piece of yours that can be won must show up as the threat, or have a reason not to.
//   node tests/danger.js file.pgn w|b
import { readFileSync } from 'node:fs';
import { readInput } from '../js/pgn.js';
import { analysePosition } from '../js/analyse.js';
import { nodeEngine } from './node-engine.js';
const [file, you] = process.argv.slice(2);
const g = readInput(readFileSync(file, 'utf8'))[0];
if (!g.over) { console.log('skipped: not finished'); process.exit(0); }
const jobs = g.moves.map((m, i) => ({ m, i })).filter((x) => x.m.color === you);
let named = 0, none = 0;
await Promise.all(Array.from({ length: 5 }, async () => {
  const e = nodeEngine();
  for (let x; (x = jobs.shift());) {
    const r = await analysePosition(e, { fen: x.m.before, you, prev: g.moves[x.i - 1] || null });
    const big = r.danger.mine.filter((d) => d.gain >= 2);
    if (!big.length || r.inCheck) continue;
    if (r.threat) named++; else { none++; console.log(`  move ${Math.floor(x.i / 2) + 1}: ${big.map((d) => d.move.san)} not named. fen ${x.m.before}  score ${JSON.stringify(r.score)}`); }
  }
  e.close();
}));
console.log(`${file.split('/').pop()}: danger named as a threat ${named} times, left out ${none} times`);
process.exit(0);

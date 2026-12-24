// Prints what the coach says:  node tests/show.js file.pgn [w|b] [from ply] [to ply]
import { readFileSync } from 'node:fs';
import { readInput } from '../js/pgn.js';
import { nodeEngine } from './node-engine.js';
import { analysePosition, scanGame, LABELS } from '../js/analyse.js';
import { standing } from '../js/explain.js';
const [file, you = 'w', a = '0', b = '999'] = process.argv.slice(2);
const g = readInput(readFileSync(file, 'utf8'))[0];
const e = nodeEngine();
if (b === 'scan') {
  const t = Date.now();
  const s = await scanGame(e, g);
  g.moves.forEach((m, i) => console.log(`${m.color === 'w' ? Math.floor(i / 2) + 1 + '.' : '   ...'} ${m.san.padEnd(8)} ${LABELS[s[i].label]}  before ${JSON.stringify(s[i].white)}`));
  console.log((Date.now() - t) / 1000, 's');
} else for (let i = +a; i < Math.min(g.moves.length, +b); i++) {
  const m = g.moves[i];
  if (process.argv[6] === 'mine' && m.color !== you) continue;
  const t = Date.now();
  const r = await analysePosition(e, { fen: m.before, you, played: m.uci, prev: g.moves[i - 1] || null });
  console.log(`\n=== ${Math.floor(i / 2) + 1}${m.color === 'w' ? '.' : '...'} (${r.yourTurn ? 'you' : 'they'} to move) ${standing(r.score, r.yourTurn ? 'you' : 'they')}  [${((Date.now() - t) / 1000).toFixed(1)}s]`);
  if (r.threat) console.log(`  THREAT ${r.threat.move.san}: ${r.threat.reasons.map((x) => x.text).join(' | ')}`);
  const show = (tag, x) => console.log(`  ${tag} ${x.move.san} (${x.score.cp ?? 'M' + x.score.mate}): ${x.reasons.map((q) => `[${q.kind}] ${q.text}`).join(' | ')}   {${x.line.map((l) => l.san).join(' ')}}`);
  show('BEST', r.best);
  if (r.played) console.log(`  PLAYED ${r.played.move.san}: ${LABELS[r.played.label]} ${r.played.text || ''}`);
  r.alts.forEach((x) => show(`ALT <${x.compare}>`, x));
  r.traps.forEach((x) => console.log(`  TRAP ${x.move.san} (${x.score.cp ?? 'M' + x.score.mate}): ${x.text}`));
}
e.close();

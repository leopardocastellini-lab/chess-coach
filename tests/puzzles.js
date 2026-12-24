// Checks every puzzle: legal moves, the right side to solve, and that the theme is true where it can be checked.
//   node tests/puzzles.js --drop   removes the ones that fail (run it after tools/puzzles.py)
import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from '../vendor/chess.js';
import { uciMove, winnable } from '../js/rules.js';
const file = new URL('../data/puzzles.json', import.meta.url), drop = process.argv.includes('--drop'), failed = new Set();
const all = JSON.parse(readFileSync(file, 'utf8'));
let n = 0, bad = 0, loose = 0, hang = 0; const ids = new Set();
for (const [skill, list] of Object.entries(all)) for (const [id, fen, line, , theme] of list) {
  n++;
  try {
    if (ids.has(id)) throw new Error('twice'); ids.add(id);
    const c = new Chess(fen), moves = line.split(' ');
    if (moves.length % 2) throw new Error('odd number of moves');
    c.move(uciMove(moves[0]));
    if (theme === 'hangingPiece') { hang++; if (winnable(c.fen()).length) loose++; }
    for (const m of moves.slice(1)) c.move(uciMove(m));
    if (/mate/i.test(theme) !== c.isCheckmate()) throw new Error(`theme ${theme} but checkmate is ${c.isCheckmate()}`);
  } catch (e) { bad++; failed.add(id); console.log(skill, id, e.message); }
}
console.log(`${n} puzzles, ${bad} bad; free piece confirmed in ${loose} of ${hang} "hanging piece" puzzles`);
if (drop && bad) { writeFileSync(file, `{\n${Object.entries(all).map(([k, v]) => `"${k}": [\n${v.filter((x) => !failed.has(x[0])).map((x) => JSON.stringify(x)).join(',\n')}\n]`).join(',\n')}\n}\n`); console.log('removed them'); }
process.exit(bad && !drop ? 1 : 0);

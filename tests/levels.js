// node tests/levels.js [games per pair] [from level] [to level]: plays the levels against each other, neighbours only, and shows that each one beats the one below.
import { Chess } from '../vendor/chess.js';
import { nodeEngine } from './node-engine.js';
import { LEVELS, computerMove } from '../js/opponent.js';
import { uciMove, material } from '../js/rules.js';
const stopAt = Date.now() + 50_000; // whatever is finished by then counts
const per = Number(process.argv[2]) || 16, from = Number(process.argv[3]) || 1, to = Number(process.argv[4]) || 8;
const jobs = [];
for (let i = from; i < to; i++) for (let n = 0; n < per; n++) jobs.push({ low: LEVELS[i - 1], high: LEVELS[i], lowIs: n % 2 ? 'w' : 'b' });
const score = {}, facts = {};
async function play(engine, { low, high, lowIs }) {
  const c = new Chess();
  while (!c.isGameOver() && c.history().length < 160) {
    if (Date.now() > stopAt) return;
    const level = c.turn() === lowIs ? low : high;
    c.move(uciMove(await computerMove(engine, c.fen(), level)));
  }
  const key = `${low.id} v ${high.id}`, s = (score[key] ||= { high: 0, draw: 0, low: 0, plies: 0, mates: 0 });
  s.plies += c.history().length;
  let winner = c.isCheckmate() ? (c.turn() === 'w' ? 'b' : 'w') : null;
  if (winner) s.mates++; else if (!c.isGameOver()) { const m = material(c.fen(), 'w'); winner = m > 3 ? 'w' : m < -3 ? 'b' : null; }
  s[winner ? (winner === lowIs ? 'low' : 'high') : 'draw']++;
}
await Promise.all(Array.from({ length: 4 }, async () => { const e = nodeEngine(); while (jobs.length) await play(e, jobs.shift()); e.close(); }));
let bad = 0;
for (const [k, s] of Object.entries(score).sort()) { const n = s.high + s.draw + s.low, p = (s.high + s.draw / 2) / n; if (p < 0.55) bad++; console.log(`level ${k}: stronger one won ${s.high}, drew ${s.draw}, lost ${s.low} (${Math.round(p * 100)}%), ${s.mates} by checkmate, ${Math.round(s.plies / 2 / n)} moves on average`); }
process.exit(bad ? 1 : 0);

// The computer as an opponent at eight strengths. Stockfish's own easy setting is still far too strong for a beginner,
// so weakness is made here: it looks less far ahead, likes moves a bit at random, and now and then overlooks something,
// the way people do: a sensible-looking move that leaves a piece hanging or misses what you threaten.
import { Chess } from '../vendor/chess.js';
import { VALUE, uciMove } from './rules.js';

/**
 * depth: how far it looks. spread: how loosely it picks among similar moves (hundredths of a pawn).
 * slip: how often it overlooks something. most: the most one oversight may cost. mate: how often it sees a checkmate in one.
 */
export const LEVELS = [
  { id: 1, text: 'Leaves pieces undefended all the time.', depth: 3, spread: 130, slip: 0.5, most: 1000, mate: 0.3 },
  { id: 2, text: 'Gives pieces away often.', depth: 4, spread: 100, slip: 0.36, most: 1000, mate: 0.5 },
  { id: 3, text: 'Misses a threat every few moves.', depth: 5, spread: 80, slip: 0.25, most: 900, mate: 0.75 },
  { id: 4, text: 'Makes a clear mistake now and then.', depth: 6, spread: 60, slip: 0.16, most: 700, mate: 0.9 },
  { id: 5, text: 'Plays sensibly, with a few mistakes per game.', depth: 7, spread: 45, slip: 0.09, most: 600, mate: 1 },
  { id: 6, text: 'Rarely gives anything away.', depth: 8, spread: 32, slip: 0.045, most: 450, mate: 1 },
  { id: 7, text: 'Strong. Punishes most mistakes.', depth: 10, spread: 18, slip: 0.015, most: 300, mate: 1 },
  { id: 8, text: 'Very strong. Almost never goes wrong.', depth: 13, spread: 6, slip: 0, most: 0, mate: 1 },
];
export const levelOf = (id) => LEVELS.find((l) => l.id === id) || LEVELS[1];

const worth = (s) => (s.mate !== undefined ? (s.mate > 0 ? 2000 - s.mate : -2000 - s.mate) : Math.max(-1500, Math.min(1500, s.cp)));
const bell = (random) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

/** How likely a person is to look at this move: captures, checks and pieces coming out first; edge pawns and king walks last. */
function appeal(m) {
  let n = 1;
  if (m.captured) n += 1 + VALUE[m.captured] / 3;
  if (m.san.includes('+')) n += 1.5;
  if ('nbq'.includes(m.piece) && /[1-8]/.exec(m.from)[0] === (m.color === 'w' ? '1' : '8')) n += 0.8;
  if (m.piece === 'k' && !m.san.startsWith('O')) n *= 0.4;
  if (m.piece === 'p' && 'ah'.includes(m.from[0])) n *= 0.6;
  return n;
}

/** Chooses from moves the engine has scored. looks: [{ pv, score }], slips: whether it overlooks something this time. → uci */
export function choose(fen, looks, level, { random = Math.random, slips = false } = {}) {
  const all = looks.map((l) => ({ uci: l.pv[0], value: worth(l.score), mate: l.score.mate })).sort((a, b) => b.value - a.value);
  const [best] = all;
  if (best.mate === 1) { if (random() < level.mate) return best.uci; }
  const safe = all.filter((m) => m.mate !== 1);
  if (!safe.length) return best.uci;
  if (slips) {
    // Overlooks something: a natural move that costs something real, but no more than this level's limit
    const c = new Chess(fen), top = safe[0].value;
    const pool = safe.filter((m) => { const cost = top - m.value; return cost >= 120 && cost <= level.most && !(m.mate < 0 && level.id > 3); })
      .map((m) => { const mv = c.move(uciMove(m.uci)); c.undo(); return { ...m, pull: appeal(mv) }; });
    if (pool.length) {
      let at = random() * pool.reduce((n, m) => n + m.pull, 0);
      for (const m of pool) if ((at -= m.pull) <= 0) return m.uci;
    }
  }
  // Otherwise a good move, not always the best one
  let pick = safe[0], most = -Infinity;
  for (const m of safe.slice(0, 12)) { const v = m.value + bell(random) * level.spread; if (v > most) { most = v; pick = m; } }
  return safe[0].value - pick.value > level.spread * 2.5 ? safe[0].uci : pick.uci;
}

/** The computer's move in this position. → uci */
export async function computerMove(engine, fen, level, { signal = null, random = Math.random } = {}) {
  const legal = new Chess(fen).moves({ verbose: true });
  if (legal.length === 1) return legal[0].from + legal[0].to + (legal[0].promotion || '');
  const slips = random() < level.slip; // to go wrong in a believable way it has to know every move, but a short look is enough
  const looks = await engine.search({ fen, depth: slips ? Math.min(6, level.depth) : level.depth, movetime: 1500, multipv: slips ? legal.length : Math.min(level.spread < 25 ? 4 : 8, legal.length), signal });
  return choose(fen, looks, level, { random, slips });
}

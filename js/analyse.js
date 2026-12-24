// Runs the searches for one position (threat, best moves, tempting bad moves) and for a whole game.
import { Chess } from '../vendor/chess.js';
import { scoreValue, flipScore, winChance } from './engine.js';
import { VALUE, other, passFen, inDanger, winnable, exchange, playLine, outcome, handsOver, uciMove } from './rules.js';
import { explainMove, explainBad, moveWords } from './explain.js';

/** What the side NOT to move would like to do if it could move now. null if in check or nothing serious. */
export async function findThreat(engine, fen, currentScore, you, signal, { depth = 12, movetime = 700 } = {}) {
  const f = passFen(fen);
  if (!f) return null;
  const now = flipScore(currentScore); // from the threatening side's view
  /** Is this line a real threat: checkmate, a capture that pays, or a short tactic that wins something? */
  const weigh = (t) => {
    if (!t) return null;
    const line = playLine(f, t.pv), out = outcome(line);
    const mate = t.score.mate > 0 && !(now.mate > 0);
    const grabs = line[0].captured ? exchange(new Chess(f), uciMove(line[0].uci)) : 0;
    const real = grabs >= 1 ? out.gain >= 1 || !out.settled : out.settled && (out.gain >= 2 ? out.plies <= 7 : out.gain >= 1 && out.plies <= 3);
    return mate || (real && scoreValue(t.score) - scoreValue(now) >= 120) ? { top: t, out, mate } : null;
  };
  const [first] = await engine.search({ fen: f, depth, movetime, signal });
  let hit = weigh(first);
  if (!hit) {
    // The engine preferred something else, but a piece that can simply be taken must not go unmentioned
    const [loose] = winnable(f);
    if (loose?.gain >= 2) { const [t] = await engine.search({ fen: f, depth, movetime: 400, moves: [loose.move.from + loose.move.to + (loose.move.san.includes('=') ? 'q' : '')], signal }); hit = weigh(t); }
  }
  if (!hit) return null;
  const { top, out, mate } = hit;
  const info = explainMove({ fen: f, pv: top.pv, score: top.score, you });
  const strong = info.reasons.filter((x) => x.weight >= 60 && x.kind !== 'saves');
  return { fen: f, mate: mate && top.score.mate, gain: out.gain, score: top.score, ...info, reasons: (strong.length ? strong : info.reasons).slice(0, 2) };
}

/**
 * Full look at one position. `onStage(partial)` is called as results come in.
 * played: the move played in the game (uci) or null. prev: the move that led here.
 */
export async function analysePosition(engine, { fen, you, played = null, prev = null, signal = null, onStage = () => {}, traps = true, pace = 1, lines = 4 }) {
  const chess = new Chess(fen);
  const me = fen.split(' ')[1];
  const res = { fen, you, toMove: me, yourTurn: me === you, inCheck: chess.inCheck(), done: false };
  if (chess.isGameOver()) {
    res.over = chess.isCheckmate() ? (me === you ? 'You are checkmated.' : 'Checkmate: you won.')
      : chess.isStalemate() ? 'Stalemate: a draw, because the side to move has no legal move.' : 'The game is a draw.';
    res.done = true; onStage(res); return res;
  }
  const legal = chess.moves({ verbose: true });
  res.danger = { mine: inDanger(fen, you), theirs: inDanger(fen, other(you)) };
  if (res.inCheck) {
    const king = chess.board().flat().find((p) => p && p.type === 'k' && p.color === me).square;
    res.checkers = chess.attackers(king, other(me)).map((s) => ({ square: s, type: chess.get(s).type }));
  }

  // 1. Best moves
  const top = await engine.search({ fen, depth: 16, movetime: 2200 * pace, multipv: Math.min(lines, legal.length), signal });
  if (!top.length) throw new Error('The engine gave no answer for this position.');
  res.score = top[0].score;

  // 2. The threat against the side to move
  res.threat = await findThreat(engine, fen, top[0].score, you, signal, { movetime: 700 * pace });
  // findThreat has looked at the biggest capture: if it still found no threat, taking doesn't pay right now
  const [atRisk] = res.yourTurn ? res.danger.mine : res.danger.theirs;
  if (!res.threat && !res.inCheck && atRisk?.gain >= 2) res.guarded = atRisk;
  onStage(res);

  const full = (t, isBest = false) => lookGood(engine, res, t, { prev, signal, isBest });
  res.best = await full(top[0], true);
  res.only = legal.length === 1;
  onStage(res);

  // 3. Other good moves: close to the best one in winning chances
  res.alts = [];
  for (const t of top.slice(1)) {
    if (!isGood(top[0].score, t.score)) continue;
    const line = playLine(fen, t.pv);
    if (judge(top[0].score, t.score, res.best.out, { gain: outcome(line).gain, hangs: handsOver(line) })) continue; // gives something away
    const a = await full(t);
    a.compare = compareWords(top[0].score, t.score);
    res.alts.push(a);
  }
  // If the engine's favourite has no easy reason but another good move does, point at that one
  const easy = (m) => ['mate', 'free', 'winning-trade', 'fork', 'recapture', 'saves', 'stops-mate', 'promotion', 'skewer', 'threat', 'meets'].includes(m.reasons[0].kind);
  if (!easy(res.best)) {
    const i = res.alts.findIndex(easy);
    if (i >= 0) { const [m] = res.alts.splice(i, 1); m.simple = true; res.alts.unshift(m); }
  }
  res.alone = !res.alts.length && legal.length > 1;
  onStage(res);

  // 4. The game move
  if (played) { res.played = await reviewMove(engine, res, played, { prev, signal }); onStage(res); }

  if (!traps) { res.done = true; onStage(res); return res; }

  // 5. Tempting moves that don't work: captures, checks and attacks a person would look at first
  const wide = await engine.search({ fen, depth: 8, movetime: 900, multipv: legal.length, signal });
  const byUci = new Map(wide.map((t) => [t.pv[0], t.score]));
  const skip = new Set([played, res.best.move.uci, ...res.alts.map((a) => a.move.uci)]);
  const danger = new Set(inDanger(fen, me).map((d) => d.square));
  const cands = legal.map((m) => {
    const uci = m.from + m.to + (m.promotion || '');
    const s = byUci.get(uci);
    if (!s || skip.has(uci) || (m.promotion && m.promotion !== 'q') || isGood(top[0].score, s, 1.6)) return null;
    let pull = 0;
    if (m.captured) pull += 2 + VALUE[m.captured];
    if (m.san.includes('+')) pull += 4;
    if (danger.has(m.from)) pull += 2;
    const c = new Chess(m.after);
    for (const p of c.board().flat()) if (p && p.color === other(me) && p.type !== 'p' && VALUE[p.type] > VALUE[m.piece] && c.attackers(p.square, me).includes(m.to)) { pull += 2; break; }
    return pull ? { uci, pull } : null;
  }).filter(Boolean).sort((a, b) => b.pull - a.pull).slice(0, 4);
  res.traps = [];
  for (const c of cands) {
    if (res.traps.length >= 2) break;
    const b = await lookBad(engine, res, c.uci, signal);
    if (isGood(top[0].score, b.score, 1.6)) continue; // the deeper look says it's fine
    if (b.kind === 'drift') continue;
    res.traps.push(b);
  }
  res.done = true;
  onStage(res);
  return res;
}

async function lookGood(engine, res, t, { prev = null, signal = null, isBest = false } = {}) {
  const { fen, you, threat } = res;
  const follow = await followUp(engine, fen, t, you, signal);
  const meets = threat && !threat.mate ? await meetThreat(engine, fen, t, threat, you, signal) : null;
  return { ...explainMove({ fen, pv: t.pv, score: t.score, you, prev, threat, follow, meets, isBest, guarded: res.guarded?.square }), score: t.score, pv: t.pv };
}

async function lookBad(engine, res, uci, signal) {
  const { fen, you } = res;
  const [own] = await engine.search({ fen, depth: 14, movetime: 700, moves: [uci], signal });
  const reply = { pv: own.pv.slice(1), score: flipScore(own.score) };
  if (!reply.pv.length) {
    const c = new Chess(fen); c.move(uciMove(uci));
    const [r] = c.isGameOver() ? [] : await engine.search({ fen: c.fen(), depth: 12, movetime: 400, signal });
    if (r) { reply.pv = r.pv; reply.score = r.score; }
  }
  return { score: own.score, ...explainBad({ fen, uci, scoreAfter: own.score, reply, best: res.best, threat: res.threat, you }) };
}

/** Verdict on one move in an analysed position (`res` from analysePosition, at least up to the other good moves). */
export async function reviewMove(engine, res, uci, { prev = null, signal = null } = {}) {
  const listed = [res.best, ...res.alts].find((m) => m.move.uci === uci);
  if (listed) return { listed: true, ...listed, label: listed === res.best ? 'best' : 'good' };
  const b = await lookBad(engine, res, uci, signal);
  const label = judge(res.best.score, b.score, res.best.out, b);
  if (label) return { ...b, label };
  const x = await lookGood(engine, res, { score: b.score, pv: b.line.map((m) => m.uci) }, { prev, signal });
  return { ...x, label: 'good', compare: compareWords(res.best.score, b.score) };
}

/**
 * Verdict on a move in a puzzle, where the best line is already known.
 * → { label: 'best' | 'good' | 'slip' | 'mistake' | 'blunder', text or reasons, … }
 */
export async function judgeAttempt(engine, { fen, you, uci, solution, prev = null, signal = null }) {
  const [top] = await engine.search({ fen, depth: 13, movetime: 600, signal });
  const threat = await findThreat(engine, fen, top.score, you, signal, { depth: 10, movetime: 300 });
  const best = { ...explainMove({ fen, pv: solution, score: top.score, you, prev, threat }), score: top.score };
  return reviewMove(engine, { fen, you, threat, best, alts: [] }, uci, { prev, signal });
}

/** If the opponent passed after this move, what would the mover do? Only counts if it's a new possibility. */
async function followUp(engine, fen, t, you, signal) {
  const [m] = playLine(fen, t.pv, 1);
  const f = passFen(m.after);
  if (!f || t.score.mate !== undefined) return null;
  const [n] = await engine.search({ fen: f, depth: 9, movetime: 250, signal });
  if (!n) return null;
  const line = playLine(f, n.pv);
  if (!line.length) return null;
  if (n.score.mate > 0 && n.score.mate <= 2) {
    const c = new Chess(fen);
    try { if (c.move(uciMove(line[0].uci)).san.endsWith('#')) return null; } catch { /* new possibility */ }
    return { mate: n.score.mate === 1, gain: 0, move: line[0] };
  }
  if (!line[0].captured) return null;
  if (winnable(fen).some((w) => w.square === line[0].to)) return null; // could already be taken before
  return { mate: false, gain: exchange(new Chess(f), uciMove(line[0].uci)), move: line[0] };
}

/** After this move, what if the opponent goes ahead with the threat anyway? */
async function meetThreat(engine, fen, t, threat, you, signal) {
  const [m] = playLine(fen, t.pv, 1);
  const c = new Chess(m.after);
  if (c.inCheck() || t.score.mate !== undefined) return null;
  let done;
  try { done = c.move(uciMove(threat.move.uci)); } catch { return null; }
  if (c.isGameOver()) return null;
  const [n] = await engine.search({ fen: c.fen(), depth: 12, movetime: 350, signal });
  if (!n) return null;
  const mine = outcome(playLine(done.after, n.pv));
  const whole = outcome(playLine(m.after, [threat.move.uci, ...n.pv]));
  if (scoreValue(n.score) < scoreValue(t.score) - 60) return null; // the threat still hurts
  if (whole.settled && whole.gain <= -2 || n.score.mate > 0) {
    const reply = explainMove({ fen: done.after, pv: n.pv, score: n.score, you, prev: done });
    if (reply.reasons[0].weight >= 74 && !reply.reasons[0].text.startsWith('It takes back')) return { san: done.san, reply, gain: mine.gain };
  }
  return whole.settled && whole.gain < 1 ? { san: done.san, harmless: true } : null;
}

/** Is `s` still a good move next to `best`? */
export function isGood(best, s, slack = 1) {
  if (best.mate > 0) return s.mate > 0 || (s.cp ?? -1) >= 900;
  if (s.mate < 0) return best.mate < 0;
  if (best.mate < 0) return false;
  return winChance(best) - winChance(s) <= 5 * slack && best.cp - s.cp <= Math.max(180, 0.25 * best.cp) * slack;
}

function compareWords(best, s) {
  if (best.mate > 0) return s.mate > 0 ? (s.mate > best.mate ? 'Also mates, but slower' : 'Mates just as fast') : 'Still wins, without the quick mate';
  if (s.mate !== undefined) return '';
  const d = best.cp - s.cp;
  if (best.cp >= 700) return d <= 0.1 * best.cp ? 'Just as winning' : 'Also winning';
  return d <= 15 ? 'Just as good' : d <= 60 ? 'Nearly as good' : 'Good, but a bit less';
}

/** Name for a move that isn't good. null = fine. Giving away pieces counts even when you're still winning. */
export function judge(best, s, bestOut = null, b = null) {
  if (s.mate < 0 && !(best.mate < 0)) return 'blunder';
  const d = winChance(best) - winChance(s);
  const cpDrop = scoreValue(best) - scoreValue(s);
  const lost = b?.gain !== undefined ? -b.gain + Math.min(0, bestOut?.gain ?? 0) : 0;
  if (d >= 15 || (lost >= 5 && cpDrop >= 250)) return 'blunder';
  if (d >= 10 || (lost >= 2.5 && cpDrop >= 60) || ((b?.hangs ?? 0) >= 2.5 && cpDrop >= 120)) return 'mistake';
  if (d >= 5) return 'slip';
  return null;
}
export const LABELS = { blunder: 'Big mistake', mistake: 'Mistake', slip: 'Small slip', good: 'Good move', best: 'Best move' };

/**
 * Quick pass over every move of a game. onProgress(i, total, entries).
 * → [{ score (White's view, before the move), label, uci }] with one extra entry for the final position
 */
export async function scanGame(engine, game, { signal = null, onProgress = () => {} } = {}) {
  const fens = [game.startFen, ...game.moves.map((m) => m.after)];
  const looks = [];
  const entries = [];
  for (let i = 0; i < fens.length; i++) {
    const c = new Chess(fens[i]);
    let look;
    if (c.isCheckmate()) look = { score: { mate: 0 }, pv: [], lost: true };
    else if (c.isGameOver()) look = { score: { cp: 0 }, pv: [] };
    else [look] = await engine.search({ fen: fens[i], depth: 13, movetime: 450, signal });
    looks.push(look);
    const white = fens[i].split(' ')[1] === 'w';
    const e = { white: look.lost ? { mate: white ? -0.5 : 0.5 } : white ? look.score : flipScore(look.score), label: null };
    entries.push(e);
    if (i > 0) entries[i - 1].label = judgePlayed(game.moves[i - 1], looks[i - 1], look);
    onProgress(i + 1, fens.length, entries);
  }
  return entries;
}

function judgePlayed(move, before, after) {
  if (after.lost) return before.pv[0] === move.uci ? 'best' : 'good';
  if (before.pv[0] === move.uci) return 'best';
  const s = flipScore(after.score);
  const bestOut = outcome(playLine(move.before, before.pv));
  const line = playLine(move.before, [move.uci, ...after.pv]);
  return judge(before.score, s, bestOut, { gain: outcome(line).gain, hangs: handsOver(line) }) || 'good';
}

export { moveWords };

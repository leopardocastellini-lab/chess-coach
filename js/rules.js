// Facts about a position that can be checked exactly: what attacks what, what can be taken safely, what a line wins.
import { Chess } from '../vendor/chess.js';

export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const other = (c) => (c === 'w' ? 'b' : 'w');
const FILES = 'abcdefgh';

export const uciMove = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || undefined });

/** Same position with the other side to move ("what if you passed?"). null if that isn't legal. */
export function passFen(fen) {
  const p = fen.split(' ');
  if (new Chess(fen).inCheck()) return null;
  p[1] = other(p[1]); p[3] = '-'; p[4] = '0';
  try { new Chess(p.join(' ')); return p.join(' '); } catch { return null; }
}

/** Points gained by making this capture and letting both sides keep capturing on that square while it pays. */
export function exchange(chess, move) {
  const m = chess.move({ from: move.from, to: move.to, promotion: move.promotion });
  let gain = (m.captured ? VALUE[m.captured] : 0) + (m.promotion ? VALUE[m.promotion] - 1 : 0);
  const back = chess.moves({ verbose: true }).filter((x) => x.to === m.to && x.captured && (!x.promotion || x.promotion === 'q'));
  if (back.length) {
    back.sort((a, b) => (VALUE[a.piece] || 99) - (VALUE[b.piece] || 99));
    gain -= Math.max(0, exchange(chess, back[0]));
  }
  chess.undo();
  return gain;
}

/** Pieces the side to move can win right now by simple captures: [{square, piece, gain, move}] biggest first. */
export function winnable(fen) {
  const c = new Chess(fen);
  const best = new Map();
  for (const m of c.moves({ verbose: true })) {
    if (!m.captured || (m.promotion && m.promotion !== 'q')) continue;
    const gain = exchange(c, m);
    if (gain < 1) continue;
    const sq = m.isEnPassant?.() ? m.to[0] + m.from[1] : m.to;
    if (!best.has(sq) || best.get(sq).gain < gain) best.set(sq, { square: sq, piece: m.captured, gain, move: { from: m.from, to: m.to, san: m.san } });
  }
  return [...best.values()].sort((a, b) => b.gain - a.gain);
}

/** Pieces of `color` that the other side could win if it were their move. */
export function inDanger(fen, color) {
  const toMove = fen.split(' ')[1];
  if (toMove !== color) return winnable(fen);
  const f = passFen(fen);
  return f ? winnable(f) : [];
}

export function material(fen, color) {
  let n = 0;
  for (const ch of fen.split(' ')[0]) {
    const v = VALUE[ch.toLowerCase()];
    if (v) n += (ch === ch.toUpperCase()) === (color === 'w') ? v : -v;
  }
  return n;
}
export const countPieces = (fen) => [...fen.split(' ')[0]].filter((c) => 'nbrqNBRQ'.includes(c)).length;

const DIRS = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
DIRS.q = [...DIRS.b, ...DIRS.r];
export const xy = (sq) => [FILES.indexOf(sq[0]), Number(sq[1]) - 1];
const sqAt = (x, y) => (x >= 0 && x < 8 && y >= 0 && y < 8 ? FILES[x] + (y + 1) : null);

/** From a bishop, rook or queen: the first two pieces along each line. */
export function rays(chess, from, type) {
  const out = [];
  const [x0, y0] = xy(from);
  for (const [dx, dy] of DIRS[type] || []) {
    const hit = [];
    for (let x = x0 + dx, y = y0 + dy, s; (s = sqAt(x, y)) && hit.length < 2; x += dx, y += dy) {
      const p = chess.get(s);
      if (p) hit.push({ square: s, ...p });
    }
    if (hit.length) out.push(hit);
  }
  return out;
}

export function pieces(chess, color) {
  return chess.board().flat().filter((p) => p && p.color === color);
}

/** Plays a list of engine moves. → [{san, uci, from, to, piece, captured, promotion, color, before, after}] */
export function playLine(fen, uciMoves, max = 12) {
  const c = new Chess(fen);
  const out = [];
  for (const u of uciMoves.slice(0, max)) {
    try {
      const m = c.move(uciMove(u));
      out.push({ san: m.san, uci: u, from: m.from, to: m.to, piece: m.piece, captured: m.captured || null, promotion: m.promotion || null, color: m.color, before: m.before, after: m.after });
    } catch { break; }
  }
  return out;
}

/**
 * What a line wins or loses for the side that starts it, measured where the captures have settled
 * (not halfway through a trade). → { gain, won: [types], lost: [types], plies }
 * complete: the line is a finished solution that stops at the winning move, so judge its end, less what can be taken back there.
 */
export function outcome(line, complete = false) {
  if (!line.length) return { gain: 0, won: [], lost: [], plies: 0 };
  const me = line[0].color;
  const start = material(line[0].before, me);
  const settled = (i) => {
    const fen = line[i].after;
    const c = new Chess(fen);
    if (c.isCheckmate()) return true;
    if (c.inCheck()) return false;
    return !winnable(fen).length;
  };
  if (complete) {
    const last = line.at(-1), back = winnable(last.after)[0], won = [], lost = [];
    for (const m of line) if (m.captured) (m.color === me ? won : lost).push(m.captured);
    if (back) lost.push(back.piece);
    const promo = (mine) => line.some((m) => m.promotion && (m.color === me) === mine);
    return { gain: material(last.after, me) - start - (back ? back.gain : 0), won, lost, plies: line.length, settled: true, myPromo: promo(true), theirPromo: promo(false) };
  }
  let end = -1;
  for (let i = line.length - 1; i >= 0; i--) if (settled(i)) { end = i; break; }
  if (end < 0) end = 0;
  const gain = material(line[end].after, me) - start;
  // Shortest part of the line that already shows that result
  let plies = end + 1;
  for (let i = 0; i <= end; i++) {
    if (material(line[i].after, me) - start === gain && settled(i) && line.slice(i + 1, end + 1).every((m) => !m.captured && !m.promotion)) { plies = i + 1; break; }
  }
  const won = [], lost = [];
  for (const m of line.slice(0, end + 1)) if (m.captured) (m.color === me ? won : lost).push(m.captured);
  const promo = (mine) => line.slice(0, end + 1).some((m) => m.promotion && (m.color === me) === mine);
  return { gain, won, lost, plies, settled: settled(end), myPromo: promo(true), theirPromo: promo(false) };
}

/**
 * What a move hands over at once: the value the reply wins on the spot, less what the move itself took.
 * line: the move and the reply. A piece given away counts, even if a long line gets some of it back later.
 */
export function handsOver([mv, reply]) {
  if (!reply?.captured) return 0;
  return Math.max(0, exchange(new Chess(mv.after), uciMove(reply.uci)) - (mv.captured ? VALUE[mv.captured] : 0));
}

/** "a rook", "a bishop and a pawn", "a rook for a knight" after cancelling equal trades. */
export function tradeWords(won, lost) {
  const w = [...won], l = [...lost];
  const cancel = (same) => { for (let i = w.length - 1; i >= 0; i--) { const j = l.findIndex((x) => same(w[i], x)); if (j >= 0) { w.splice(i, 1); l.splice(j, 1); } } };
  cancel((a, b) => a === b);
  cancel((a, b) => VALUE[a] === VALUE[b]);
  const sum = (a) => a.reduce((n, t) => n + VALUE[t], 0);
  return { won: listPieces(w), lost: listPieces(l), net: sum(w) - sum(l) };
}
const COUNT = ['', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
export function listPieces(types) {
  const order = ['q', 'r', 'b', 'n', 'p'];
  const parts = order.map((t) => [t, types.filter((x) => x === t).length]).filter((e) => e[1]).map(([t, n]) => `${COUNT[n]} ${NAME[t]}${n > 1 ? 's' : ''}`);
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

// Reads PGN files. Written by hand (instead of chess.js's own loader) because chess.com's analysis exports
// mix in side lines, engine scores and arrow marks, and one bad move shouldn't throw away the whole game.
import { Chess } from '../vendor/chess.js';

const RESULTS = new Set(['1-0', '0-1', '1/2-1/2', '*']);

/** Splits a file that may hold several games. */
export function splitGames(text) {
  const clean = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!clean) return [];
  const games = [];
  let current = [], sawMoves = false;
  for (const line of clean.split('\n')) {
    if (/^\s*\[\w+\s+"/.test(line) && sawMoves) { games.push(current.join('\n')); current = []; sawMoves = false; }
    else if (line.trim() && !/^\s*\[\w+\s+"/.test(line)) sawMoves = true;
    current.push(line);
  }
  if (current.join('').trim()) games.push(current.join('\n'));
  return games;
}

function readHeaders(text) {
  const headers = {};
  const re = /^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm;
  let m, end = 0;
  while ((m = re.exec(text))) { headers[m[1]] = m[2].replace(/\\(.)/g, '$1').replace(/\\/g, ''); end = re.lastIndex; }
  return { headers, body: text.slice(end) };
}

/** Main-line move tokens only: comments, side lines, arrows and scores are skipped. */
function mainLineTokens(body) {
  const out = [];
  let depth = 0, i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === '{') { const e = body.indexOf('}', i); i = e < 0 ? body.length : e + 1; continue; }
    if (ch === ';') { const e = body.indexOf('\n', i); i = e < 0 ? body.length : e + 1; continue; }
    if (ch === '(') { depth++; i++; continue; }
    if (ch === ')') { depth = Math.max(0, depth - 1); i++; continue; }
    if (/\s/.test(ch)) { i++; continue; }
    let j = i;
    while (j < body.length && !/[\s{}();]/.test(body[j])) j++;
    if (j === i) { i++; continue; }
    if (depth === 0) out.push(body.slice(i, j));
    i = j;
  }
  return out;
}

/** → { headers, startFen, moves: [{san, uci, from, to, piece, captured, color, before, after}], result, over, problem } */
export function parseGame(text) {
  const { headers, body } = readHeaders(text);
  let chess, problem = null;
  try { chess = headers.FEN ? new Chess(headers.FEN) : new Chess(); }
  catch { chess = new Chess(); problem = 'The starting position in this file is not valid, so the normal start was used.'; }
  const startFen = chess.fen();
  const moves = [];
  let result = null;
  for (const raw of mainLineTokens(body)) {
    if (RESULTS.has(raw)) { result = raw; break; }
    if (raw.startsWith('$')) continue;
    const san = raw.replace(/^\d+\.+/, '').replace(/[!?]+$/, '').replace(/0/g, 'O');
    if (!san || /^[\d.]+$/.test(san)) continue;
    try { moves.push(plainMove(chess.move(san))); }
    catch {
      const n = Math.floor(moves.length / 2) + 1;
      problem = `Move ${n} ("${raw}") can't be played, so the game stops there.`;
      break;
    }
  }
  result = result && result !== '*' ? result : (headers.Result || result || '*');
  const over = (result && result !== '*') || chess.isGameOver();
  return { headers, startFen, moves, result, over: Boolean(over), problem };
}

export function plainMove(m) {
  return {
    san: m.san, uci: m.from + m.to + (m.promotion || ''), from: m.from, to: m.to, piece: m.piece,
    captured: m.captured || null, promotion: m.promotion || null, color: m.color, before: m.before, after: m.after,
  };
}

/** A PGN file, or a bare position (FEN). Returns a list of parsed games. */
export function readInput(text) {
  const t = String(text).trim();
  if (/^([pnbrqkPNBRQK1-8]+\/){7}[pnbrqkPNBRQK1-8]+(\s|$)/.test(t)) {
    const parts = t.split(/\s+/);
    const fen = [parts[0], parts[1] || 'w', parts[2] || '-', parts[3] || '-', parts[4] || '0', parts[5] || '1'].join(' ');
    new Chess(fen); // throws if it isn't a legal position
    return [{ headers: { Event: 'Position' }, startFen: fen, moves: [], result: '*', over: false, problem: null, isPosition: true, source: t }];
  }
  return splitGames(t).map((g) => ({ ...parseGame(g), source: g })).filter((g) => g.moves.length || g.headers.FEN);
}

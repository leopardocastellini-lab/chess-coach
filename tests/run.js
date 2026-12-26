// npm test: known positions with known answers. No engine needed except for the last part.
import assert from 'node:assert/strict';
import { Chess } from '../vendor/chess.js';
import { splitGames, parseGame, readInput } from '../js/pgn.js';
import { exchange, winnable, inDanger, outcome, playLine, tradeWords, passFen } from '../js/rules.js';
import { explainMove, explainBad, moveWords, standing } from '../js/explain.js';
import { analysePosition, scanGame, judge, isGood, judgeAttempt, reviewMove } from '../js/analyse.js';
import { winChance } from '../js/engine.js';
import { nodeEngine } from './node-engine.js';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { loadNet } from '../js/net.js';
import { scanPixels } from '../js/scan-worker.js';
import { deck, levels, nextPuzzle, gradePuzzle, addDays } from '../js/deck.js';
import { SKILLS, skillFor } from '../js/skills.js';
import { playerName, toGame, gameFeed } from '../js/chesscom.js';
import { LEVELS, choose, computerMove } from '../js/opponent.js';
import { ending, gameText } from '../js/play.js';
import { facts, checkAnswer, asText } from '../js/ai.js';
import { explainWithAi, testKey, cost } from '../js/ai-call.js';
import { claude } from '../js/deck.js';

let ok = 0, failed = 0;
const test = async (name, fn) => { try { await fn(); ok++; } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message.split('\n').slice(0, 6).join('\n      ')}`); } };
const kinds = (x) => x.reasons.map((r) => r.kind);
const has = (x, k) => assert.ok(kinds(x).includes(k), `expected "${k}", got: ${x.reasons.map((r) => `[${r.kind}] ${r.text}`).join(' | ')}`);
const hasNot = (x, k) => assert.ok(!kinds(x).includes(k), `did not expect "${k}": ${x.reasons.map((r) => r.text).join(' | ')}`);
const ex = (fen, pv, extra = {}) => explainMove({ fen, pv: pv.split(' '), score: { cp: 300 }, you: fen.split(' ')[1], ...extra });

// ---- Reading files
await test('side lines, comments, arrows and scores are skipped', () => {
  const g = parseGame('[White "A"]\n[Result "1-0"]\n\n{[%eval +0.3] } 1. e4 {[%cal Gc6d5]} e5 (1... c5 2. Nf3 (2. c3 d5) d6) 2. Nf3! $1 Nc6 ; rest\n3. Bb5 1-0');
  assert.deepEqual(g.moves.map((m) => m.san), ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']); assert.equal(g.over, true);
});
await test("chess.com's odd quote in the event name", () => assert.equal(parseGame('[Event "Let\\\\\'s Play!"]\n\n1. e4 *').headers.Event, "Let's Play!"));
await test('unfinished game is not "over"', () => assert.equal(parseGame('[Result "*"]\n\n1. e4 e5 *').over, false));
await test('checkmate on the board is "over" even with a * result', () => assert.equal(parseGame('1. f3 e5 2. g4 Qh4# *').over, true));
await test('several games in one file', () => assert.equal(splitGames('[White "A"]\n\n1. e4 *\n\n[White "B"]\n\n1. d4 d5 *\n').length, 2));
await test('a wrong move stops the game but keeps the rest', () => { const g = parseGame('1. e4 e5 2. Ke7 Nc6 *'); assert.equal(g.moves.length, 2); assert.match(g.problem, /Move 2/); });
await test('bare position', () => assert.equal(readInput('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1')[0].isPosition, true));
await test('castling written with zeros', () => assert.equal(parseGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. 0-0 *').moves.at(-1).san, 'O-O'));

// ---- Captures
await test('undefended piece can be won', () => assert.equal(winnable('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1')[0].gain, 3));
await test('defended knight cannot be won by a rook', () => assert.equal(winnable('4k3/8/4p3/3n4/8/8/8/3RK3 w - - 0 1').length, 0));
await test('a pinned defender does not count', () => assert.equal(winnable('3k4/8/3r4/2n5/8/B7/8/3RK3 w - - 0 1').some((w) => w.square === 'd6'), true));
await test('pawn takes a defended queen', () => assert.equal(exchange(new Chess('4k3/8/2p5/3q4/4P3/8/8/4K3 w - - 0 1'), { from: 'e4', to: 'd5' }), 8));
await test('danger works for the side to move too', () => assert.equal(inDanger('4k3/8/8/3n4/8/8/8/3RK3 b - - 0 1', 'b')[0].square, 'd5'));
await test('passing is refused while in check', () => assert.equal(passFen('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1'), null));
await test('trades cancel out in words', () => assert.deepEqual(tradeWords(['r', 'n', 'p'], ['b']), { won: 'a rook and a pawn', lost: '', net: 6 }));
await test('a line is not judged halfway through a trade', () => {
  const o = outcome(playLine('4k3/8/4p3/3n4/8/8/3R4/3RK3 w - - 0 1', ['d2d5'])); assert.equal(o.settled, false);
});

// ---- Reasons
await test('back-rank mate', () => has(ex('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 'd1d8', { score: { mate: 1 } }), 'mate'));
await test('free piece', () => { const x = ex('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1', 'd1d5 e8e7'); has(x, 'free'); assert.match(x.reasons[0].text, /knight on d5 for free/); });
await test('knight fork', () => has(ex('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7 e8d7 c7a8'), 'fork'));
await test('a fork that can be taken but still wins is called a fork', () => {
  const x = ex('4r1k1/ppN2pp1/7p/4n3/8/7P/PPP2PP1/4R1K1 b - - 0 1', 'e5f3 g2f3 e8e1', { you: 'b', complete: true }); has(x, 'fork'); hasNot(x, 'sacrifice'); assert.match(x.reasons[0].text, /If they take the knight, you still come out ahead/);
});
await test('no fork if the knight can just be taken', () => hasNot(ex('r2qk3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7 d8c7'), 'fork'));
await test('pin against the king', () => has(ex('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5'), 'pin'));
await test('no pin on a line that was already pinned', () => hasNot(ex('4k3/8/2n5/8/B7/8/8/4K3 w - - 0 1', 'a4b5'), 'pin'));
await test('skewer', () => has(ex('4q3/8/8/4k3/8/8/8/R6K w - - 0 1', 'a1e1 e5d5 e1e8'), 'skewer'));
await test('uncovered check', () => has(ex('4k3/8/8/8/8/4N3/8/4RK2 w - - 0 1', 'e3d5 e8d7'), 'discovered'));
await test('moves a piece out of danger', () => has(ex('4k3/8/8/2p5/3N4/8/8/4K3 w - - 0 1', 'd4f3'), 'saves'));
await test('protecting is called protecting', () => { const x = ex('3rk3/8/8/8/3N4/8/8/R3K3 w - - 0 1', 'a1d1'); has(x, 'saves'); assert.match(x.reasons.find((r) => r.kind === 'saves').text, /protects your knight/); });
await test('a check that buys time is not called protecting', () => {
  const x = ex('4k3/8/8/2p5/3N4/8/8/R3K3 w - - 0 1', 'a1a8 e8d7'); const s = x.reasons.find((r) => r.kind === 'saves'); assert.match(s.text, /gives check first/);
});
await test('takes back', () => has(ex('4k3/8/8/3n4/4P3/8/8/4K3 w - - 0 2', 'e4d5', { prev: { captured: 'n', to: 'd5' } }), 'recapture'));
await test('castling', () => has(ex('4k3/pppppppp/8/8/8/8/PPPPPPPP/4K2R w K - 0 5', 'e1g1'), 'castle'));
await test('development', () => has(ex('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'g1f3'), 'develop'));
await test('perspective: their move speaks about your pieces', () => {
  const x = explainMove({ fen: '4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1', pv: ['d1d5'], score: { cp: 500 }, you: 'b' }); assert.match(x.reasons[0].text, /your knight/);
});
await test('bad move: hangs a piece', () => {
  const b = explainBad({ fen: '4k3/8/2p5/8/8/8/3R4/4K3 w - - 0 1', uci: 'd2d5', scoreAfter: { cp: -500 }, reply: { pv: ['c6d5'], score: { cp: 500 } }, best: null, threat: null, you: 'w' });
  assert.equal(b.kind, 'loses'); assert.match(b.text, /They answer cxd5\. It takes your rook on d5 for free/);
});
await test('bad move: allows mate', () => {
  const b = explainBad({ fen: '3r2k1/8/8/8/8/8/R4PPP/6K1 w - - 0 1', uci: 'a2a7', scoreAfter: { mate: -1 }, reply: { pv: ['d8d1'], score: { mate: 1 } }, best: null, threat: null, you: 'w' });
  assert.match(b.text, /allows checkmate at once: Rd1#/);
});
await test('a piece given away counts even if the line wins some of it back later', () => {
  const b = explainBad({ fen: '3b1k1r/p1p3qp/4Bp2/3N4/4Q1n1/5N2/PPP2PPP/R1B1K2R w KQ - 6 17', uci: 'e6d7', scoreAfter: { cp: 1800 }, reply: { pv: ['g7d7', 'e4g4', 'h7h5'], score: { cp: -1800 } }, best: null, threat: null, you: 'w' });
  assert.equal(b.kind, 'loses'); assert.equal(b.hangs, 3); assert.equal(judge({ cp: 2700 }, { cp: 1800 }, { gain: 3 }, b), 'mistake');
});
await test('move in words', () => assert.equal(moveWords(playLine('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1', ['d1d5'])[0]), 'Rook takes knight on d5'));
await test('standing in words', () => { assert.equal(standing({ cp: 20 }, 'you'), 'The game is about even'); assert.equal(standing({ cp: -900 }, 'you'), 'You are completely lost'); });
await test('giving away a piece counts even when far ahead', () => assert.equal(judge({ cp: 2600 }, { cp: 2000 }, { gain: 0 }, { gain: -3 }), 'mistake'));
await test('win chances', () => { assert.equal(winChance({ cp: 0 }), 50); assert.ok(winChance({ cp: 300 }) > 70); assert.equal(isGood({ cp: 100 }, { cp: 90 }), true); });

// ---- Reading a screenshot (a picture of this app on a phone: last move highlighted, an arrow over the board)
await test('screenshot: every piece, the side at the bottom and who just moved', async () => {
  const bytes = (f) => { const b = readFileSync(new URL(f, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
  const net = loadNet(bytes('../vendor/fenshot/chess-tiles-v2.bin'));
  const px = gunzipSync(Buffer.from(bytes('./fixtures/phone-screen.rgba.gz')));
  const s = await scanPixels(new Uint8ClampedArray(px.buffer, px.byteOffset, px.length), 954, 900, net);
  assert.equal(s.rows.join('/'), '...b.k.r/p.p...qp/....Bp../...N..../....Q.n./.....N../PPP..PPP/R.B.K..R');
  assert.equal(s.whiteBelow, true); assert.equal(s.mover, 'b'); assert.ok(Math.min(...s.sure) > 0.5);
});
await test('screenshot: no board, no answer', async () => {
  const b = readFileSync(new URL('../vendor/fenshot/chess-tiles-v2.bin', import.meta.url));
  assert.equal(await scanPixels(new Uint8ClampedArray(300 * 300 * 4).fill(200), 300, 300, loadNet(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))), null);
});

// ---- Practice: when things come back
await test('days are added across months', () => { assert.equal(addDays('2026-12-30', 3), '2027-01-02'); assert.equal(addDays('2027-02-27', 3), '2027-03-02'); });
await test('a mistake comes back after 1, 3, 7, 21 and 60 days, then is learned', () => {
  deck.syncGame('g1', [{ ply: 32, fen: 'x', uci: 'e6d7' }], '2026-12-24');
  let day = '2026-12-24'; const gaps = [];
  for (let i = 0; i < 5; i++) { const c = deck.get('g1|32'); assert.equal(c.learned, undefined); gaps.push(c.due); assert.equal(deck.due(addDays(c.due, -1)).length, 0); day = c.due; assert.equal(deck.due(day).length, 1); deck.grade(c.id, true, day); }
  assert.deepEqual(gaps, ['2026-12-25', '2026-12-28', '2027-01-04', '2027-01-25', '2027-03-26']); assert.equal(deck.get('g1|32').learned, true); assert.equal(deck.due('2030-01-01').length, 0);
});
await test('a wrong answer brings it back tomorrow; early practice does not skip ahead', () => {
  deck.syncGame('g2', [{ ply: 4, fen: 'x' }], '2026-12-24'); deck.grade('g2|4', true, '2026-12-24'); assert.equal(deck.get('g2|4').step, 0);
  deck.grade('g2|4', true, '2026-12-25'); assert.equal(deck.get('g2|4').due, '2026-12-28'); deck.grade('g2|4', false, '2026-12-26'); assert.equal(deck.get('g2|4').due, '2026-12-27'); assert.equal(deck.get('g2|4').step, 0);
});
await test('opening a game twice keeps progress, switching sides swaps the cards, removed cards stay away', () => {
  deck.syncGame('g3', [{ ply: 2 }, { ply: 6 }], '2026-12-24'); deck.grade('g3|2', true, '2026-12-25');
  assert.equal(deck.syncGame('g3', [{ ply: 2 }, { ply: 6 }], '2026-12-26'), 0); assert.equal(deck.get('g3|2').step, 1);
  deck.remove('g3|6'); assert.equal(deck.syncGame('g3', [{ ply: 2 }, { ply: 6 }], '2026-12-26'), 0); assert.equal(deck.get('g3|6'), null);
  deck.syncGame('g3', [{ ply: 3 }], '2026-12-26'); assert.equal(deck.get('g3|2'), null); assert.ok(deck.get('g3|3')); assert.ok(deck.get('g2|4'));
});
await test('puzzle level goes up and down, missed ones return, hints change nothing', () => {
  const list = JSON.parse(readFileSync(new URL('../data/puzzles.json', import.meta.url), 'utf8')).safety; let st = levels.get('safety');
  assert.equal(st.level, 700);
  const { puzzle } = nextPuzzle(list, st, '2026-12-24', () => 0.5); assert.ok(Math.abs(puzzle[3] - 660) < 60, `rating ${puzzle[3]}`);
  const up = gradePuzzle(st, puzzle, true, { today: '2026-12-24' }), down = gradePuzzle(st, puzzle, false, { today: '2026-12-24' });
  assert.ok(up.level > 700 && down.level < 700); assert.equal(gradePuzzle(st, puzzle, true, { hinted: true }).level, 700);
  assert.equal(nextPuzzle(list, down, '2026-12-25').puzzle[0] === puzzle[0], false); assert.deepEqual(nextPuzzle(list, down, '2026-12-26'), { puzzle, repeat: true });
  assert.equal(gradePuzzle(down, puzzle, true, { repeat: true }).again[puzzle[0]], undefined);
  st = up; const got = new Set([puzzle[0]]); for (let i = 0; i < 100; i++) { const q = nextPuzzle(list, st, '2026-12-24').puzzle; assert.ok(!got.has(q[0])); got.add(q[0]); st = gradePuzzle(st, q, true, { today: '2026-12-24' }); }
  assert.equal(st.level <= 1700, true);
});
await test('every lesson example is true on the board', () => {
  for (const s of SKILLS) for (const a of s.example.arrows) if (a.kind === 'best') new Chess(s.example.fen).move({ from: a.from, to: a.to, promotion: 'q' });
  const ex = Object.fromEntries(SKILLS.map((s) => [s.id, s.example.fen]));
  assert.deepEqual(winnable(ex.safety).map((w) => [w.square, w.gain]), [['d5', 3]]);
  const t = new Chess(passFen(ex.threats)); assert.equal(t.move('Qxf7').san, 'Qxf7#');
  assert.equal(new Chess(ex.mates).move('Rd8').san, 'Rd8#');
  has(explainMove({ fen: ex.tactics, pv: ['d5c7', 'e8d7', 'c7a8'], score: { cp: 400 }, you: 'w' }), 'fork');
  assert.equal(new Chess(ex.opening).move('O-O').san, 'O-O');
});

// ---- Games from chess.com
const month = (n, extra = {}) => ({ url: `https://www.chess.com/game/live/${n}?move=0`, pgn: `[White "Ann_1"]\n[Black "Bob"]\n[Result "1-0"]\n[Link "https://www.chess.com/game/live/${n}"]\n\n1. e4 {[%clk 0:04:59]} 1... e5 1-0`, rules: 'chess', time_class: 'blitz', end_time: 1700000000 + n, white: { username: 'Ann_1', rating: 200, result: 'win' }, black: { username: 'Bob', rating: 210, result: 'checkmated' }, ...extra });
const site = (pages, log = []) => async (url) => { log.push(url.split('/player/')[1]); const p = pages[url.split('/player/')[1]]; const r = Array.isArray(p) ? p.shift() : p; return typeof r === 'number' || !r ? { ok: false, status: r || 404 } : { ok: true, status: 200, json: async () => r }; };
const noWait = async () => {};
await test('chess.com names: plain, with @, or a profile address', () => {
  assert.equal(playerName(' Ann_1 '), 'Ann_1'); assert.equal(playerName('@bob-2'), 'bob-2'); assert.equal(playerName('https://www.chess.com/member/Ann_1?x=1'), 'Ann_1'); assert.equal(playerName('https://www.chess.com/it/member/Ann_1'), 'Ann_1');
  for (const bad of ['', 'ab', 'two words', '../x', 'a/b']) assert.equal(playerName(bad), null, bad);
});
await test("chess.com game: who won, how, and from whose side", () => {
  const a = toGame(month(5), 'ann_1'), b = toGame(month(5), 'BOB'); assert.deepEqual([a.result, a.how, a.you, a.foe, a.foeRating, a.name], ['won', 'by checkmate', 'w', 'Bob', 210, 'Ann_1']); assert.deepEqual([b.result, b.how, b.you], ['lost', 'by checkmate', 'b']);
  assert.equal(a.key, 'https://www.chess.com/game/live/5'); assert.equal(toGame(month(5, { black: { username: 'Bob', result: 'stalemate' }, white: { username: 'Ann_1', result: 'stalemate' } }), 'Bob').result, 'draw');
  assert.equal(toGame(month(5, { rules: 'chess960' }), 'Bob'), null); assert.equal(toGame(month(5, { pgn: '[Result "*"]\n\n*' }), 'Bob'), null); assert.equal(toGame(month(5), 'someone'), null);
});
await test('chess.com list: newest first, months one after the other, stops when done', async () => {
  const at = (m) => `https://api.chess.com/pub/player/bob/games/${m}`, log = [];
  const f = gameFeed('Bob', { wait: noWait, fetcher: site({ 'bob/games/archives': { archives: [at('2025/12'), at('2026/01'), at('2026/02')] }, 'bob/games/2026/02': { games: [month(8), month(9)] }, 'bob/games/2026/01': { games: [month(4)] }, 'bob/games/2025/12': { games: [month(1)] } }, log) });
  const one = await f.more(3); assert.deepEqual(one.games.map((g) => g.end / 1000 - 1700000000), [9, 8, 4]); assert.equal(one.done, false);
  const two = await f.more(3); assert.deepEqual([two.games.length, two.done], [1, true]); assert.deepEqual(log, ['bob/games/archives', 'bob/games/2026/02', 'bob/games/2026/01', 'bob/games/2025/12']);
});
await test('chess.com trouble: wrong name, too fast, no internet, a month that fails is asked again', async () => {
  const kind = (k) => (e) => e.kind === k; const get = (pages) => gameFeed('Bob', { wait: noWait, fetcher: site(pages) }).more();
  await assert.rejects(get({}), kind('no-player')); await assert.rejects(get({ 'bob/games/archives': [429, 429, 429] }), kind('busy')); await assert.rejects(get({ 'bob/games/archives': 500 }), kind('odd'));
  assert.deepEqual(await get({ 'bob/games/archives': [429, { archives: [] }] }), { games: [], done: true });
  await assert.rejects(gameFeed('Bob', { wait: noWait, fetcher: async () => { throw new TypeError('x'); } }).more(), kind('offline'));
  const f = gameFeed('Bob', { wait: noWait, fetcher: site({ 'bob/games/archives': { archives: ['https://api.chess.com/pub/player/bob/games/2026/02'] }, 'bob/games/2026/02': [500, { games: [month(8)] }] }) });
  await assert.rejects(f.more(), kind('odd')); assert.equal((await f.more()).games.length, 1);
});

// ---- Playing the computer
const played = (sans) => { const c = new Chess(); return sans.split(' ').map((s) => { const m = c.move(s); return { san: m.san, uci: m.from + m.to + (m.promotion || '') }; }); };
await test('a game against the computer ends the right way', () => {
  const mate = played('f3 e5 g4 Qh4#'); assert.equal(ending(mate, 'b').result, 'won'); assert.equal(ending(mate, 'w').result, 'lost'); assert.equal(ending(mate.slice(0, 3), 'w'), null);
  assert.match(ending(played('Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8'), 'w').words, /three times/); assert.equal(ending(mate.slice(0, 2), 'w', true).result, 'lost');
  const stale = played('e3 a5 Qh5 Ra6 Qxa5 h5 h4 Rah6 Qxc7 f6 Qxd7+ Kf7 Qxb7 Qd3 Qxb8 Qh7 Qxc8 Kg6 Qe6'); assert.match(ending(stale, 'w').words, /^Stalemate: the computer has no legal move, but its king/); assert.match(ending(stale, 'b').words, /^Stalemate: you have no legal move, but your king/);
});
await test('the finished game can be opened like any other', () => {
  const text = gameText({ moves: played('f3 e5 g4 Qh4#'), you: 'b', level: 3, end: { result: 'won', how: 'by checkmate' }, started: 1798132526096 }), [g] = readInput(text);
  assert.deepEqual([g.headers.White, g.headers.Black, g.headers.Orientation, g.result, g.headers.Termination, g.moves.length, g.over], ['Computer, level 3', 'You', 'black', '0-1', 'You won by checkmate', 4, true]); assert.equal(g.problem, null);
});
await test('the computer overlooks things only as much as its level allows', () => {
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3';
  const looks = [['g8f6', 20], ['f8c5', 15], ['d7d6', -10], ['c6d4', -350], ['d8g5', -800]].map(([u, cp]) => ({ pv: [u], score: { cp } }));
  for (const l of LEVELS) for (let i = 1; i < 40; i++) { const u = choose(fen, looks, l, { random: () => i / 40, slips: true }); const cost = 20 - looks.find((x) => x.pv[0] === u).score.cp; assert.ok(cost <= Math.max(l.most, l.spread * 2.5), `level ${l.id}: ${u}`); if (l.id <= 5) assert.ok(cost >= 120, `level ${l.id} should slip, played ${u}`); }
  const mate = [{ pv: ['g8f6'], score: { mate: 1 } }, { pv: ['d7d6'], score: { cp: 0 } }]; assert.equal(choose(fen, mate, LEVELS[7], { random: () => 0.9 }), 'g8f6'); assert.equal(choose(fen, mate, LEVELS[0], { random: () => 0.9 }), 'd7d6');
});

// ---- With the engine
const engines = Array.from({ length: 5 }, nodeEngine);
await Promise.all([
  test('engine: finds the mate and warns about the back rank', async () => {
    const r = await analysePosition(engines[0], { fen: '3r2k1/5ppp/8/8/8/8/R4PPP/6K1 w - - 0 1', you: 'w', played: 'a2b2' });
    assert.equal(r.threat?.move.san, 'Rd1#'); has(r.best, 'stops-mate'); assert.match(r.played.text, /Rd1#/); assert.equal(r.played.label, 'blunder');
  }),
  test("engine: a knight they can't profitably take is not called saved", async () => {
    const r = await analysePosition(engines[0], { fen: '4br2/4npk1/n1pBpNp1/1p5p/3P4/1B1Q2P1/2P2P2/r2N2K1 w - - 1 27', you: 'w' });
    if (r.guarded) hasNot(r.best, 'saves'); else assert.ok(r.threat);
  }),
  test('engine: a queen that a pawn can take is always named as the threat', async () => {
    const r = await analysePosition(engines[2], { fen: '3b3r/p1pq1k1p/5p1B/3N1p2/4Q1n1/5N2/PPP2PPP/2KR3R w - - 0 20', you: 'w', played: 'e4f5' });
    assert.equal(r.threat?.move.san, 'fxe4'); assert.equal(r.played.label, 'blunder'); assert.match(r.played.text, /lose your queen/);
  }),
  test('engine: mistakes from a lost game land in the right skill', async () => {
    const want = [
      ['3b1k1r/p1p3qp/4Bp2/3N4/4Q1n1/5N2/PPP2PPP/R1B1K2R w KQ - 6 17', 'e6d7', 'safety'],
      ['3b1k1r/p1pq3p/5p2/3N4/4Q1n1/5N2/PPP2PPP/R1B1K2R w KQ - 0 18', 'c1h6', 'safety'],
      ['3b3r/p1p2k1p/7B/3N1q2/6n1/5N2/PPP2PPP/2KR3R w - - 0 21', 'h1e1', 'threats'],
      ['3q2kr/p1p4p/7B/4N3/8/8/PPP2nPP/2K1R3 w - - 0 25', 'e1d1', 'mates'],
    ];
    for (const [fen, uci, skill] of want) { const r = await analysePosition(engines[3], { fen, you: 'w', played: uci, traps: false }); assert.equal(skillFor(r), skill, `${uci}: ${r.played.text}`); }
  }),
  test('engine: the king-and-pawn lesson is a win whoever moves', async () => {
    const fen = SKILLS.find((s) => s.id === 'endgame').example.fen;
    const [a] = await engines[4].search({ fen, depth: 24, movetime: 1500 }), [b] = await engines[4].search({ fen: passFen(fen), depth: 24, movetime: 1500 });
    assert.ok(winChance(a.score) > 90 && winChance(b.score) < 10, JSON.stringify([a.score, b.score]));
  }),
  test('engine: every level plays a legal move, also with one choice left', async () => {
    for (const l of LEVELS) for (const fen of ['r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3', '7k/8/8/8/8/8/6q1/7K w - - 0 1', '8/P6k/8/8/8/8/8/K7 w - - 0 1']) { const u = await computerMove(engines[0], fen, l); new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); }
  }),
  test('engine: stalemating while winning is called a mistake and says why', async () => {
    const fen = '7k/8/8/6Q1/8/8/8/K7 w - - 0 1', base = await analysePosition(engines[2], { fen, you: 'w', traps: false, pace: 0.5, lines: 3 });
    const v = await reviewMove(engines[2], base, 'g5g6'); assert.ok(['blunder', 'mistake'].includes(v.label), v.label); assert.match(v.text, /stalemate/i);
  }),
  test('explanations by Claude: held to the board, paid for once, and every kind of trouble is named', async () => {
    const res = await analysePosition(engines[1], { fen: '3b1k1r/p1p3qp/4Bp2/3N4/4Q1n1/5N2/PPP2PPP/R1B1K2R w KQ - 6 17', you: 'w', played: 'e6d7' }), { sheet, known } = facts(res);
    assert.match(sheet, /knight on g4: attacked by the .*bishop on e6/); assert.match(sheet, /PLAYED IN THE GAME by the player\. Verdict: mistake: Bd7/); assert.doesNotMatch(sheet, /undefined|null|NaN/); assert.match(asText(res), /FACT SHEET/);
    const right = { happening: 'Their knight on g4 is attacked by your queen on e4 and your bishop on e6, and only their queen on g7 defends it.', best: `${res.best.move.san} keeps the pressure on the knight on g4.`, mistake: 'Bd7 puts your bishop on d7, where nothing defends it. They answer Qxd7.', lesson: 'Before you let go of a piece, ask who can take it.' };
    assert.deepEqual(checkAnswer(right, known), []);
    const bad = (change, words) => { const w = checkAnswer({ ...right, ...change }, known); assert.ok(w.some((x) => words.test(x)), `${JSON.stringify(change)} → ${w.join(' | ') || 'nothing found'}`); };
    bad({ happening: 'Your knight on f6 is strong.' }, /no your knight on f6/); bad({ happening: 'Their queen on e4 is strong.' }, /no their queen on e4/); bad({ happening: 'The f3-bishop is strong.' }, /no bishop on f3/);
    bad({ best: 'You can also play Qxa7 and win.' }, /Qxa7 is not a move/); bad({ best: 'It forces checkmate.' }, /no checkmate/); bad({ best: 'There is mate in three.' }, /no checkmate in three/); bad({ best: 'After h4 you are winning.' }, /h4 is not a move/);
    bad({ happening: 'Your knight on d5 attacks their queen on g7.' }, /knight on d5 does not attack or defend g7/); bad({ happening: 'Their queen on g7 is attacked by your knight on d5.' }, /does not attack or defend g7/);
    bad({ happening: 'Your bishop on e6 is undefended.' }, /bishop on e6 is defended/); bad({ happening: 'Nothing defends your knight on d5.' }, /knight on d5 is defended/); bad({ mistake: null }, /"mistake" is empty/); bad({ lesson: '' }, /missing/); bad({ best: 'On the sheet it wins.' }, /do not mention it/);
    assert.deepEqual(checkAnswer({ ...right, happening: 'They are thinking about taking on d4.' }, known), []);

    // A pretend Claude: what the app sends, and what it does with each reply
    const sent = []; const say = (answer, extra = {}) => ({ status: 200, body: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [{ type: 'text', text: JSON.stringify(answer) }], stop_reason: 'end_turn', usage: { input_tokens: 2000, output_tokens: 500 }, ...extra } });
    const oops = (status, type) => ({ status, body: { type: 'error', error: { type, message: 'words from Claude' } } });
    const fake = (...replies) => ({ maxRetries: 0, fetch: async (url, o) => { sent.push({ url: String(url), headers: new Headers(o.headers), body: o.body ? JSON.parse(o.body) : null }); const r = replies.shift(); if (!r) throw new TypeError('no internet'); return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } }); } });
    const wrong = { ...right, happening: 'Your knight on f6 is strong.' }, kind = (k) => (e) => { assert.equal(e.kind, k); return true; };
    claude.key = 'sk-ant-test-0000000000000000000000'; claude.limit = 2;
    await assert.rejects(explainWithAi(res, fake(oops(401, 'authentication_error'))), kind('key')); await assert.rejects(explainWithAi(res, fake(oops(402, 'billing_error'))), kind('credit')); await assert.rejects(explainWithAi(res, fake(oops(529, 'overloaded_error'))), kind('busy')); await assert.rejects(explainWithAi(res, fake()), kind('offline'));
    await assert.rejects(explainWithAi(res, fake(oops(400, 'invalid_request_error'), oops(400, 'invalid_request_error'))), (e) => e.kind === 'odd' && /words from Claude/.test(e.detail)); assert.equal(claude.used().n, 0);
    await assert.rejects(explainWithAi(res, fake(say(right, { stop_reason: 'refusal', content: [] }))), kind('refused')); await assert.rejects(explainWithAi(res, fake(say(right, { stop_reason: 'schema_enforcement_failed' }))), kind('unclear'));
    await assert.rejects(explainWithAi(res, fake(say(wrong), say(wrong))), kind('wrong')); assert.equal(claude.note(`w ${res.fen} e6d7`), null);
    sent.length = 0; const kept = { ...right, about: res.best.move.san }; assert.deepEqual(await explainWithAi(res, fake(say(wrong), say(right))), kept); assert.equal(sent.length, 2); assert.match(sent[1].body.messages[0].content, /no your knight on f6/);
    const [{ url, headers, body }] = sent; assert.equal(url, 'https://api.anthropic.com/v1/messages'); assert.equal(headers.get('anthropic-dangerous-direct-browser-access'), 'true'); assert.equal(body.model, 'claude-opus-5-6'); assert.equal(body.output_config.format.type, 'json_schema'); assert.equal(body.fallbacks, 'default'); assert.doesNotMatch(JSON.stringify(body), /sk-ant/);
    sent.length = 0; assert.deepEqual(await explainWithAi(res, fake()), kept); assert.equal(sent.length, 0); // kept: not paid for twice
    assert.ok(Math.abs(claude.used().usd - 6 * 0.018) < 1e-9, String(claude.used().usd)); assert.equal(claude.used().n, 6); assert.equal(claude.used('2099-01-01').n, 0);
    assert.equal(cost({ model: 'x', usage: { iterations: [{ model: 'claude-opus-5-6', input_tokens: 1e6 }, { model: 'claude-opus-4-8', output_tokens: 1e6 }] } }), 29);
    claude.limit = 0.1; await assert.rejects(explainWithAi({ ...res, played: null }, fake(say(right))), kind('limit'));
    sent.length = 0; await testKey(fake({ status: 200, body: { id: 'claude-opus-5-6', type: 'model' } })); assert.match(sent[0].url, /\/v1\/models\/claude-opus-5-6$/); await assert.rejects(testKey(fake(oops(401, 'authentication_error'))), kind('key')); claude.key = null;
  }),
  test('engine: a wrong puzzle move gets a reason', async () => {
    const v = await judgeAttempt(engines[4], { fen: '4k3/pp3ppp/8/3n4/8/5B2/PP3PPP/4K3 w - - 0 1', you: 'w', uci: 'e1e2', solution: ['f3d5'] });
    assert.ok(['slip', 'mistake', 'blunder'].includes(v.label)); assert.match(v.text, /misses Bxd5, which takes a knight for free/);
  }),
  test("engine: scholar's mate game is scanned", async () => {
    const g = parseGame('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0'); const s = await scanGame(engines[1], g);
    assert.equal(s[5].label, 'blunder'); assert.equal(s[6].label, 'best'); assert.equal(s.length, 8);
  }),
]);
engines.forEach((e) => e.close());
console.log(`${ok} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

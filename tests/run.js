// npm test: known positions with known answers. No engine needed except for the last part.
import assert from 'node:assert/strict';
import { Chess } from '../vendor/chess.js';
import { splitGames, parseGame, readInput } from '../js/pgn.js';
import { exchange, winnable, inDanger, outcome, playLine, tradeWords, passFen } from '../js/rules.js';
import { explainMove, explainBad, moveWords, standing } from '../js/explain.js';
import { analysePosition, scanGame, judge, isGood } from '../js/analyse.js';
import { winChance } from '../js/engine.js';
import { nodeEngine } from './node-engine.js';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { loadNet } from '../js/net.js';
import { scanPixels } from '../js/scan-worker.js';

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

// ---- With the engine
const engines = [nodeEngine(), nodeEngine(), nodeEngine()];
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
  test("engine: scholar's mate game is scanned", async () => {
    const g = parseGame('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0'); const s = await scanGame(engines[1], g);
    assert.equal(s[5].label, 'blunder'); assert.equal(s[6].label, 'best'); assert.equal(s.length, 8);
  }),
]);
engines.forEach((e) => e.close());
console.log(`${ok} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

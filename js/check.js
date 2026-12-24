// After reading a screenshot: compare the board with the picture, fix pieces, and say whose turn it is.
import { Chess } from '../vendor/chess.js';
import { h } from './dom.js';
import { NAME } from './rules.js';

const FILES = 'abcdefgh', START = ['K', 'Q', 'R', 'B', 'N', 'P'];
const colourOf = (c) => (c === c.toUpperCase() ? 'w' : 'b');
const SIDE = { w: 'White', b: 'Black' };
const image = (c) => `url(vendor/pieces/${colourOf(c)}${c.toUpperCase()}.svg)`;

/** Picture → pixels, at most 1600 long. */
async function pixels(file) {
  let img;
  try { img = await createImageBitmap(file); }
  catch {
    img = new Image(); const url = URL.createObjectURL(file); img.src = url;
    try { await img.decode(); } finally { URL.revokeObjectURL(url); }
  }
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height, k = Math.min(1, 1600 / Math.max(W, H));
  const canvas = h('canvas', { width: Math.round(W * k), height: Math.round(H * k) });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close?.();
  return { canvas, data: ctx.getImageData(0, 0, canvas.width, canvas.height) };
}

function readBoard(data) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./scan-worker.js', import.meta.url), { type: 'module' });
    const end = (fn, v) => { w.terminate(); fn(v); };
    w.onmessage = (e) => (e.data.ok ? end(resolve, e.data.scan) : end(reject, new Error(e.data.error)));
    w.onerror = (e) => end(reject, new Error(e.message || 'The screenshot reader did not start.'));
    w.postMessage({ rgba: data.data.buffer, width: data.width, height: data.height }, [data.data.buffer]);
  });
}

export async function checkPicture(app, file, { onDone, onCancel }) {
  app.replaceChildren(h('main.check', h('h1', 'Reading the board…'), h('p.thinking', 'This takes a second or two.')));
  let pic, scan;
  try { pic = await pixels(file); } catch { return onCancel("I couldn't open that picture. A normal screenshot works best."); }
  try { scan = await readBoard(pic.data); } catch (e) { console.error(e); return onCancel("The screenshot reader didn't start. Check your internet connection and try again."); }
  if (!scan) return onCancel("I couldn't find a chess board in that picture. Take a screenshot with the whole board in view.");

  // Turn the picture's rows into squares: cells[0] is a8, whichever way round the picture was
  const { x0, y0, x1, y1 } = scan.corners;
  const crop = h('canvas.shot', { width: 640, height: 640, 'aria-label': 'Your screenshot' });
  crop.getContext('2d').drawImage(pic.canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, 640, 640);
  const flat = [...scan.rows.join('')];
  const st = {
    below: scan.whiteBelow ? 'w' : 'b', shown: flat, sure: scan.sure, // in picture order
    turn: null, why: '', you: null, answer: null, castle: true, brush: null, fixing: !scan.reliable, compare: false,
  };
  st.you = st.below;

  const cells = () => (st.below === 'w' ? st.shown : [...st.shown].reverse()); // a8 … h1
  const squareName = (i) => { const k = st.below === 'w' ? i : 63 - i; return FILES[k & 7] + (8 - (k >> 3)); };
  const placement = () => { const c = cells(); return [0, 1, 2, 3, 4, 5, 6, 7].map((r) => c.slice(r * 8, r * 8 + 8).join('').replace(/\.+/g, (m) => m.length)).join('/'); };
  const castling = () => { const c = cells(); let s = ''; if (c[60] === 'K') s += (c[63] === 'R' ? 'K' : '') + (c[56] === 'R' ? 'Q' : ''); if (c[4] === 'k') s += (c[7] === 'r' ? 'k' : '') + (c[0] === 'r' ? 'q' : ''); return s; };
  const fen = (turn) => `${placement()} ${turn} ${(st.castle && castling()) || '-'} - 0 1`;

  /** What is wrong with the pieces themselves, or null. */
  function pieceProblem() {
    const c = cells(), count = (p) => c.filter((x) => x === p).length;
    for (const k of ['K', 'k']) if (count(k) !== 1) return `${SIDE[colourOf(k)]} has ${count(k) ? 'more than one king' : 'no king'}. Compare with your screenshot and fix it.`;
    if ([...c.slice(0, 8), ...c.slice(56)].some((x) => x.toLowerCase() === 'p')) return "There's a pawn on the first or last row, which can't happen. Is the board the right way round?";
    if (count('P') > 8 || count('p') > 8) return `${count('P') > 8 ? 'White' : 'Black'} has more than eight pawns.`;
    return null;
  }
  const inCheck = (side) => { try { return new Chess(fen(side)).inCheck(); } catch { return false; } };
  function guessTurn() {
    if (pieceProblem()) return;
    const w = inCheck('w'), b = inCheck('b');
    if (w !== b) { st.turn = w ? 'w' : 'b'; st.why = `${SIDE[st.turn]} is in check, so it's ${SIDE[st.turn]}'s turn.`; }
    else if (scan.mover && !st.touched) { st.turn = scan.mover === 'w' ? 'b' : 'w'; st.why = `The highlighted squares show that ${SIDE[scan.mover]} just moved.`; }
    else st.why = '';
  }
  guessTurn();

  function problem() {
    const p = pieceProblem(); if (p) return p;
    if (inCheck('w') && inCheck('b')) return 'Both kings are in check, so a piece must be wrong.';
    if (st.turn && inCheck(st.turn === 'w' ? 'b' : 'w')) return `${SIDE[st.turn === 'w' ? 'b' : 'w']} is in check, so it must be ${SIDE[st.turn === 'w' ? 'b' : 'w']}'s turn.`;
    try { if (st.turn) new Chess(fen(st.turn)); } catch { return "This position isn't possible. Check the pieces again."; }
    return null;
  }

  const choice = (name, options, value, set) => h('div.choice', { role: 'group', 'aria-label': name }, options.map(([v, label]) => h('button', { type: 'button', 'aria-pressed': String(value === v), onclick: () => { set(v); draw(); } }, label)));

  function draw() {
    const wrong = problem(), doubt = st.sure.some((s) => s < 0.7);
    const ready = !wrong && st.turn && st.answer;
    const board = h('div.edit-board', ...st.shown.map((c, i) => h(`button.${((i >> 3) + (i & 7)) % 2 ? 'dark' : 'light'}${st.sure[i] < 0.7 ? '.doubt' : ''}`, {
      type: 'button', style: c === '.' ? '' : `background-image:${image(c)}`, tabIndex: st.fixing ? 0 : -1,
      'aria-label': `${squareName(i)}: ${c === '.' ? 'empty' : `${SIDE[colourOf(c)].toLowerCase()} ${NAME[c.toLowerCase()]}`}`,
      onclick: () => { if (!st.fixing) { st.fixing = true; return draw(); } if (st.brush === null) return; st.shown[i] = st.brush === st.shown[i] ? '.' : st.brush; st.sure[i] = 1; guessTurn(); draw(); },
    })), st.compare ? crop : null);
    const flip = () => { st.below = st.below === 'w' ? 'b' : 'w'; st.you = st.below; guessTurn(); draw(); };
    app.replaceChildren(h('main.check',
      h('div.check-top', h('h1', 'Is this the position?'), h('button.plain', { type: 'button', onclick: () => onCancel() }, 'Cancel')),
      doubt ? h('p.problem', "I'm not sure about the squares marked in orange. Compare them with your screenshot.") : null,
      h('div.check-body', h('div.check-board', board,
        h('div.tools', h('button.plain', { type: 'button', 'aria-pressed': String(st.compare), onclick: () => { st.compare = !st.compare; draw(); } }, st.compare ? 'Hide screenshot' : 'Show screenshot'),
          h('button.plain', { type: 'button', 'aria-pressed': String(st.fixing), onclick: () => { st.fixing = !st.fixing; st.brush = null; draw(); } }, st.fixing ? 'Done fixing' : 'Fix a piece'),
          h('button.plain', { type: 'button', onclick: flip }, `${SIDE[st.below]} is at the bottom`)),
        st.fixing ? h('div.palette', h('p', st.brush === null ? 'Pick a piece, then tap the square it belongs on.' : st.brush === '.' ? 'Tap a square to empty it.' : `Tap a square to put the ${SIDE[colourOf(st.brush)].toLowerCase()} ${NAME[st.brush.toLowerCase()]} there.`),
          h('div', [...START, ...START.map((c) => c.toLowerCase()), '.'].map((c) => h('button', { type: 'button', 'aria-pressed': String(st.brush === c), title: c === '.' ? 'Empty square' : `${SIDE[colourOf(c)]} ${NAME[c.toLowerCase()]}`, 'aria-label': c === '.' ? 'Empty square' : `${SIDE[colourOf(c)]} ${NAME[c.toLowerCase()]}`, style: c === '.' ? '' : `background-image:${image(c)}`, onclick: () => { st.brush = c; draw(); } }, c === '.' ? '✕' : '')))) : null),
      h('div.check-form',
        h('h2', 'Whose turn is it?'), choice('Whose turn is it?', [['w', 'White'], ['b', 'Black']], st.turn, (v) => { st.turn = v; st.touched = true; st.why = ''; }), st.why ? h('p.why', st.why) : null,
        h('h2', 'You play'), choice('You play', [['w', 'White'], ['b', 'Black']], st.you, (v) => { st.you = v; }),
        h('h2', 'This game is'), choice('This game is', [['over', 'Finished'], ['bot', 'Against a bot'], ['playing', 'Still going']], st.answer, (v) => { st.answer = v; }),
        st.answer === 'playing' ? h('p.why', "Chess.com doesn't allow engine help in a game against a person until it ends. I'll keep this position and explain it afterwards.") : null,
        castling() ? h('label.tick', h('input', { type: 'checkbox', checked: st.castle, onchange: (e) => { st.castle = e.target.checked; draw(); } }), 'Castling is still possible') : null,
        wrong ? h('p.problem', { role: 'alert' }, wrong) : null,
        h('button.primary.go', { type: 'button', disabled: !ready, onclick: () => onDone({ fen: fen(st.turn), you: st.you, answer: st.answer, again: draw }) }, st.answer === 'playing' ? 'Keep it for later' : 'Explain this position'),
        !ready && !wrong ? h('p.why', !st.turn ? "Tell me whose turn it is, because a screenshot doesn't always show it." : 'Tell me whether this game is over.') : null))));
  }
  draw();
}

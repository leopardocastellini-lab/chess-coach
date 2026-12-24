import { Chess } from '../vendor/chess.js';
import { h, svg } from './dom.js';
import { Board } from './board.js';
import { readInput, plainMove } from './pgn.js';
import { Engine, workerPort, Aborted, winChance } from './engine.js';
import { analysePosition, reviewMove, scanGame, LABELS } from './analyse.js';
import { standing, moveWords } from './explain.js';
import { NAME, other } from './rules.js';
import { games, names, gameKey } from './store.js';
import { checkPicture } from './check.js';
import { createPractice } from './practice.js';
import { deck, settings, keepSafe } from './deck.js';
import { skillFor, skillById } from './skills.js';

const app = document.getElementById('app'), fileInput = document.getElementById('file'), pictureInput = document.getElementById('picture');
const ON_THIS_PC = ['127.0.0.1', 'localhost'].includes(location.hostname); // opened by the Windows launcher
const TOUCH = matchMedia('(pointer: coarse)').matches, IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const small = matchMedia('(max-width: 900px)');
if (TOUCH) fileInput.removeAttribute('accept'); // iPhones grey out .pgn files when a list of types is given
const ENGINE_URL = 'vendor/stockfish/stockfish-19-lite-single.js';
let coach = null, scout = null; // two engines: one for the position on the board, one that checks the whole game
const S = { game: null }; // everything about the open game
const practice = createPractice(app, { getEngine: () => { engines(false); return coach; }, onHome: () => home() });
const openPractice = () => { stopWork(); S.game = null; practice.hub(); };
const busy = () => Boolean(S.game || document.querySelector('.check, .practice')); // don't reload the page now

// ---------------------------------------------------------------- opening games
fileInput.addEventListener('change', async () => { const f = fileInput.files[0]; fileInput.value = ''; if (f) openFile(f); });
pictureInput.addEventListener('change', () => { const f = pictureInput.files[0]; pictureInput.value = ''; if (f) readPicture(f); });
const openFile = async (f) => (f.type.startsWith('image/') ? readPicture(f) : openText(await f.text()));
addEventListener('paste', (e) => {
  const pic = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
  if (pic) { e.preventDefault(); readPicture(pic); }
});
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dropping'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
addEventListener('drop', async (e) => {
  e.preventDefault(); document.body.classList.remove('dropping');
  const f = e.dataTransfer.files[0]; if (f) return openFile(f);
  const text = e.dataTransfer.getData('text'); if (text) openText(text);
});

function openText(text) {
  let list = [];
  try { list = readInput(text); } catch { /* handled below */ }
  if (!list.length) return home("I couldn't find a chess game in that. It should be a PGN file, like the ones chess.com lets you download.");
  if (list.length > 1) return pickGame(list);
  openGame(list[0]);
}

const whiteName = (g) => g.headers.White || 'White', blackName = (g) => g.headers.Black || 'Black';
const title = (g) => (g.isPosition ? 'A position' : `${whiteName(g)} vs ${blackName(g)}`);
function dateText(g) {
  const m = /^(\d{4})\.(\d\d)\.(\d\d)$/.exec(g.headers.Date || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
}
function resultText(g) {
  const t = g.headers.Termination;
  if (t && t !== 'unterminated' && t.length < 80) return t;
  return { '1-0': 'White won', '0-1': 'Black won', '1/2-1/2': 'Draw' }[g.result] || (g.over ? 'Finished' : 'Not finished');
}

/** Reads the board from a screenshot, lets you check it, then explains the position. */
function readPicture(file) {
  stopWork(); S.game = null; document.title = 'Chess Coach';
  checkPicture(app, file, {
    onCancel: (problem) => home(problem),
    onDone: ({ fen, you, answer, again }) => {
      const [g] = readInput(fen);
      games.save({ key: gameKey(g), title: 'Position from a screenshot', sub: new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long' }), pgn: fen, you, answer: answer === 'playing' ? null : answer, status: answer === 'playing' ? 'later' : 'open' });
      if (answer === 'playing') home(null, "Kept for later. Come back when the game is over, and I'll explain it.");
      else openGame(g, () => { stopWork(); S.game = null; again(); });
    },
  });
}

function openGame(g, again = null) {
  stopWork();
  const key = gameKey(g), saved = games.get(key), mine = names.all();
  const by = (n) => mine.includes(n);
  let you = by(g.headers.White) !== by(g.headers.Black) ? (by(g.headers.White) ? 'w' : 'b') : null;
  if (g.isPosition && saved?.you) you = saved.you;
  const sure = Boolean(you) || g.isPosition;
  if (!you) you = g.isPosition ? g.startFen.split(' ')[1] : g.headers.Orientation === 'black' ? 'b' : 'w';
  Object.assign(S, {
    game: g, again, key, you, askWho: !sure && !g.headers.Orientation, ply: 0, branch: null, preview: null, tab: 'coach', hover: null,
    allowed: g.over || saved?.answer === 'over' || saved?.answer === 'bot', kept: saved?.status === 'later' && !g.over,
    scan: null, partial: null, scanning: 0, cache: new Map(), look: null, tried: null, error: null, guess: null, opened: new Map(), saved: 0,
  });
  games.save({ key, title: saved?.title || title(g), sub: saved?.sub || [dateText(g), g.isPosition ? '' : resultText(g)].filter(Boolean).join(' · '), pgn: g.source, status: S.kept ? 'later' : S.allowed ? 'open' : 'asked' });
  document.title = `${title(g)} · Chess Coach`;
  layout(); refresh(); startScan();
}

// ---------------------------------------------------------------- where we are
const mainMoves = () => S.game.moves;
/** Moves from the start to the position on the board (game moves, then moves you tried). */
function path() { return S.branch ? [...mainMoves().slice(0, S.branch.from), ...S.branch.moves.slice(0, S.branch.at)] : mainMoves().slice(0, S.ply); }
const fenNow = () => path().at(-1)?.after ?? S.game.startFen;
const nextInGame = () => (S.branch ? null : mainMoves()[S.ply] || null);
const moveNo = (fen) => fen.split(' ')[5];
const numbered = (m) => `${moveNo(m.before)}${m.color === 'w' ? '.' : '...'} ${m.san}`;

function go(ply) { S.guess = null; S.branch = null; S.preview = null; S.tried = null; S.hover = null; S.ply = Math.max(0, Math.min(mainMoves().length, ply)); S.tab = 'coach'; refresh(); }
function step(d) {
  if (S.preview) { const at = S.preview.at + d; if (at < 0) S.preview = null; else S.preview.at = Math.min(at, S.preview.line.length); draw(); return; }
  if (S.branch) { S.branch.at = Math.min(S.branch.moves.length, S.branch.at + d); S.tried = null; if (S.branch.at <= 0) return go(S.branch.from); refresh(); return; }
  go(S.ply + d);
}
function tryMove(mv) {
  if (guessing()) return guessMove(mv);
  const start = S.preview ? S.preview.line[S.preview.at - 1]?.after ?? fenNow() : fenNow();
  const c = new Chess(start), before = path().at(-1) || null;
  const m = plainMove(c.move(mv));
  const next = nextInGame();
  if (!S.preview && next && next.uci === m.uci) return go(S.ply + 1); // that's what was played: just follow the game
  if (S.preview) { const played = S.preview.line.slice(0, S.preview.at); S.branch = S.branch ? { from: S.branch.from, moves: [...S.branch.moves.slice(0, S.branch.at), ...played], at: 0 } : { from: S.ply, moves: played, at: 0 }; S.branch.at = S.branch.moves.length; }
  if (!S.branch) S.branch = { from: S.ply, moves: [], at: 0 };
  S.branch.moves = [...S.branch.moves.slice(0, S.branch.at), m]; S.branch.at++;
  S.tried = { move: m, prev: S.preview ? null : before, base: S.preview ? null : S.cache.get(cacheKey(start, S.you)) || null, verdict: null };
  S.preview = null; S.hover = null; S.tab = 'coach';
  refresh();
}
addEventListener('keydown', (e) => {
  if (!S.game || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.ctrlKey || e.altKey || e.metaKey) return;
  const act = { ArrowLeft: () => step(-1), ArrowRight: () => step(1), Home: () => go(0), End: () => go(mainMoves().length), Escape: () => { if (S.preview) { S.preview = null; draw(); } else if (S.branch) go(S.branch.from); } }[e.key];
  if (act) { e.preventDefault(); act(); }
});

// ---------------------------------------------------------------- engine work
const cacheKey = (fen, you) => `${you} ${fen}`;
function engines(whole = mainMoves().length > 0) {
  if (coach && !scout && whole) scout = new Engine(workerPort(ENGINE_URL), { hash: 16 });
  if (!coach) { coach = new Engine(workerPort(ENGINE_URL), { hash: TOUCH ? 16 : 64 }); if (whole) scout = new Engine(workerPort(ENGINE_URL), { hash: 16 }); }
}
let lookJob = null, scanJob = null;
function stopWork() { practice.stop(); lookJob?.abort(); scanJob?.abort(); lookJob = scanJob = null; }
const failed = (e) => { if (!(e instanceof Aborted)) { console.error(e); S.error = 'The chess engine stopped working. Close this window and open the game again.'; draw(); } };

async function startScan() {
  if (!S.allowed || !mainMoves().length || S.scan) return;
  engines();
  const job = (scanJob = new AbortController());
  try {
    const entries = await scanGame(scout, S.game, { signal: job.signal, onProgress: (i, n, list) => { S.scanning = i / n; S.partial = list; drawTimeline(); if (S.ply === 0 && !S.branch) progressOnly(); } });
    if (job.signal.aborted) return;
    S.scan = entries; S.scanning = 1; if (!atOverview()) S.opened.set(fenNow(), null); // already reading this one: don't hide it now
    saveMistakes(); draw();
    await sortMistakes(job.signal);
  } catch (e) { failed(e); }
}

async function startLook() {
  lookJob?.abort(); lookJob = null; S.look = null;
  if (!S.allowed || S.askWho || atOverview()) return;
  engines();
  const fen = fenNow(), key = cacheKey(fen, S.you), before = path(), next = nextInGame();
  const job = (lookJob = new AbortController());
  const tried = S.tried;
  try {
    if (tried && !tried.verdict) {
      let base = tried.base?.done ? tried.base : null;
      if (!base) base = await analysePosition(coach, { fen: tried.move.before, you: S.you, prev: tried.prev, signal: job.signal });
      if (!base.over) { tried.verdict = await reviewMove(coach, base, tried.move.uci, { prev: tried.prev, signal: job.signal }); if (!job.signal.aborted) drawPanel(); }
    }
    const hit = S.cache.get(key);
    if (hit?.done && hit.forMove === (next?.uci || null)) { S.look = hit; draw(); return; }
    const res = await analysePosition(coach, {
      fen, you: S.you, played: next?.uci || null, prev: before.at(-1) || null, signal: job.signal,
      onStage: (r) => { if (job.signal.aborted) return; S.look = r; r.forMove = next?.uci || null; draw(); },
    });
    S.cache.set(key, res);
  } catch (e) { failed(e); }
}
/** Your costly moves go into practice by themselves. They come back as puzzles from tomorrow on. */
function saveMistakes() {
  if (!S.scan || S.askWho) return;
  const moves = mainMoves(), foe = S.you === 'w' ? blackName(S.game) : whiteName(S.game);
  S.saved = deck.syncGame(S.key, keyMoments().map(({ move, ply, label }) => ({
    ply, label, fen: move.before, uci: move.uci, san: move.san, numbered: numbered(move), you: S.you, title: `game against ${foe}`,
    last: ply ? { from: moves[ply - 1].from, to: moves[ply - 1].to, captured: moves[ply - 1].captured } : null,
  })));
  if (S.saved) keepSafe();
}
/** Works out, in the background, which skill each saved mistake belongs to. */
async function sortMistakes(signal) {
  for (const m of keyMoments()) {
    const card = deck.get(`${S.key}|${m.ply}`); if (!card || card.skill) continue;
    const res = await analysePosition(scout, { fen: m.move.before, you: S.you, played: m.move.uci, prev: mainMoves()[m.ply - 1] || null, signal, traps: false });
    if (signal.aborted) return;
    if (['best', 'good'].includes(res.played.label)) { deck.remove(card.id); S.scan[m.ply].label = res.played.label; draw(); continue; } // the closer look says it was fine
    deck.update(card.id, { skill: skillFor(res) });
    if (atOverview()) drawPanel();
  }
}
const atOverview = () => S.ply === 0 && !S.branch && mainMoves().length > 0;
function refresh() { draw(); startLook(); }

// ---------------------------------------------------------------- the screen
let board, ui = {};
const glyph = (kind) => svg('svg', { viewBox: '0 0 22 12', class: `glyph ${kind}`, 'aria-hidden': 'true' }, svg('path', { d: 'M1 4.4h11V.8L21 6l-9 5.2V7.6H1z' }));
const icon = (d) => svg('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' }, svg('path', { d }));

function layout() {
  const boardEl = h('div', { tabIndex: 0, role: 'img' });
  ui = {
    who: h('div.who'), evalFill: h('div.fill'), top: h('div.player'), bottom: h('div.player'), notice: h('div.notice', { hidden: true }), hint: h('span.hint', 'Arrow keys work too. Drag a piece to try your own move.'),
    timeline: h('div.timeline'), moments: h('div.moments'), tabs: h('div.tabs', { role: 'tablist' }), panel: h('div.panel-body'), live: h('div.sr', { role: 'status' }),
  };
  const nav = (label, d, fn) => h('button.icon-button', { type: 'button', title: label, 'aria-label': label, onclick: fn }, icon(d));
  app.replaceChildren(
    h('header.bar', h('button.brand', { type: 'button', onclick: () => home(), title: 'Back to all games' }, 'Chess Coach'),
      h('div.game-title', h('strong', title(S.game)), h('span', [dateText(S.game), S.game.isPosition ? '' : resultText(S.game)].filter(Boolean).join(' · '))),
      ui.who, h('button.plain', { type: 'button', onclick: openPractice }, 'Practice'), h('button.plain', { type: 'button', onclick: () => fileInput.click() }, 'Open a game')),
    h('main.work',
      h('section.left', { 'aria-label': 'Board' }, ui.top,
        h('div.board-row', h('div.eval', { 'aria-hidden': 'true' }, ui.evalFill), h('div.board-box', boardEl)), ui.bottom,
        h('div.nav', S.again ? (ui.fix = h('button.plain.fix', { type: 'button', onclick: S.again }, 'Fix the position')) : null, S.game.moves.length ? nav('Start of the game', 'M7 5v14M18 5l-8 7 8 7', () => go(0)) : null, nav('Back one move', 'M15 5l-8 7 8 7', () => step(-1)), nav('Forward one move', 'M9 5l8 7-8 7', () => step(1)), S.game.moves.length ? nav('End of the game', 'M17 5v14M6 5l8 7-8 7', () => go(mainMoves().length)) : null,
          ui.hint, ui.notice),
        S.game.moves.length ? h('div.course', ui.timeline, ui.moments) : null),
      h('section.right', { 'aria-label': 'Coach' }, ui.tabs, ui.panel)), ui.live);
  board = new Board(boardEl, { onMove: tryMove });
}

function draw() {
  if (!S.game) return;
  const pv = S.preview, line = pv ? pv.line.slice(0, pv.at) : [];
  const fen = line.at(-1)?.after ?? fenNow(), last = line.at(-1) || path().at(-1) || null;
  board.onTap = guessing() && guessState().stage === 'danger' && S.look?.inCheck === false ? guessDanger : null;
  board.show({ fen, side: S.you, last, ...(pv ? { arrows: pv.line[pv.at] ? [{ ...pv.line[pv.at], kind: 'next' }] : [], marks: [] } : arrowsNow()) });
  // who plays which side
  const row = (c) => [h(`span.dot.${c}`), h('span', c === 'w' ? whiteName(S.game) : blackName(S.game)), c === S.you ? h('em', 'you') : null, fen.split(' ')[1] === c ? h('span.turn', 'to move') : null];
  const fill = (el, c) => el.replaceChildren(...row(c).filter(Boolean));
  fill(ui.top, other(S.you)); fill(ui.bottom, S.you);
  ui.who.replaceChildren(h('span', 'You play'), ...['w', 'b'].map((c) => h('button', { type: 'button', 'aria-pressed': String(S.you === c), onclick: () => setYou(c) }, c === 'w' ? 'White' : 'Black')));
  // winning chances beside the board
  const e = scoreNow(); ui.evalFill.style.height = `${e ?? 50}%`; ui.evalFill.classList.toggle('unknown', e === null);
  ui.notice.hidden = !(pv || S.branch); ui.hint.hidden = !ui.notice.hidden; if (ui.fix) ui.fix.hidden = small.matches && !ui.notice.hidden;
  if (pv) ui.notice.replaceChildren(h('span', small.matches ? `Move ${pv.at} of ${pv.line.length}` : `What would happen: ${pv.at} of ${pv.line.length}`), h('button', { type: 'button', onclick: () => { S.preview = null; draw(); } }, 'Back'));
  else if (S.branch) ui.notice.replaceChildren(h('span', 'Trying your own moves'), h('button', { type: 'button', onclick: () => go(S.branch.from) }, 'Back to the game'));
  drawTimeline(); drawPanel();
}

function setYou(c) {
  const n = c === 'w' ? S.game.headers.White : S.game.headers.Black, o = c === 'w' ? S.game.headers.Black : S.game.headers.White;
  if (n && n !== '?') { names.add(n); names.drop(o); }
  if (S.game.isPosition) games.save({ key: S.key, you: c });
  S.askWho = false; S.you = c; S.preview = null; S.tried = null; S.guess = null; saveMistakes(); refresh();
  if (S.scan && scanJob) sortMistakes(scanJob.signal).catch(failed);
}

/** Your winning chances at the position on the board, 0–100, or null while unknown. */
function scoreNow() {
  const r = S.look;
  if (r?.score && !S.preview) { const w = winChance(r.score); return r.yourTurn ? w : 100 - w; }
  if (!S.branch && !S.preview) { const p = (S.scan || S.partial)?.[S.ply]; if (p) return yours(p.white); }
  return null;
}
const yours = (white) => { const w = winChance(white); return S.you === 'w' ? w : 100 - w; };

function arrowsNow() {
  const r = S.look, out = { arrows: [], marks: [] };
  if (guessing()) return guessArrows();
  if (!r || r.over) return out;
  if (S.hover) { out.arrows = [{ ...S.hover.move, kind: S.hover.kind }]; if (S.hover.reply) out.arrows.unshift({ ...S.hover.reply, kind: 'reply' }); return out; }
  if (r.danger) out.marks = r.danger.mine.filter((d) => d.gain >= 2 || d.piece !== 'p').map((d) => ({ square: d.square, kind: 'danger' }));
  const mirrored = r.threat && r.best && r.threat.move.from === r.best.move.to && r.threat.move.to === r.best.move.from;
  if (r.threat && !(mirrored && !r.yourTurn)) out.arrows.push({ ...r.threat.move, kind: r.yourTurn ? 'threat' : 'alt' });
  if (r.best) out.arrows.push({ ...r.best.move, kind: 'best' });
  return out;
}

// ---- The whole game: a small chart and the moments worth studying
function drawTimeline() {
  if (!S.game.moves.length) return;
  const list = S.scan || S.partial || [];
  if (!S.allowed || !list.length) { ui.timeline.replaceChildren(); ui.moments.replaceChildren(); return; }
  const n = mainMoves().length, X = (i) => (i / n) * 100, Y = (v) => 40 - v * 0.4;
  const pts = list.map((e, i) => `${X(i).toFixed(2)},${Y(yours(e.white)).toFixed(2)}`);
  const chart = svg('svg', { viewBox: '0 0 100 40', preserveAspectRatio: 'none', class: 'chart' },
    svg('polygon', { points: `0,40 ${pts.join(' ')} ${X(list.length - 1).toFixed(2)},40`, class: 'area' }),
    svg('line', { x1: 0, x2: 100, y1: 20, y2: 20, class: 'middle' }));
  const dots = keyMoments().map((m) => h(`button.dot-button.${m.label}`, { type: 'button', style: `left:${X(m.ply)}%;top:${Y(yours(list[m.ply].white)) * 2.5}%`, title: `${numbered(m.move)}: ${LABELS[m.label]}`, 'aria-label': `Go to ${numbered(m.move)}, ${LABELS[m.label]}`, onclick: (e) => { e.stopPropagation(); go(m.ply); } }));
  const here = S.branch ? S.branch.from : S.ply;
  const box = h('div.chart-box', { onclick: (e) => { const r = box.getBoundingClientRect(); go(Math.round(((e.clientX - r.left) / r.width) * n)); } }, chart, h('div.cursor', { style: `left:${X(here)}%` }), ...dots);
  ui.timeline.replaceChildren(h('div.chart-label', S.scan ? 'Your winning chances through the game' : `Checking every move… ${Math.round(S.scanning * 100)}%`), box);
  const ms = keyMoments();
  ui.moments.replaceChildren(...(S.scan && ms.length ? ms.map((m) => h(`button.chip.${m.label}`, { type: 'button', 'aria-current': S.ply === m.ply && !S.branch ? 'true' : null, onclick: () => go(m.ply) }, numbered(m.move))) : []));
}
function keyMoments() {
  const list = S.scan || S.partial || [];
  return mainMoves().map((move, ply) => ({ move, ply, label: list[ply]?.label })).filter((m) => m.move.color === S.you && (m.label === 'blunder' || m.label === 'mistake'));
}
function progressOnly() { const p = ui.panel.querySelector('.progress'); if (p) p.textContent = `Checking every move… ${Math.round(S.scanning * 100)}%`; }

// ---- Coach panel
function drawPanel() {
  const tab = (id, label) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(S.tab === id), onclick: () => { S.tab = id; drawPanel(); } }, label);
  ui.tabs.replaceChildren(tab('coach', 'Coach'), mainMoves().length ? tab('moves', 'All moves') : '',
    S.allowed && !S.askWho ? h('button.switch', { type: 'button', role: 'switch', 'aria-checked': String(settings.guess), title: 'Think first, then see the answer', onclick: () => { settings.guess = !settings.guess; S.guess = null; draw(); } }, 'Guess first') : '');
  const keep = ui.panel.scrollTop, where = `${S.tab} ${fenNow()}`;
  ui.panel.replaceChildren(...(S.tab === 'moves' ? movesView() : coachView()).filter(Boolean));
  ui.panel.scrollTop = where === S.where ? keep : 0;
  if (where !== S.where && small.matches) { const top = document.querySelector('.work').offsetTop; if (scrollY > top) scrollTo(0, top); }
  S.where = where;
}

function coachView() {
  if (S.error) return [h('div.card', h('h2', 'Something went wrong'), h('p', S.error))];
  if (!S.allowed) return [lockCard()];
  if (S.askWho) return [h('div.card', h('h2', 'Which player are you?'), h('p', "I'll explain everything from your side, and remember it for next time."), h('div.choices', h('button.primary', { type: 'button', onclick: () => setYou('w') }, `${whiteName(S.game)} (White)`), h('button.primary', { type: 'button', onclick: () => setYou('b') }, `${blackName(S.game)} (Black)`)))];
  if (atOverview()) return overview();
  if (guessing()) return guessView();
  const r = S.look, out = [];
  const fen = fenNow(), yourTurn = fen.split(' ')[1] === S.you;
  out.push(h('div.heading', h('h2', S.game.isPosition && !S.branch ? (yourTurn ? 'Your turn' : 'Their turn') : `Move ${moveNo(fen)}, ${yourTurn ? 'your' : 'their'} turn`), h('p.standing', r?.over || (r?.score ? `${standing(r.score, yourTurn ? 'you' : 'they')}.` : 'Looking at the position…'))));
  if (S.tried) out.push(triedCard());
  const found = S.opened.get(fen); if (found && !S.branch) out.push(foundCard(found));
  if (!r) return [...out, thinking()];
  if (r.over) return out;
  if (r.inCheck) {
    const by = r.checkers.map((c) => `${NAME[c.type]} on ${c.square}`).join(' and the ');
    out.push(section('threat', yourTurn ? "You're in check" : "They're in check", h('p', `The ${by} attacks ${yourTurn ? 'your' : 'their'} king. ${yourTurn ? 'You' : 'They'} have to move the king, block the line or take the attacker.`)));
  } else if (r.threat) out.push(moveCard(yourTurn ? 'threat' : 'alt', yourTurn ? 'What they threaten' : 'What you threaten', r.threat, { intro: yourTurn ? 'If you did nothing, they would play this:' : 'If they did nothing, you could play this:' }));
  else out.push(section('none', yourTurn ? 'No serious threat against you' : "You don't threaten anything big yet", null));
  out.push(looseCard(r, yourTurn));
  if (!r.best) return [...out, thinking()];
  const alone = r.only ? 'This is the only legal move.' : r.done && r.alone ? 'This is the only good move here.' : null;
  out.push(moveCard('best', yourTurn ? 'Best move' : 'Their best move', r.best, { note: alone }));
  if (r.played) out.push(playedCard(r.played, yourTurn));
  if (r.alts?.length) out.push(h('section.group', head('alt', yourTurn ? 'Also good' : 'Also good for them'), ...r.alts.map((a) => moveBody('alt', a, { note: a.compare, simple: a.simple }))));
  if (!r.done) out.push(thinking());
  else if (r.done && r.traps?.length) out.push(h('section.group', head('trap', yourTurn ? 'Tempting, but bad' : 'Tempting for them, but bad'), ...r.traps.map((t) => moveBody('trap', t))));
  if (r.done) out.push(saveButton(r));
  return out;
}

const thinking = () => h('p.thinking', 'Thinking…');
const head = (kind, text) => h('h3', kind === 'none' ? null : glyph(kind), text);
const section = (kind, text, ...kids) => h(`section.group${kind === 'none' ? '.quiet' : ''}`, head(kind, text), ...kids);
const moveCard = (kind, text, m, opts) => h('section.group', head(kind, text), opts?.intro ? h('p.intro', opts.intro) : null, moveBody(kind, m, opts));

/** One move: name, reasons, and the line that proves it. Hovering shows it on the board. */
function moveBody(kind, m, { note = null, simple = false } = {}) {
  const texts = m.reasons ? m.reasons.map((x) => x.text) : [m.text];
  const hover = { move: m.move, reply: ['trap', 'played'].includes(kind) ? m.reply?.move : null, kind };
  const set = (v) => { if (S.preview) return; S.hover = v; board.show({ fen: fenNow(), side: S.you, last: path().at(-1) || null, ...arrowsNow() }); };
  return h('article.move', { onmouseenter: () => set(hover), onmouseleave: () => set(null), onclick: (e) => { if (!e.target.closest('button')) set(hover); } },
    h('div.move-head', h('b', m.move.san), h('span', m.words), simple ? h('em', 'Easiest to understand') : null, note ? h('i', note) : null),
    texts.length > 1 ? h('ul', texts.map((t) => h('li', t))) : h('p', texts[0]),
    m.line?.length > 1 ? lineView(m.line) : null);
}
function lineView(line) {
  const show = line.slice(0, 8);
  const active = S.preview?.line[0].uci === show[0].uci && S.preview.line[0].before === show[0].before ? S.preview.at : -1;
  return h('div.line', h('span', 'Play it out'), ...show.map((m, i) => h('button', { type: 'button', 'aria-current': active === i + 1 ? 'true' : null, onclick: () => { S.hover = null; S.preview = { line: show, at: i + 1 }; draw(); } }, i === 0 || m.color === 'w' ? numbered(m) : m.san)));
}
function playedCard(p, yourTurn) {
  const kind = ['blunder', 'mistake', 'slip'].includes(p.label) ? 'trap' : 'played';
  const text = `In the game ${yourTurn ? 'you' : 'they'} played ${p.move.san}`;
  if (p.listed) return section(kind === 'trap' ? 'trap' : p.label === 'best' ? 'best' : 'alt', text, h('p', p.label === 'best' ? 'That was the best move.' : "That was a good move. It's one of the choices below."));
  return h('section.group', head(kind, text), h(`span.verdict.${p.label}`, LABELS[p.label]), moveBody(kind, p, { note: p.compare }));
}
function triedCard() {
  const { move, verdict } = S.tried;
  const who = move.color === S.you ? 'You tried' : 'You tried, for them,';
  if (!verdict) return section('played', `${who} ${move.san}`, h('p.thinking', 'Checking that move…'));
  const good = ['best', 'good'].includes(verdict.label);
  return h('section.group.tried', head(verdict.label === 'best' ? 'best' : good ? 'alt' : 'trap', `${who} ${move.san}`), h(`span.verdict.${verdict.label}`, LABELS[verdict.label]),
    ...(verdict.reasons ? verdict.reasons.map((x) => x.text) : [verdict.text]).map((t) => h('p', t)));
}
/** Pieces that can simply be taken, on both sides. */
function looseCard(r, yourTurn) {
  const list = (items) => items.map((d) => `${NAME[d.piece]} on ${d.square} (${d.move.san})`).join(', ');
  const mine = r.danger.mine.filter((d) => !(yourTurn && r.threat && r.threat.move.to === d.square)), theirs = r.danger.theirs;
  if (!mine.length && !theirs.length) return null;
  return h('section.group.loose', head('none', 'Pieces that can be taken'), mine.length ? h('p', h('b', yourTurn && mine.length < r.danger.mine.length ? 'Yours, as well: ' : 'Yours: '), list(mine)) : null, r.guarded && yourTurn ? h('p', `Taking the ${NAME[r.guarded.piece]} doesn't pay off for them right now, because of what you could do next.`) : null, theirs.length ? h('p', h('b', 'Theirs: '), list(theirs)) : null);
}

function overview() {
  if (!S.scan) return [h('div.heading', h('h2', 'Reading your game'), h('p.progress', `Checking every move… ${Math.round(S.scanning * 100)}%`), h('p.standing', 'You can already step through it with the arrow keys.'))];
  const ms = keyMoments();
  const intro = !ms.length ? 'I found no real mistakes on your side in this game. Step through it to see the threats and choices at each move.'
    : `${ms.length === 1 ? 'One move' : `${ms.length} moves`} cost you the most. Start with the first: look at the board and think before you read the answer.`;
  return [h('div.heading', h('h2', ms.length ? 'Moments to study' : 'A clean game'), h('p.standing', intro), S.game.problem ? h('p.problem', S.game.problem) : null),
    h('div.study', ...ms.map((m) => { const skill = skillById(deck.get(`${S.key}|${m.ply}`)?.skill); return h('button', { type: 'button', onclick: () => go(m.ply) }, h('b', numbered(m.move)), h('span', moveWords(m.move), skill ? h('small', skill.name) : null), h(`span.verdict.${m.label}`, LABELS[m.label])); })),
    h('button.primary', { type: 'button', onclick: () => go(ms[0]?.ply ?? 1) }, ms.length ? 'Look at the first one' : 'Start at move 1'),
    ms.length ? h('p.soft.after', 'These are saved in Practice. They come back as puzzles, starting tomorrow, so you learn to spot them.') : null];
}

function movesView() {
  const rows = [];
  mainMoves().forEach((m, i) => {
    const label = S.scan?.[i]?.label, bad = ['blunder', 'mistake', 'slip'].includes(label);
    const b = h(`button${bad ? `.${label}` : ''}`, { type: 'button', title: bad ? LABELS[label] : null, 'aria-current': !S.branch && S.ply === i + 1 ? 'true' : null, onclick: () => { go(i + 1); S.tab = 'moves'; drawPanel(); } }, m.san);
    if (m.color === 'w' || !rows.length) rows.push([h('span', `${moveNo(m.before)}.`), m.color === 'w' ? b : h('span', '…')]);
    if (m.color === 'b') rows.at(-1).push(b);
  });
  return [h('div.moves', ...rows.map((r) => h('div', ...r))), S.scan ? h('p.legend', h('span.verdict.blunder', 'Big mistake'), h('span.verdict.mistake', 'Mistake'), h('span.verdict.slip', 'Small slip')) : null];
}

// ---------------------------------------------------------------- guess first
/** At your costly moves, and in positions from a screenshot, you think first and then see the answer. */
function guessing() {
  if (!settings.guess || !S.game || !S.allowed || S.askWho || S.branch || S.preview || S.error || atOverview()) return false;
  const fen = fenNow();
  if (fen.split(' ')[1] !== S.you || S.opened.has(fen) || S.look?.over) return false;
  return S.game.isPosition || Boolean(S.scan && keyMoments().some((m) => m.ply === S.ply));
}
const guessState = () => (S.guess ||= { stage: 'danger', danger: null, move: null, verdict: null, missed: 0 });
const reveal = (how) => { S.opened.set(fenNow(), how); S.guess = null; draw(); };

/** The squares that count as a right answer to "what are they threatening?" */
function threatened(r) {
  const own = new Set(r.danger.mine.filter((d) => d.gain >= 2 && d.square !== r.guarded?.square).map((d) => d.square));
  if (r.threat) for (const i of [0, 2, 4]) { const m = r.threat.line[i]; if (m?.captured) own.add(m.to); }
  if (r.threat?.mate) own.add(new Chess(r.fen).board().flat().find((p) => p && p.type === 'k' && p.color === S.you).square);
  return own;
}
function guessDanger(square) {
  const g = guessState(), r = S.look, p = square ? new Chess(fenNow()).get(square) : null;
  if (!r || !('threat' in r)) return;
  if (square && p?.color !== S.you) { g.hint = p ? "That's one of their pieces. Tap one of yours." : 'That square is empty. Tap one of your pieces.'; return draw(); }
  const real = threatened(r), any = r.threat || real.size;
  g.danger = { square, right: square ? real.has(square) : !any, any: Boolean(any), piece: p ? NAME[p.type] : null };
  g.stage = 'move'; g.hint = null; draw();
}
async function guessMove(mv) {
  const g = guessState(), fen = fenNow(), move = plainMove(new Chess(fen).move(mv)), signal = lookJob?.signal;
  if (g.move && !g.verdict) return; // still checking the last one
  g.stage = 'move'; g.move = move; g.verdict = null; draw();
  try {
    while (!S.look?.alts) { await new Promise((done) => setTimeout(done, 80)); if (S.guess !== g || S.error) return; }
    const v = await reviewMove(coach, S.look, move.uci, { prev: path().at(-1) || null, signal });
    if (S.guess !== g) return;
    if (['best', 'good'].includes(v.label)) return reveal({ verdict: v, missed: g.missed, danger: g.danger });
    g.verdict = v; g.missed++; draw();
  } catch (e) { failed(e); }
}
function guessArrows() {
  const g = guessState(), r = S.look, out = { arrows: [], marks: [] };
  if (g.stage === 'move' && r?.threat && g.danger) out.arrows.push({ ...r.threat.move, kind: 'threat' });
  if (g.move) { out.arrows = [{ ...g.move, kind: 'played' }]; if (g.verdict?.reply) out.arrows.push({ ...g.verdict.reply.move, kind: 'reply' }); }
  return out;
}
function guessView() {
  const g = guessState(), r = S.look, fen = fenNow(), out = [];
  const answer = h('button.plain', { type: 'button', onclick: () => reveal(null) }, 'Show the answer');
  out.push(h('div.heading', h('h2', S.game.isPosition ? 'Your turn' : `Move ${moveNo(fen)}, your turn`), h('p.standing', r?.score ? `${standing(r.score, 'you')}. Think first, then I'll show you the answer.` : 'Looking at the position…')));
  if (r?.inCheck) out.push(section('threat', "You're in check", h('p', `The ${r.checkers.map((c) => `${NAME[c.type]} on ${c.square}`).join(' and the ')} attacks your king.`)));
  else if (g.stage === 'danger' && !g.move) {
    out.push(h('section.group.question', h('h3', '1. What are they threatening?'), h('p', 'Tap your piece that is in danger, on the board.'), g.hint ? h('p.soft', g.hint) : null,
      h('div.choices', h('button.plain', { type: 'button', disabled: !(r && 'threat' in r), onclick: () => guessDanger(null) }, 'Nothing serious'), answer)));
    return out;
  } else if (g.danger) {
    const d = g.danger, t = r.threat;
    const words = d.right ? (d.square ? `Yes, your ${d.piece} on ${d.square}.` : 'Right, nothing serious.') : d.any ? (d.square ? `Not the ${d.piece} on ${d.square}. Look here:` : 'There is something. Look here:') : `Your ${d.piece} on ${d.square} is fine for now. They have no serious threat.`;
    out.push(h('section.group', h('h3', d.right ? glyph('best') : glyph('threat'), words), t ? h('p', h('b', t.move.san), ` ${t.words}. `, t.reasons[0].text) : d.any ? h('p', `They can take your ${[...threatened(r)].map((sq) => `${NAME[new Chess(fen).get(sq).type]} on ${sq}`).join(' or your ')}.`) : null));
  }
  if (g.move && !g.verdict) return [...out, section('played', `You chose ${g.move.san}`, h('p.thinking', 'Checking it…'))];
  if (g.verdict) out.push(h('section.group', head('trap', `Not ${g.move.san}`), h(`span.verdict.${g.verdict.label}`, LABELS[g.verdict.label]), h('p', g.verdict.text || g.verdict.reasons?.[0]?.text)));
  out.push(h('section.group.question', h('h3', g.verdict ? 'Try another move' : r?.inCheck ? 'What would you play?' : '2. What would you play?'), h('p', 'Drag a piece on the board, or tap it and then tap its square.'), h('div.choices', answer)));
  return out;
}
function foundCard({ verdict: v, missed }) {
  return h('section.group.tried', head(v.label === 'best' ? 'best' : 'alt', `You found ${v.move.san}`), h(`span.verdict.${v.label}`, LABELS[v.label]),
    h('p', v.label === 'best' ? (missed ? 'Good, you got there.' : "That's exactly what the engine would play.") : "That works. Compare it with the best move below."));
}
/** Keeps any position for practice, not only the moves the app picked. */
function saveButton(r) {
  if (!r.yourTurn || S.branch) return null;
  const id = S.game.isPosition ? `position|${r.fen}` : `${S.key}|${S.ply}`;
  if (deck.get(id)) return h('p.soft.after', 'Saved in Practice.');
  const next = nextInGame(), last = path().at(-1);
  return h('div.choices', h('button.plain', { type: 'button', onclick: () => {
    deck.add({ id, game: S.game.isPosition ? null : `kept ${S.key}`, ply: S.ply, fen: r.fen, uci: next?.uci || null, san: next?.san || null, numbered: next ? numbered(next) : null, you: S.you,
      title: S.game.isPosition ? 'position from a screenshot' : `game against ${S.you === 'w' ? blackName(S.game) : whiteName(S.game)}`, last: last ? { from: last.from, to: last.to, captured: last.captured } : null, skill: skillFor(r) });
    keepSafe(); drawPanel();
  } }, 'Save this position to Practice'));
}

/** Games that aren't finished stay closed to the engine. */
function lockCard() {
  const answer = (a) => { games.save({ key: S.key, answer: a, status: 'open' }); S.allowed = true; S.kept = false; refresh(); startScan(); };
  if (S.kept) return h('div.card', h('h2', 'Kept for later'), h('p', "I'll explain this one when the game is over. Download the finished game from chess.com and open it, or come back here and tell me it ended."), h('div.choices', h('button.primary', { type: 'button', onclick: () => home() }, 'Back to all games'), h('button.plain', { type: 'button', onclick: () => answer('over') }, "It's over now")));
  return h('div.card', h('h2', 'Is this game over?'),
    h('p', S.game.isPosition ? "A position on its own doesn't say whether the game has ended." : 'This file says the game is still going.'),
    h('p', "Chess.com doesn't allow engine help in a game against a person until it ends, and closes accounts for it. So I only explain finished games and games against bots."),
    h('div.choices', h('button.primary', { type: 'button', onclick: () => { games.save({ key: S.key, status: 'later' }); S.kept = true; draw(); } }, 'Still playing: keep it for later'),
      h('button.plain', { type: 'button', onclick: () => answer('over') }, "It's over"), h('button.plain', { type: 'button', onclick: () => answer('bot') }, S.game.isPosition ? 'Against a bot, or just a puzzle' : 'It was against a bot')));
}

// ---------------------------------------------------------------- start screen
function home(problem = null, news = null) {
  stopWork(); S.game = null; document.title = 'Chess Coach';
  const paste = h('textarea', { rows: 4, placeholder: 'Or paste the moves here: 1. e4 e5 2. Nf3 …', 'aria-label': 'Paste a game' });
  const all = games.all(), later = all.filter((g) => g.status === 'later'), rest = all.filter((g) => g.status !== 'later');
  const listOf = (name, items) => (items.length ? h('section', h('h2', name), h('ul.games', items.map((g) => h('li', h('button', { type: 'button', onclick: () => openText(g.pgn) }, h('b', g.title), h('span', g.sub)), h('button.remove', { type: 'button', title: 'Remove from this list', 'aria-label': `Remove ${g.title} from this list`, onclick: () => { games.remove(g.key); home(); } }, icon('M6 6l12 12M18 6L6 18')))))) : null);
  app.replaceChildren(h('main.home', h('h1', 'Chess Coach'), h('p.lead', "Open a game you've finished. I'll show you what was threatened, the best move at each point, and why."),
    problem ? h('p.problem', { role: 'alert' }, problem) : '', news ? h('p.news', { role: 'status' }, news) : '',
    h('div.drop', ...(TOUCH ? [pictureButton('primary'), pasteButton(), h('button.plain', { type: 'button', onclick: () => fileInput.click() }, 'Open a PGN file')]
      : [h('button.primary', { type: 'button', onclick: () => fileInput.click() }, 'Open a PGN file'), pictureButton('plain'), h('span', 'or drop or paste either one in this window')])),
    IOS && !navigator.standalone ? h('p.tip', h('b', 'Keep it on your iPhone: '), 'tap the Share button in Safari, then "Add to Home Screen". It opens like an app and works without internet.') : '',
    practiceCard(),
    h('div.paste', paste, h('button.plain', { type: 'button', onclick: () => paste.value.trim() && openText(paste.value) }, 'Open pasted game')),
    listOf('Kept until the game ends', later) || '', listOf('Recent games', rest) || ''));
}
function practiceCard() {
  const due = deck.due().length, waiting = deck.waiting().length;
  return h('section.practice-card', h('div', h('h2', 'Practice'), h('p.soft', due ? `${due === 1 ? 'One of your mistakes is' : `${due} of your mistakes are`} ready to try again.` : waiting ? 'Nothing to repeat today. The puzzles are always open.' : 'Short lessons, and puzzles at your level.')),
    h(`button.${due ? 'primary' : 'plain'}`, { type: 'button', onclick: openPractice }, due ? 'Practise now' : 'Open practice'));
}
const pictureButton = (kind) => h(`button.${kind}`, { type: 'button', onclick: () => pictureInput.click() }, 'Read a screenshot');
/** On a phone: take a screenshot, tap "Copy and Delete", come here and paste. */
function pasteButton() {
  if (!navigator.clipboard?.read) return '';
  return h('button.plain', { type: 'button', onclick: async () => {
    try {
      for (const item of await navigator.clipboard.read()) {
        const kind = item.types.find((t) => t.startsWith('image/'));
        if (kind) return readPicture(await item.getType(kind));
        if (item.types.includes('text/plain')) return openText(await (await item.getType('text/plain')).text());
      }
      home("There's no screenshot to paste. Take one, tap Copy, and try again.");
    } catch { home("I couldn't paste. Choose the screenshot with \"Read a screenshot\" instead."); }
  } }, 'Paste a screenshot or game');
}
function pickGame(list) {
  S.game = null; stopWork();
  app.replaceChildren(h('main.home', h('h1', 'Which game?'), h('p.lead', `This file has ${list.length} games in it.`), h('ul.games', list.slice(0, 300).map((g) => h('li', h('button', { type: 'button', onclick: () => openGame(g) }, h('b', title(g)), h('span', [dateText(g), resultText(g)].filter(Boolean).join(' · '))))))));
}

// ---------------------------------------------------------------- start
if (ON_THIS_PC) setInterval(() => fetch('api/ping').catch(() => {}), 60_000); // lets the local server know a window is open
else if ('serviceWorker' in navigator) keepOffline();
/** Online version: works without internet after the first visit. A new version is switched to only while no game is open. */
async function keepOffline() {
  try {
    const had = Boolean(navigator.serviceWorker.controller), reg = await navigator.serviceWorker.register('sw.js');
    const swap = () => { if (had && reg.waiting && !busy()) reg.waiting.postMessage('use-now'); };
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !busy()) location.reload(); });
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', swap));
    swap();
  } catch (e) { console.warn('No offline copy:', e.message); }
}
const id = new URLSearchParams(location.search).get('game');
if (ON_THIS_PC && id && /^[0-9a-f]+$/.test(id)) {
  try { const r = await fetch(`api/inbox/${id}`); if (r.ok) openText(await r.text()); else { const g = games.all()[0]; if (g) openText(g.pgn); else home(); } } catch { home("I couldn't read that file. Try opening it again."); }
  history.replaceState(null, '', location.pathname + location.search);
} else home();

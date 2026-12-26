import { Chess } from '../vendor/chess.js';
import { h, svg } from './dom.js';
import { Board } from './board.js';
import { readInput, plainMove } from './pgn.js';
import { Engine, workerPort, Aborted, winChance } from './engine.js';
import { analysePosition, reviewMove, scanGame, LABELS } from './analyse.js';
import { standing, moveWords } from './explain.js';
import { NAME, other, playLine } from './rules.js';
import { games, names, gameKey } from './store.js';
import { checkPicture } from './check.js';
import { createPractice } from './practice.js';
import { deck, settings, playing, claude, keepSafe } from './deck.js';
import { asText } from './ai.js';
import { explainWithAi, aiKey, troubleWords } from './ai-call.js';
import { aiScreen } from './ai-screen.js';
import { skillFor, skillById } from './skills.js';
import { block, part, why, strip } from './blocks.js';
import { createPlay } from './play.js';
import { createImports } from './imports.js';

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
const play = createPlay(app, { getEngines: () => { engines(true); return { coach, scout }; }, onHome: () => home(),
  onFinished: (text) => { const [g] = readInput(text); games.save({ key: gameKey(g), title: title(g), sub: [dateText(g), resultText(g)].filter(Boolean).join(' · '), pgn: g.source }); },
  onStudy: (text) => openText(text) });
const openPlay = (go = play.setup) => { stopWork(); S.game = null; go(); };
const imports = createImports(app, { onHome: () => home(), onOpen: (g) => openText(g.pgn) });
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
  return { '1-0': 'White won', '0-1': 'Black won', '1/2-1/2': 'Draw' }[g.result] || '';
}

/** Reads the board from a screenshot, lets you check it, then explains the position. */
function readPicture(file) {
  stopWork(); S.game = null; document.title = 'Chess Coach';
  checkPicture(app, file, {
    onCancel: (problem) => home(problem),
    onUnread: (words) => { noBoard(words); try { pictureInput.click(); } catch { /* needs a tap */ } },
    onDone: ({ fen, you, again }) => {
      const [g] = readInput(fen);
      games.save({ key: gameKey(g), title: 'Position from a screenshot', sub: new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long' }), pgn: fen, you });
      openGame(g, () => { stopWork(); S.game = null; again(); });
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
    scan: null, partial: null, scanning: 0, cache: new Map(), look: null, tried: null, error: null, guess: null, duel: null, opened: new Map(), saved: 0,
  });
  games.save({ key, title: saved?.title || title(g), sub: saved?.sub || [dateText(g), g.isPosition ? '' : resultText(g)].filter(Boolean).join(' · '), pgn: g.source });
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

function go(ply) { S.duel = null; S.guess = null; S.branch = null; S.preview = null; S.tried = null; S.hover = null; S.ply = Math.max(0, Math.min(mainMoves().length, ply)); S.tab = 'coach'; refresh(); }
function step(d) {
  if (S.duel) { if (d < 0 && S.duel.moves.length && S.duel.state !== 'thinking') takeBack(); return; }
  if (S.preview) { const at = S.preview.at + d; if (at < 0) S.preview = null; else S.preview.at = Math.min(at, S.preview.line.length); draw(); return; }
  if (S.branch) { S.branch.at = Math.min(S.branch.moves.length, S.branch.at + d); S.tried = null; if (S.branch.at <= 0) return go(S.branch.from); refresh(); return; }
  go(S.ply + d);
}
function tryMove(mv) {
  if (S.duel) return duelMove(mv);
  if (guessing()) return mateHere(S.look) ? startDuel(mv) : guessMove(mv);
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
  const act = { ArrowLeft: () => step(-1), ArrowRight: () => step(1), Home: () => go(0), End: () => go(mainMoves().length), Escape: () => { if (S.duel) stopDuel(); else if (S.preview) { S.preview = null; draw(); } else if (S.branch) go(S.branch.from); } }[e.key];
  if (act) { e.preventDefault(); act(); }
});

// ---------------------------------------------------------------- engine work
const cacheKey = (fen, you) => `${you} ${fen}`;
function engines(whole = mainMoves().length > 0) {
  if (coach && !scout && whole) scout = new Engine(workerPort(ENGINE_URL), { hash: 16 });
  if (!coach) { coach = new Engine(workerPort(ENGINE_URL), { hash: TOUCH ? 16 : 64 }); if (whole) scout = new Engine(workerPort(ENGINE_URL), { hash: 16 }); }
}
let lookJob = null, scanJob = null;
function stopWork() { practice.stop(); play.leave(); lookJob?.abort(); scanJob?.abort(); lookJob = scanJob = null; }
const failed = (e) => { if (!(e instanceof Aborted)) { console.error(e); S.error = 'The chess engine stopped working. Close this window and open the game again.'; draw(); } };

async function startScan() {
  if (!mainMoves().length || S.scan) return;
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
  if (S.askWho || atOverview()) return;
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
  const pv = S.preview, line = S.duel ? S.duel.moves : pv ? pv.line.slice(0, pv.at) : [];
  const fen = line.at(-1)?.after ?? fenNow(), last = line.at(-1) || path().at(-1) || null;
  board.locked = Boolean(S.duel && S.duel.state !== 'you');
  board.onTap = guessing() && !mateHere(S.look) && guessState().stage === 'danger' && S.look?.inCheck === false ? guessDanger : null;
  board.show({ fen, side: S.you, last, ...(pv ? { arrows: pv.line[pv.at] ? [{ ...pv.line[pv.at], kind: 'next' }] : [], marks: [] } : arrowsNow()) });
  // who plays which side
  const row = (c) => [h(`span.dot.${c}`), h('span', c === 'w' ? whiteName(S.game) : blackName(S.game)), c === S.you ? h('em', 'you') : null, fen.split(' ')[1] === c ? h('span.turn', 'to move') : null];
  const fill = (el, c) => el.replaceChildren(...row(c).filter(Boolean));
  fill(ui.top, other(S.you)); fill(ui.bottom, S.you);
  ui.who.replaceChildren(h('span', 'You play'), ...['w', 'b'].map((c) => h('button', { type: 'button', 'aria-pressed': String(S.you === c), onclick: () => setYou(c) }, c === 'w' ? 'White' : 'Black')));
  // winning chances beside the board
  const e = scoreNow(); ui.evalFill.style.height = `${e ?? 50}%`; ui.evalFill.classList.toggle('unknown', e === null);
  ui.notice.hidden = !(pv || S.branch || S.duel); ui.hint.hidden = !ui.notice.hidden; if (ui.fix) ui.fix.hidden = small.matches && !ui.notice.hidden;
  if (S.duel) ui.notice.replaceChildren(h('span', 'Playing against the computer'), h('button', { type: 'button', onclick: stopDuel }, 'Stop'));
  else if (pv) ui.notice.replaceChildren(h('span', small.matches ? `Move ${pv.at} of ${pv.line.length}` : `What would happen: ${pv.at} of ${pv.line.length}`), h('button', { type: 'button', onclick: () => { S.preview = null; draw(); } }, 'Back'));
  else if (S.branch) ui.notice.replaceChildren(h('span', 'Trying your own moves'), h('button', { type: 'button', onclick: () => go(S.branch.from) }, 'Back to the game'));
  drawTimeline(); drawPanel();
}

function setYou(c) {
  S.duel = null;
  const n = c === 'w' ? S.game.headers.White : S.game.headers.Black, o = c === 'w' ? S.game.headers.Black : S.game.headers.White;
  if (n && n !== '?') { names.add(n); names.drop(o); }
  if (S.game.isPosition) games.save({ key: S.key, you: c });
  S.askWho = false; S.you = c; S.preview = null; S.tried = null; S.guess = null; saveMistakes(); refresh();
  if (S.scan && scanJob) sortMistakes(scanJob.signal).catch(failed);
}

/** Your winning chances at the position on the board, 0–100, or null while unknown. */
function scoreNow() {
  const r = S.look;
  if (S.duel) return S.duel.left ? 100 : S.duel.chance;
  if (r?.score && !S.preview) { const w = winChance(r.score); return r.yourTurn ? w : 100 - w; }
  if (!S.branch && !S.preview) { const p = (S.scan || S.partial)?.[S.ply]; if (p) return yours(p.white); }
  return null;
}
const yours = (white) => { const w = winChance(white); return S.you === 'w' ? w : 100 - w; };

function arrowsNow() {
  const r = S.look, out = { arrows: [], marks: [] };
  if (S.duel) { if (S.duel.hint && S.duel.next) out.marks.push({ square: S.duel.next.slice(0, 2), kind: 'hint' }); return out; }
  if (guessing()) return mateHere(r) ? out : guessArrows();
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
  if (!list.length) { ui.timeline.replaceChildren(); ui.moments.replaceChildren(); return; }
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
    !S.askWho ? h('button.switch', { type: 'button', role: 'switch', 'aria-checked': String(settings.guess), title: 'Think first, then see the answer', onclick: () => { settings.guess = !settings.guess; S.guess = null; draw(); } }, 'Guess first') : '');
  const keep = ui.panel.scrollTop, where = `${S.tab} ${fenNow()}`;
  ui.panel.replaceChildren(...(S.tab === 'moves' ? movesView() : coachView()).filter(Boolean));
  ui.panel.scrollTop = where === S.where ? keep : 0;
  if (where !== S.where && small.matches) { const top = document.querySelector('.work').offsetTop; if (scrollY > top) scrollTo(0, top); }
  S.where = where;
}

function coachView() {
  if (S.error) return [h('div.card', h('h2', 'Something went wrong'), h('p', S.error))];
  if (S.askWho) return [h('div.card', h('h2', 'Which player are you?'), h('p', "I'll explain everything from your side, and remember it for next time."), h('div.choices', h('button.primary', { type: 'button', onclick: () => setYou('w') }, `${whiteName(S.game)} (White)`), h('button.primary', { type: 'button', onclick: () => setYou('b') }, `${blackName(S.game)} (Black)`)))];
  if (atOverview()) return overview();
  if (S.duel) return duelView();
  if (guessing()) return guessView();
  const r = S.look, out = [];
  const fen = fenNow(), yourTurn = fen.split(' ')[1] === S.you;
  out.push(heading(S.game.isPosition && !S.branch ? (yourTurn ? 'Your turn' : 'Their turn') : `Move ${moveNo(fen)}, ${yourTurn ? 'your' : 'their'} turn`, r?.over || (r?.score ? `${standing(r.score, yourTurn ? 'you' : 'they')}.` : 'Looking at the position…')));
  if (S.tried) out.push(triedCard());
  const found = S.opened.get(fen); if (found && !S.branch) out.push(foundCard(found));
  if (!r) return [...out, thinking()];
  if (r.over) return out;
  out.push(aiBlock(r));

  // 1. The danger
  const loose = looseParts(r, yourTurn);
  if (r.inCheck) {
    const by = r.checkers.map((c) => `${NAME[c.type]} on ${c.square}`).join(' and the ');
    out.push(block('threat', yourTurn ? "You're in check" : "They're in check", {}, part(null, h('p', `The ${by} attacks ${yourTurn ? 'your' : 'their'} king.`), h('p', `${yourTurn ? 'You' : 'They'} have to move the king, block the line or take the attacker.`)), loose));
  } else if (r.threat) out.push(block(yourTurn ? 'threat' : 'alt', yourTurn ? 'What they threaten' : 'What you threaten', {}, moveBody(yourTurn ? 'threat' : 'alt', r.threat, { label: yourTurn ? 'If you did nothing, they would play' : 'If they did nothing, you could play' }), loose));
  else out.push(block('none', yourTurn ? 'No serious threat against you' : "You don't threaten anything big yet", {}, loose));
  if (!r.best) return [...out, thinking()];

  // 2. What to play
  const alone = r.only ? 'The only legal move' : r.done && r.alone ? 'The only good move here' : null, mate = mateHere(r);
  out.push(block('best', yourTurn ? 'What to play' : 'What they should play', {},
    moveBody('best', r.best, { label: 'Best move', note: alone, more: mate ? h('button.plain.small', { type: 'button', onclick: () => startDuel() }, 'Play it out against the computer') : null }),
    (r.alts || []).map((a) => moveBody('alt', a, { label: 'Also good', note: a.compare, simple: a.simple }))));

  // 3. What happened, and what to avoid
  if (r.played) out.push(playedCard(r.played, yourTurn));
  if (!r.done) out.push(thinking());
  else if (r.traps?.length) out.push(block('trap', yourTurn ? 'Tempting, but bad' : 'Tempting for them, but bad', {}, r.traps.map((t) => moveBody('trap', t))));
  if (r.done) out.push(saveButton(r), aiOffer(r));
  return out;
}

const heading = (title, text, ...more) => h('div.heading', h('h2', title), text ? h('p.standing', text) : null, ...more);
const thinking = () => h('p.thinking', 'Thinking…');
const verdictTag = (label) => h(`span.verdict.${label}`, LABELS[label]);

/** One move: its name, why, and the moves that follow, each in its own place. Pointing at it shows it on the board. */
function moveBody(kind, m, { label = null, note = null, simple = false, more = null } = {}) {
  const texts = m.reasons ? m.reasons.map((x) => x.text) : [m.text];
  const hover = { move: m.move, reply: ['trap', 'played'].includes(kind) ? m.reply?.move : null, kind };
  const set = (v) => { if (S.preview || S.duel) return; S.hover = v; board.show({ fen: fenNow(), side: S.you, last: path().at(-1) || null, ...arrowsNow() }); };
  return h(`article.part.move.${kind}`, { onmouseenter: () => set(hover), onmouseleave: () => set(null), onclick: (e) => { if (!e.target.closest('button')) set(hover); } },
    label ? h('p.label', label, simple ? h('em', 'Easiest to understand') : null) : null,
    h('div.move-head', h('b', m.move.san), h('span', m.words), note ? h('i', note) : null),
    why(texts), m.line?.length > 1 ? lineView(m.line) : null, more);
}
function lineView(line) {
  const show = line.slice(0, 8);
  const active = S.preview?.line[0].uci === show[0].uci && S.preview.line[0].before === show[0].before ? S.preview.at : -1;
  return strip('What could follow', ...show.map((m, i) => h('button', { type: 'button', 'aria-current': active === i + 1 ? 'true' : null, onclick: () => { S.hover = null; S.preview = { line: show, at: i + 1 }; draw(); } }, i === 0 || m.color === 'w' ? numbered(m) : m.san)));
}
function playedCard(p, yourTurn) {
  const bad = ['blunder', 'mistake', 'slip'].includes(p.label), title = `In the game ${yourTurn ? 'you' : 'they'} played ${p.move.san}`;
  if (p.listed) return block(p.label === 'best' ? 'best' : 'alt', title, { tag: verdictTag(p.label) }, part(null, h('p', p.label === 'best' ? 'That was the best move.' : "It's one of the good moves above.")));
  return block(bad ? 'trap' : 'played', title, { tag: verdictTag(p.label) }, moveBody(bad ? 'trap' : 'played', p, { note: p.compare }));
}
function triedCard() {
  const { move, verdict } = S.tried, title = `${move.color === S.you ? 'You tried' : 'You tried, for them,'} ${move.san}`;
  if (!verdict) return block('played', title, {}, part(null, h('p.thinking', 'Checking that move…')));
  return block(verdict.label === 'best' ? 'best' : verdict.label === 'good' ? 'alt' : 'trap', title, { tag: verdictTag(verdict.label) }, part(null, why(verdict.reasons ? verdict.reasons.map((x) => x.text) : [verdict.text])));
}
/** Pieces that can simply be taken, on both sides. They belong with the danger. */
function looseParts(r, yourTurn) {
  const list = (items) => h('ul', items.map((d) => h('li', `${NAME[d.piece]} on ${d.square}, by ${d.move.san}`)));
  const mine = r.danger.mine.filter((d) => !(yourTurn && r.threat && r.threat.move.to === d.square)), theirs = r.danger.theirs;
  return [
    mine.length ? part(yourTurn && mine.length < r.danger.mine.length ? 'They can also take your' : 'They can take your', list(mine), r.guarded && yourTurn ? h('p.soft', `Taking the ${NAME[r.guarded.piece]} doesn't pay off for them right now, because of what you could do next.`) : null) : null,
    theirs.length ? part('You can take their', list(theirs)) : null,
  ].filter(Boolean);
}

function overview() {
  if (!S.scan) return [h('div.heading', h('h2', 'Reading your game'), h('p.progress', `Checking every move… ${Math.round(S.scanning * 100)}%`), h('p.standing', 'You can already step through it with the arrow keys.'))];
  const ms = keyMoments();
  const intro = !ms.length ? 'I found no real mistakes on your side in this game. Step through it to see the threats and choices at each move.'
    : `${ms.length === 1 ? 'One move' : `${ms.length} moves`} cost you the most. Start with the first: look at the board and think before you read the answer.`;
  return [heading(ms.length ? 'Moments to study' : 'A clean game', intro, S.game.problem ? h('p.problem', S.game.problem) : null),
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
  if (!settings.guess || !S.game || S.askWho || S.branch || S.preview || S.error || atOverview()) return false;
  const fen = fenNow();
  if (fen.split(' ')[1] !== S.you || S.opened.has(fen) || S.look?.over) return false;
  return S.game.isPosition || Boolean(mateHere(S.look)) || Boolean(S.scan && keyMoments().some((m) => m.ply === S.ply));
}
const guessState = () => (S.guess ||= { stage: 'danger', danger: null, move: null, verdict: null, missed: 0 });
const reveal = (how) => { S.opened.set(fenNow(), how); S.guess = null; S.duel = null; draw(); };
/** The number of moves to checkmate when you have one within reach, else 0. */
const MATE_MAX = 6;
const mateHere = (r) => (r?.yourTurn && r.score?.mate > 0 && r.score.mate <= MATE_MAX ? r.score.mate : 0);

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
  const g = guessState(), r = S.look, fen = fenNow(), out = [], mate = mateHere(r);
  const answer = h('button.plain', { type: 'button', onclick: () => reveal(null) }, 'Show the answer');
  out.push(heading(S.game.isPosition ? 'Your turn' : `Move ${moveNo(fen)}, your turn`, mate ? 'Something big is possible here.' : r?.score ? `${standing(r.score, 'you')}. Think first, then I'll show you the answer.` : 'Looking at the position…'));
  if (mate) {
    out.push(block('best', mate === 1 ? 'There is a checkmate in one move' : `There is a checkmate in ${mate} moves`, {}, part(null, h('p', 'Can you find it? Play it on the board. The computer defends as well as it can.'),
      h('div.choices', h('button.primary', { type: 'button', onclick: () => startDuel() }, 'Play it out'), answer))));
    return out;
  }
  if (r?.inCheck) out.push(block('threat', "You're in check", {}, part(null, h('p', `The ${r.checkers.map((c) => `${NAME[c.type]} on ${c.square}`).join(' and the ')} attacks your king.`))));
  else if (g.stage === 'danger' && !g.move) {
    out.push(block('none', '1. What are they threatening?', {}, part(null, h('p', 'Tap your piece that is in danger, on the board.'), g.hint ? h('p.soft', g.hint) : null,
      h('div.choices', h('button.plain', { type: 'button', disabled: !(r && 'threat' in r), onclick: () => guessDanger(null) }, 'Nothing serious'), answer))));
    return out;
  } else if (g.danger) {
    const d = g.danger, t = r.threat;
    const words = d.right ? (d.square ? `Yes, your ${d.piece} on ${d.square}` : 'Right, nothing serious') : d.any ? (d.square ? `Not the ${d.piece} on ${d.square}. Look here` : 'There is something. Look here') : `Your ${d.piece} on ${d.square} is fine for now`;
    out.push(block(d.right ? 'best' : 'threat', words, {}, t ? part(null, h('div.move-head', h('b', t.move.san), h('span', t.words)), why([t.reasons[0].text]))
      : d.any ? part(null, h('p', `They can take your ${[...threatened(r)].map((sq) => `${NAME[new Chess(fen).get(sq).type]} on ${sq}`).join(' or your ')}.`)) : d.right ? null : part(null, h('p', 'They have no serious threat.'))));
  }
  if (g.move && !g.verdict) return [...out, block('played', `You chose ${g.move.san}`, {}, part(null, h('p.thinking', 'Checking it…')))];
  if (g.verdict) out.push(block('trap', `Not ${g.move.san}`, { tag: verdictTag(g.verdict.label) }, part(null, why([g.verdict.text || g.verdict.reasons?.[0]?.text]))));
  out.push(block('none', g.verdict ? 'Try another move' : r?.inCheck ? 'What would you play?' : '2. What would you play?', {}, part(null, h('p', 'Drag a piece on the board, or tap it and then tap its square.'), h('div.choices', answer))));
  return out;
}
function foundCard({ verdict: v, missed }) {
  return block(v.label === 'best' ? 'best' : 'alt', `You found ${v.move.san}`, { tag: verdictTag(v.label) },
    part(null, h('p', v.label === 'best' ? (missed ? 'Good, you got there.' : "That's exactly what the engine would play.") : 'That works. Compare it with the best move below.')));
}

// ---------------------------------------------------------------- playing out a checkmate against the computer
function startDuel(mv = null) {
  const r = S.look, mate = mateHere(r); if (!mate) return;
  lookJob?.abort(); S.preview = null; S.hover = null; S.tab = 'coach';
  S.duel = { fen: r.fen, moves: [], mateIn: mate, left: mate, next: r.best?.move.uci || null, state: 'you', note: null, hint: false, helped: false, chance: 100, job: new AbortController() };
  draw(); if (mv) duelMove(mv);
}
function stopDuel() { S.duel?.job.abort(); S.duel = null; refresh(); }
const duelFen = (d) => d.moves.at(-1)?.after ?? d.fen;
const movesText = (n) => (n === 1 ? '1 move' : `${n} moves`);

async function duelMove(mv) {
  const d = S.duel; if (d.state !== 'you') return;
  const c = new Chess(duelFen(d)), m = plainMove(c.move(mv)), signal = d.job.signal;
  d.moves.push({ ...m, was: { left: d.left, next: d.next, chance: d.chance } }); d.hint = false; d.note = null;
  if (c.isCheckmate()) { d.state = 'won'; return draw(); }
  if (c.isGameOver()) { d.state = 'draw'; d.note = c.isStalemate() ? "Stalemate: they have no legal move but aren't in check, so it's a draw." : 'That makes the game a draw.'; return draw(); }
  d.state = 'thinking'; draw();
  try {
    engines();
    const since = Date.now();
    let [t] = await coach.search({ fen: m.after, depth: 20, movetime: 800, signal });
    // Before saying the checkmate is gone, look properly
    if (!(t.score.mate < 0) && d.left) [t] = await coach.search({ fen: m.after, depth: 28, movetime: 2600, signal });
    await new Promise((done) => setTimeout(done, Math.max(0, 450 - (Date.now() - since))));
    if (S.duel !== d) return;
    const left = t.score.mate < 0 ? -t.score.mate : 0, before = d.left;
    d.chance = 100 - winChance(t.score); d.left = left;
    d.note = left ? (!before ? { good: true, text: `There is a checkmate again: ${movesText(left)} to go.` } : left < before ? { good: true, text: `Right. ${left === 1 ? 'One move' : movesText(left)} to go.` } : { good: null, text: `That still leads to checkmate, but slower: ${movesText(left)} to go.` })
      : before ? { good: false, text: `${m.san} lets the checkmate slip. ${d.chance > 85 ? "You're still winning, but there's no forced checkmate now." : 'Your advantage is mostly gone.'}` } : { good: null, text: 'No forced checkmate at the moment.' };
    const reply = playLine(m.after, t.pv, 2); d.moves.push(reply[0]); d.next = reply[1]?.uci || null;
    const after = new Chess(reply[0].after);
    if (after.isCheckmate()) { d.state = 'lost'; } else if (after.isGameOver()) { d.state = 'draw'; d.note = 'That makes the game a draw.'; } else d.state = 'you';
    draw();
  } catch (e) { if (S.duel === d) failed(e); }
}
function takeBack() {
  const d = S.duel; let m; do m = d.moves.pop(); while (m && !m.was); // the computer's reply, then yours
  if (m) Object.assign(d, { left: m.was.left, next: m.was.next, chance: m.was.chance });
  d.helped = true; d.state = 'you'; d.note = null; draw();
}
function duelView() {
  const d = S.duel, mine = d.moves.filter((m) => m.color === S.you).length, out = [];
  const press = (kind, text, fn) => h(`button.${kind}`, { type: 'button', onclick: fn }, text);
  const back = mine ? press('plain', 'Take it back', takeBack) : null;
  const again = press('plain', 'Start over', () => { d.job.abort(); S.duel = null; startDuel(); }), answer = press('plain', 'Show the answer', () => { d.job.abort(); reveal(null); refresh(); });
  out.push(heading(d.mateIn === 1 ? 'Checkmate in one move' : `Checkmate in ${d.mateIn} moves`, 'You attack, the computer defends.'));
  if (d.state === 'won') {
    out.push(block('best', 'Checkmate!', {}, part(null, h('p', `You did it in ${movesText(mine)}${mine <= d.mateIn ? ', the fastest way there is.' : `. The fastest way takes ${d.mateIn}.`}`), d.helped ? h('p.soft', 'You used some help this time.') : null,
      h('div.choices', press('primary', 'See the explanation', () => { reveal(null); refresh(); }), again))));
    return out;
  }
  if (d.state === 'draw' || d.state === 'lost') out.push(block('trap', d.state === 'lost' ? 'They checkmated you' : "It's a draw", {}, part(null, d.note ? h('p', d.note.text || d.note) : null, h('div.choices', back, again, answer))));
  else {
    if (d.note) out.push(block(d.note.good ? 'best' : d.note.good === false ? 'trap' : 'played', d.note.good ? 'On track' : d.note.good === false ? 'The checkmate is gone' : 'Still going', {}, part(null, h('p', d.note.text), d.note.good === false ? h('p.soft', 'Take it back and try another move, or play on.') : null)));
    out.push(block('none', d.state === 'thinking' ? 'The computer is thinking…' : 'Your move', {}, part(null, h('p', d.hint && d.next ? 'Use the piece in the blue square.' : 'Look at every check first. Where can the king still go?'),
      h('div.choices', back, press('plain', 'Give me a hint', () => { d.hint = true; d.helped = true; draw(); }), answer))));
  }
  if (d.moves.length) out.push(block('none', 'Played so far', {}, part(null, h('p', d.moves.map((m, i) => (i === 0 || m.color === 'w' ? numbered(m) : m.san)).join('  ')))));
  return out;
}

// ---------------------------------------------------------------- explanations by Claude (optional)
const asked = new Map(); // position → 'busy' or the trouble it ran into; finished answers are kept by claude.note
async function askClaude(r) {
  const key = aiKey(r); if (asked.get(key) === 'busy') return;
  asked.set(key, 'busy'); drawPanel();
  try { await explainWithAi(r); asked.delete(key); } catch (e) { asked.set(key, e); if (!e.kind) console.error(e); }
  if (S.game && S.look && aiKey(S.look) === key) drawPanel(); // you may have moved on; the answer is kept
}
/** Once it's set up: a block at the top that puts everything together in plain words. */
function aiBlock(r) {
  if (!r.done) return null;
  const answer = claude.note(aiKey(r)), state = asked.get(aiKey(r));
  if (answer) return block('ai', 'In plain words', {}, part('What is going on', h('p', answer.happening)), part(`Why ${answer.about}`, h('p', answer.best)),
    answer.mistake ? part(`What went wrong with ${r.played?.move.san || 'the move played'}`, h('p', answer.mistake)) : null, part('For your next games', h('p', answer.lesson)), part(null, h('p.soft.fine', 'Written by Claude, an AI. Its moves and pieces were checked against the board.')));
  if (!claude.key) return null;
  if (state === 'busy') return block('ai', 'In plain words', {}, part(null, h('p.thinking', 'Claude is writing. This takes about 10 seconds…')));
  return block('ai', 'In plain words', {}, part(null, state ? h('p', troubleWords(state)) : null, h('div.choices', state?.kind === 'limit' ? null : h('button.plain.small', { type: 'button', onclick: () => askClaude(r) }, state ? 'Try again' : 'Explain how it fits together'),
    ['limit', 'key', 'rights', 'credit', 'odd'].includes(state?.kind) ? h('button.plain.small', { type: 'button', onclick: openClaude }, 'Settings') : null)));
}
/** Before that: one quiet button at the end, with a free way to try it. */
function aiOffer(r) {
  if (claude.key || claude.note(aiKey(r))) return null;
  if (S.offer !== r.fen) return h('p.after', h('button.link', { type: 'button', onclick: () => { S.offer = r.fen; drawPanel(); } }, 'Have Claude explain this in plain words'));
  const said = h('p.soft', { role: 'status' });
  return block('ai', 'Have Claude explain it', {}, part('By itself, about 2 cents each', h('p', 'Set it up once, and a button here writes the explanation and checks it against the board.'), h('div.choices', h('button.plain.small', { type: 'button', onclick: openClaude }, 'Set it up'))),
    part('By hand, free', h('p', 'Copy this position and the findings, then paste them into the Claude app. That answer is not checked.'), h('div.choices', h('button.plain.small', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(asText(r)); said.textContent = 'Copied. Paste it into a new chat with Claude.'; } catch { said.textContent = "I couldn't copy it on this device."; } } }, 'Copy for the Claude app')), said));
}
const openClaude = () => { stopWork(); S.game = null; aiScreen(app, { onBack: () => home() }); };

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

// ---------------------------------------------------------------- start screen
function home(problem = null, news = null, extra = null) {
  stopWork(); S.game = null; document.title = 'Chess Coach';
  const paste = h('textarea', { rows: 4, placeholder: 'Or paste the moves here: 1. e4 e5 2. Nf3 …', 'aria-label': 'Paste a game' });
  const all = games.all();
  const listOf = (name, items) => (items.length ? h('section', h('h2', name), h('ul.games', items.map((g) => h('li', h('button', { type: 'button', onclick: () => openText(g.pgn) }, h('b', g.title), h('span', g.sub)), h('button.remove', { type: 'button', title: 'Remove from this list', 'aria-label': `Remove ${g.title} from this list`, onclick: () => { games.remove(g.key); home(); } }, icon('M6 6l12 12M18 6L6 18')))))) : null);
  app.replaceChildren(h('main.home', h('h1', 'Chess Coach'), h('p.lead', "Open a game or a screenshot of the board, or play the computer. I'll show you what is threatened, the best move, and why."),
    problem ? h('p.problem', { role: 'alert' }, problem) : '', news ? h('p.news', { role: 'status' }, news) : '', extra || '',
    h('div.drop', ...(TOUCH ? [pictureButton('primary'), pasteButton(), h('button.plain', { type: 'button', onclick: () => fileInput.click() }, 'Open a PGN file')]
      : [h('button.primary', { type: 'button', onclick: () => fileInput.click() }, 'Open a PGN file'), pictureButton('plain'), h('span', 'or drop or paste either one in this window')])),
    IOS && !settings.shortcut ? h('p.tip', h('b', 'Want it to use your last screenshot by itself? '), h('button.link', { type: 'button', onclick: shortcutHelp }, 'Set it up once')) : '',
    IOS && !navigator.standalone && !settings.shortcut ? h('p.tip', h('b', 'Keep it on your iPhone: '), 'tap the Share button in Safari, then "Add to Home Screen". It opens like an app and works without internet.') : '',
    h('div.cards', playCard(), practiceCard()), imports.section(), listOf('Opened before', all) || '',
    h('div.paste', paste, h('button.plain', { type: 'button', onclick: () => paste.value.trim() && openText(paste.value) }, 'Open pasted game')),
    h('p.tip', h('b', 'Explanations by Claude: '), claude.key ? `on, about $${claude.used().usd.toFixed(2)} this month. ` : 'an AI can explain positions in plain words. Optional, about 2 cents each. ', h('button.link', { type: 'button', onclick: openClaude }, claude.key ? 'Settings' : 'Set it up'))));
}
function playCard() {
  const now = playing.now;
  return h('section.practice-card', h('div', h('h2', 'Play the computer'), h('p.soft', now ? `Level ${now.level}, move ${Math.floor(now.moves.length / 2) + 1}. Your game is waiting.` : 'The coach warns you before a mistake counts.')),
    h(`button.${now ? 'primary' : 'plain'}`, { type: 'button', onclick: () => openPlay(now ? play.resume : play.setup) }, now ? 'Continue' : 'Play'));
}
function practiceCard() {
  const due = deck.due().length, waiting = deck.waiting().length;
  return h('section.practice-card', h('div', h('h2', 'Practice'), h('p.soft', due ? `${due === 1 ? 'One of your mistakes is' : `${due} of your mistakes are`} ready to try again.` : waiting ? 'Nothing to repeat today. The puzzles are always open.' : 'Short lessons, and puzzles at your level.')),
    h(`button.${due ? 'primary' : 'plain'}`, { type: 'button', onclick: openPractice }, due ? 'Practise now' : 'Open practice'));
}
/** Shown when a picture has no readable board. On a phone it also tries to open the photos by itself; iPhones may want a tap for that. */
function noBoard(words) {
  stopWork(); S.game = null;
  app.replaceChildren(h('main.home', h('h1', 'No board found'), h('p.lead', `${words} Choose one with the whole board in view.`),
    h('div.drop', h('button.primary.big', { type: 'button', onclick: () => pictureInput.click() }, TOUCH ? 'Open my photos' : 'Choose a picture'), h('button.plain', { type: 'button', onclick: () => home() }, 'Back'))));
}

// ---------------------------------------------------------------- the last screenshot, handed over by an iPhone shortcut
const PAGE = location.origin + location.pathname;
/** The shortcut opens this page with the picture after "#shot=". It never leaves the phone: browsers don't send that part. */
function handedPicture() {
  if (!location.hash.startsWith('#shot=')) return null;
  let text = location.hash.slice(6);
  history.replaceState(null, '', location.pathname + location.search);
  try {
    text = decodeURIComponent(text).replace(/\s/g, '').replace(/^data:[^,]*,/, '').replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    if (bytes.length < 500) return { bad: true };
    let mark = 5381; for (let i = 0; i < bytes.length; i += 7) mark = ((mark * 33) ^ bytes[i]) >>> 0;
    return { file: new Blob([bytes], { type: bytes[0] === 0x89 ? 'image/png' : 'image/jpeg' }), mark: `${bytes.length}-${mark}` };
  } catch { return { bad: true }; }
}
function openHanded() {
  const p = handedPicture(); if (!p) return false;
  settings.shortcut = true;
  if (p.bad) { noBoard("Your last screenshot didn't arrive in one piece."); return true; }
  const again = settings.lastShot === p.mark; settings.lastShot = p.mark;
  if (again) home(null, null, h('p.news', 'Your last screenshot is one you already looked at. ', h('button.plain.small', { type: 'button', onclick: () => readPicture(p.file) }, 'Look at it again')));
  else readPicture(p.file);
  return true;
}
addEventListener('hashchange', openHanded);

function shortcutHelp() {
  stopWork(); S.game = null;
  const link = `${PAGE}#shot=`, copied = h('span.soft', { role: 'status' });
  const step = (...kids) => h('li', ...kids);
  app.replaceChildren(h('main.home.practice', h('div.check-top', h('h1', 'Use my last screenshot'), h('button.plain', { type: 'button', onclick: () => home() }, 'Back')),
    h('p.lead', 'An iPhone only lets its own Shortcuts app look at your last screenshot. Set this up once. After that, one tap opens Chess Coach with it.'),
    block('best', 'Set it up, about 3 minutes', {}, part(null, h('p', 'First copy this address:'), h('p.address', link), h('div.choices', h('button.primary', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(link); copied.textContent = 'Copied.'; } catch { copied.textContent = 'Press and hold the address to copy it.'; } } }, 'Copy the address'), copied)),
      part(null, h('p', 'Then open the ', h('b', 'Shortcuts'), ' app, tap ', h('b', '+'), ', and add these actions in this order. Search for each by name.'),
        h('ol.steps', step(h('b', 'Get Latest Screenshots'), ': leave it at 1.'), step(h('b', 'Resize Image'), ': set the width to 500 and leave the height on Auto.'), step(h('b', 'Convert Image'), ': choose JPEG.'), step(h('b', 'Base64 Encode'), ': open its options and set Line Breaks to None.'),
          step(h('b', 'Text'), ': paste the address. Right after it, with no space, insert the variable ', h('b', 'Base64 Encoded'), '.'), step(h('b', 'Open URLs'), ': it should use that Text.')),
        h('p', 'Name it ', h('b', 'Chess Coach'), '. Run it once and allow access to your photos.')),
      part(null, h('p', 'To start it quickly, tap Share in the shortcut and choose ', h('b', 'Add to Home Screen'), '. Or in Settings go to Accessibility, Touch, ', h('b', 'Back Tap'), ', and a double tap on the back of the phone starts it.'))),
    block('none', 'Good to know', {}, part(null, h('p', 'If your last screenshot has no board, you get a button that opens your photos.')), part(null, h('p', 'The shortcut opens Chess Coach in Safari. Practice there is separate from the Home Screen app, so use the same one every day.')))));
  scrollTo(0, 0);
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
} else if (!openHanded()) home();

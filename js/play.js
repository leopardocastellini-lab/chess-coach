// Playing the computer with the coach beside you. The coach nudges instead of telling: it says that something is threatened or can be won,
// and you look for it. After your move it checks it, and if it costs you something it stops you before the computer answers.
import { Chess } from '../vendor/chess.js';
import { h } from './dom.js';
import { block, part, why } from './blocks.js';
import { Board } from './board.js';
import { plainMove } from './pgn.js';
import { Aborted, winChance } from './engine.js';
import { analysePosition, reviewMove, LABELS } from './analyse.js';
import { standing } from './explain.js';
import { NAME, other, uciMove } from './rules.js';
import { LEVELS, levelOf, computerMove } from './opponent.js';
import { deck, playing, keepSafe } from './deck.js';
import { skillFor } from './skills.js';

const SIDE = { w: 'White', b: 'Black' };
const MATE_MAX = 6;
const WINS = ['mate', 'free', 'winning-trade', 'fork', 'pin', 'skewer', 'discovered', 'recapture', 'promotion'];
const times = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** How a game stands, from its moves. null while it goes on. */
export function ending(moves, you, gaveUp = false) {
  if (gaveUp) return { result: 'lost', words: 'You gave up this game.', how: 'by resignation' };
  const c = new Chess(); for (const m of moves) c.move(uciMove(m.uci));
  if (c.isCheckmate()) return c.turn() === you ? { result: 'lost', words: 'The computer checkmated you.', how: 'by checkmate' } : { result: 'won', words: 'You checkmated the computer.', how: 'by checkmate' };
  if (c.isStalemate()) return { result: 'draw', words: `Stalemate: ${c.turn() === you ? 'you have no legal move, but your' : 'the computer has no legal move, but its'} king isn't in check. That makes it a draw.`, how: 'by stalemate' };
  if (c.isInsufficientMaterial()) return { result: 'draw', words: 'Nobody has enough pieces left to win, so it is a draw.', how: 'not enough pieces' };
  if (c.isThreefoldRepetition()) return { result: 'draw', words: 'The same position came up three times, so it is a draw.', how: 'by repetition' };
  if (c.isDrawByFiftyMoves()) return { result: 'draw', words: 'Fifty moves without a capture or a pawn move, so it is a draw.', how: 'by the fifty-move rule' };
  return null;
}
/** The finished game as a PGN file, ready to be studied like any other. */
export function gameText({ moves, you, level, end, started }) {
  const c = new Chess(), sans = moves.map((m) => c.move(uciMove(m.uci)).san);
  const result = end.result === 'draw' ? '1/2-1/2' : (end.result === 'won') === (you === 'w') ? '1-0' : '0-1', computer = `Computer, level ${level}`, d = new Date(started), two = (n) => String(n).padStart(2, '0');
  const winner = end.result === 'draw' ? `Draw ${end.how}` : `${end.result === 'won' ? 'You' : 'The computer'} won ${end.how}`;
  const head = { Event: 'Against the computer', Site: 'Chess Coach', Date: `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`, White: you === 'w' ? 'You' : computer, Black: you === 'w' ? computer : 'You', Result: result, Orientation: you === 'w' ? 'white' : 'black', Termination: winner, Link: `chess-coach:${started}` };
  return `${Object.entries(head).map(([k, v]) => `[${k} "${v}"]`).join('\n')}\n\n${sans.map((s, i) => (i % 2 ? s : `${i / 2 + 1}. ${s}`)).join(' ')} ${result}\n`;
}

export function createPlay(app, { getEngines, onHome, onFinished, onStudy }) {
  let G = null, board, ui = {}, job = null; // G: the game on the screen
  const stop = () => { job?.abort(); job = null; G = null; };
  const button = (kind, text, onclick) => h(`button.${kind}`, { type: 'button', onclick }, text);
  const failed = (e) => { if (e instanceof Aborted) return; console.error(e); if (G) { G.error = true; draw(); } };
  const START = new Chess().fen();
  const fenNow = () => G.moves.at(-1)?.after ?? START;
  const yourTurn = () => fenNow().split(' ')[1] === G.you;
  const keep = () => { playing.now = G.end || !G.moves.length ? null : { you: G.you, level: G.level, coach: G.coach, started: G.started, backs: G.backs, hints: G.hints, moves: (G.state === 'warned' || G.state === 'checking' ? G.moves.slice(0, -1) : G.moves).map((m) => m.uci) }; };

  // ---------------------------------------------------------------- choosing
  function setup() {
    stop(); document.title = 'Play the computer · Chess Coach';
    const last = playing.last, record = playing.record, now = playing.now;
    const pick = { level: playing.next || last.level, side: last.side, coach: last.coach };
    const group = (name, items, key) => h('div.choice', { role: 'group', 'aria-label': name }, items.map(([value, text]) => h('button', { type: 'button', 'aria-pressed': String(pick[key] === value), onclick: (e) => { pick[key] = value; for (const b of e.target.parentNode.children) b.setAttribute('aria-pressed', String(b === e.target)); } }, text)));
    const rows = h('div.levels', { role: 'radiogroup', 'aria-label': 'Level' });
    const fill = () => rows.replaceChildren(...LEVELS.map((l) => { const r = record[l.id]; return h('button', { type: 'button', role: 'radio', 'aria-checked': String(pick.level === l.id), onclick: () => { pick.level = l.id; fill(); } }, h('b', String(l.id)), h('span', l.text), h('small', r ? `Won ${r.won}, lost ${r.lost}${r.draw ? `, drew ${r.draw}` : ''}` : l.id === 2 ? 'Good place to start' : '')); }));
    fill();
    app.replaceChildren(h('main.home.practice.play', h('div.check-top', h('h1', 'Play the computer'), h('button.plain', { type: 'button', onclick: onHome }, 'Back')),
      now ? block('best', 'You have a game going', {}, part(null, h('p', `Level ${now.level}, you play ${SIDE[now.you]}, move ${Math.floor(now.moves.length / 2) + 1}.`), h('div.choices', button('primary', 'Continue it', resume)), h('p.soft', 'Starting a new one replaces it.'))) : null,
      block('none', 'How strong?', {}, rows),
      block('none', 'You play', {}, part(null, group('You play', [['w', 'White'], ['b', 'Black'], ['r', 'Surprise me']], 'side'))),
      block('none', 'The coach', {}, part(null, group('The coach', [[true, 'Helps me'], [false, 'Stays quiet']], 'coach'), h('p.soft', 'When it helps, it warns you before a mistake counts and tells you when to look for something. You can change this during the game.'))),
      h('div.choices', h('button.primary.big', { type: 'button', onclick: () => { playing.last = pick; playing.next = null; start({ level: pick.level, coach: pick.coach, you: pick.side === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : pick.side }); } }, 'Start'))));
    scrollTo(0, 0);
  }
  function start({ level, coach, you }) { open({ level, coach, you, started: Date.now(), backs: 0, hints: 0, moves: [] }); }
  function resume() {
    const g = playing.now; if (!g) return setup();
    const c = new Chess(); let moves; try { moves = g.moves.map((u) => plainMove(c.move(uciMove(u)))); } catch { playing.now = null; return setup(); }
    open({ ...g, moves });
  }
  function open(g) {
    stop();
    G = { ...g, state: 'thinking', note: null, base: null, ready: null, threatShown: false, hint: 0, end: null, asking: false, saved: 0, error: false };
    document.title = `Level ${G.level} · Chess Coach`;
    const el = h('div', { tabIndex: 0, role: 'img' });
    ui = { panel: h('div.panel-body'), help: h('button.switch', { type: 'button', role: 'switch', title: 'The coach warns and nudges while you play', onclick: () => setCoach(!G.coach) }, 'Help me'), below: h('div.player'), above: h('div.player'), live: h('div.sr', { role: 'status' }) };
    app.replaceChildren(h('header.bar.play-bar', h('button.brand', { type: 'button', onclick: onHome, title: 'Back to the start screen. Your game is kept.' }, 'Chess Coach'), h('div.game-title', h('strong', 'You against the computer'), h('span', `Level ${G.level}`)), ui.help, (ui.quit = h('button.plain.keep', { type: 'button', onclick: () => { if (G.end) return setup(); G.asking = true; draw(); } }, 'Give up'))),
      h('main.work.practice.solo.play', h('section.left', { 'aria-label': 'Board' }, ui.above, h('div.board-row', h('div.board-box', el)), ui.below), h('section.right', { 'aria-label': 'Coach' }, ui.panel)), ui.live);
    board = new Board(el, { onMove }); scrollTo(0, 0);
    next();
  }

  // ---------------------------------------------------------------- the game
  /** Goes on from the position on the board: the game is over, it's your turn, or the computer moves. */
  function next() {
    job?.abort(); job = new AbortController();
    G.end = ending(G.moves, G.you); G.base = null; G.ready = null; G.threatShown = false; G.hint = 0;
    if (G.end) return finish();
    keep();
    if (yourTurn()) { G.state = 'you'; draw(); look(); } else { G.state = 'thinking'; draw(); answer(); }
  }
  /** The coach studies the position while you think. */
  function look() {
    if (!G.coach) return;
    const g = G, fen = fenNow(), signal = job.signal;
    g.ready = analysePosition(getEngines().coach, { fen, you: g.you, prev: g.moves.at(-1) || null, signal, traps: false, pace: 0.5, lines: 3, onStage: (r) => { if (G !== g || signal.aborted) return; g.base = r; if (g.state === 'you') draw(); } });
    g.ready.catch(failed);
  }
  async function answer() {
    const g = G, signal = job.signal, since = Date.now();
    try {
      const uci = await computerMove(getEngines().scout, fenNow(), levelOf(g.level), { signal });
      await new Promise((done) => setTimeout(done, Math.max(0, 600 - (Date.now() - since)))); // so you see your own move land first
      if (G !== g || signal.aborted) return;
      g.moves.push(plainMove(new Chess(fenNow()).move(uciMove(uci)))); next();
    } catch (e) { failed(e); }
  }
  async function onMove(mv) {
    if (G.state !== 'you') return;
    const g = G, signal = job.signal, prev = g.moves.at(-1) || null, move = plainMove(new Chess(fenNow()).move(mv));
    g.moves.push(move); g.note = null; g.asking = false;
    if (!g.coach || ending(g.moves, g.you)?.result === 'won') return next();
    g.state = 'checking'; draw();
    try {
      await g.ready;
      const v = await reviewMove(getEngines().coach, g.base, move.uci, { prev, signal });
      if (G !== g || signal.aborted) return;
      const mate = mateFor(g.base), end = ending(g.moves, g.you);
      // The engine only sees the position, not that it came up before
      if (end?.result === 'draw' && !['blunder', 'mistake'].includes(v.label) && winChance(g.base.score) >= 65) Object.assign(v, { label: 'mistake', reasons: null, reply: null, text: `${end.words} You are better here, so keep playing for the win.` });
      g.note = { move, v, slipped: mate && !(v.score?.mate > 0) ? mate : 0 };
      if (v.label === 'blunder' || (v.label === 'mistake' && v.kind !== 'drift')) { g.state = 'warned'; // only stop you when there's something concrete to learn
        g.stopped = { ply: g.moves.length - 1, move, v, base: g.base, prev }; return draw(); }
      next();
    } catch (e) { failed(e); }
  }
  const mateFor = (r) => (r?.yourTurn && r.score?.mate > 0 && r.score.mate <= MATE_MAX ? r.score.mate : 0);

  /** After a warning: back to where you were. The mistake goes into practice, so you meet it again. */
  function undoWarned() {
    const { move, v, base, prev } = G.stopped, id = `play ${G.started}|${G.moves.length - 1}|${move.uci}`;
    G.moves.pop(); G.backs++; G.state = 'you'; G.hint = 0; G.note = { undone: move, v }; G.stopped = null;
    deck.add({ id, game: null, ply: G.moves.length, fen: move.before, uci: move.uci, san: move.san, numbered: `${move.before.split(' ')[5]}${move.color === 'w' ? '.' : '...'} ${move.san}`, you: G.you, title: `game against the computer, level ${G.level}`,
      last: prev ? { from: prev.from, to: prev.to, captured: prev.captured } : null, skill: skillFor({ ...base, played: v }) });
    G.saved++; keepSafe(); keep(); draw();
  }
  function takeBack() {
    if (!G.moves.some((m) => m.color === G.you)) return;
    let m; do m = G.moves.pop(); while (m.color !== G.you);
    if (G.counted) { const all = playing.record; playing.record = { ...all, [G.level]: { ...all[G.level], [G.counted]: all[G.level][G.counted] - 1 } }; G.counted = null; G.text = null; } // the game goes on after all
    G.backs++; G.note = null; G.end = null; G.asking = false; next();
  }
  function setCoach(on) {
    G.coach = on; playing.last = { ...playing.last, coach: on };
    if (on) { if (G.state === 'you' && !G.ready) look(); }
    else if (G.state === 'checking' || G.state === 'warned') { G.note = null; return next(); }
    keep(); draw();
  }
  function finish() {
    job?.abort(); G.state = 'over'; G.asking = false; playing.now = null;
    if (G.moves.length > 1 && !G.text) { G.text = gameText(G); onFinished(G.text, G.you); }
    if (!G.counted) {
      G.counted = G.end.result; const all = playing.record, r = { won: 0, lost: 0, draw: 0, ...all[G.level] }; r[G.end.result]++; playing.record = { ...all, [G.level]: r };
      playing.next = suggestion().level;
    }
    draw();
  }
  /** One level up after a win without much help, one down after a loss, else the same again. */
  function suggestion() {
    const help = G.backs + G.hints, up = G.end.result === 'won' && help <= 3 && G.level < LEVELS.length, down = G.end.result === 'lost' && G.level > 1;
    return up ? { level: G.level + 1, text: `Try level ${G.level + 1}` } : down ? { level: G.level - 1, text: `Try level ${G.level - 1}` } : { level: G.level, text: 'Play again' };
  }
  const again = (level) => start({ level, coach: G.coach, you: playing.last.side === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : other(G.you) });

  // ---------------------------------------------------------------- the screen
  function draw() {
    const fen = fenNow(), last = G.moves.at(-1) || null, r = G.state === 'you' ? G.base : null, arrows = [], marks = [];
    if (G.state === 'warned' && G.stopped.v.reply) arrows.push({ ...G.stopped.v.reply.move, kind: 'reply' });
    if (r && G.threatShown && r.threat) arrows.push({ ...r.threat.move, kind: 'threat' });
    if (r?.best && G.hint === 1) marks.push({ square: r.best.move.from, kind: 'hint' });
    if (r?.best && G.hint === 2) arrows.push({ ...r.best.move, kind: 'best' });
    board.locked = G.state !== 'you'; board.show({ fen, side: G.you, last, arrows, marks });
    const row = (c) => [h(`span.dot.${c}`), h('span', c === G.you ? 'You' : `Computer, level ${G.level}`), !G.end && (G.state === 'you') === (c === G.you) ? h('span.turn', c === G.you ? 'to move' : G.state === 'thinking' ? 'thinking…' : '') : null].filter(Boolean);
    ui.above.replaceChildren(...row(other(G.you))); ui.below.replaceChildren(...row(G.you));
    ui.quit.textContent = G.end ? 'New game' : 'Give up';
    ui.help.hidden = Boolean(G.end); ui.help.setAttribute('aria-checked', String(G.coach));
    const where = `${G.state} ${G.moves.length}`, top = ui.panel.scrollTop;
    ui.panel.replaceChildren(...view().flat().filter(Boolean)); ui.panel.scrollTop = where === G.where ? top : 0;
    if (where !== G.where) { const start = document.querySelector('.work').offsetTop; if (scrollY > start) scrollTo(0, start); } // on phones the page itself scrolls
    G.where = where;
  }
  const tag = (label) => h(`span.verdict.${label}`, LABELS[label]);
  const named = (m, words) => h('div.move-head', h('b', m.san), h('span', words));
  const texts = (m) => (m.reasons ? m.reasons.map((x) => x.text) : [m.text]);
  const heading = (title, text) => h('div.heading', h('h2', title), text ? h('p.standing', text) : null);

  function view() {
    if (G.error) return [heading('Something went wrong', 'The chess engine stopped working. Your game is kept: close the app, open it again and continue.')];
    if (G.end) return overView();
    if (G.asking) return [heading('Give up this game?'), h('div.choices', button('primary', 'Keep playing', () => { G.asking = false; draw(); }), button('plain', 'Yes, give up', () => { if (['warned', 'checking'].includes(G.state)) G.moves.pop(); G.end = ending(G.moves, G.you, true); finish(); }))];
    const n = `Move ${Math.floor(G.moves.length / 2) + 1}`, out = [], r = G.base;
    const back = G.moves.some((m) => m.color === G.you) ? button('plain', 'Take back my last move', takeBack) : null;
    if (G.state === 'checking') return [heading(`You played ${G.moves.at(-1).san}`), h('p.thinking', 'The coach is checking it…')];
    if (G.state === 'thinking') return [heading(G.moves.length ? 'The computer is thinking…' : 'The computer starts'), noteBlock(), movesBlock()];
    if (G.state === 'warned') {
      const { move, v } = G.stopped;
      return [heading(`Wait, look at ${move.san} again`),
        block('trap', 'Why not', { tag: tag(v.label) }, part(null, why(texts(v), null), h('div.choices', button('primary', 'Take it back', undoWarned), button('plain', 'Play it anyway', next))), part(null, h('p.soft', 'If you take it back, it goes into Practice and comes back as a puzzle.')))];
    }
    const said = G.coach && G.note?.v && !G.note.undone ? `${G.note.move.san}: ${LABELS[G.note.v.label].toLowerCase()}. ` : '';
    out.push(heading(`${n}, your turn`, !G.coach ? null : said + (r?.score ? `${standing(r.score, 'you')}.` : 'Looking at the position…')));
    if (!G.coach) { out.push(block('none', 'Your move', {}, part(null, h('p', 'The coach is quiet. Turn on "Help me" at any time.'), h('div.choices', back))), movesBlock()); return out; }

    // 1. What they just did
    const their = G.moves.at(-1), did = their ? `They played ${their.san}` : null;
    if (r?.inCheck) out.push(block('threat', `${did}: you're in check`, {}, part(null, h('p', `The ${r.checkers.map((c) => `${NAME[c.type]} on ${c.square}`).join(' and the ')} attacks your king. Move the king, block the line or take the attacker.`))));
    else if (r?.threat) out.push(block('threat', did ? `${did}. Careful` : 'Careful', {}, G.threatShown ? part('If you did nothing, they would play', named(r.threat.move, r.threat.words), why(texts(r.threat)))
      : part(null, h('p', 'They threaten something now. Can you see what?'), h('div.choices', button('plain', 'Show me', () => { G.threatShown = true; G.hints++; keep(); draw(); })))));
    else if (r && 'threat' in r && did) out.push(block('none', did, {}, part(null, h('p', 'I see no serious threat in it.'))));

    // 2. What you could do
    const best = r?.best, mate = mateFor(r), wins = best && !mate && best.out.gain >= 2 && WINS.includes(best.reasons[0].kind);
    const look = mate ? (mate === 1 ? 'There is a checkmate in one move. Can you find it?' : `There is a checkmate in ${mate} moves. Can you find it?`) : wins ? 'You can win something here. Can you find it?' : r?.inCheck || r?.threat ? 'How will you deal with it?' : 'Before you move: is every piece of yours still safe after it?';
    if (G.hint === 2 && best) out.push(block('best', 'A good move here', {}, part(null, named(best.move, best.words), why(texts(best))), (r.alts || []).slice(0, 2).map((a) => part('Also good', named(a.move, a.words), why(texts(a).slice(0, 1), null))), part(null, h('div.choices', back))));
    else out.push(block(mate || wins ? 'best' : 'none', mate || wins ? 'Your chance' : 'Your move', {}, part(null, h('p', look), G.hint === 1 ? h('p.good-news', 'Use the piece in the blue square.') : null,
      h('div.choices', best ? (G.hint ? button('plain', 'Show the move', () => { G.hint = 2; G.hints++; keep(); draw(); }) : button('plain', 'Give me a hint', () => { G.hint = 1; G.hints++; keep(); draw(); })) : null, back))));
    out.push(noteBlock(), movesBlock());
    return out;
  }
  /** What the coach thought of your last move. */
  function noteBlock() {
    const n = G.note; if (!n) return null;
    if (n.undone) return block('played', `You took back ${n.undone.san}`, {}, part(null, h('p', 'Look for something better.'), why([n.v.text || n.v.reasons?.[0]?.text], 'What was wrong with it')));
    const { v, move, slipped } = n, bad = ['blunder', 'mistake', 'slip'].includes(v.label);
    return block(v.label === 'best' ? 'best' : bad ? 'trap' : 'alt', `Your move ${move.san}`, { tag: tag(v.label) }, part(null, why(texts(v).slice(0, 2), null), slipped ? h('p.soft', `There was a checkmate in ${slipped === 1 ? 'one move' : `${slipped} moves`} here. This doesn't force it.`) : null));
  }
  function movesBlock() {
    if (!G.moves.length) return null;
    const rows = []; G.moves.forEach((m, i) => { if (i % 2) rows.at(-1).push(m.san); else rows.push([m.san]); });
    return block('none', 'Moves so far', {}, part(null, h('div.sheet', rows.slice(-8).map(([w, b], i) => h('div', h('span', `${rows.length - Math.min(8, rows.length) + i + 1}.`), h('b', w), h('b', b || ''))))));
  }
  function overView() {
    const e = G.end, help = [G.backs ? `took back ${times(G.backs, 'move')}` : '', G.hints ? `used ${times(G.hints, 'hint')}` : ''].filter(Boolean).join(' and '), s = suggestion();
    const side = e.result === 'won' ? 'best' : e.result === 'lost' ? 'trap' : 'played';
    return [heading({ won: 'You won!', lost: 'You lost this one', draw: "It's a draw" }[e.result], `Level ${G.level}, ${times(Math.ceil(G.moves.length / 2), 'move')}`),
      block(side, e.how === 'by resignation' ? 'Given up' : 'How it ended', {}, part(null, h('p', e.words)), part(null, h('p', help ? `You ${help}.` : 'You played it without any help.'), G.saved ? h('p.soft', `${times(G.saved, 'mistake')} you took back ${G.saved === 1 ? 'is' : 'are'} now in Practice.`) : null)),
      G.text ? block('alt', 'Learn from it', {}, part(null, h('p', 'Go through the game with the coach: your costly moves, what they threatened and what was better.'), h('div.choices', button('primary', 'Study this game', () => onStudy(G.text))))) : null,
      block('none', 'Next', {}, part(null, s.level !== G.level ? h('p', s.level > G.level ? 'You did this mostly on your own, so you can go one level up.' : 'One level down lets you practise the same things with more room.') : null,
        h('div.choices', button('plain', s.text, () => again(s.level)), s.level !== G.level ? button('plain', `Level ${G.level} again`, () => again(G.level)) : null, e.result === 'won' || e.how === 'by resignation' ? null : button('plain', 'Take back my last move', takeBack)))),
      movesBlock()];
  }
  return { setup, resume, stop, leave: () => { if (G && !G.end) keep(); stop(); } };
}

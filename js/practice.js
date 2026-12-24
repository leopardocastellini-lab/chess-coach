// The practice screens: your own mistakes, a short lesson for each skill, and puzzles at your level.
import { Chess } from '../vendor/chess.js';
import { h } from './dom.js';
import { block, part, why, strip } from './blocks.js';
import { Board } from './board.js';
import { plainMove } from './pgn.js';
import { Aborted } from './engine.js';
import { analysePosition, reviewMove, judgeAttempt, LABELS } from './analyse.js';
import { explainMove } from './explain.js';
import { playLine } from './rules.js';
import { SKILLS, skillById } from './skills.js';
import { deck, levels, nextPuzzle, gradePuzzle, dayOf, addDays } from './deck.js';

const SIDE = { w: 'White', b: 'Black' };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export function dayWords(day, today = dayOf()) {
  if (day <= today) return 'today';
  if (day === addDays(today, 1)) return 'tomorrow';
  const [y, m, d] = day.split('-').map(Number);
  return `on ${new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}`;
}

export function createPractice(app, { getEngine, onHome }) {
  let board, ui = {}, job = null, timer = null, view = null, puzzles = null;
  const stop = () => { job?.abort(); job = null; clearTimeout(timer); };
  const loadPuzzles = async () => (puzzles ||= await (await fetch('data/puzzles.json')).json());

  // ---------------------------------------------------------------- overview
  function hub() {
    stop(); view = null; document.title = 'Practice · Chess Coach';
    const due = deck.due(), waiting = deck.waiting(), next = deck.nextDay(), mine = deck.bySkill();
    const most = Object.entries(mine).sort((a, b) => b[1] - a[1])[0]?.[0];
    const start = most || SKILLS.find((s) => levels.get(s.id).level < 1000)?.id || SKILLS[0].id;
    app.replaceChildren(h('main.home.practice',
      h('div.check-top', h('h1', 'Practice'), h('button.plain', { type: 'button', onclick: onHome }, 'All games')),
      h('section', h('h2', 'Your own mistakes'),
        !waiting.length ? h('p.soft', deck.all().length ? 'You have learned all the mistakes you saved. Open another finished game to find new ones.' : "Open a finished game, and I'll save the moves that cost you most. They come back here as puzzles, starting the next day.")
          : due.length ? h('p.soft', `${plural(due.length, 'mistake is', 'mistakes are')} ready to practise, out of ${waiting.length} saved.`)
            : h('p.soft', `Nothing to repeat today. The next one comes back ${dayWords(next)}. You have ${waiting.length} saved.`),
        waiting.length ? h('div.choices', h(`button.${due.length ? 'primary' : 'plain'}`, { type: 'button', onclick: () => review(due.length ? due : waiting) }, due.length ? `Practise ${plural(due.length, 'mistake')}` : 'Practise them anyway'), h('button.plain', { type: 'button', onclick: list }, 'See the list')) : null),
      h('section', h('h2', 'Skills, in the order to learn them'), h('div.skills', SKILLS.map((s, i) => {
        const st = levels.get(s.id);
        return h('button', { type: 'button', onclick: () => lesson(s.id) },
          h('span.no', String(i + 1)), h('span.what', h('b', s.name), h('span', s.ask)),
          h('span.level', st.n ? `Level ${st.level}` : 'New', h('span.bar', h('span', { style: `width:${st.n ? Math.max(4, ((st.level - 400) / 1300) * 100) : 0}%` }))),
          mine[s.id] || s.id === start ? h('span.note', s.id === start ? h('em', most ? 'Start here' : 'Good place to start') : null, mine[s.id] ? `${plural(mine[s.id], 'mistake')} from your games` : null) : null);
      })), h('p.soft', 'Your level is a puzzle rating. It rises when you solve one and falls when you miss one.'))));
    scrollTo(0, 0);
  }

  function list() {
    const cards = deck.all();
    app.replaceChildren(h('main.home.practice', h('div.check-top', h('h1', 'Saved mistakes'), h('button.plain', { type: 'button', onclick: hub }, 'Back')),
      cards.length ? h('ul.games', cards.map((c) => h('li', h('button', { type: 'button', onclick: () => review([c]) }, h('b', `${c.numbered || 'Saved position'}`), h('span', [c.title, skillById(c.skill)?.name, c.learned ? 'learned' : `back ${dayWords(c.due)}`].filter(Boolean).join(' · '))),
        h('button.remove', { type: 'button', title: 'Stop practising this one', 'aria-label': `Stop practising ${c.numbered || 'this position'}`, onclick: () => { deck.remove(c.id); list(); } }, '✕')))) : h('p.lead', 'Nothing saved yet.')));
  }

  // ---------------------------------------------------------------- board on the left, words on the right
  function frame(name, { onMove = () => {}, back = hub, backText = 'All practice' } = {}) {
    const el = h('div', { tabIndex: 0, role: 'img' });
    ui = { panel: h('div.panel-body'), below: h('div.player') };
    app.replaceChildren(h('header.bar', h('button.brand', { type: 'button', onclick: onHome, title: 'Back to all games' }, 'Chess Coach'), h('div.game-title', h('strong', name)), h('button.plain.keep', { type: 'button', onclick: back }, backText)),
      h('main.work.practice.solo', h('section.left', { 'aria-label': 'Board' }, h('div.board-row', h('div.board-box', el)), ui.below), h('section.right', { 'aria-label': 'Practice' }, ui.panel)));
    board = new Board(el, { onMove }); scrollTo(0, 0);
  }
  const say = (...kids) => { ui.panel.replaceChildren(...kids.flat().filter(Boolean)); };
  const button = (kind, text, onclick) => h(`button.${kind}`, { type: 'button', onclick }, text);
  const reasons = (list2) => why(list2.map((r) => r.text));
  const named = (m, words) => h('div.move-head', h('b', m.san), h('span', words));
  const failed = (e) => { if (!(e instanceof Aborted)) { console.error(e); say(h('h2', 'Something went wrong'), h('p', 'The chess engine stopped working. Close the app and open it again.')); } };

  // ---------------------------------------------------------------- lesson
  function lesson(id) {
    stop(); const s = skillById(id), st = levels.get(id); view = { lesson: id };
    document.title = `${s.name} · Chess Coach`;
    frame(s.name);
    const side = s.example.fen.split(' ')[1];
    board.locked = true; board.show({ fen: s.example.fen, side, arrows: s.example.arrows, marks: s.example.marks });
    ui.below.replaceChildren(h('span', `Example: ${SIDE[side]} to move`));
    say(h('div.heading', h('h2', s.name), h('p.standing', s.ask)), block('best', 'What to remember', {}, s.ideas.map((t) => part(null, h('p', t)))),
      block('none', 'On the board', {}, part(null, h('p', s.example.text))),
      block('alt', 'Puzzles', {}, part(null, h('p', s.puzzles), h('div.choices', button('primary', st.n ? `Continue at level ${st.level}` : 'Start the puzzles', () => puzzle(id))))));
  }

  // ---------------------------------------------------------------- puzzles
  async function puzzle(id) {
    stop(); const s = skillById(id);
    frame(s.name, { onMove: (mv) => answer(mv), back: hub });
    say(h('p.thinking', 'Getting a puzzle…'));
    let all; try { all = await loadPuzzles(); } catch { return say(h('h2', "The puzzles didn't load"), h('p', 'Check your internet connection and try again.'), h('div.choices', button('primary', 'Try again', () => puzzle(id)))); }
    const st = levels.get(id), { puzzle: p, repeat } = nextPuzzle(all[id], st);
    const moves = p[2].split(' '), first = playLine(p[1], [moves[0]])[0];
    const v = (view = { id, p, repeat, moves, line: playLine(p[1], moves), at: 0, you: first.color === 'w' ? 'b' : 'w', missed: false, hinted: false, done: false, before: st.level });
    board.locked = true; board.show({ fen: p[1], side: v.you });
    ui.below.replaceChildren(h('span', `You are ${SIDE[v.you]}`));
    task('Watch their move…');
    timer = setTimeout(() => { if (view !== v) return; v.at = 1; board.locked = false; show(); task(); }, 650);
  }
  const now = () => view.line[view.at - 1]; // the move that led to the position on the board
  function show(extra = {}) { board.show({ fen: now().after, side: view.you, last: now(), ...extra }); }
  function task(wait = null, note = null) {
    const s = skillById(view.id), left = Math.ceil((view.line.length - view.at) / 2);
    say(h('div.heading', h('h2', wait || 'Your move'), h('p.standing', view.repeat ? "You missed this one before. Let's try it again." : `Find the best move for ${SIDE[view.you]}.`)),
      h('p.reminder', s.ask), view.at > 1 && !wait ? h('p.good-news', `Yes, ${view.line[view.at - 2].san}. ${left > 1 ? 'Keep going.' : 'One more move.'}`) : null, note,
      wait ? null : h('div.choices', button('plain', 'Give me a hint', hint), button('plain', 'Show the answer', giveUp)));
  }
  function hint() { view.hinted = true; const m = view.line[view.at]; show({ marks: [{ square: m.from, kind: 'hint' }] }); task(null, h('p.good-news', 'Use the piece in the blue square.')); }
  async function answer(mv) {
    const v = view; if (!v || v.done || !v.at) return;
    const c = new Chess(now().after), m = plainMove(c.move(mv)), want = v.line[v.at];
    if (m.uci === want.uci || c.isCheckmate()) {
      if (m.uci !== want.uci) { v.line = [...v.line.slice(0, v.at), m]; } // another mate is just as good
      v.at++; show();
      if (v.at >= v.line.length) return finish(!v.missed, true);
      board.locked = true;
      timer = setTimeout(() => { if (view !== v) return; v.at++; board.locked = false; show(); task(); }, 550);
      return;
    }
    // Not the answer: say why, and let them try again
    stop(); job = new AbortController(); const signal = job.signal;
    board.locked = true; show({ arrows: [{ ...m, kind: 'played' }] });
    say(h('div.heading', h('h2', `You played ${m.san}`), h('p.thinking', 'Checking it…')));
    try {
      const r = await judgeAttempt(getEngine(), { fen: now().after, you: v.you, uci: m.uci, solution: v.line.slice(v.at).map((x) => x.uci), prev: now(), signal });
      if (signal.aborted || view !== v) return;
      const fine = ['best', 'good'].includes(r.label);
      if (!fine) v.missed = true;
      board.locked = false; show({ arrows: r.reply && !fine ? [{ ...m, kind: 'played' }, { ...r.reply.move, kind: 'reply' }] : [{ ...m, kind: 'played' }] });
      say(h('div.heading', h('h2', fine ? `${m.san} is good too` : `Not ${m.san}`)), block(fine ? 'alt' : 'trap', fine ? 'Almost' : 'Why not', {}, part(null, h('p', fine ? "But there's an even better move here. This doesn't count as a miss." : r.text || reasonsText(r)))),
        h('p.soft', 'The board is back where it was. Try another move.'), h('div.choices', button('plain', 'Give me a hint', hint), button('plain', 'Show the answer', giveUp)));
    } catch (e) { failed(e); }
  }
  const reasonsText = (r) => r.reasons?.[0]?.text || '';
  function giveUp() { view.missed = true; view.at = view.line.length; show(); finish(false); }
  function finish(ok, found = false) {
    const v = view, s = skillById(v.id); v.done = true; board.locked = true;
    const st = gradePuzzle(levels.get(v.id), v.p, ok, { hinted: v.hinted, repeat: v.repeat }); levels.save(v.id, st);
    const mine = v.line.slice(1), mate = mine.at(-1).san.endsWith('#');
    const told = explainMove({ fen: mine[0].before, pv: mine.map((m) => m.uci), score: mate ? { mate: Math.ceil(mine.length / 2) } : { cp: 300 }, you: v.you, prev: v.line[0], complete: true });
    const jump = (i) => { v.at = i; show(); draw(); };
    const draw = () => say(h('div.heading', h('h2', ok ? (v.hinted ? 'Solved with a hint' : 'Solved') : found ? 'You got there' : 'The answer'), h('p.standing', ok || v.repeat || st.level === v.before ? (st.level === v.before ? `${s.name}: level ${st.level}` : `${s.name}: level ${v.before} → ${st.level}`) : `${s.name}: level ${v.before} → ${st.level}. This puzzle comes back in two days.`)),
      block('best', 'The solution', {}, part(null, named(mine[0], told.words), reasons(told.reasons), strip('Step through', ...v.line.map((m, i) => h('button', { type: 'button', 'aria-current': v.at === i + 1 ? 'true' : null, onclick: () => jump(i + 1) }, m.san))))),
      h('div.choices', button('primary', 'Next puzzle', () => puzzle(v.id)), button('plain', 'Read the lesson', () => lesson(v.id))));
    draw();
  }

  // ---------------------------------------------------------------- your own mistakes
  function review(queue) { stop(); const total = queue.length; card([...queue], total, { right: 0, done: 0 }); }
  function card(queue, total, tally) {
    stop();
    const c = queue[0]; if (!c) return summary(tally);
    frame('Your own mistakes', { onMove: (mv) => attempt(mv) });
    const v = (view = { c, base: null, missed: false, shown: false }); job = new AbortController(); const signal = job.signal, engine = getEngine();
    const home = (extra = {}) => board.show({ fen: c.fen, side: c.you, last: c.last || null, ...extra });
    home(); ui.below.replaceChildren(h('span', `You are ${SIDE[c.you]}`), h('span.turn', `${total - queue.length + 1} of ${total}`));
    const ready = analysePosition(engine, { fen: c.fen, you: c.you, prev: c.last || null, signal, traps: false }).then((r) => (v.base = r));
    ready.catch(failed);
    const intro = (note = null) => say(h('div.heading', h('h2', 'Find a better move'), h('p.standing', [c.numbered ? `Move ${c.numbered.split('.')[0]}` : null, c.title].filter(Boolean).join(', '))),
      h('p', c.san ? `In the game you played ${c.san}. What would you play now?` : 'You saved this position. What would you play?'), note,
      skillById(c.skill) ? h('p.reminder', skillById(c.skill).ask) : null, h('div.choices', button('plain', 'Show the answer', () => { v.missed = true; reveal(null); })));
    intro();
    async function attempt(mv) {
      if (v.shown || v.busy) return;
      const m = plainMove(new Chess(c.fen).move(mv)); v.busy = true; board.locked = true; home({ arrows: [{ ...m, kind: 'played' }] });
      say(h('div.heading', h('h2', `You chose ${m.san}`), h('p.thinking', 'Checking it…')));
      try {
        await ready; const r = await reviewMove(engine, v.base, m.uci, { prev: c.last || null, signal });
        if (signal.aborted) return;
        v.busy = false; board.locked = false;
        if (['best', 'good'].includes(r.label)) return reveal(r);
        v.missed = true; home({ arrows: r.reply ? [{ ...m, kind: 'played' }, { ...r.reply.move, kind: 'reply' }] : [{ ...m, kind: 'played' }] });
        say(h('div.heading', h('h2', m.uci === c.uci ? `${m.san} again` : `Not ${m.san}`)), block('trap', 'Why not', { tag: h(`span.verdict.${r.label}`, LABELS[r.label]) }, part(null, h('p', r.text || reasonsText(r)))), h('p.soft', 'Try another move.'), h('div.choices', button('plain', 'Show the answer', () => reveal(null))));
      } catch (e) { failed(e); }
    }
    async function reveal(found) {
      if (v.shown) return; v.shown = true; board.locked = true;
      if (!v.base?.alts) { say(h('p.thinking', 'Working it out…')); try { await ready; } catch { return; } }
      const ok = Boolean(found) && !v.missed, after = deck.grade(c.id, ok); tally.done++; if (ok) tally.right++;
      const best = v.base.best;
      home({ arrows: [{ ...best.move, kind: 'best' }, ...(found && !found.listed ? [{ ...found.move, kind: 'alt' }] : [])] });
      say(h('div.heading', h('h2', found ? `${found.move.san}: ${LABELS[found.label].toLowerCase()}` : 'The answer'), h('p.standing', !after ? '' : after.learned ? 'You know this one now. It stays in your list as learned.' : `This one comes back ${dayWords(after.due)}.`)),
        found && found.label !== 'best' ? block('alt', 'Your move', {}, part(null, named(found.move, found.words), reasons(found.reasons))) : null,
        block('best', found?.label === 'best' ? 'Your move, and the best one' : 'Best move', {}, part(null, named(best.move, best.words), reasons(best.reasons), strip('What could follow', ...best.line.slice(0, 8).map((m) => h('button', { type: 'button', onclick: () => board.show({ fen: m.after, side: c.you, last: m }) }, m.san)), h('button', { type: 'button', onclick: () => home({ arrows: [{ ...best.move, kind: 'best' }] }) }, 'Back')))),
        h('div.choices', button('primary', queue.length > 1 ? 'Next' : 'Finish', () => card(queue.slice(1), total, tally)), button('plain', 'Stop practising this one', () => { deck.remove(c.id); card(queue.slice(1), total, tally); })));
    }
  }
  function summary({ right, done }) {
    stop(); view = null; const next = deck.nextDay();
    app.replaceChildren(h('main.home.practice', h('h1', 'Done for now'), h('p.lead', done ? `You found a good move first time in ${right} of ${done}. ${next ? `The next one comes back ${dayWords(next)}.` : ''}` : 'Nothing left to practise.'), h('div.choices', button('primary', 'Back to practice', hub))));
  }

  return { hub, lesson, puzzle, review, stop };
}

// Your chess.com games on the start screen: looks for new finished games by itself, and lists older ones.
import { h } from './dom.js';
import { gameFeed, playerName } from './chesscom.js';
import { settings } from './deck.js';
import { games, names } from './store.js';

const RESULT = { won: 'Won', lost: 'Lost', draw: 'Draw' };
const SPEED = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', daily: 'Daily' };
const FRESH = 45_000; // don't ask chess.com again sooner than this
const HOME_ROWS = 5;

function whenText(ms) {
  const d = new Date(ms), now = new Date(), days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 86_400_000);
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}
const troubleText = (kind, name) => ({
  'no-player': `chess.com has no player called "${name}". Check the spelling.`,
  offline: "I couldn't reach chess.com. Check your internet connection and try again.",
  busy: 'chess.com asked me to slow down. Try again in a minute.',
}[kind] || 'chess.com gave an answer I could not read. Try again later.');

export function createImports(app, { onOpen, onHome }) {
  let name = null, feed = null, list = [], done = false, loading = false, trouble = null, at = 0, holder = null, full = false;

  function use(n) {
    name = n; feed = null; done = false; trouble = null; at = 0;
    const kept = settings.feed; list = n && kept?.name === n ? kept.games : []; // the last ones seen, also without internet
  }
  use(settings.chesscom);

  async function load({ older = false } = {}) {
    if (!name || loading) return;
    if (!older && Date.now() - at < FRESH) return;
    loading = true; trouble = null; draw();
    const asked = name, f = older && feed ? feed : gameFeed(name);
    try {
      const got = await f.more(older ? 20 : 12);
      if (asked !== name) return;
      const have = older ? list : [], seen = new Set(have.map((g) => g.key));
      feed = f; done = got.done; at = Date.now();
      list = [...have, ...got.games.filter((g) => !seen.has(g.key))];
      if (!older) settings.feed = { name, games: list.slice(0, 12) };
    } catch (e) { if (asked === name) { trouble = e.kind || 'odd'; if (!e.kind) console.error(e); } }
    finally { loading = false; draw(); }
  }

  const row = (g) => h('li', h('button', { type: 'button', onclick: () => { names.add(g.name); onOpen(g); } },
    h(`span.result.${g.result}`, RESULT[g.result]),
    h('span.foe', h('b', g.foe), g.foeRating ? ` (${g.foeRating})` : ''),
    h('span.about', [SPEED[g.speed] || g.speed, `you were ${g.you === 'w' ? 'White' : 'Black'}`, g.how, games.get(g.key) ? 'opened' : ''].filter(Boolean).join(' · ')),
    h('span.when', whenText(g.end))));

  function draw() {
    if (!holder?.isConnected && holder?.drawn) return;
    holder.drawn = true;
    const button = (kind, text, onclick) => h(`button.${kind}`, { type: 'button', onclick }, text);
    if (!name) return holder.replaceChildren(h('h2', 'Your chess.com games'), form());
    const shown = full ? list : list.slice(0, HOME_ROWS), again = () => { at = 0; load(); };
    holder.replaceChildren(...[
      full ? null : h('div.section-top', h('h2', 'Your chess.com games'), list.length ? button('link', 'See all', all) : null),
      shown.length ? h('ul.games.imported', shown.map(row)) : null,
      trouble ? h('p.problem', { role: 'alert' }, troubleText(trouble, name)) : null,
      loading ? h('p.soft.after', { role: 'status' }, list.length ? 'Looking for more games…' : 'Getting your games from chess.com…') : null,
      !loading && !trouble && !list.length ? h('p.soft', `${name} has no finished games on chess.com yet.`) : null,
      h('div.choices', trouble ? button('plain', 'Try again', again) : null,
        full && !loading && !trouble && !done ? button('plain', 'Show older games', () => (feed ? load({ older: true }) : again())) : null,
        full || trouble === 'no-player' ? button('plain', 'Use another name', () => { use(null); settings.chesscom = null; settings.feed = null; if (full) onHome(); else draw(); }) : null),
    ].filter(Boolean));
  }

  function form() {
    const guess = names.all().find((n) => playerName(n)) || '', note = h('p.soft', { role: 'status' }, "I'll look for new finished games every time you open the app. No password needed: chess.com shows these to everyone.");
    const input = h('input', { type: 'text', value: guess, placeholder: 'Your chess.com name', 'aria-label': 'Your chess.com name', autocapitalize: 'off', autocomplete: 'off', spellcheck: false });
    const go = (e) => {
      e.preventDefault(); const n = playerName(input.value);
      if (!n) { note.textContent = 'That is not a chess.com name. It has only letters, numbers, - and _.'; input.focus(); return; }
      settings.chesscom = n; use(n); load();
    };
    return h('form.name-form', { onsubmit: go }, h('div', input, h('button.primary', { type: 'submit' }, 'Get my games')), note);
  }

  /** The part of the start screen. Looks for new games each time it is shown. */
  function section() { full = false; holder = h('section.imports'); draw(); load(); return holder; }
  function all() {
    full = true; holder = h('section.imports');
    app.replaceChildren(h('main.home.practice', h('div.check-top', h('h1', 'Your chess.com games'), h('button.plain', { type: 'button', onclick: onHome }, 'Back')),
      h('p.lead', `Finished games of ${name}, newest first.`), holder,
      h('p.soft.after', "A game you just finished can take a little while to show up. Games against chess.com's bots aren't in this list: open those from a PGN file or a screenshot.")));
    draw(); load(); scrollTo(0, 0);
  }
  // Coming back from the chess.com app: look again
  document.addEventListener('visibilitychange', () => { if (!document.hidden && holder?.isConnected && !full) load(); });
  return { section, all };
}

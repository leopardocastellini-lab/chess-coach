// What to practise and when: your own mistakes come back after 1, 3, 7, 21 and 60 days, and each skill has its own puzzle level.
// Kept in this browser only.
export const GAPS = [1, 3, 7, 21, 60];
const pad = (n) => String(n).padStart(2, '0');
export const dayOf = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function addDays(day, n) { const [y, m, d] = day.split('-').map(Number); return dayOf(new Date(y, m - 1, d + n, 12)); }

const box = typeof localStorage === 'undefined' ? new Map() : null; // tests run without a browser
const read = (k, d) => { try { return JSON.parse(box ? box.get(k) : localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { const t = JSON.stringify(v); try { if (box) box.set(k, t); else localStorage.setItem(k, t); return true; } catch { return false; } };

// ---------------------------------------------------------------- your mistakes
export const deck = {
  all: () => read('coach.deck', []),
  get(id) { return this.all().find((c) => c.id === id) || null; },
  due(today = dayOf()) { return this.all().filter((c) => !c.learned && c.due <= today).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0)); },
  waiting() { return this.all().filter((c) => !c.learned); },
  nextDay() { return this.waiting().map((c) => c.due).sort()[0] || null; },
  /** Makes the saved mistakes of one game match `items`: adds new ones, keeps progress, drops ones that no longer belong. */
  syncGame(game, items, today = dayOf()) {
    const gone = new Set(read('coach.dismissed', [])), old = this.all();
    const ids = new Set(items.map((i) => `${game}|${i.ply}`));
    const kept = old.filter((c) => c.game !== game || ids.has(c.id)), have = new Set(kept.map((c) => c.id));
    const fresh = items.filter((i) => !have.has(`${game}|${i.ply}`) && !gone.has(`${game}|${i.ply}`)).map((i) => ({ ...i, id: `${game}|${i.ply}`, game, step: 0, due: addDays(today, GAPS[0]), tries: 0, right: 0 }));
    write('coach.deck', [...kept, ...fresh].slice(-600));
    return fresh.length;
  },
  /** One position saved by hand. */
  add(card, today = dayOf()) {
    write('coach.dismissed', read('coach.dismissed', []).filter((x) => x !== card.id));
    if (!this.get(card.id)) write('coach.deck', [...this.all(), { ...card, step: 0, due: addDays(today, GAPS[0]), tries: 0, right: 0 }].slice(-600));
  },
  update(id, change) { write('coach.deck', this.all().map((c) => (c.id === id ? { ...c, ...change } : c))); },
  /** After practising: right → wait longer, wrong → back tomorrow. Practising early and getting it right changes nothing. */
  grade(id, ok, today = dayOf()) {
    const c = this.get(id); if (!c) return null;
    const next = { tries: c.tries + 1, right: c.right + (ok ? 1 : 0) };
    if (!ok) Object.assign(next, { step: 0, due: addDays(today, GAPS[0]), learned: false });
    else if (c.due <= today) { const step = c.step + 1; Object.assign(next, step >= GAPS.length ? { step, learned: true } : { step, due: addDays(today, GAPS[step]) }); }
    this.update(id, next);
    return { ...c, ...next };
  },
  remove(id) { write('coach.deck', this.all().filter((c) => c.id !== id)); write('coach.dismissed', [...read('coach.dismissed', []), id].slice(-300)); },
  /** How many of your mistakes belong to each skill. */
  bySkill() { const n = {}; for (const c of this.all()) if (c.skill) n[c.skill] = (n[c.skill] || 0) + 1; return n; },
};

// ---------------------------------------------------------------- puzzle levels
export const START_LEVEL = 700;
export const levels = {
  get: (skill) => ({ level: START_LEVEL, n: 0, right: 0, seen: [], again: {}, ...read('coach.skills', {})[skill] }),
  save(skill, st) { write('coach.skills', { ...read('coach.skills', {}), [skill]: st }); },
};
/** Next puzzle: one you missed that is due again, else an unseen one near your level. */
export function nextPuzzle(list, st, today = dayOf(), random = Math.random) {
  const back = Object.entries(st.again).filter(([, d]) => d <= today).map(([id]) => list.find((p) => p[0] === id)).find(Boolean);
  if (back) return { puzzle: back, repeat: true };
  const seen = new Set(st.seen);
  let pool = list.filter((p) => !seen.has(p[0]));
  if (!pool.length) { const recent = new Set(st.seen.slice(-40)); pool = list.filter((p) => !recent.has(p[0])); }
  // Slightly below your level, so most of them are within reach
  const near = [...pool].sort((a, b) => Math.abs(a[3] - (st.level - 40)) - Math.abs(b[3] - (st.level - 40))).slice(0, 6);
  return { puzzle: near[Math.floor(random() * near.length)], repeat: false };
}
/** Your level moves like a chess rating. A puzzle solved with a hint, or a second time, doesn't change it. */
export function gradePuzzle(st, puzzle, ok, { hinted = false, repeat = false, today = dayOf() } = {}) {
  const next = { ...st, again: { ...st.again }, seen: [...st.seen.filter((x) => x !== puzzle[0]), puzzle[0]], n: st.n + 1, right: st.right + (ok ? 1 : 0) };
  if (ok) delete next.again[puzzle[0]]; else next.again[puzzle[0]] = addDays(today, 2);
  if (!repeat && !(ok && hinted)) {
    const expected = 1 / (1 + 10 ** ((puzzle[3] - st.level) / 400));
    next.level = Math.round(Math.max(400, Math.min(1700, st.level + (st.n < 8 ? 70 : 32) * ((ok ? 1 : 0) - expected))));
  }
  return next;
}
export const settings = {
  get guess() { return read('coach.guess', true); }, set guess(v) { write('coach.guess', v); },
  get shortcut() { return read('coach.shortcut', false); }, set shortcut(v) { write('coach.shortcut', v); }, // the iPhone shortcut has been used
  get chesscom() { return read('coach.chesscom', null); }, set chesscom(v) { write('coach.chesscom', v); }, // your name there
  get feed() { return read('coach.feed', null); }, set feed(v) { write('coach.feed', v); }, // the last games seen there
  get lastShot() { return read('coach.lastShot', null); }, set lastShot(v) { write('coach.lastShot', v); },
};
/** Games against the computer: the one going on, what you chose last, the level suggested next, and how you did per level. */
export const playing = {
  get now() { return read('coach.play', null); }, set now(v) { write('coach.play', v); },
  get last() { return { level: 2, side: 'w', coach: true, ...read('coach.playLast', {}) }; }, set last(v) { write('coach.playLast', v); },
  get next() { return read('coach.playNext', null); }, set next(v) { write('coach.playNext', v); },
  get record() { return read('coach.playRecord', {}); }, set record(v) { write('coach.playRecord', v); },
};
/** Explanations by Claude: your key, your choices, what was spent this month, and the answers so far. */
export const claude = {
  get key() { return read('coach.claudeKey', null); }, set key(v) { write('coach.claudeKey', v); },
  get model() { return read('coach.claudeModel', 'best'); }, set model(v) { write('coach.claudeModel', v); },
  get limit() { return read('coach.claudeLimit', 2); }, set limit(v) { write('coach.claudeLimit', v); },
  used(today = dayOf()) { const u = read('coach.claudeSpent', null); return u?.month === today.slice(0, 7) ? u : { month: today.slice(0, 7), n: 0, usd: 0 }; },
  spend(usd, today = dayOf()) { const u = this.used(today); write('coach.claudeSpent', { ...u, n: u.n + 1, usd: u.usd + usd }); },
  note(id) { return read('coach.claudeNotes', []).find((n) => n.id === id)?.answer || null; },
  keepNote(id, answer) { write('coach.claudeNotes', [...read('coach.claudeNotes', []).filter((n) => n.id !== id), { id, answer }].slice(-100)); },
};
/** Asks the browser not to clear this data when space runs low. */
export const keepSafe = () => { try { navigator.storage?.persist?.(); } catch { /* not offered here */ } };

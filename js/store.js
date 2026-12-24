// Remembers your name, recent games and games kept for later, in this browser only.
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or off: the app still works */ } };

export const names = { all: () => read('coach.names', []), add(n) { if (n && n !== '?') write('coach.names', [n, ...this.all().filter((x) => x !== n)].slice(0, 5)); }, drop(n) { write('coach.names', this.all().filter((x) => x !== n)); } };

export const games = {
  all: () => read('coach.games', []),
  get(key) { return this.all().find((g) => g.key === key) || null; },
  save(g) { const old = this.get(g.key) || {}; write('coach.games', [{ ...old, ...g, at: Date.now() }, ...this.all().filter((x) => x.key !== g.key)].slice(0, 40)); },
  remove(key) { write('coach.games', this.all().filter((x) => x.key !== key)); },
};
export function gameKey(g) {
  if (g.headers.Link) return g.headers.Link.replace(/\?.*$/, '');
  let hash = 5381; for (const ch of g.source || '') hash = ((hash * 33) ^ ch.charCodeAt(0)) >>> 0;
  return `text-${hash.toString(36)}`;
}

// Gets a player's finished games from chess.com's public data (no login needed).
// Its monthly lists only hold finished games, so a game that is still being played never shows up here.
// Games against chess.com's bots aren't in those lists either.
const API = 'https://api.chess.com/pub/player/';

/** Something went wrong in a way we can explain. kind: 'no-player' | 'busy' | 'offline' | 'odd' */
export class Trouble extends Error { constructor(kind) { super(kind); this.name = 'Trouble'; this.kind = kind; } }

/** Accepts a name, @name, or the address of a profile. null if it can't be a chess.com name. */
export function playerName(text) {
  const t = String(text).trim(), link = /chess\.com\/(?:\w+\/)?member\/([\w-]+)/i.exec(t);
  const name = link ? link[1] : t.replace(/^@/, '');
  return /^[\w-]{3,25}$/.test(name) ? name : null;
}

async function ask(path, { fetcher, wait }) {
  for (let turn = 0; ; turn++) {
    let r;
    try { r = await fetcher(API + path, { signal: AbortSignal.timeout?.(15_000) }); } catch { throw new Trouble('offline'); }
    if (r.status === 429 && turn < 2) { await wait(1500 * (turn + 1)); continue; } // asked too fast: wait and try again
    if (r.status === 429) throw new Trouble('busy');
    if (r.status === 404 || r.status === 410) throw new Trouble('no-player');
    if (!r.ok) throw new Trouble('odd');
    try { return await r.json(); } catch { throw new Trouble('odd'); }
  }
}

const HOW = {
  checkmated: 'by checkmate', resigned: 'by resignation', timeout: 'on time', abandoned: 'the game was abandoned', lose: '',
  stalemate: 'stalemate', agreed: 'agreed', repetition: 'same position three times', insufficient: 'not enough pieces left to win', '50move': 'fifty moves without progress', timevsinsufficient: 'time ran out, but too few pieces left to win',
};
/** One game as the app needs it, or null when it can't be studied (other rules, or no moves). */
export function toGame(g, name) {
  if (!g?.pgn || g.rules !== 'chess' || !/(^|\s)1\.\s*[a-hKQRBNO]/.test(g.pgn)) return null;
  const same = (p) => p?.username?.toLowerCase() === name.toLowerCase();
  const you = same(g.white) ? 'w' : same(g.black) ? 'b' : null; if (!you) return null;
  const me = you === 'w' ? g.white : g.black, foe = you === 'w' ? g.black : g.white;
  const result = me.result === 'win' ? 'won' : foe.result === 'win' ? 'lost' : 'draw';
  return {
    key: String(g.url).replace(/\?.*$/, ''), pgn: g.pgn, you, name: me.username, foe: foe.username, foeRating: foe.rating ?? null, rating: me.rating ?? null,
    result, how: HOW[result === 'won' ? foe.result : me.result] ?? '', speed: g.time_class || '', end: (g.end_time || 0) * 1000,
  };
}

/** Hands out a player's games, newest first, a month or more at a time. */
export function gameFeed(name, { fetcher = (...a) => fetch(...a), wait = (ms) => new Promise((done) => setTimeout(done, ms)) } = {}) {
  const path = encodeURIComponent(name.toLowerCase()), tools = { fetcher, wait };
  let months = null;
  return {
    /** Loads months until there are at least `want` more games. → { games, done } */
    async more(want = 10) {
      if (!months) {
        const { archives = [] } = await ask(`${path}/games/archives`, tools);
        months = archives.map((a) => /\/games\/(\d{4}\/\d{2})$/.exec(a)?.[1]).filter(Boolean).sort().reverse();
      }
      const games = [];
      while (months.length && games.length < want) {
        const { games: list = [] } = await ask(`${path}/games/${months[0]}`, tools);
        months.shift(); // only once it has arrived, so a failed month is asked for again
        games.push(...list.map((g) => toGame(g, name)).filter(Boolean).sort((a, b) => b.end - a.end));
      }
      return { games, done: !months.length };
    },
  };
}

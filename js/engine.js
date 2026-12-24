// Talks to Stockfish (UCI protocol). One search runs at a time; the rest wait in a queue.
// A "port" is anything with send(line) and an onLine callback: a Web Worker in the browser, a process in tests.

export function workerPort(url) {
  const w = new Worker(url);
  const port = { send: (s) => w.postMessage(s), onLine: null, close: () => w.terminate() };
  w.onmessage = (e) => { for (const l of String(e.data).split('\n')) port.onLine?.(l); };
  w.onerror = (e) => port.onError?.(e.message || 'The engine could not start.');
  return port;
}

export class Aborted extends Error { constructor() { super('aborted'); this.name = 'Aborted'; } }

export class Engine {
  constructor(port, { hash = 32 } = {}) {
    this.port = port;
    this.queue = [];
    this.job = null;
    this.ready = new Promise((resolve, reject) => { this._ready = resolve; port.onError = (m) => reject(new Error(m)); });
    this.ready.catch(() => {});
    port.onLine = (l) => this._line(l.trim());
    port.send('uci');
    this.hash = hash;
  }

  /**
   * Search a position. Scores are from the point of view of the side to move.
   * → [{ score: {cp} | {mate}, pv: [uci…], depth }] best first; [] if there is no legal move.
   */
  async search({ fen, depth = 14, movetime = 0, multipv = 1, moves = null, signal = null }) {
    await this.ready;
    if (signal?.aborted) throw new Aborted();
    return new Promise((resolve, reject) => {
      const job = { fen, depth, movetime, multipv, moves, resolve, reject, lines: new Map(), dead: false };
      signal?.addEventListener('abort', () => {
        if (job.dead) return;
        job.dead = true;
        if (this.job === job) this.port.send('stop'); else this.queue = this.queue.filter((q) => q !== job);
        reject(new Aborted());
      }, { once: true });
      this.queue.push(job);
      this._next();
    });
  }

  _next() {
    if (this.job || !this.queue.length) return;
    const j = (this.job = this.queue.shift());
    this.port.send(`setoption name MultiPV value ${j.multipv}`);
    this.port.send(`position fen ${j.fen}`);
    this.port.send(`go depth ${j.depth}${j.movetime ? ` movetime ${j.movetime}` : ''}${j.moves ? ` searchmoves ${j.moves.join(' ')}` : ''}`);
  }

  _line(l) {
    if (l === 'uciok') { this.port.send(`setoption name Hash value ${this.hash}`); this.port.send('isready'); return; }
    if (l === 'readyok') { this._ready(); return; }
    const j = this.job;
    if (!j) return;
    if (l.startsWith('info ')) {
      const m = /\bdepth (\d+).*?\bmultipv (\d+) score (cp|mate) (-?\d+)( lowerbound| upperbound)?.*? pv (.+)$/.exec(l);
      if (!m || m[5]) return;
      const n = Number(m[2]);
      j.lines.set(n, { depth: Number(m[1]), score: m[3] === 'cp' ? { cp: Number(m[4]) } : { mate: Number(m[4]) }, pv: m[6].trim().split(/\s+/) });
      return;
    }
    if (l.startsWith('bestmove')) {
      this.job = null;
      if (!j.dead) {
        j.dead = true;
        j.resolve([...j.lines.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]).sort((a, b) => scoreValue(b.score) - scoreValue(a.score)));
      }
      this._next();
    }
  }

  close() { this.port.close?.(); }
}

/** One number for sorting: mates beat everything, faster mates first. */
export function scoreValue(s) {
  if (!s) return -Infinity;
  if (s.mate !== undefined) return s.mate > 0 ? 100000 - s.mate : -100000 - s.mate;
  return s.cp;
}
export const flipScore = (s) => (s.mate !== undefined ? { mate: -s.mate } : { cp: -s.cp });

/** Chance of winning, 0–100, from a score (Lichess's published formula). */
export function winChance(s) {
  if (s.mate !== undefined) return s.mate > 0 ? 100 : 0;
  const cp = Math.max(-1500, Math.min(1500, s.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

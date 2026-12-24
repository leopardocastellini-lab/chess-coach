// Looks for broken sentences in real games:  node tests/lint-games.js [seconds] file.pgn…
import { readFileSync } from 'node:fs';
import { readInput } from '../js/pgn.js';
import { analysePosition } from '../js/analyse.js';
import { nodeEngine } from './node-engine.js';
const [secs, ...files] = process.argv.slice(2);
const stop = Date.now() + Number(secs) * 1000;
const jobs = files.flatMap((f) => readInput(readFileSync(f, 'utf8')).flatMap((g) => g.moves.map((m, i) => ({ f, g, m, i }))));
for (let i = jobs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [jobs[i], jobs[j]] = [jobs[j], jobs[i]]; }
const kinds = {}; let n = 0, quiet = 0, bad = 0, t = 0;
const BAD = /undefined|null|NaN|\ba a\b|\ba [aeiou]|  |\.\.|: \.|for \.|winning \.|losing \.|\bthey is\b|\byou is\b|\[object/;
await Promise.all(Array.from({ length: 4 }, async () => {
  const e = nodeEngine();
  while (jobs.length && Date.now() < stop) {
    const { g, m, i } = jobs.pop();
    const you = Math.random() < 0.5 ? 'w' : 'b', t0 = Date.now();
    const r = await analysePosition(e, { fen: m.before, you, played: m.uci, prev: g.moves[i - 1] || null });
    t += Date.now() - t0; n++;
    const texts = [r.threat, r.best, ...r.alts].filter(Boolean).flatMap((x) => x.reasons.map((y) => y.text));
    texts.push(...r.traps.map((x) => x.text)); if (r.played && !r.played.listed && r.played.text !== undefined) texts.push(r.played.text);
    r.best.reasons.forEach((x) => { kinds[x.kind] = (kinds[x.kind] || 0) + 1; }); if (r.best.reasons[0].kind === 'quiet') quiet++;
    for (const x of texts) if (!x || BAD.test(x)) { bad++; console.log('BROKEN', m.before, m.san, JSON.stringify(x)); }
  }
  e.close();
}));
console.log(`${n} positions, ${bad} broken sentences, best move without a concrete reason: ${quiet}, ${(t / n / 1000).toFixed(1)}s each`, kinds);
process.exit(0);

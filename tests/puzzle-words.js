// What the app says after each puzzle: broken sentences, and how often there's a concrete reason that fits the theme.
import { readFileSync } from 'node:fs';
import { playLine } from '../js/rules.js';
import { explainMove } from '../js/explain.js';
const all = JSON.parse(readFileSync(new URL('../data/puzzles.json', import.meta.url), 'utf8'));
const BAD = /undefined|null|NaN|\ba a\b|\ba [aeiou]|  |\.\.|: \.|for \.|winning \.|\[object/; let broken = 0; const samples = [];
for (const [skill, list] of Object.entries(all)) {
  const top = {}; let concrete = 0;
  for (const [id, fen, moves, , theme] of list) {
    const line = playLine(fen, moves.split(' ')), mine = line.slice(1), mate = mine.at(-1).san.endsWith('#'), you = mine[0].color;
    const x = explainMove({ fen: mine[0].before, pv: mine.map((m) => m.uci), score: mate ? { mate: Math.ceil(mine.length / 2) } : { cp: 300 }, you, prev: line[0], complete: true });
    for (const r of x.reasons) if (BAD.test(r.text)) { broken++; console.log('BROKEN', id, r.text); }
    top[x.reasons[0].kind] = (top[x.reasons[0].kind] || 0) + 1; if (x.concrete) concrete++;
    if (!x.concrete || x.reasons[0].kind === 'sacrifice') samples.push(`${theme} ${id} ${mine[0].before} ${mine.map((m) => m.san).join(' ')} → ${x.reasons.map((r) => r.text).join(' | ')}`);
  }
  console.log(skill.padEnd(8), `${Math.round((concrete / list.length) * 100)}% concrete`, JSON.stringify(Object.fromEntries(Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 9))));
}
console.log(`broken: ${broken}; vague: ${samples.length}`);
if (process.argv[2]) samples.sort(() => Math.random() - 0.5).slice(0, +process.argv[2]).forEach((s) => console.log(' ', s.slice(0, 330)));
process.exit(broken ? 1 : 0);

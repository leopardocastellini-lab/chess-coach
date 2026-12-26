// Explanations written by Claude, held to what the engine and the board already prove.
// This file makes the fact sheet Claude works from, and checks its answer against the board afterwards. It sends nothing: ai-call.js does.
import { Chess } from '../vendor/chess.js';
import { NAME, other, inDanger, winnable, passFen, playLine } from './rules.js';
import { moveWords, standing } from './explain.js';
import { LABELS } from './analyse.js';

export const SYSTEM = `You are a chess coach. You explain one position to a beginner who wants to understand it, not just be told the move.

A chess engine and a rule checker have already studied the position. Everything they found is on the fact sheet in the message. You can't see the board, and a beginner believes what a coach says, so the sheet is your only source: every move, piece, attack, defence, win or loss you mention has to be on it. Don't work out other moves or lines yourself. Where the sheet gives no clear reason for a move, say that the reason is hard to see, instead of supplying one. The player never sees the sheet, so don't mention it.

Your job is what the sheet can't do: connect the facts into cause and effect, so that the beginner sees why one thing leads to another.

How to write:
- Everyday words and short sentences. Speak to the player as "you" and call the opponent "they".
- Name pieces with their square, like "your knight on f3". Write moves exactly as on the sheet, like Nxe5, and say in words what the move does.
- If you need a chess term, explain it in a few words.
- No engine scores, no headings, no bold, no lists, no praise.

Fill in four parts, about 110 words in total. Each is shown to the player under its own title, so don't repeat one part in another:
- happening: what matters most in this position before anyone moves. One or two sentences.
- best: why the best move works, following the line on the sheet: what it does, what they answer, what comes of it. Two or three sentences. When it's the opponent's turn, this is about their best move.
- mistake: what goes wrong with the move played in the game, if the sheet calls it a slip or a mistake. One or two sentences. Otherwise null.
- lesson: one habit or question for the player's next games that would have helped here. One sentence, useful in any game, so without naming squares.`;

export const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['happening', 'best', 'mistake', 'lesson'],
  properties: { happening: { type: 'string' }, best: { type: 'string' }, mistake: { type: ['string', 'null'] }, lesson: { type: 'string' } },
};

const SIDE = { w: 'White', b: 'Black' };
const at = (c, sq) => `${NAME[c.get(sq).type]} on ${sq}`;
const join = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
const numbered = (line) => line.map((m, i) => { const n = m.before.split(' ')[5]; return m.color === 'w' ? `${n}. ${m.san}` : i ? m.san : `${n}... ${m.san}`; }).join(' ');
const reasons = (x) => (x.reasons ? x.reasons.map((r) => r.text) : [x.text]).filter(Boolean);

/** What a piece does once it stands on its new square. */
function effect(m, you) {
  const c = new Chess(m.after), me = m.color, foe = other(me), whose = (color) => (color === you ? "the player's" : "the opponent's");
  const hits = c.board().flat().filter((p) => p && p.color === foe && c.attackers(p.square, me).includes(m.to)).map((p) => at(c, p.square));
  const guards = c.board().flat().filter((p) => p && p.color === me && p.type !== 'k' && p.square !== m.to && c.attackers(p.square, me).includes(m.to)).map((p) => at(c, p.square));
  const takers = c.moves({ verbose: true }).filter((x) => x.to === m.to && x.captured).map((x) => `${NAME[x.piece]} on ${x.from}`), backers = c.attackers(m.to, me).map((s) => at(c, s));
  return [`the ${NAME[m.promotion || m.piece]} on ${m.to} attacks ${hits.length ? `${whose(foe)} ${join(hits)}` : 'no piece'}`, guards.length ? `it defends ${whose(me)} ${join(guards)}` : null,
    takers.length ? `it can be taken by the ${join([...new Set(takers)])}` : 'nothing can take it', takers.length ? (backers.length ? `it is defended by the ${join(backers)}` : 'nothing defends it') : null].filter(Boolean).join('; ');
}

/**
 * The fact sheet for one analysed position, and everything needed to check the answer.
 * res: a finished result of analysePosition. → { sheet, known }
 */
export function facts(res) {
  const { fen, you } = res, c = new Chess(fen), foe = other(you), mover = res.yourTurn ? 'player' : 'opponent', out = [];
  const known = { you, now: 1, positions: [fen], sans: new Set(), mates: new Set(), bad: Boolean(res.played && ['blunder', 'mistake', 'slip'].includes(res.played.label)) };
  const use = (line) => { for (const m of line || []) { known.positions.push(m.after); known.sans.add(plain(m.san)); if (m.san.endsWith('#')) known.mates.add(1); } };
  const score = (s) => { if (s?.mate) known.mates.add(Math.abs(s.mate)); };
  const army = (color) => c.board().flat().filter((p) => p && p.color === color).sort((a, b) => 'kqrbnp'.indexOf(a.type) - 'kqrbnp'.indexOf(b.type)).map((p) => {
    const by = c.attackers(p.square, other(color)).map((s) => at(c, s)), held = p.type === 'k' ? [] : c.attackers(p.square, color).map((s) => at(c, s));
    return `- ${at(c, p.square)}: ${by.length ? `attacked by the ${join(by)}` : 'not attacked'}${p.type === 'k' ? '' : held.length ? `; defended by the ${join(held)}` : '; not defended'}`;
  });
  const listed = (x, title, { full = true } = {}) => {
    use(x.line); score(x.score); if (x.reply) { use(x.reply.line); score(x.reply.score); }
    out.push('', `${title}: ${x.move.san} (${moveWords(x.move)})`, ...reasons(x).map((t) => `- ${t}`));
    if (full) out.push(`- Right after it: ${effect(x.move, you)}.`);
    if (full) { // what it could win next, if they ignore it
      const next = passFen(x.move.after), wins = next && !new Chess(next).isGameOver() ? winnable(next).slice(0, 3) : [];
      if (wins.length) out.push(`- What that side could take next if nothing were done about it: ${join(wins.map((w) => `${NAME[w.piece]} on ${w.square} (by ${w.move.san})`))}.`);
      for (const w of wins) use(playLine(next, [w.move.from + w.move.to + (w.move.san.includes('=') ? 'q' : '')]));
    }
    if (x.line?.length > 1) out.push(`- The moves that would follow: ${numbered(x.line.slice(0, 7))}`);
  };
  score(res.score);
  out.push(`The player is ${SIDE[you]}. It is the ${mover}'s turn (${SIDE[res.toMove]}), move ${fen.split(' ')[5]}.`, `How it stands: ${standing(res.score, res.yourTurn ? 'you' : 'they')}. ("You" is always the player.)`,
    '', `THE PLAYER'S PIECES (${SIDE[you]})`, ...army(you), '', `THE OPPONENT'S PIECES (${SIDE[foe]})`, ...army(foe));
  if (res.inCheck) out.push('', `The ${mover} is in check from the ${join(res.checkers.map((k) => `${NAME[k.type]} on ${k.square}`))}.`);
  const loose = (color, who) => { // pieces that can simply be taken, whoever's turn it is
    const d = inDanger(fen, color), from = res.toMove === color ? passFen(fen) : fen;
    if (d.length) out.push('', `${who} pieces that can be won by simply taking them: ${join(d.map((x) => `${NAME[x.piece]} on ${x.square} (by ${x.move.san})`))}.`);
    for (const x of d) use(playLine(from, [x.move.from + x.move.to + (x.move.san.includes('=') ? 'q' : '')]));
  };
  loose(you, "The player's"); loose(foe, "The opponent's");
  if (res.threat) { listed(res.threat, `THREAT. If the ${mover} did nothing, the ${res.yourTurn ? 'opponent' : 'player'} would play`); if (res.threat.mate) known.mates.add(res.threat.mate); }
  else if (!res.inCheck) out.push('', `There is no serious threat against the ${mover}.`);
  known.now = known.positions.length; // up to here: the position itself, what is threatened and what can simply be taken
  listed(res.best, `BEST MOVE for the ${mover}`);
  if (res.only) out.push('- It is the only legal move.'); else if (res.alone) out.push('- It is the only good move here.');
  for (const a of res.alts || []) listed(a, `ALSO GOOD (${a.compare || 'close'})`, { full: false });
  if (res.played) {
    if (res.played.move.uci === res.best.move.uci) out.push('', `PLAYED IN THE GAME: ${res.played.move.san}, the best move.`);
    else if (res.played.listed) out.push('', `PLAYED IN THE GAME: ${res.played.move.san}, one of the good moves above.`);
    else { listed(res.played, `PLAYED IN THE GAME by the ${mover}. Verdict: ${LABELS[res.played.label].toLowerCase()}`); if (res.played.reply) out.push(`- After their answer ${res.played.reply.move.san}: ${effect(res.played.reply.move, you)}.`); }
  }
  for (const t of res.traps || []) listed(t, 'TEMPTING BUT BAD', { full: false });
  return { sheet: out.join('\n'), known };
}
/** The same request as text, to paste into the Claude app by hand. */
export const asText = (res) => `${SYSTEM}\n\nAnswer with the four parts as short paragraphs, each under a plain title.\n\nFACT SHEET\n${facts(res).sheet}`;
const plain = (san) => san.replace(/[+#!?]+$/, '');

// ---------------------------------------------------------------- checking the answer
const TYPE = Object.fromEntries(Object.entries(NAME).map(([k, v]) => [v, k]));
const PIECE = '\\b(pawn|knight|bishop|rook|queen|king)', SQ = '([a-h][1-8])', OWN = "(?:(your|their|the opponent's|opponent's|white's|black's) (?:own |loose |undefended |unprotected |other )?)?";
const NUMBER = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** Compares every checkable statement with the board. → list of problems in words; empty when nothing contradicts it. */
export function checkAnswer(answer, known) {
  const wrong = [], every = known.positions.map((f) => new Chess(f)), foe = other(known.you);
  const color = (word) => ({ your: known.you, their: foe, "the opponent's": foe, "opponent's": foe, "white's": 'w', "black's": 'b' }[word?.toLowerCase()] || null);
  const say = (t) => { if (!wrong.includes(t)) wrong.push(t); };
  /** Boards where this piece stands on this square. */
  let boards = every;
  const where = (type, sq, col) => boards.filter((c) => { const p = c.get(sq); return p && p.type === TYPE[type.toLowerCase()] && (!col || p.color === col); });
  const texts = ['happening', 'best', 'mistake', 'lesson'].map((k) => answer?.[k]);
  if (texts.some((t, i) => (i === 2 ? t !== null && typeof t !== 'string' : typeof t !== 'string' || !t.trim()))) return ['A part is missing.'];
  if (known.bad && !answer.mistake) say('The move played in the game was not good, but "mistake" is empty.');
  if (!known.bad && answer.mistake) say('The sheet does not call the move played in the game a mistake, so "mistake" must be null.');
  for (const text of texts.filter(Boolean)) {
    boards = text === answer.happening ? every.slice(0, known.now) : every; // "what is going on" is about the board as it stands, not about later moves
    if (/\bsheet\b/i.test(text)) say('The player does not see the sheet: do not mention it.');
    // Pieces on squares
    const seen = (own, type, sq) => { const col = color(own); if (!where(type, sq, col).length) say(`There is no ${own ? `${own.toLowerCase()} ` : ''}${type.toLowerCase()} on ${sq}${boards === every ? ', now or in any line on the sheet' : ' in this position'}.`); };
    for (const m of text.matchAll(new RegExp(`${OWN}${PIECE} (?:on|at|from) ${SQ}`, 'gi'))) seen(m[1], m[2], m[3]);
    for (const m of text.matchAll(new RegExp(`${OWN}${SQ}[- ]${PIECE}\\b`, 'gi'))) seen(m[1], m[3], m[2]);
    // Moves
    for (const m of text.matchAll(/(?<![\w-])(O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|[a-h]x[a-h][1-8](?:=[QRBN])?)(?![\w])/g)) if (!known.sans.has(m[1])) say(`${m[1]} is not a move on the sheet.`);
    for (const m of text.matchAll(/\b(?:play|plays|played|playing|answer|answers|reply|replies|after|with) ([a-h][1-8](?:=[QRBN])?)\b(?! (?:is|was) )/gi)) if (!known.sans.has(m[1])) say(`${m[1]} is not a move on the sheet.`);
    // Who attacks and defends what
    const relation = (type1, sq1, sq2) => { if (!boards.some((c) => { const p = c.get(sq1); return p?.type === TYPE[type1.toLowerCase()] && c.get(sq2) && c.attackers(sq2, p.color).includes(sq1); })) say(`The ${type1.toLowerCase()} on ${sq1} does not attack or defend ${sq2}.`); };
    const VERB = '(?:attack|defend|protect|guard|hit|threaten|support|cover)', LINK = "(?:both |the |your |their |the opponent's |undefended |unprotected )*";
    for (const m of text.matchAll(new RegExp(`${PIECE} on ${SQ},? (?:(?:which|that|now|also|then|already|only|is|still|both) )*${VERB}(?:s|ing)? ${LINK}${PIECE} on ${SQ}(?:(?:,| and) ${LINK}${PIECE} on ${SQ})?`, 'gi'))) { relation(m[1], m[2], m[4]); if (m[6]) relation(m[1], m[2], m[6]); }
    for (const m of text.matchAll(new RegExp(`${PIECE} on ${SQ},? (?:(?:which|that|now|also|then|already|only|is|still) )*${VERB}ed (?:only |just )?by ${LINK}${PIECE} on ${SQ}`, 'gi'))) relation(m[3], m[4], m[2]);
    const bare = (own, type, sq) => { const at2 = where(type, sq, color(own)); if (at2.length && !at2.some((c) => !c.attackers(sq, c.get(sq).color).length)) say(`The ${type.toLowerCase()} on ${sq} is defended.`); };
    for (const m of text.matchAll(new RegExp(`${OWN}${PIECE} on ${SQ},? (?:(?:which|that|also|now|still|there) )*(?:(?:is|was|has|stands|sits|would be|being|left|with) )(?:(?:completely|also|now|still|left|then) )*(?:undefended|unprotected|not defended|not protected|no defender|nothing defending|nothing protecting)`, 'gi'))) bare(m[1], m[2], m[3]);
    for (const m of text.matchAll(new RegExp(`\\b(?:undefended|unprotected) ${PIECE} on ${SQ}`, 'gi'))) bare(null, m[1], m[2]);
    for (const m of text.matchAll(new RegExp(`nothing (?:else )?(?:defends|protects|guards|is defending|is protecting) ${LINK}${PIECE} on ${SQ}`, 'gi'))) bare(null, m[1], m[2]);
    // Checkmates
    for (const m of text.matchAll(/\b(?:check)?mate in (\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi)) if (!known.mates.has(NUMBER[m[1].toLowerCase()] || Number(m[1]))) say(`The sheet has no checkmate in ${m[1]}.`);
    if (!known.mates.size && /\b(?:threaten\w*|forc\w*|deliver\w*|lead\w* to|allow\w*) (?:a |quick |immediate )*(?:check)?mate\b/i.test(text) && text !== answer.lesson) say('The sheet has no checkmate in this position.');
  }
  return wrong;
}

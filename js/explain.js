// Turns a move plus the engine's line into plain-words reasons.
// Rule of this file: every sentence must be something checked on the board or shown by the engine's line.
// When nothing concrete is found it says so, instead of inventing a reason.
import { Chess } from '../vendor/chess.js';
import {
  VALUE, NAME, other, uciMove, passFen, exchange, winnable, inDanger, material, countPieces, rays, pieces, xy,
  playLine, outcome, tradeWords, handsOver,
} from './rules.js';

const HOME = { w: { n: ['b1', 'g1'], b: ['c1', 'f1'] }, b: { n: ['b8', 'g8'], b: ['c8', 'f8'] } };
const CENTRE = ['d4', 'e4', 'd5', 'e5'];
const BIG_CENTRE = ['c3', 'd3', 'e3', 'f3', 'c4', 'd4', 'e4', 'f4', 'c5', 'd5', 'e5', 'f5', 'c6', 'd6', 'e6', 'f6'];
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** "Queen takes bishop on d7, check" */
export function moveWords(m) {
  const mate = m.san.endsWith('#') ? ', checkmate' : m.san.endsWith('+') ? ', check' : '';
  if (m.san.startsWith('O-O-O')) return `Castle on the queen's side${mate}`;
  if (m.san.startsWith('O-O')) return `Castle on the king's side${mate}`;
  const promo = m.promotion ? `, becomes a ${NAME[m.promotion]}` : '';
  return `${cap(NAME[m.piece])} ${m.captured ? `takes ${NAME[m.captured]} on` : 'to'} ${m.to}${promo}${mate}`;
}

/** Words for how one side stands. `s` is the score from that side's point of view. */
export function standing(s, who) {
  const you = who === 'you';
  const be = you ? 'You are' : 'They are';
  if (s.mate !== undefined) {
    if (s.mate > 0) return `${you ? 'You' : 'They'} can force checkmate in ${s.mate}`;
    return s.mate === 0 ? `${be} checkmated` : `${be} getting checkmated in ${-s.mate}`;
  }
  const cp = s.cp, a = Math.abs(cp);
  if (a < 50) return 'The game is about even';
  const good = cp > 0;
  const word = a < 150 ? 'a little' : a < 300 ? 'clearly' : a < 700 ? null : 'completely';
  if (word === null) return `${be} ${good ? 'winning' : 'losing'}`;
  if (word === 'completely') return `${be} completely ${good ? 'winning' : 'lost'}`;
  return `${be} ${word} ${good ? 'better' : 'worse'}`;
}

/**
 * Explains one move.
 * ctx: { fen, pv: [uci…] (starts with the move), score (for the mover), you: 'w'|'b',
 *        prev: move that led to fen (optional), threat: analysed threat against the mover (optional),
 *        follow: what the mover would do next if the opponent passed (optional),
 *        complete: pv is a puzzle's full solution (optional),
 *        guarded: square of a piece that can be taken, but where taking doesn't pay (optional),
 *        meets: what happens if the opponent carries out their threat anyway (optional) }
 * → { move, words, line, out, reasons: [{ kind, text }], concrete }
 */
export function explainMove(ctx) {
  const { fen, pv, score, you, prev = null, threat = null, follow = null, meets = null, isBest = true, guarded = null, complete = false } = ctx;
  const line = playLine(fen, pv);
  const mv = line[0];
  const me = mv.color, opp = other(me), isYou = me === you;
  const my = isYou ? 'your' : 'their', their = isYou ? 'their' : 'your';
  const S = isYou ? 'you' : 'they', O = isYou ? 'they' : 'you', Oobj = isYou ? 'them' : 'you';
  const after = new Chess(mv.after);
  const before = new Chess(fen);
  const out = outcome(line, complete);
  const trade = tradeWords(out.won, out.lost);
  const r = [];
  const add = (kind, text, weight) => r.push({ kind, text, weight });
  const done = () => {
    r.sort((a, b) => b.weight - a.weight);
    return { move: mv, words: moveWords(mv), line, out, reasons: r.slice(0, 3), concrete: r.some((x) => x.weight >= 50) };
  };

  // ---- Checkmate
  if (after.isCheckmate()) { add('mate', "It's checkmate. The game is over.", 100); return done(); }
  if (after.isStalemate()) { add('stalemate', `It's stalemate: ${O} have no legal move, so the game is a draw.`, 100); return done(); }
  if (score?.mate > 0) {
    add('mate', score.mate <= 1 ? 'It leads to checkmate.' : `It forces checkmate in ${score.mate} moves, whatever ${O} reply.`, 99);
  }
  const doomed = score?.mate < 0;

  // ---- Captures
  const recaptures = after.moves({ verbose: true }).filter((x) => x.to === mv.to && x.captured);
  const swing = mv.captured ? exchange(new Chess(fen), uciMove(mv.uci)) : 0;
  let materialSaid = false;
  if (mv.captured) {
    const v = VALUE[mv.captured], pm = VALUE[mv.piece];
    const what = `${their} ${NAME[mv.captured]} on ${mv.to}`;
    const isRecapture = prev && prev.captured && prev.to === mv.to;
    if (isRecapture) {
      const net = VALUE[mv.captured] - VALUE[prev.captured];
      add('recapture', `It takes back: ${O} just took ${my} ${NAME[prev.captured]} on ${mv.to}, and this wins ${net > 0 ? 'back even more' : net < 0 ? 'something back' : 'the same amount back'}.`, 88);
      materialSaid = true;
    } else if (!recaptures.length && out.gain >= v - 1) {
      add('free', `It takes ${what} for free: nothing can take back.`, 90);
      materialSaid = true;
    } else if (!recaptures.length && out.gain > 0) {
      add('free', `It takes ${what}, and nothing can take back on that square.`, 86);
    } else if (swing > 0 && v > pm && pm > 0) {
      add('winning-trade', `It takes ${what} (worth ${v}) with a ${NAME[mv.piece]} (worth ${pm}). Even if ${O} take back, ${S} come out ahead.`, 89);
      materialSaid = out.gain >= 1;
    } else if (swing > 0) {
      add('winning-trade', `It takes ${what}. Once all the captures on that square are done, ${S} come out ahead.`, 87);
      materialSaid = out.gain >= 1;
    } else if (swing === 0) {
      const lead = material(fen, me);
      const extra = lead >= 3 && (score?.cp ?? 1000) >= 250 && v >= 3 ? ` ${cap(S)} are ahead, and trading pieces makes a lead easier to win with.` : '';
      add('trade', `It trades ${my} ${NAME[mv.piece]} for ${what}.${extra}`, 60);
    } else if (!doomed && out.gain >= 0) {
      add('sacrifice', `It gives up the ${NAME[mv.piece]} for a ${NAME[mv.captured]} on purpose: ${out.gain > 0 ? `${S} win back more than that in the next moves.` : `${S} get enough back in the next moves.`}`, 80);
    }
  } else {
    const c2 = new Chess(mv.after);
    const taker = recaptures.map((m) => exchange(c2, m)).reduce((a, b) => Math.max(a, b), -99);
    if (taker >= 2 && out.gain >= 0 && !doomed && !(score?.mate > 0)) {
      add('sacrifice', `It looks like ${O} can just take the ${NAME[mv.piece]} on ${mv.to}, but that doesn't work for ${Oobj}. Play through the line to see why.`, 78);
    }
  }

  // ---- Double attacks and lines
  const safe = !recaptures.some((m) => exchange(new Chess(mv.after), m) >= 0);
  const mover = after.get(mv.to);
  const checked = after.inCheck();
  const lineTakes = (sqs) => [line[2], line[4]].some((m) => m && m.captured && sqs.includes(m.to));
  const attackedByMover = (type) => pieces(after, opp).filter((p) => (type ? p.type === type : true) && after.attackers(p.square, me).includes(mv.to));
  if (mover && mover.type !== 'k' || mover?.type === 'k') {
    const targets = attackedByMover().filter((p) => p.type === 'k' || VALUE[p.type] > VALUE[mover.type] || (!after.attackers(p.square, opp).length && (p.type !== 'p')) || (p.type !== 'p' && line[2]?.captured && line[2].to === p.square));
    // Even if the piece can be taken, it's still a fork when the line shows it wins something anyway
    const anyway = !safe && line[1]?.to === mv.to && line[1].captured;
    if (targets.length >= 2 && (safe || anyway) && out.gain >= 2 && lineTakes(targets.map((t) => t.square))) {
      const names = targets.sort((a, b) => (b.type === 'k') - (a.type === 'k') || VALUE[b.type] - VALUE[a.type]).slice(0, 3).map((t) => `${NAME[t.type]}${t.type === 'k' ? '' : ` on ${t.square}`}`);
      add('fork', `It attacks ${their} ${names.slice(0, -1).join(', ')} and ${names.at(-1)} at the same time (a fork)${anyway ? `. If ${O} take the ${NAME[mover.type]}, ${S} still come out ahead.` : `, and ${O} can't save everything.`}`, 84);
      if (anyway) r.splice(0, r.length, ...r.filter((x) => x.kind !== 'sacrifice'));
      materialSaid = materialSaid || false;
    }
  }
  // Uncovered attack from a piece behind the one that moved
  for (const p of pieces(after, me)) {
    if (p.square === mv.to || !'brq'.includes(p.type)) continue;
    for (const hit of rays(after, p.square, p.type)) {
      const t = hit[0];
      if (t.color !== opp) continue;
      if (before.get(t.square)?.color === opp && before.attackers(t.square, me).includes(p.square)) continue; // it already did
      if (!passesThrough(p.square, t.square, mv.from)) continue;
      if (t.type === 'k') add('discovered', `Moving the ${NAME[mv.piece]} away opens a line: ${my} ${NAME[p.type]} on ${p.square} now gives check.`, 82);
      else if (out.gain >= 2 && lineTakes([t.square])) add('discovered', `Moving the ${NAME[mv.piece]} away opens a line: ${my} ${NAME[p.type]} on ${p.square} now attacks ${their} ${NAME[t.type]} on ${t.square}.`, 81);
    }
  }
  // Pins and skewers along a line
  if (mover && 'brq'.includes(mover.type) && safe) {
    const had = new Set(rays(before, mv.from, mv.piece).filter((h) => h.length > 1).map((h) => h[0].square + h[1].square));
    for (const hit of rays(after, mv.to, mover.type)) {
      const [a, b] = hit;
      if (hit.length < 2 || a.color !== opp || b.color !== opp || had.has(a.square + b.square)) continue;
      if (b.type === 'k' && a.type !== 'p') add('pin', `It pins ${their} ${NAME[a.type]} on ${a.square}: it can't leave that line, because the king is behind it.`, 64);
      else if (a.type === 'k' && VALUE[b.type] >= 3 && out.gain >= 2 && lineTakes([b.square])) add('skewer', `It checks the king, and when the king steps aside the ${NAME[b.type]} on ${b.square} behind it can be taken (a skewer).`, 83);
      else if (b.type === 'q' && VALUE[mover.type] < 9 && 'nb'.includes(a.type)) add('pin', `It pins ${their} ${NAME[a.type]} on ${a.square}: if it moves, ${S} can take the queen behind it.`, 63);
      else if (VALUE[a.type] > VALUE[mover.type] && VALUE[b.type] >= 3 && out.gain >= 2 && lineTakes([a.square, b.square])) add('skewer', `It attacks ${their} ${NAME[a.type]} on ${a.square}, and the ${NAME[b.type]} behind it falls if the ${NAME[a.type]} moves (a skewer).`, 82);
    }
  }

  // ---- Dealing with danger
  if (before.inCheck()) {
    const only = before.moves().length === 1;
    const how = mv.piece === 'k' ? 'by moving the king' : mv.captured && before.attackers(kingSquare(before, me), opp).includes(mv.to) ? 'by taking the piece that gives it' : 'by blocking it';
    add('check-escape', only ? `${cap(S)} are in check, and this is the only legal move.` : `It gets out of check ${how}.`, only ? 95 : 70);
  }
  const danger0 = inDanger(fen, me);
  const danger1 = winnable(mv.after);
  const still = new Set(danger1.map((d) => d.square));
  if (threat?.mate && !(score?.mate < 0)) add('stops-mate', `It stops ${O === 'they' ? 'their' : 'your'} threat of checkmate (${threat.move.san}).`, 92);
  const saved = danger0.filter((d) => d.gain >= 1 && d.square !== guarded && (d.square === mv.from ? !still.has(mv.to) : !still.has(d.square)) && d.square !== mv.to);
  if (saved.length && !doomed && out.gain > -2) {
    const s = saved[0];
    const own = s.square === mv.from;
    const w = s.gain >= 2 ? 76 : 58;
    if (own && !mv.captured) add('saves', `It moves ${my} ${NAME[s.piece]} out of danger: on ${s.square} it could be taken (${s.move.san}).`, w);
    else if (own) add('saves', `It also gets ${my} ${NAME[s.piece]} off ${s.square}, where it could be taken.`, w - 6);
    else {
      const attacker = s.move.from;
      const piece = `${my} ${NAME[s.piece]} on ${s.square}`;
      const stillHit = after.attackers(s.square, opp).includes(attacker);
      if (mv.to === attacker) add('saves', `It removes the piece that was attacking ${piece}.`, w);
      else if (checked && stillHit) add('saves', `It gives check first, so ${O} have no time to take ${piece}.`, w);
      else if (!stillHit) add('saves', `It blocks the attack on ${piece}, which ${O} were about to win with ${s.move.san}.`, w);
      else if (after.attackers(s.square, me).length > before.attackers(s.square, me).length) add('saves', `It protects ${piece}, which ${O} were about to win with ${s.move.san}.`, w);
      else add('saves', `After this, ${O} can no longer win ${piece} with ${s.move.san}.`, w);
    }
  }

  if (meets && !(score?.mate > 0) && !r.some((x) => x.kind === 'saves' || x.kind === 'stops-mate')) {
    if (meets.reply) add('meets', `If ${O} carry out the threat with ${meets.san}, ${S} have ${meets.reply.move.san}: ${lower(meets.reply.reasons[0].text)}`, 77);
    else if (meets.harmless) add('meets', `After this, ${their} threat ${meets.san} no longer wins anything.`, 65);
  }

  // ---- A new threat for next move
  if (follow && !(score?.mate > 0)) {
    if (follow.mate) add('threat', `It threatens checkmate next (${follow.move.san}).`, 79);
    else if (follow.gain >= 2) add('threat', `It threatens to take ${their} ${NAME[follow.move.captured]} on ${follow.move.to} next (${follow.move.san}).`, 68);
  }

  // ---- What the line wins overall
  if (!materialSaid && out.settled && !(score?.mate > 0)) {
    if (out.myPromo && !mv.promotion && out.gain >= 2) {
      add('wins', `With best play from both sides ${my} pawn gets through and becomes a queen.`, 75);
    } else if (out.gain >= 1 && trade.won && trade.net >= 1 && !out.theirPromo && out.plies <= 9) {
      add('wins', `With best play from both sides ${S} end up winning ${trade.won}${trade.lost ? ` for ${trade.lost}` : ''}.`, 74);
    } else if (isBest && out.gain <= -2 && out.plies <= 5 && trade.lost && !doomed && (score?.cp ?? 0) < 0) {
      add('loses', `${cap(S)} can't save everything here. This loses ${trade.lost}${trade.won ? ` for ${trade.won}` : ''}, and the other moves lose more.`, 66);
    }
  }

  // ---- Quieter reasons
  const early = Number(fen.split(' ')[5]) <= 12;
  const endgame = countPieces(fen) <= 5;
  if (mv.promotion) add('promotion', `The pawn reaches the end of the board and becomes a ${NAME[mv.promotion]}.`, 91);
  if (mv.san.startsWith('O-O')) add('castle', `It puts ${my} king somewhere safer and brings the rook toward the middle.`, 56);
  if (HOME[me][mv.piece]?.includes(mv.from) && early && !mv.captured) {
    add('develop', BIG_CENTRE.includes(mv.to) ? `It brings ${my} ${NAME[mv.piece]} off its starting square to ${mv.to}, where it works toward the centre.` : `It brings ${my} ${NAME[mv.piece]} off its starting square and into the game.`, 50);
  }
  if (mv.piece === 'p' && !mv.captured) {
    const [x, y] = xy(mv.to);
    const step = me === 'w' ? 1 : -1;
    const hits = pieces(after, opp).filter((p) => { const [px, py] = xy(p.square); return Math.abs(px - x) === 1 && py === y + step && VALUE[p.type] >= 3; });
    if (hits.length && safe) add('pawn-hit', `The pawn attacks ${their} ${NAME[hits[0].type]} on ${hits[0].square}, so ${O} have to spend a move on it.`, 62);
    else if (early && CENTRE.includes(mv.to)) add('centre', `It takes space in the centre${['e2', 'd2', 'e7', 'd7'].includes(mv.from) ? ' and opens a way out for the bishop and queen' : ''}.`, 50);
    if (isPassed(after, mv.to, me) && (endgame || (me === 'w' ? y >= 4 : y <= 3))) add('passed', `This pawn has no enemy pawns left in its way (a passed pawn), and every step brings it closer to becoming a queen.`, 55);
  }
  if (mv.piece === 'r' && !mv.captured && !mv.san.startsWith('O-O') && mv.to[0] !== mv.from[0]) {
    const file = pieces(after, me).filter((p) => p.type === 'p' && p.square[0] === mv.to[0]).length;
    const theirsOn = pieces(after, opp).filter((p) => p.type === 'p' && p.square[0] === mv.to[0]).length;
    if (!file) add('file', `It puts the rook on ${theirsOn ? 'a half-open' : 'an open'} file (no ${theirsOn ? `pawns of ${isYou ? 'yours' : 'theirs'}` : 'pawns'} in the way), where it can reach far up the board.`, 52);
  }
  if (mv.piece === 'k' && endgame && !before.inCheck() && !mv.captured && !mv.san.startsWith('O-O') && centreDistance(mv.to) < centreDistance(mv.from)) {
    add('king-active', 'With few pieces left the king is a strong piece, and this brings it closer to the action.', 51);
  }
  if (checked && !r.some((x) => ['mate', 'fork', 'skewer', 'discovered'].includes(x.kind) || x.text.includes('gives check first'))) add('check', `It gives check, so ${O} have to deal with that first.`, 48);

  if (doomed) add('doomed', `Nothing stops checkmate here${score.mate < -1 ? '; this makes it take longest' : ''}.`, 97);
  if (!mv.captured && !checked) {
    const helped = pieces(after, me).find((p) => p.square !== mv.to && p.type !== 'k' && !saved.some((d) => d.square === p.square)
      && after.attackers(p.square, opp).length && after.attackers(p.square, me).includes(mv.to) && !before.attackers(p.square, me).includes(mv.from));
    if (helped) add('support', `It adds a defender to ${my} ${NAME[helped.type]} on ${helped.square}, which ${O} are attacking.`, 46);
    const pressed = mover.type !== 'k' && safe && attackedByMover().find((p) => p.type !== 'k' && !before.attackers(p.square, me).includes(mv.from) && before.attackers(p.square, me).length);
    if (pressed) add('pressure', `It adds another attacker against ${their} ${NAME[pressed.type]} on ${pressed.square}.`, 44);
    if (mv.piece === 'p') {
      const [x, y] = xy(mv.to), step = me === 'w' ? 1 : -1;
      const f0 = passFen(fen);
      const visits = f0 ? new Chess(f0).moves({ verbose: true }).filter((m) => 'nbq'.includes(m.piece) && !m.captured && Math.abs(xy(m.to)[0] - x) === 1 && xy(m.to)[1] === y + step) : [];
      if (visits.length) add('keeps-out', `It keeps ${their} ${NAME[visits[0].piece]} away from ${visits[0].to}: the pawn could now take it there.`, 43);
    }
  }
  if ('nbrq'.includes(mv.piece) && !mv.captured && !checked) {
    const reach = (c, sq) => c.moves({ square: sq, verbose: true }).length;
    const f = passFen(mv.after);
    const was = reach(before, mv.from), now = f ? reach(new Chess(f), mv.to) : 0;
    if (now >= was + 3) add('activity', `It gives ${my} ${NAME[mv.piece]} more room: ${now} squares to go to from ${mv.to}, instead of ${was} from ${mv.from}.`, 40);
  }
  if (!r.length) add('quiet', "It's a quiet move: I found no tactic or simple rule behind it. The engine's reasons only show many moves later.", 10);
  return done();
}

/** Why a move is bad: what the opponent does about it, or what it misses. */
export function explainBad({ fen, uci, scoreAfter, reply, best, threat, you }) {
  const line = playLine(fen, [uci, ...reply.pv]);
  const mv = line[0];
  const isYou = mv.color === you;
  const O = isYou ? 'they' : 'you', S = isYou ? 'you' : 'they';
  const can = O === 'they' ? 'they' : 'you';
  const base = { move: mv, words: moveWords(mv), line, ignored: false };
  if (!reply.pv.length) return { ...base, text: new Chess(mv.after).isStalemate() ? `It's stalemate, so the game ends in a draw.` : '', reply: null };

  const answer = explainMove({ fen: mv.after, pv: reply.pv, score: reply.score, you, prev: mv });
  const san = answer.move.san;
  const sameThreat = threat && threat.move.uci === answer.move.uci;
  base.ignored = Boolean(sameThreat);
  const lead = sameThreat ? `It doesn't deal with the threat: ${can} play ${san}.` : `${cap(can)} answer ${san}.`;
  if (scoreAfter.mate < 0 || reply.score.mate > 0) {
    if (san.endsWith('#')) return { ...base, reply: answer, kind: 'mate', text: `It allows checkmate at once: ${san}.` };
    return { ...base, reply: answer, kind: 'mate', text: `It lets ${O === 'they' ? 'them' : 'you'} force checkmate in ${Math.abs(reply.score.mate)}, starting with ${san}.` };
  }
  const reTook = mv.captured && answer.move.captured && answer.move.to === mv.to;
  if (reTook && VALUE[mv.piece] - VALUE[mv.captured] >= 2 && scoreAfter.cp !== undefined && outcome(line).gain <= -1) {
    const mine = isYou ? 'your' : 'their';
    return { ...base, reply: answer, kind: 'loses', gain: VALUE[mv.captured] - VALUE[mv.piece], text: `${lead} ${cap(S)} get a ${NAME[mv.captured]} but lose ${mine} ${NAME[mv.piece]}.` };
  }
  const main = answer.reasons.find((x) => ['free', 'winning-trade', 'fork', 'skewer', 'discovered', 'recapture', 'wins', 'promotion', 'threat', 'sacrifice'].includes(x.kind));
  const outAll = outcome(line);
  const net = tradeWords(outAll.lost, outAll.won);
  const hangs = handsOver(line);
  Object.assign(base, { gain: outAll.gain, hangs });
  if (hangs >= 2 && outAll.gain > -1) return { ...base, reply: answer, kind: 'loses', text: `${lead} ${(main || answer.reasons[0]).text}` };
  if (outAll.gain <= -1 && (outAll.theirPromo || (net.won && net.net >= 1))) {
    const cost = outAll.theirPromo ? `${isYou ? 'Their' : 'Your'} pawn gets through and becomes a queen.`
      : `${cap(S)} end up losing ${net.won}${net.lost ? ` for ${net.lost}` : ''}.`;
    const useful = main && !['wins', 'recapture', 'sacrifice'].includes(main.kind) ? ` ${main.text}` : '';
    const enough = main && ['free', 'winning-trade'].includes(main.kind); // the capture itself is the point; a long tally only confuses
    return { ...base, reply: answer, kind: 'loses', text: enough ? `${lead}${useful}` : `${lead}${useful} ${cost}` };
  }
  if (best && (best.out.gain - outAll.gain >= 2 || best.score?.mate > 0) && best.move.uci !== uci && (best.score?.mate > 0 || best.out.gain >= 2)) {
    const gain = tradeWords(best.out.won, best.out.lost), top = best.reasons[0].kind, took = NAME[best.move.captured];
    const wins = best.move.promotion ? `turns the pawn into a ${NAME[best.move.promotion]}` : top === 'free' ? `takes a ${took} for free` : top === 'winning-trade' ? `takes a ${took} and comes out ahead` : `wins ${gain.won || 'material'}${gain.lost ? ` for ${gain.lost}` : ''}`;
    return {
      ...base, reply: answer, kind: 'misses',
      text: best.score?.mate > 0 ? `It misses a forced checkmate that starts with ${best.move.san}.` : `It misses ${best.move.san}, which ${wins}.`,
    };
  }
  if (main && main.kind !== 'recapture') return { ...base, reply: answer, kind: 'answer', text: `${lead} ${main.text}` };
  const st = standing(scoreAfter, S);
  return { ...base, reply: answer, kind: 'drift', text: `Nothing is lost right away, but it makes things harder. After ${san}, ${st[0].toLowerCase() + st.slice(1)}.` };
}

// ---- small helpers
const lower = (t) => (/^I\b/.test(t) ? t : t[0].toLowerCase() + t.slice(1));
function kingSquare(chess, color) { return pieces(chess, color).find((p) => p.type === 'k').square; }
function passesThrough(a, b, mid) {
  const [ax, ay] = xy(a), [bx, by] = xy(b), [mx, my] = xy(mid);
  const dx = Math.sign(bx - ax), dy = Math.sign(by - ay);
  for (let x = ax + dx, y = ay + dy; x !== bx || y !== by; x += dx, y += dy) if (x === mx && y === my) return true;
  return false;
}
function isPassed(chess, sq, color) {
  const [x, y] = xy(sq);
  return !pieces(chess, other(color)).some((p) => { const [px, py] = xy(p.square); return p.type === 'p' && Math.abs(px - x) <= 1 && (color === 'w' ? py > y : py < y); });
}
function centreDistance(sq) { const [x, y] = xy(sq); return Math.max(Math.abs(x - 3.5), Math.abs(y - 3.5)); }

export { passFen };

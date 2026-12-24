// The six things to learn, in the order coaches teach them: a short lesson for each, and which skill a mistake belongs to.
export const SKILLS = [
  {
    id: 'safety', name: 'Piece safety', ask: 'Can something be taken for free?',
    ideas: [
      'Before every move, ask: after this, can they take one of my pieces for free?',
      'Then look at their side: is one of their pieces not defended?',
      'If a piece is attacked and defended, count both. More attackers than defenders usually means it can be won.',
      "Values: pawn 1, knight 3, bishop 3, rook 5, queen 9. Don't swap a bigger piece for a smaller one.",
    ],
    example: { fen: '4k3/pp3ppp/8/3n4/8/5B2/PP3PPP/4K3 w - - 0 1', arrows: [{ from: 'f3', to: 'd5', kind: 'best' }], marks: [{ square: 'd5', kind: 'danger' }], text: 'Nothing defends the knight on d5, so White takes it for free with the bishop.' },
    puzzles: 'In these puzzles one of their pieces can be won. Find it.',
  },
  {
    id: 'threats', name: 'Seeing threats', ask: 'What does their last move want?',
    ideas: [
      "After each of their moves, ask: what does it attack now that it didn't before?",
      'Look in this order: can they give check? Can they take something? Can they attack something bigger?',
      'Then deal with it: move the piece, protect it, block the line, take the attacker, or make a bigger threat yourself.',
    ],
    example: { fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3', arrows: [{ from: 'h5', to: 'f7', kind: 'threat' }, { from: 'c4', to: 'f7', kind: 'threat' }], marks: [{ square: 'f7', kind: 'danger' }], text: "White's queen and bishop both aim at f7. If Black doesn't notice, Qxf7 is checkmate next move." },
    puzzles: 'In these puzzles you are the one in trouble. Find the move that holds.',
  },
  {
    id: 'mates', name: 'Checkmates', ask: 'Can the king escape?',
    ideas: [
      'Look at every check you can give. For each one, count the squares the king can go to.',
      "A king shut in behind its own pawns can be mated by one rook or queen on the back row.",
      'Give your own king a way out in time, for example by moving the pawn in front of it one step.',
    ],
    example: { fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', arrows: [{ from: 'd1', to: 'd8', kind: 'best' }], marks: [{ square: 'g8', kind: 'danger' }], text: "Rd8 is checkmate. The king can't leave the back row, because its own pawns are in the way." },
    puzzles: 'Every one of these ends in checkmate, in one or two moves.',
  },
  {
    id: 'tactics', name: 'Tactics', ask: 'Can one move do two things?',
    ideas: [
      'Fork: one piece attacks two at the same time.',
      "Pin: a piece can't move, because a bigger one stands behind it.",
      'Skewer: the bigger piece is in front. When it moves away, you take the one behind it.',
      'Discovered attack: one piece moves away and opens a line for the piece behind it.',
      'They work best against pieces with no defender, or standing on the same line.',
    ],
    example: { fen: 'r3k3/ppp2ppp/8/3N4/8/8/PPP2PPP/4K3 w - - 0 1', arrows: [{ from: 'd5', to: 'c7', kind: 'best' }], marks: [{ square: 'e8', kind: 'danger' }, { square: 'a8', kind: 'danger' }], text: 'Nxc7 is a fork: the knight attacks the king and the rook. The king has to move, and then White takes the rook.' },
    puzzles: 'Forks, pins, skewers and discovered attacks, mixed.',
  },
  {
    id: 'opening', name: 'Openings', ask: 'Are my pieces out and is my king safe?',
    ideas: [
      'In the first ten moves: a pawn in the centre, knights and bishops out, then castle.',
      'Move each piece once if you can, and keep the queen at home until the small pieces are out.',
      'You can break these rules to win a piece or to stop a threat.',
    ],
    example: { fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', arrows: [{ from: 'e1', to: 'g1', kind: 'best' }], marks: [], text: 'White has a pawn in the centre and two pieces out, and can castle right away.' },
    puzzles: 'Mistakes that really happen in the first moves of a game. Punish them.',
  },
  {
    id: 'endgame', name: 'Endgames', ask: 'Can a pawn become a queen?',
    ideas: [
      'With few pieces left, bring your king to the middle. It becomes a strong piece.',
      'Lead your pawn with the king: in front of it, not behind it.',
      'Put your rooks behind passed pawns, yours or theirs.',
    ],
    example: { fen: '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1', arrows: [{ from: 'e6', to: 'd6', kind: 'best' }], marks: [{ square: 'e5', kind: 'good' }], text: "White's king stands in front of the pawn, so the pawn will get through and become a queen." },
    puzzles: 'Few pieces, one right way. Mostly pawns, rooks and queens.',
  },
];
export const skillById = (id) => SKILLS.find((s) => s.id === id) || null;

const TACTICS = ['fork', 'pin', 'skewer', 'discovered'];
/** Which skill would have prevented this mistake? `res`: an analysed position with the played move in res.played. */
export function skillFor(res) {
  const p = res.played, why = p?.reply?.reasons?.[0]?.kind, best = res.best?.reasons?.[0]?.kind;
  const move = Number(res.fen.split(' ')[5]), pieces = [...res.fen.split(' ')[0]].filter((c) => 'nbrqNBRQ'.includes(c)).length;
  if (p?.kind === 'mate' || (p?.kind === 'misses' && res.best?.score?.mate > 0)) return 'mates';
  if (p?.ignored) return 'threats';
  if (p?.kind === 'loses') return TACTICS.includes(why) ? 'tactics' : 'safety';
  if (p?.kind === 'misses') return ['free', 'winning-trade', 'recapture'].includes(best) ? 'safety' : 'tactics';
  if (TACTICS.includes(why)) return 'tactics';
  if (move <= 12) return 'opening';
  if (pieces <= 5) return 'endgame';
  return 'tactics';
}

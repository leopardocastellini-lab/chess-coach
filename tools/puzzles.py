"""Picks a small, balanced set of puzzles for each skill from Lichess's free puzzle database (CC0).

    python tools/puzzles.py lichess_db_puzzle.csv.zst     (Python 3.14 or newer; a partial download is fine)

Then run  node tests/puzzles.js --drop  to throw out the few that are tagged wrongly.

Writes data/puzzles.json: { skill: [[id, fen, "uci uci …", rating, theme], …] }, easiest first.
The first move is the opponent's; the solver answers from the second move on.
"""
import collections, json, os, random, sys
from compression import zstd

SKILLS = {  # skill: themes in order of preference, and how many moves the solver may have to find
    'safety': (['hangingPiece'], 2),
    'threats': (['defensiveMove'], 3),
    'mates': (['backRankMate', 'mateIn1', 'mateIn2'], 2),
    'tactics': (['fork', 'pin', 'skewer', 'discoveredAttack'], 3),
    'opening': (['opening'], 3),
    'endgame': (['pawnEndgame', 'rookEndgame', 'queenEndgame', 'promotion'], 4),
}
LOW, HIGH, STEP, PER_BIN = 400, 1700, 100, 24

def rows(path):
    """Lines of the file. It is made of many compressed pieces (frames) in a row, and may be cut off at the end."""
    d, tail = zstd.ZstdDecompressor(), b''
    with open(path, 'rb') as f:
        while chunk := f.read(1 << 20):
            while chunk:
                tail += d.decompress(chunk)
                chunk = d.unused_data if d.eof else b''
                if d.eof: d = zstd.ZstdDecompressor()
            *lines, tail = tail.split(b'\n')
            yield from (l.decode() for l in lines)

pool = {s: collections.defaultdict(list) for s in SKILLS}
seen = 0
for line in rows(sys.argv[1]):
    p = line.split(',')
    if len(p) < 8 or p[0] == 'PuzzleId': continue
    seen += 1
    rating, rd, liked, plays, themes = int(p[3]), int(p[4]), int(p[5]), int(p[6]), p[7].split()
    # Well-tested and well-liked ones only. Easy puzzles are rarer, so the bar is a little lower there.
    easy = rating < 850
    if not (LOW <= rating < HIGH and rd <= (110 if easy else 90) and liked >= (75 if easy else 90) and plays >= (100 if easy else 1000)): continue
    moves = p[2].split(); mine = len(moves) // 2
    b = (rating - LOW) // STEP
    for skill, (wanted, longest) in SKILLS.items():
        hit = next((t for t in wanted if t in themes), None)
        if hit and mine <= longest and not (skill != 'mates' and any('mate' in t.lower() for t in themes)): pool[skill][b, hit].append([p[0], p[1], p[2], rating, hit])

random.seed(7); out, used = {}, set()
for skill, (wanted, _) in SKILLS.items():
    chosen = []
    for b in range((HIGH - LOW) // STEP):
        lists = [random.sample(l, len(l)) for t in wanted if (l := pool[skill][b, t])]
        n = 0
        while n < PER_BIN and any(lists):  # take turns between themes
            for l in lists:
                while l and l[-1][0] in used: l.pop()
                if l and n < PER_BIN: x = l.pop(); used.add(x[0]); chosen.append(x); n += 1
    out[skill] = sorted(chosen, key=lambda x: x[3])
os.makedirs('data', exist_ok=True)
with open('data/puzzles.json', 'w', encoding='utf-8', newline='\n') as f:
    f.write('{\n' + ',\n'.join(f'"{k}": [\n' + ',\n'.join(json.dumps(x, separators=(',', ':')) for x in v) + '\n]' for k, v in out.items()) + '\n}\n')
print(seen, 'puzzles looked at;', os.path.getsize('data/puzzles.json') // 1024, 'KB')
for k, v in out.items(): print(k, len(v), dict(collections.Counter(x[4] for x in v)), 'per 100 rating:', [sum(1 for x in v if (x[3] - LOW) // STEP == b) for b in range(13)])

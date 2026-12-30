"""Give the 30 unsold numbers away, game by game, once exactly 70 are sold.

    python scripts/draw_free.py

Every purchased square gets 3 free squares, each in a different game. Writes
data/free.json as {game: {free number: purchased number}}. Never redraws.
"""
import json, os, random, sys

DATA = os.path.join(os.path.dirname(__file__), '..', 'data')
load = lambda f: json.load(open(os.path.join(DATA, f), encoding='utf8'))
if load('free.json'):
    sys.exit('Already drawn, left alone')
names, games = load('names.json'), [g['id'] for g in load('games.json')['games']]
sold = [int(n) for n, who in names.items() if who]
free = [int(n) for n, who in names.items() if not who]
if len(sold) != 70:
    sys.exit(f'{len(sold)} squares are sold; the draw needs exactly 70')

rng = random.SystemRandom()
deal = [g for g in games for _ in free]  # 210 spots, 3 in a row per purchased square
rng.shuffle(deal)
hand = lambda i: deal[i // 3 * 3:i // 3 * 3 + 3]
while True:  # swap spots until nobody's square repeats a game
    bad = [i for i in range(len(deal)) if hand(i).count(deal[i]) > 1]
    if not bad:
        break
    i, j = rng.choice(bad), rng.randrange(len(deal))
    deal[i], deal[j] = deal[j], deal[i]

out = {}
for g in games:
    owners = [sold[i // 3] for i, x in enumerate(deal) if x == g]
    rng.shuffle(owners)
    out[g] = dict(zip(free, owners))
assert all(sorted(out[g]) == free and len(set(out[g].values())) == 30 for g in games)
assert all(sum(n in out[g].values() for g in games) == 3 for n in sold)
with open(os.path.join(DATA, 'free.json'), 'w', encoding='utf8', newline='\n') as f:
    f.write('{\n' + ',\n'.join(f' "{g}": {json.dumps(out[g])}' for g in games) + '\n}\n')
print('Drew 210 free squares, 3 for each of 70 purchased squares')

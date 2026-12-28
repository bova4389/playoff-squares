"""Draw the 0-9 score digits for one game, or all of them, after sign-ups close.

    python scripts/draw_digits.py fiesta
    python scripts/draw_digits.py all

A game that already has digits is never redrawn.
"""
import json, os, random, re, sys

PATH = os.path.join(os.path.dirname(__file__), '..', 'data', 'games.json')
data = json.load(open(PATH, encoding='utf8'))
want = sys.argv[1] if len(sys.argv) > 1 else ''
if want != 'all' and want not in [g['id'] for g in data['games']]:
    sys.exit('Name a game: ' + ', '.join(g['id'] for g in data['games']) + ', or all')

rng = random.SystemRandom()
for g in data['games']:
    if want not in ('all', g['id']):
        continue
    if g['digits']:
        print(g['name'], 'already drawn, left alone')
        continue
    g['digits'] = {side: rng.sample(range(10), 10) for side in ('home', 'away')}
    print(g['name'], g['digits'])

text = json.dumps(data, indent=1)
text = re.sub(r'\[\s+((?:\d+,\s+)*\d+)\s+\]', lambda m: '[' + re.sub(r'\s+', ' ', m[1]) + ']', text)
with open(PATH + '.tmp', 'w', encoding='utf8') as f:
    f.write(text + '\n')
os.replace(PATH + '.tmp', PATH)

# Playoff Squares

Seven College Football Playoff games, 100 squares at $45, 28 payouts ($100 for Q1, halftime, and Q3; $140 for the final, overtime included). Based on 69 sold squares; the other 31 are given away in each game.

- `data/names.json`: who has each number, 1 to 100. An empty name is an open square.
- `data/games.json`: games, teams, payouts, each board's number layout, and score digits.
- `data/free.json`: who gets each free number in each game, as `{game: {free number: purchased number}}`. Empty until drawn.
- `python scripts/draw_free.py`: gives each purchased square 3 free ones, in 3 different games. Needs exactly 70 sold. It never redraws.
- `python scripts/draw_digits.py all` (or one game, such as `fiesta`): draws the score digits. Run it only after sign-ups close. It never redraws a game.
- `node scripts/test_model.mjs`: checks the payout math against finished playoff games.

Never reshuffle a `layout` or change `digits` once people have seen them. Home team is across the top; away team is down the side. Semifinal and title teams fill in from ESPN. Raise the `?v=` values in `index.html` whenever the CSS or `app.js` changes.

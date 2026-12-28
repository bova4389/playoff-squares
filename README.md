# Playoff Squares

Seven College Football Playoff games, 100 squares at $45, 28 payouts ($145 for Q1, halftime, and Q3; $200 for the final, overtime included).

- `data/names.json`: who has each number, 1 to 100. An empty name is an open square.
- `data/games.json`: games, teams, payouts, each board's number layout, and score digits.
- `python scripts/draw_digits.py all` (or one game, such as `fiesta`): draws the score digits. Run it only after sign-ups close. It never redraws a game.
- `node scripts/test_model.mjs`: checks the payout math against finished playoff games.

Never reshuffle a `layout` or change `digits` once people have seen them. Home team is across the top; away team is down the side. Semifinal and title teams fill in from ESPN. Raise the `?v=` values in `index.html` whenever the CSS or `app.js` changes.

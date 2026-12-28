/* The squares math. No page code and no network calls live here, so it can be
   tested on its own (see scripts/test_model.mjs).

   Home team = across the top (columns). Away team = down the side (rows). */

export const PERIODS = [
  { key: 'Q1', label: '1st quarter' },
  { key: 'Q2', label: 'Halftime' },
  { key: 'Q3', label: '3rd quarter' },
  { key: 'F', label: 'Final' },
];

const num = (raw) => (raw == null || raw === '' || !Number.isFinite(Number(raw)) ? null : Number(raw));

/** Flatten one ESPN event into the few fields the site uses, or null. */
export function readEvent(ev) {
  const comp = ev?.competitions?.[0];
  const side = (which) => comp?.competitors?.find((c) => c.homeAway === which);
  const home = side('home');
  const away = side('away');
  if (!home || !away) return null;

  const type = ev.status?.type || {};
  const team = (c) => ({
    id: String(c.team?.id ?? ''),
    abbr: c.team?.abbreviation || 'TBD',
    school: c.team?.location || 'TBD',
    score: num(c.score),
    // Points scored IN each quarter, not the running total.
    line: (c.linescores || []).map((q) => num(q?.value)),
    record: c.records?.[0]?.summary || '',
  });

  return {
    id: String(ev.id),
    kickoff: ev.date,
    // A canceled or postponed game can also read as "post"; only a completed
    // game may ever pay the final.
    state: type.completed ? 'post' : type.state === 'in' ? 'in' : 'pre',
    period: ev.status?.period ?? 0,
    clock: ev.status?.displayClock || '',
    detail: type.shortDetail || type.detail || type.description || '',
    home: team(home),
    away: team(away),
  };
}

/** Has quarter n finished? ESPN keeps period at 2 all through halftime, so
 *  the status text has to be checked as well as the period number. */
export function quarterClosed(live, n) {
  if (!live || live.state === 'pre') return false;
  if (live.state === 'post' || live.period > n) return true;
  if (n === 2 && /half ?time/i.test(live.detail)) return true;
  const end = live.detail.match(/end of (\d)/i);
  return Boolean(end) && Number(end[1]) >= n;
}

function totalThrough(line, n) {
  const part = line.slice(0, n);
  if (part.length < n || part.some((p) => p == null)) return null;
  return part.reduce((a, b) => a + b, 0);
}

export function digitsReady(game) {
  const ok = (d) => Array.isArray(d) && d.length === 10 && new Set(d).size === 10
    && d.every((x) => Number.isInteger(x) && x >= 0 && x <= 9);
  return ok(game?.digits?.home) && ok(game?.digits?.away);
}

/** The square a pair of scores lands on: { row, col, number }, or null. */
export function squareFor(game, homeScore, awayScore) {
  if (!digitsReady(game) || homeScore == null || awayScore == null) return null;
  const col = game.digits.home.indexOf(homeScore % 10);
  const row = game.digits.away.indexOf(awayScore % 10);
  return { row, col, number: game.layout[row][col] };
}

/** The four payouts for one game, settled or not. The final uses the score the
 *  game ended on, overtime included. */
export function gradeGame(game, live, payouts) {
  return PERIODS.map((p, i) => {
    const last = p.key === 'F';
    const closed = last ? live?.state === 'post' : quarterClosed(live, i + 1);
    const home = !closed ? null : last ? live.home.score : totalThrough(live.home.line, i + 1);
    const away = !closed ? null : last ? live.away.score : totalThrough(live.away.line, i + 1);
    return { ...p, amount: payouts[p.key], closed, home, away, square: squareFor(game, home, away) };
  });
}

/** Where the score sits right now, during a live game only. */
export function liveSquare(game, live) {
  return live?.state === 'in' ? squareFor(game, live.home.score, live.away.score) : null;
}

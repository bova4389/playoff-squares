/* Checks the payout math against finished 2026 playoff games on ESPN.
   Run: node scripts/test_model.mjs */
import assert from 'node:assert/strict';
import { readEvent, gradeGame, liveSquare } from '../js/model.js';

const pay = { Q1: 145, Q2: 145, Q3: 145, F: 200 };
const straight = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const game = {
  digits: { home: straight, away: straight },
  layout: straight.map((r) => straight.map((c) => r * 10 + c + 1)), // number = away*10 + home + 1
};
const url = 'https://site.web.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?groups=80&dates=';
let real = 0;
let overtime = false;
for (const d of ['20261218', '20261219']) {
  for (const ev of (await (await fetch(url + d)).json()).events) {
    const s = readEvent(ev);
    if (s.state !== 'post') continue;
    const g = gradeGame(game, s, pay);
    let h = 0, a = 0;
    for (let q = 0; q < 3; q++) {
      h += s.home.line[q]; a += s.away.line[q];
      assert.equal(g[q].square.number, (a % 10) * 10 + (h % 10) + 1);
    }
    assert.equal(g[3].square.number, (s.away.score % 10) * 10 + (s.home.score % 10) + 1);
    assert.equal(s.home.line.reduce((x, y) => x + y), s.home.score);
    if (s.home.line.length > 4) overtime = true;
    real++;
  }
}
assert.ok(real > 2 && overtime);

const ev = (period, state, shortDetail, hl, al, completed = false) => ({ id: 1, status: { period, type: { state, completed, shortDetail } },
  competitions: [{ competitors: [['home', hl], ['away', al]].map(([homeAway, l]) => ({ homeAway, team: {}, score: String(l.reduce((x, y) => x + y, 0)), linescores: l.map((value) => ({ value })) })) }] });
const closed = (e) => gradeGame(game, readEvent(e), pay).map((p) => (p.square ? 1 : 0)).join('');
assert.equal(closed(ev(1, 'pre', '7:30 PM', [], [])), '0000');
assert.equal(closed(ev(1, 'in', '8:42 - 1st', [7], [3])), '0000');
assert.equal(closed(ev(1, 'in', 'End of 1st', [7], [3])), '1000');
assert.equal(closed(ev(2, 'in', 'Halftime', [7, 0], [3, 7])), '1100');
assert.equal(closed(ev(4, 'in', '0:12 - 4th', [7, 0, 3, 0], [3, 7, 0, 0])), '1110');
assert.equal(closed(ev(5, 'in', 'OT', [7, 0, 3, 0], [3, 7, 0, 0])), '1110');
assert.equal(closed(ev(4, 'post', 'Final', [7, 0, 3, 0], [3, 7, 0, 7], true)), '1111');
assert.equal(closed(ev(0, 'post', 'Canceled', [], [])), '0000');
assert.equal(liveSquare(game, readEvent(ev(2, 'in', '5:00 - 2nd', [7, 7], [3]))).number, 35);
assert.equal(gradeGame({ ...game, digits: null }, readEvent(ev(4, 'post', 'Final', [7, 0, 3, 0], [3, 7, 0, 7], true)), pay).filter((p) => p.square).length, 0);
console.log(`All checks passed, including ${real} finished playoff games and an overtime game.`);

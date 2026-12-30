/* The page: loads the boards, asks ESPN for scores, and draws the tabs. */
import { PERIODS, readEvent, digitsReady, gradeGame, liveSquare } from './model.js';

const ESPN = 'https://site.web.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard';
const POLL_MS = 20000;               // how often to check during a game
const EARLY_MS = 10 * 60 * 1000;     // start checking 10 minutes before kickoff
const HOLD_MS = 12 * 60 * 60 * 1000; // keep a finished game as the opening tab this long

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const money = (n) => `$${n.toLocaleString('en-US')}`;
const when = (iso, opts) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', ...opts });
const dayOf = (iso) => when(iso, { weekday: 'short', month: 'short', day: 'numeric' });
const timeOf = (iso) => `${when(iso, { hour: 'numeric', minute: '2-digit' })} ET`;

let data;            // data/games.json
let names;           // data/names.json: { "1": "Name", ... }
let free;            // data/free.json: { game id: { free number: purchased number } }
let view;            // the open tab
let checkedAt = null;
let failed = false;
const live = new Map(); // game id -> latest score

/* ---------- Loading ---------- */

async function loadJson(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

async function loadScores(dates) {
  const results = await Promise.allSettled([...new Set(dates)].map(async (d) => {
    const res = await fetch(`${ESPN}?dates=${d}&groups=80`, { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    for (const ev of (await res.json()).events || []) {
      const game = data.games.find((g) => g.espnId === String(ev.id));
      const read = game && readEvent(ev);
      if (read) live.set(game.id, read);
    }
  }));
  failed = results.some((r) => r.status === 'rejected');
  if (results.some((r) => r.status === 'fulfilled')) checkedAt = new Date();
}

/** A result saved in games.json wins over ESPN, so finished games are permanent. */
const scoreOf = (g) => g.result || live.get(g.id) || null;

/** Games that are being played, or are about to start. */
const activeGames = () => data.games.filter((g) => {
  const s = scoreOf(g);
  if (s?.state === 'post') return false;
  if (s?.state === 'in') return true;
  const since = Date.now() - new Date(s?.kickoff || g.kickoff);
  return since > -EARLY_MS && since < HOLD_MS;
});

let timer;
async function poll() {
  clearTimeout(timer);
  if (document.hidden) return;
  const active = activeGames();
  if (active.length) {
    await loadScores(active.map((g) => g.espnDate));
    render();
  }
  clearTimeout(timer);
  timer = setTimeout(poll, POLL_MS);
}

/* ---------- Lookups ---------- */

function teamFor(g, side) {
  const fromFeed = scoreOf(g)?.[side];
  const id = g[side] || (Number(fromFeed?.id) > 0 ? fromFeed.id : null);
  const known = id && data.teams[id];
  if (known) return { ...known, logo: `assets/teams/${id}.png`, record: fromFeed?.record || '' };
  return { abbr: 'TBD', school: 'TBD', nick: g[`${side}From`] || '', color: '#5A5F66', ink: '#FFFFFF', logo: '', record: '' };
}

/** Who has a number. Free squares have a different owner in each game. */
const nameOf = (n, g) => names[n] || (g && names[free[g.id]?.[n]]) || '';
const freeDrawn = () => Object.keys(free).length > 0;
const query = () => $('find').value.trim().toLowerCase();
function isMatch(n, g, q = query()) {
  if (!q) return false;
  return /^#?\d+$/.test(q) ? Number(q.replace('#', '')) === n : nameOf(n, g).toLowerCase().includes(q);
}
const ownerHtml = (n, g) => (nameOf(n, g) ? esc(nameOf(n, g)) : 'Open square');

/* Links out to ESPN. They open in a new tab so the board stays put. */
const ESPN_SITE = 'https://www.espn.com/college-football';
function espnLinks(g) {
  const score = g ? `${ESPN_SITE}/game/_/gameId/${g.espnId}` : `${ESPN_SITE}/scoreboard`;
  const link = (url, text) => `<a href="${url}" target="_blank" rel="noopener">${text}<span aria-hidden="true"> \u2197</span></a>`;
  return `<div class="links">${link(score, g ? 'Live score on ESPN' : 'Live scores on ESPN')}${link(`${ESPN_SITE}/playoff-bracket`, 'Bracket on ESPN')}</div>`;
}

/* ---------- Game tab ---------- */

function teamPanel(g, side) {
  const t = teamFor(g, side);
  const s = scoreOf(g);
  const score = s && s.state !== 'pre' ? s[side].score : '';
  return `<div class="team" style="--team:${t.color};--team-ink:${t.ink}">
    <div class="mark">${t.logo ? `<img src="${t.logo}" alt="">` : '<span>TBD</span>'}</div>
    <div class="who"><strong>${t.seed ? `<small>${t.seed}</small> ` : ''}${esc(t.school)}</strong>
      <span>${esc(t.nick)}${t.record ? ` (${esc(t.record)})` : ''}</span></div>
    <b class="score">${score ?? ''}</b>
  </div>`;
}

function statusHtml(g) {
  const s = scoreOf(g);
  if (s?.state === 'post') return `<b>${esc(s.detail || 'Final')}</b>`;
  if (s?.state === 'in') return `<b class="is-live">Live</b><span>${esc(s.detail)}</span>`;
  const kick = s?.kickoff || g.kickoff;
  return `<b>${timeOf(kick)}</b><span>${dayOf(kick)}</span>`;
}

function boardHtml(g, grades) {
  const home = teamFor(g, 'home');
  const away = teamFor(g, 'away');
  const ready = digitsReady(g);
  const now = liveSquare(g, scoreOf(g));
  const q = query();
  const wins = {};
  for (const p of grades) if (p.square) (wins[p.square.number] ||= []).push(p.key);
  const hasNames = Object.values(names).some(Boolean);
  const label = (t) => `${t.logo ? `<img src="${t.logo}" alt="">` : ''}<span>${esc(t.school)}</span>`;

  const rows = g.layout.map((row, r) => `<tr>
    ${r === 0 ? `<td class="side" rowspan="10"><div>${label(away)}</div></td>` : ''}
    <th scope="row" class="digit away">${ready ? g.digits.away[r] : '?'}</th>
    ${row.map((n) => {
      const cls = [wins[n] && 'won', now?.number === n && 'now', isMatch(n, g, q) && 'found', !names[n] && 'open'].filter(Boolean).join(' ');
      return `<td class="sq ${cls}"><i>${n}${!names[n] && nameOf(n, g) ? ' <b>FREE</b>' : ''}</i>${nameOf(n, g) ? `<span>${esc(nameOf(n, g))}</span>` : ''}${wins[n] ? `<em>${wins[n].join(' ')}</em>` : ''}</td>`;
    }).join('')}</tr>`).join('');

  return `<div class="board-scroll" id="board-scroll" tabindex="0" role="region" aria-label="${esc(g.name)} squares board">
    <table class="board ${hasNames ? 'named' : 'numbers'}" style="--home:${home.color};--home-ink:${home.ink};--away:${away.color};--away-ink:${away.ink}">
      <thead>
        <tr><td class="corner" colspan="2" rowspan="2"></td><th class="top" colspan="10"><div>${label(home)}</div></th></tr>
        <tr>${Array.from({ length: 10 }, (_, c) => `<th scope="col" class="digit home">${ready ? g.digits.home[c] : '?'}</th>`).join('')}</tr>
      </thead><tbody>${rows}</tbody></table></div>`;
}

function gameHtml(g) {
  const s = scoreOf(g);
  const grades = gradeGame(g, s, data.payouts);
  const home = teamFor(g, 'home');
  const away = teamFor(g, 'away');
  const kick = s?.kickoff || g.kickoff;

  return `<section class="hero"><div class="wrap">
      <div class="bowl">
        <div class="bowl-logo"><img src="assets/bowls/${g.id}.png" alt="${esc(g.name)} logo"></div>
        <div><h2>${esc(g.name)}</h2>
          <p>${g.round === 'Championship' ? 'College Football Playoff' : `Playoff ${g.round.toLowerCase()}`}</p>
          <p>${dayOf(kick)}, ${timeOf(kick)}</p>
          <p><strong>${esc(g.tv)}</strong></p>
          <p>${esc(g.venue)}</p></div>
      </div>
      <div><div class="matchup">${teamPanel(g, 'away')}<div class="status">${statusHtml(g)}</div>${teamPanel(g, 'home')}</div>${espnLinks(g)}</div>
    </div></section>
    <div class="wrap">
      <p class="note">${digitsReady(g)
        ? `Match the last digit of ${esc(home.school)}'s score across the top with the last digit of ${esc(away.school)}'s score down the side.`
        : 'The score digits show as question marks until they are drawn before kickoff, so every number has the same chance.'}</p>
      ${boardHtml(g, grades)}
      <ul class="key"><li><i class="k-won"></i>Won a payout</li><li><i class="k-now"></i>Score right now</li><li><i class="k-found"></i>Your search</li></ul>
      <h3>Payouts for this game</h3>
      <div class="pays">${grades.map((p) => `<div class="pay ${p.square ? 'done' : ''}">
        <span>${p.label}</span><b>${money(p.amount)}</b>
        <p>${p.square ? `<strong>${ownerHtml(p.square.number, g)}</strong> #${p.square.number}` : 'Not decided yet'}</p>
        <p>${p.home != null ? `${esc(away.abbr)} ${p.away}, ${esc(home.abbr)} ${p.home}` : '&nbsp;'}</p></div>`).join('')}</div>
    </div>`;
}

/* ---------- Payouts tab ---------- */

function payoutsHtml() {
  const all = data.games.map((g) => ({ g, grades: gradeGame(g, scoreOf(g), data.payouts) }));
  const won = all.flatMap(({ g, grades }) => grades.map((p) => ({ ...p, g }))).filter((p) => p.square);
  const paid = won.reduce((a, p) => a + p.amount, 0);
  const total = all.flatMap(({ grades }) => grades).reduce((a, p) => a + p.amount, 0);

  // Group by name so someone with two squares gets one line. Unsold squares
  // stay separate, by number.
  const people = new Map();
  for (const p of won) {
    const n = p.square.number;
    const key = nameOf(n, p.g) || `Open square #${n}`;
    const row = people.get(key) || { wins: 0, amount: 0 };
    row.wins += 1;
    row.amount += p.amount;
    people.set(key, row);
  }
  const ranked = [...people].sort((a, b) => b[1].amount - a[1].amount || a[0].localeCompare(b[0]));
  const q = query();

  return `<section class="hero"><div class="wrap totals">
      <div><h2>Payouts</h2><p>${money(data.price)} a square covers all seven games.</p>${espnLinks()}</div>
      <div><b>${money(paid)}</b><span>won so far</span></div>
      <div><b>${money(total - paid)}</b><span>still to win</span></div>
    </div></section>
    <div class="wrap">
      <h3>Winners by game</h3>
      <div class="ledger">
        <div class="lrow lhead"><span>Game</span>${PERIODS.map((p) => `<span>${p.label}<br>${money(data.payouts[p.key])}</span>`).join('')}</div>
        ${all.map(({ g, grades }) => `<div class="lrow" data-bowl="${g.id}">
          <a class="lgame" href="#${g.id}"><strong>${esc(g.name)}</strong><span>${esc(teamFor(g, 'away').school)} vs. ${esc(teamFor(g, 'home').school)}</span></a>
          ${grades.map((p) => `<div class="lcell ${p.square ? 'done' : ''} ${p.square && isMatch(p.square.number, g, q) ? 'found' : ''}"><small>${p.label}</small>
            ${p.square ? `<strong>${ownerHtml(p.square.number, g)}</strong><span>#${p.square.number}, ${money(p.amount)}</span>` : `<span class="wait">${money(p.amount)}</span>`}</div>`).join('')}
        </div>`).join('')}
      </div>
      <h3>Total won</h3>
      ${ranked.length ? `<table class="rank"><thead><tr><th>Name</th><th>Payouts</th><th>Total</th></tr></thead><tbody>${ranked.map(([name, r]) =>
        `<tr class="${q && name.toLowerCase().includes(q) ? 'found' : ''}"><td>${esc(name)}</td><td>${r.wins}</td><td>${money(r.amount)}</td></tr>`).join('')}</tbody></table>`
        : '<p class="note">Winners show up here as each quarter ends, starting with the Fiesta Bowl.</p>'}
      <p class="note"><a href="#rules">See the rules, all 100 numbers, and the free squares</a></p>
    </div>`;
}

/* ---------- Rules tab ---------- */

const shortName = (g) => (g.id === 'title' ? 'Championship' : g.name.replace(' Bowl', ''));

function rulesHtml() {
  const all = Array.from({ length: 100 }, (_, i) => i + 1);
  const q = query();
  const drawn = freeDrawn();
  const taken = all.filter((n) => names[n]).length;
  const pay = data.payouts;
  const spots = (100 - taken) * data.games.length;
  const each = Math.floor(spots / taken);
  const extra = spots % taken;

  // One entry per name: the numbers they bought and the free squares they got.
  const people = new Map();
  for (const n of all) {
    if (!names[n]) continue;
    if (!people.has(names[n])) people.set(names[n], { bought: [], free: [] });
    people.get(names[n]).bought.push(n);
  }
  for (const g of data.games) {
    for (const [n, from] of Object.entries(free[g.id] || {})) people.get(names[from])?.free.push({ g, n: Number(n) });
  }
  const list = [...people].sort((a, b) => a[0].localeCompare(b[0]));
  const hit = (name, p) => q && (name.toLowerCase().includes(q) || p.bought.some((n) => isMatch(n, null, q)));

  return `<section class="hero"><div class="wrap totals">
      <div><h2>Rules</h2><p>${money(data.price)} a square covers all seven games.</p></div>
      <div><b>${money(pay.Q1)}</b><span>1st quarter, halftime, and 3rd quarter</span></div>
      <div><b>${money(pay.F)}</b><span>final score</span></div>
    </div></section>
    <div class="wrap">
      <h3>How to win</h3>
      <ul class="rules">
        <li>You keep your number for all seven games. It lands in a different spot on every board.</li>
        <li>Each board has the home team's score digits across the top and the away team's down the side.</li>
        <li>At the end of the 1st quarter, halftime, the end of the 3rd quarter, and the end of the game, take the last digit of each team's score. The square where those two digits meet wins.</li>
        <li>For example, if the home team leads 17 to 10, find 7 across the top and 0 down the side.</li>
        <li>Each game pays ${money(pay.Q1)} for the 1st quarter, ${money(pay.Q2)} at halftime, ${money(pay.Q3)} for the 3rd quarter, and ${money(pay.F)} for the final. That's 28 payouts across the seven games.</li>
        <li>The final payout goes by the final score, including overtime, not the score at the end of the 4th quarter.</li>
        <li>Every game gets its own random draw of score digits before kickoff.</li>
      </ul>
      <h3>All 100 numbers</h3>
      <p class="note">${taken} purchased, ${100 - taken} ${drawn ? 'FREE' : 'open'}.</p>
      <ol class="people">${all.map((n) =>
        `<li class="${names[n] ? 'taken' : ''} ${isMatch(n, null, q) ? 'found' : ''}"><b>${n}</b><span>${names[n] ? esc(names[n]) : drawn ? 'FREE' : 'Open'}</span></li>`).join('')}</ol>
      <h3>How the free squares work</h3>
      <ul class="rules">
        <li>${taken} squares are purchased, and the other ${100 - taken} are given away as FREE squares.</li>
        <li>${100 - taken} free squares on each of 7 boards makes ${spots} free squares.</li>
        <li>${extra ? `Split across ${taken} purchased squares, that's at least ${each} FREE squares for every square you bought. The ${extra} left over go to ${extra} purchased squares picked at random, one each.`
          : `Split across ${taken} purchased squares, that's exactly ${each} FREE squares for every square you bought.`}</li>
        <li>They're handed out at random. A purchased square never gets two free squares in the same game.</li>
        <li>A free square counts only in the game it was given for, and it pays the same as a purchased one.</li>
      </ul>
      <h3>Who got which free squares</h3>
      ${drawn ? `<ul class="freebies">${list.map(([name, p]) => `<li class="${hit(name, p) ? 'found' : ''}">
        <div><strong>${esc(name)}</strong><span>Bought ${p.bought.map((n) => `#${n}`).join(', ')}</span></div>
        <p>${p.free.map(({ g, n }) => `<a href="#${g.id}" data-bowl="${g.id}">${esc(shortName(g))} <b>#${n}</b></a>`).join('')}</p></li>`).join('')}</ul>`
        : '<p class="note">The free squares are drawn when sign-ups close, before the first kickoff. Every name and free square will be listed here.</p>'}
    </div>`;
}

/* ---------- Page ---------- */

function openingTab() {
  const next = data.games.find((g) => scoreOf(g)?.state !== 'post' || Date.now() - new Date(g.kickoff) < HOLD_MS);
  return next ? next.id : 'payouts';
}

const fromHash = () => {
  const id = location.hash.slice(1);
  return id === 'payouts' || id === 'rules' || data.games.some((g) => g.id === id) ? id : null;
};

function render() {
  const old = $('board-scroll');
  const keep = old && old.dataset.view === view ? old.scrollLeft : 0;
  document.body.dataset.bowl = view;
  const g = data.games.find((x) => x.id === view);
  $('main').innerHTML = g ? gameHtml(g) : view === 'rules' ? rulesHtml() : payoutsHtml();
  const board = $('board-scroll');
  if (board) { board.dataset.view = view; board.scrollLeft = keep; }

  for (const a of $('tabs').children) {
    const id = a.hash.slice(1);
    if (id === view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    const game = data.games.find((x) => x.id === id);
    a.classList.toggle('live', Boolean(game) && scoreOf(game)?.state === 'in');
  }
  $('fresh').textContent = failed
    ? 'Scores are not loading right now. Trying again.'
    : checkedAt ? `Scores checked at ${checkedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : '';
}

function show(id) {
  const changed = id !== view;
  view = id;
  render();
  const tab = $('tabs').querySelector('[aria-current]');
  if (tab) $('tabs').scrollLeft = tab.offsetLeft - ($('tabs').clientWidth - tab.offsetWidth) / 2;
  if (changed) scrollTo(0, 0);
}

async function start() {
  try {
    [data, names, free] = await Promise.all(['games', 'names', 'free'].map((f) => loadJson(`data/${f}.json`)));
  } catch {
    $('main').innerHTML = '<div class="wrap"><p class="note">The boards did not load. Check your connection and refresh the page.</p></div>';
    return;
  }
  $('tabs').innerHTML = `<a href="#payouts" data-bowl="payouts">Payouts</a><a href="#rules" data-bowl="rules">Rules</a>${data.games.map((g) =>
    `<a href="#${g.id}" data-bowl="${g.id}">${esc(shortName(g))}</a>`).join('')}`;
  try { $('find').value = localStorage.getItem('cfp-find') || ''; } catch { /* private browsing */ }

  show(fromHash() || openingTab());
  await loadScores(data.games.filter((g) => !g.result).map((g) => g.espnDate));
  show(fromHash() || openingTab());

  addEventListener('hashchange', () => show(fromHash() || openingTab()));
  $('find').addEventListener('input', () => {
    try { localStorage.setItem('cfp-find', $('find').value); } catch { /* private browsing */ }
    render();
  });
  document.addEventListener('visibilitychange', poll);
  timer = setTimeout(poll, POLL_MS);
}

start();

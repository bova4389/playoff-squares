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

const nameOf = (n) => names[n] || '';
const query = () => $('find').value.trim().toLowerCase();
function isMatch(n, q = query()) {
  if (!q) return false;
  return /^#?\d+$/.test(q) ? Number(q.replace('#', '')) === n : nameOf(n).toLowerCase().includes(q);
}
const ownerHtml = (n) => (nameOf(n) ? esc(nameOf(n)) : 'Open square');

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
      const cls = [wins[n] && 'won', now?.number === n && 'now', isMatch(n, q) && 'found', !nameOf(n) && 'open'].filter(Boolean).join(' ');
      return `<td class="sq ${cls}"><i>${n}</i>${nameOf(n) ? `<span>${esc(nameOf(n))}</span>` : ''}${wins[n] ? `<em>${wins[n].join(' ')}</em>` : ''}</td>`;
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
        <p>${p.square ? `<strong>${ownerHtml(p.square.number)}</strong> #${p.square.number}` : 'Not decided yet'}</p>
        <p>${p.home != null ? `${esc(away.abbr)} ${p.away}, ${esc(home.abbr)} ${p.home}` : '&nbsp;'}</p></div>`).join('')}</div>
    </div>`;
}

/* ---------- Payouts tab ---------- */

function payoutsHtml() {
  const all = data.games.map((g) => ({ g, grades: gradeGame(g, scoreOf(g), data.payouts) }));
  const won = all.flatMap(({ grades }) => grades).filter((p) => p.square);
  const paid = won.reduce((a, p) => a + p.amount, 0);
  const total = all.flatMap(({ grades }) => grades).reduce((a, p) => a + p.amount, 0);

  // Group by name so someone with two squares gets one line. Unsold squares
  // stay separate, by number.
  const people = new Map();
  for (const p of won) {
    const n = p.square.number;
    const key = nameOf(n) || `Open square #${n}`;
    const row = people.get(key) || { wins: 0, amount: 0 };
    row.wins += 1;
    row.amount += p.amount;
    people.set(key, row);
  }
  const ranked = [...people].sort((a, b) => b[1].amount - a[1].amount || a[0].localeCompare(b[0]));
  const taken = Object.values(names).filter(Boolean).length;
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
          ${grades.map((p) => `<div class="lcell ${p.square ? 'done' : ''} ${p.square && isMatch(p.square.number, q) ? 'found' : ''}"><small>${p.label}</small>
            ${p.square ? `<strong>${ownerHtml(p.square.number)}</strong><span>#${p.square.number}, ${money(p.amount)}</span>` : `<span class="wait">${money(p.amount)}</span>`}</div>`).join('')}
        </div>`).join('')}
      </div>
      <h3>Total won</h3>
      ${ranked.length ? `<table class="rank"><thead><tr><th>Name</th><th>Payouts</th><th>Total</th></tr></thead><tbody>${ranked.map(([name, r]) =>
        `<tr class="${q && name.toLowerCase().includes(q) ? 'found' : ''}"><td>${esc(name)}</td><td>${r.wins}</td><td>${money(r.amount)}</td></tr>`).join('')}</tbody></table>`
        : '<p class="note">Winners show up here as each quarter ends, starting with the Fiesta Bowl.</p>'}
      <h3>Who has which number</h3>
      <p class="note">${taken} taken, ${100 - taken} open. You keep your number for all seven games, and it lands in a different spot on every board.</p>
      <ol class="people">${Array.from({ length: 100 }, (_, i) => i + 1).map((n) =>
        `<li class="${nameOf(n) ? 'taken' : ''} ${isMatch(n, q) ? 'found' : ''}"><b>${n}</b><span>${nameOf(n) ? esc(nameOf(n)) : 'Open'}</span></li>`).join('')}</ol>
      <h3>How it works</h3>
      <ul class="rules">
        <li>Each game pays ${money(data.payouts.Q1)} at the end of the 1st quarter, at halftime, and at the end of the 3rd quarter, and ${money(data.payouts.F)} on the final score.</li>
        <li>The final payout includes overtime.</li>
        <li>Every game gets its own draw of score digits, so your odds start fresh each time.</li>
      </ul>
    </div>`;
}

/* ---------- Page ---------- */

function openingTab() {
  const next = data.games.find((g) => scoreOf(g)?.state !== 'post' || Date.now() - new Date(g.kickoff) < HOLD_MS);
  return next ? next.id : 'payouts';
}

const fromHash = () => {
  const id = location.hash.slice(1);
  return id === 'payouts' || data.games.some((g) => g.id === id) ? id : null;
};

function render() {
  const old = $('board-scroll');
  const keep = old && old.dataset.view === view ? old.scrollLeft : 0;
  document.body.dataset.bowl = view;
  const g = data.games.find((x) => x.id === view);
  $('main').innerHTML = g ? gameHtml(g) : payoutsHtml();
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
    [data, names] = await Promise.all([loadJson('data/games.json'), loadJson('data/names.json')]);
  } catch {
    $('main').innerHTML = '<div class="wrap"><p class="note">The boards did not load. Check your connection and refresh the page.</p></div>';
    return;
  }
  $('tabs').innerHTML = `<a href="#payouts" data-bowl="payouts">Payouts</a>${data.games.map((g) =>
    `<a href="#${g.id}" data-bowl="${g.id}">${esc(g.id === 'title' ? 'Championship' : g.name.replace(' Bowl', ''))}</a>`).join('')}`;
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

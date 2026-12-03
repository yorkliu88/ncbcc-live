// NCBCC live scoreboard for players and parents. A plain page on GitHub Pages: it reads
// data/live.json (sent by the event laptop about once a minute when scores change) and
// shows each division's standings and ties. View only. No build step: edit and push.

const STATUS = { upcoming: 'Upcoming', starting: 'Starting soon', playing: 'In progress', complete: 'Complete' };
export const statusLabel = (s) => STATUS[s] ?? s;

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
const signed = (n) => (n > 0 ? `+${n}` : String(n));

/** "just now", "2 min ago", "2 h ago". */
export function ago(iso, now = Date.now()) {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}

// The count in the corner, from a free counter service (Abacus), whether the scoreboard is
// opened directly or shown inside the club's site: views count once per browser tab; hits
// count every time the page is opened (reloads too).
const COUNTER = 'https://abacus.jasoncameron.dev';
const fmt = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
export const viewsText = ({ views, hits }) => `👁 ${fmt(views, 'view', 'views')}${hits === null || hits === undefined ? '' : ` · ${fmt(hits, 'hit', 'hits')}`}`;
/**
 * Counts this opening of the page (`opened`: a view the first time in this tab, and a hit) or,
 * on the minute refresh, just reads the numbers. Null if the service is down.
 */
export async function countView({ fetcher = fetch, session, ns, opened }) {
  try {
    const counted = session.getItem('ncbcc_counted') === ns;
    const value = (verb, name) => fetcher(`${COUNTER}/${verb}/${ns}/${name}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (typeof j?.value === 'number' ? j.value : null), () => null);
    const views = await value(counted ? 'get' : 'hit', 'views');
    const hits = await value(opened ? 'hit' : 'get', 'hits');
    if (views === null) return null;
    if (!counted) session.setItem('ncbcc_counted', ns);
    return { views, hits };
  } catch {
    return null;
  }
}

const tieKey = (division, t) => `${division}|${t.round}|${t.teamA}|${t.teamB}`;

function standingsHtml(d) {
  if (!d.standings.length) return '';
  const rows = d.standings.map((r) => `
      <tr><td class="rank">${r.rank}</td><td class="team">${escapeHtml(r.team)}${r.drawLots ? '<div class="lots">⚖ Level on every tiebreaker: draw lots</div>' : ''}</td>
      <td>${r.tiesWon}–${r.tiesLost}</td><td>${r.matchesWon}–${r.matchesLost}</td><td>${signed(r.setDiff)}</td><td>${signed(r.pointDiff)}</td></tr>`).join('');
  return `
    <section aria-labelledby="st"><h2 id="st" class="title">Standings · ${escapeHtml(d.name)}</h2>
      <div class="card"><table class="standings"><thead><tr><th>#</th><th>Team</th><th>Ties</th><th>Matches</th><th>Sets ±</th><th>Points ±</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
      <p class="note">Counts finished ties only. Ranked by ties won, then head-to-head (two teams level), then match difference, then set difference, then points difference, then drawing lots.</p>
    </section>`;
}

function matchHtml(m) {
  // The winner is bold with a green dot next to the middle, as on the app's scoresheet.
  const dot = '<span class="dot" aria-label="won">●</span>';
  const side = (names, won, which) => {
    const list = `<span class="names">${names.map((n) => `<span class="name">${escapeHtml(n)}</span>`).join(' ')}</span>`;
    return `<span class="side ${which}${won ? ' won' : ''}">${won && which === 'b' ? `${dot} ` : ''}${list}${won && which === 'a' ? ` ${dot}` : ''}</span>`;
  };
  const games = m.games.map(([a, b]) => `<span class="game">${a > b ? `<b>${a}</b>` : a}–${b > a ? `<b>${b}</b>` : b}</span>`).join(' ');
  const state = m.ended ? m.ended : m.winner ? '' : m.games.length ? 'In progress' : 'Not started';
  return `<li><span class="no">${m.no}</span> <abbr class="code" title="${escapeHtml(m.event)}">${m.code}</abbr>
    ${side(m.a, m.winner === 'A', 'a')} <span class="vs">–</span> ${side(m.b, m.winner === 'B', 'b')}
    <span class="games">${games}${state ? ` <span class="state">${state}</span>` : ''}</span></li>`;
}

/** Whether a tie's matches show: as someone set it, or open while it's being played. */
const isOpenTie = (division, t, open) => { const key = tieKey(division, t); return open.has(key) ? open.get(key) : t.status === 'playing'; };

function tieHtml(division, t, open) {
  const key = tieKey(division, t);
  const isOpen = isOpenTie(division, t, open);
  const body = !isOpen ? '' : t.matches
    ? `<ol class="matches">${t.matches.map(matchHtml).join('')}</ol>`
    : `<p class="note pad">Lineups show once both teams' lineups are in.</p>`;
  return `
    <div class="card tie" data-testid="tie">
      <button class="tie-head" data-tie="${escapeHtml(key)}" aria-expanded="${isOpen}">
        <span class="round">R${t.round} · </span><span class="teams">${escapeHtml(t.teamA)} <b class="score">${t.aWins}–${t.bWins}</b> ${escapeHtml(t.teamB)}</span><span class="chip ${t.status}">${statusLabel(t.status)}</span><span class="chev" aria-hidden="true">▾</span>
      </button>${body}
    </div>`;
}

/** The whole page body for one division. `open` maps tie keys someone opened or closed. */
export function renderPage(snapshot, { division, open = new Map(), now = Date.now() }) {
  const d = snapshot.divisions.find((x) => x.name === division) ?? snapshot.divisions[0];
  const when = new Date(snapshot.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const divs = snapshot.divisions.map((x) => `<button data-div="${escapeHtml(x.name)}" aria-pressed="${x.name === d?.name}">${escapeHtml(x.name)}</button>`).join('');
  if (!d) return '<p class="note">The scoreboard will show here once the event starts.</p>';
  const rounds = [...new Set(d.ties.map((t) => t.round))].sort((a, b) => a - b);
  const allOpen = d.ties.length > 0 && d.ties.every((t) => isOpenTie(d.name, t, open));
  const allButton = d.ties.length ? `<button class="all" data-all="${allOpen ? 'close' : 'open'}">${allOpen ? 'Collapse all' : 'Expand all'}</button>` : '';
  const ties = rounds.length
    ? rounds.map((r) => `<h3 class="title small">Round ${r}</h3>${d.ties.filter((t) => t.round === r).map((t) => tieHtml(d.name, t, open)).join('')}`).join('')
    : '<p class="note">The schedule will show here soon.</p>';
  return `
    <p class="updated" data-testid="updated">Updated ${when} · ${ago(snapshot.updatedAt, now)}</p>
    <nav class="divs" aria-label="Divisions">${divs}</nav>
    ${standingsHtml(d)}
    <section aria-labelledby="ties"><div class="ties-head"><h2 id="ties" class="title">Ties</h2>${allButton}</div>${ties}</section>`;
}

/** In the browser: load the data, refresh it every 30 seconds, and answer taps. */
function start() {
  const app = document.getElementById('app');
  const state = { snapshot: null, division: decodeURIComponent(location.hash.slice(1)) || localStorage.getItem('ncbcc_division') || '', open: new Map(), failed: false };
  const draw = () => {
    if (!state.snapshot) return;
    app.innerHTML = renderPage(state.snapshot, { division: state.division, open: state.open }) + (state.failed ? '<p class="note">Couldn\'t refresh just now; trying again.</p>' : '');
  };
  const load = async () => {
    try {
      const r = await fetch(`data/live.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      state.snapshot = await r.json();
      state.failed = false;
      if (!state.snapshot.divisions.some((d) => d.name === state.division)) state.division = state.snapshot.divisions[0]?.name ?? '';
    } catch {
      state.failed = true;
      if (!state.snapshot) app.innerHTML = '<p class="note">Couldn\'t load the scores. Check your connection; trying again.</p>';
    }
    draw();
  };
  app.addEventListener('click', (e) => {
    const div = e.target.closest('[data-div]');
    if (div) {
      state.division = div.dataset.div;
      localStorage.setItem('ncbcc_division', state.division);
      history.replaceState(null, '', `#${encodeURIComponent(state.division)}`);
      window.gtag?.('event', 'select_division', { division: state.division });
      draw();
      return;
    }
    const all = e.target.closest('[data-all]');
    if (all) {
      const d = state.snapshot.divisions.find((x) => x.name === state.division);
      for (const t of d?.ties ?? []) state.open.set(tieKey(d.name, t), all.dataset.all === 'open');
      draw();
      return;
    }
    const tie = e.target.closest('[data-tie]');
    if (tie) {
      state.open.set(tie.dataset.tie, tie.getAttribute('aria-expanded') !== 'true');
      draw();
    }
  });
  // The corner count: this page's own count on GitHub, a separate one when previewing elsewhere.
  let session;
  try { session = window.sessionStorage; session.getItem('x'); } catch { const m = new Map(); session = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; }
  const ns = location.hostname.endsWith('github.io') ? `ncbcc-live-${location.hostname.split('.')[0]}` : 'ncbcc-live-preview';
  const corner = document.createElement('div');
  corner.className = 'views';
  corner.hidden = true;
  document.body.appendChild(corner);
  const views = async (opened) => {
    const n = await countView({ session, ns, opened });
    if (n !== null) { corner.textContent = viewsText(n); corner.hidden = false; }
  };
  views(true);
  setInterval(() => views(false), 60_000);

  load();
  setInterval(load, 30_000);
  setInterval(draw, 30_000); // keep "2 min ago" honest between updates
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
}
if (typeof document !== 'undefined' && document.getElementById('app')) start();

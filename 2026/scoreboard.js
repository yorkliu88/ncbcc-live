// NCBCC live scoreboard for players and parents. A plain page on GitHub Pages: it reads
// data/live.json (sent by the event laptop about once a minute when scores change) and
// shows each division's standings and ties, plus each division's live stream played right on
// the page (data/streams.json). View only. No build step: edit and push.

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

// Each division's live stream (one camera per flight) comes from data/streams.json, e.g.
// { "U11": "https://youtube.com/live/…" } or { "U11": "https://www.twitch.tv/<channel>" }.
// Only YouTube and Twitch links are used; anything else is ignored.
/**
 * The links in use from data/streams.json: either the plain list above, or both sets kept side
 * by side with one word picking which plays, so switching is a one-word edit ("off": no videos):
 * { "use": "twitch", "twitch": { "U11": "https://www.twitch.tv/…" }, "youtube": { "U11": "…" } }
 */
export function activeStreams(file) {
  const isList = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
  if (!isList(file)) return {};
  if (!Object.hasOwn(file, 'use')) return file;
  const which = typeof file.use === 'string' ? file.use.trim().toLowerCase() : '';
  const set = which !== 'use' && Object.hasOwn(file, which) ? file[which] : null;
  return isList(set) ? set : {};
}
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
/** The video id in a YouTube link (…/live/ID, …/watch?v=ID, youtu.be/ID, …/embed/ID), or null. */
export function streamVideoId(u) {
  if (typeof u !== 'string') return null;
  let url;
  try { url = new URL(u); } catch { return null; }
  if (url.protocol !== 'https:' || !YOUTUBE_HOSTS.has(url.hostname)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  const id = url.hostname === 'youtu.be' ? parts[0]
    : parts[0] === 'watch' ? url.searchParams.get('v')
    : ['live', 'embed'].includes(parts[0]) ? parts[1] : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}
/**
 * Where a YouTube link says to start, in whole seconds: "t" or "start" as 95, 95s, 1m35s or 1h2m3s.
 * Anything else starts at the beginning (0).
 */
function startSeconds(url) {
  const raw = url.searchParams.get('t') ?? url.searchParams.get('start') ?? '';
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(raw);
  return m && raw ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
}
const TWITCH_HOSTS = new Set(['twitch.tv', 'www.twitch.tv', 'm.twitch.tv']);
/** What a stream link plays: { kind: 'youtube', id, start }, { kind: 'twitch', channel }, or null. */
export function streamSource(u) {
  const id = streamVideoId(u);
  if (id) return { kind: 'youtube', id, start: startSeconds(new URL(u)) };
  if (typeof u !== 'string') return null;
  let url;
  try { url = new URL(u); } catch { return null; }
  if (url.protocol !== 'https:' || !TWITCH_HOSTS.has(url.hostname)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  return parts.length === 1 && /^\w{4,25}$/.test(parts[0]) ? { kind: 'twitch', channel: parts[0].toLowerCase() } : null;
}
/**
 * Twitch plays only inside websites it is told about, and it checks every one the video sits in:
 * this page, and on the club site the frames Google Sites wraps it in. `ancestors` is the
 * browser's list of those (location.ancestorOrigins); a browser that won't say gets the usual ones.
 */
export function twitchParents(host, ancestors) {
  const outer = ancestors === undefined
    ? ['www.risingstarsinfinite.com', 'risingstarsinfinite.com', 'www.gstatic.com', 'sites.google.com']
    : Array.from(ancestors, (o) => { try { return new URL(o).hostname; } catch { return ''; } });
  return [...new Set([host, ...outer])].filter((h) => /^[a-z0-9.-]+$/i.test(h));
}
/** The same video, however its link is written. */
const sameSource = (a, b) => Boolean(a && b) && a.kind === b.kind && (a.id ?? a.channel) === (b.id ?? b.channel) && a.start === b.start;
const watchButton = (division, placement, cls, text) =>
  `<button class="${cls}" data-watch="${placement}" data-division="${escapeHtml(division)}">${text}</button>`;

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

function tieHtml(division, t, open, hasStream) {
  const key = tieKey(division, t);
  const isOpen = isOpenTie(division, t, open);
  const body = !isOpen ? '' : t.matches
    ? `<ol class="matches">${t.matches.map(matchHtml).join('')}</ol>`
    : `<p class="note pad">Lineups show once both teams' lineups are in.</p>`;
  const names = `<span class="round">R${t.round} · </span><span class="teams">${escapeHtml(t.teamA)} <b class="score">${t.aWins}–${t.bWins}</b> ${escapeHtml(t.teamB)}</span>`;
  const status = `<span class="chip ${t.status}">${statusLabel(t.status)}</span><span class="chev" aria-hidden="true">▾</span>`;
  const toggle = (cls, inner, extra = '') => `<button class="${cls}" data-tie="${escapeHtml(key)}" aria-expanded="${isOpen}"${extra}>${inner}</button>`;
  // A tie being played with a stream gets a small Watch pill just before its status. A button
  // can't hold another button, so the row is two halves of the same open/close around the pill.
  const head = hasStream && t.status === 'playing'
    ? `<div class="tie-row">${toggle('tie-head', names)}<div class="tie-actions">${watchButton(division, 'tie', 'watch-chip', '▶ Watch')}${toggle('tie-end', status, ' tabindex="-1" aria-hidden="true"')}</div></div>`
    : toggle('tie-head', names + status);
  return `
    <div class="card tie" data-testid="tie">
      ${head}${body}
    </div>`;
}

// Once every tie is complete the page is the event's results page: the final date and time, every
// age group's placings in one table always on top, the age-group buttons under it (none picked at
// first), and Watch buttons that only say the stream has ended.
/** Whether the event is over: every division has ties, and every tie is complete. */
export function isFinal(snapshot) {
  const divs = snapshot?.divisions ?? [];
  return divs.length > 0 && divs.every((d) => d.ties.length > 0 && d.ties.every((t) => t.status === 'complete'));
}

// The event's own clock, wherever the page is read. Newer browsers put a narrow space before "PM".
const inEventTime = (iso, opts) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', ...opts }).replace(/ /g, ' ');
/** When the last result came in, in California: "Saturday, December 5, 2026", "December 5, 2026", "8:26 PM", "2026". */
export function finalWhen(iso) {
  return {
    date: inEventTime(iso, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
    day: inEventTime(iso, { month: 'long', day: 'numeric', year: 'numeric' }),
    time: inEventTime(iso, { hour: 'numeric', minute: '2-digit', hour12: true }), // "8:26 PM" even where phones use 24-hour time
    year: inEventTime(iso, { year: 'numeric' }),
  };
}

/** "NCBCC 2026": the event's name with its year (the laptop sends just "NCBCC"). */
export function eventName(snapshot) {
  const name = String(snapshot?.event ?? '').trim() || 'NCBCC';
  return /\b\d{4}\b/.test(name) ? name : `${name} ${finalWhen(snapshot.updatedAt).year}`;
}

const MEDALS = ['🥇', '🥈', '🥉'];
const ordinal = (n) => `${n}${(n % 100 >= 11 && n % 100 <= 13) ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

/** The celebration on top: congratulations to the champions, and thanks to everyone. */
function heroHtml(snapshot) {
  const ev = escapeHtml(eventName(snapshot));
  const divs = snapshot.divisions.filter((d) => d.standings.length);
  const champs = [...new Set(divs.map((d) => d.standings[0].team))];
  const groups = divs.length === 2 ? 'both age groups' : `all ${divs.length} age groups`;
  const champ = champs.length === 1
    ? `<b>${escapeHtml(champs[0])}</b>, champions in ${groups}!`
    : `Champions: ${divs.map((d) => `<b>${escapeHtml(d.standings[0].team)}</b> (${escapeHtml(d.name)})`).join(', ')}`;
  return `
    <section class="hero" aria-label="Congratulations">
      <div class="spark" aria-hidden="true">🎉 🏸 🏆 🏸 🎉</div>
      <p class="kicker">${ev} · Final results</p>
      <h2>Congratulations!</h2>
      <p class="champ">${champ}</p>
      <p class="thanks">Thank you to every player, family, coach, umpire and volunteer who made ${ev} a wonderful day of badminton!</p>
    </section>`;
}

/** A podium card per age group: its teams in place order, the champion in gold. A tap on the name opens it. */
function podiumsHtml(snapshot) {
  // Cards are narrow on a phone: a name may break where its words join ("EBCx|Synergy",
  // "Rising|Stars"), never in the middle of a word.
  const breakable = (s) => escapeHtml(s).replace(/([a-z])(?=[A-Z])/g, '$1<wbr>');
  const row = (r, i) => `<li${i === 0 ? ' class="first"' : ''}><span class="pl">${MEDALS[i] ? `<span class="medal">${MEDALS[i]}</span> ` : ''}${ordinal(i + 1)}</span> `
    + `<span class="nm">${breakable(r.team)}${r.drawLots ? ' <span class="lots-mark" title="Level on every tiebreaker: lots were drawn">⚖</span>' : ''}</span> `
    + `<span class="rc">${r.tiesWon}–${r.tiesLost}</span></li>`;
  const cards = snapshot.divisions.map((d) => `
      <div class="pcard"><button class="ph" data-div="${escapeHtml(d.name)}">${escapeHtml(d.name)}</button><ol>${d.standings.map(row).join('')}</ol></div>`).join('');
  return `<section class="podiums" aria-label="Final placings">${cards}</section>`;
}

/**
 * One division's page in two parts around the video: `top` (when it was updated, the
 * division tabs) and `rest` (Watch, standings, ties). `open` maps tie keys someone opened or
 * closed; `streams` maps divisions to stream links; `watching` is the division whose video is open.
 * Once the event is over the banner and podium cards lead `top` (the date and time move to the
 * note at the bottom), and `division` may be '' (none picked yet).
 */
export function renderParts(snapshot, { division, open = new Map(), now = Date.now(), streams = {}, watching = null }) {
  const final = isFinal(snapshot);
  const d = snapshot.divisions.find((x) => x.name === division) ?? (final ? null : snapshot.divisions[0]);
  const when = new Date(snapshot.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const divs = snapshot.divisions.map((x) => `<button data-div="${escapeHtml(x.name)}" aria-pressed="${x.name === d?.name}">${escapeHtml(x.name)}</button>`).join('');
  if (!d && !final) return { top: '<p class="note">The scoreboard will show here once the event starts.</p>', rest: '' };
  const top = `
    ${final ? heroHtml(snapshot) + podiumsHtml(snapshot) : `<p class="updated" data-testid="updated">Updated ${when} · ${ago(snapshot.updatedAt, now)}</p>`}<nav class="divs" aria-label="Divisions">${divs}</nav>`;
  if (!d) return { top, rest: '<p class="note" data-testid="pick">Tap an age group for its standings, ties and match scores.</p>' };
  const hasStream = Boolean(streamSource(streams?.[d.name]));
  // A division with a second camera on another court: "U17/U19 B" in the streams file gets its
  // own Watch button, and the division's own link becomes camera A. Ties still open camera A.
  const more = Object.keys(streams ?? {}).filter((k) => k.startsWith(`${d.name} `) && streamSource(streams[k])).sort();
  // After the event a YouTube link is the recording: "▶ Watch U11 recording", or with two cameras
  // "▶ Court A recording" / "▶ Court B recording". A Twitch link only says the stream has ended.
  const tabButton = (key, label) => {
    if (watching === key) return '';
    if (!final || streamSource(streams[key])?.kind !== 'youtube') return watchButton(key, 'tab', 'watch', `▶ Watch ${escapeHtml(label)} Live`);
    const court = more.length ? (key === d.name ? 'A' : key.slice(d.name.length + 1)) : null;
    return watchButton(key, 'tab', 'watch', court ? `▶ Court ${escapeHtml(court)} recording` : `▶ Watch ${escapeHtml(d.name)} recording`);
  };
  const buttons = [hasStream ? tabButton(d.name, more.length ? `${d.name} A` : d.name) : '', ...more.map((k) => tabButton(k, k))].filter(Boolean);
  const watch = buttons.length > 1 ? `<div class="watch-row">${buttons.join('')}</div>` : buttons.join(''); // side by side
  const rounds = [...new Set(d.ties.map((t) => t.round))].sort((a, b) => a - b);
  const allOpen = d.ties.length > 0 && d.ties.every((t) => isOpenTie(d.name, t, open));
  const allButton = d.ties.length ? `<button class="all" data-all="${allOpen ? 'close' : 'open'}">${allOpen ? 'Collapse all' : 'Expand all'}</button>` : '';
  const ties = rounds.length
    ? rounds.map((r) => `<h3 class="title small">Round ${r}</h3>${d.ties.filter((t) => t.round === r).map((t) => tieHtml(d.name, t, open, hasStream)).join('')}`).join('')
    : '<p class="note">The schedule will show here soon.</p>';
  return {
    top,
    rest: `${watch}
    ${standingsHtml(d)}
    <section aria-labelledby="ties"><div class="ties-head"><h2 id="ties" class="title">Ties</h2>${allButton}</div>${ties}</section>`,
  };
}

/** The whole page body for one division (see renderParts). */
export function renderPage(snapshot, opts) {
  const { top, rest } = renderParts(snapshot, opts);
  return top + rest;
}

/** YouTube's player API, loaded once, the first time someone taps Watch. */
function youTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  window.ncbccYouTube ??= new Promise((resolve) => {
    const before = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { before?.(); resolve(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(s);
  });
  return window.ncbccYouTube;
}

/** Twitch's player script, loaded once, the first time someone taps Watch on a Twitch stream. */
function twitchApi() {
  if (window.Twitch?.Player) return Promise.resolve(window.Twitch);
  window.ncbccTwitch ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://player.twitch.tv/js/embed/v1.js';
    s.onload = () => resolve(window.Twitch);
    s.onerror = () => { window.ncbccTwitch = null; reject(new Error('Twitch player did not load')); };
    document.head.appendChild(s);
  });
  return window.ncbccTwitch;
}

/**
 * In the browser: load the data, refresh it every 30 seconds, answer taps, and play a
 * division's stream on the page. Google Analytics gets: watch_live (a tap on Watch: division,
 * and whether under the tabs or on a tie), watch_play (the video started), and watch_minute
 * (each minute it plays). Returns a function that stops it all (for tests).
 */
export function start({ fetcher = fetch, timers = true } = {}) {
  const app = document.getElementById('app');
  // The video sits between two parts that redraw, so redrawing never reloads it.
  app.innerHTML = '<div class="sb-top"></div><section class="player" aria-label="Live stream" hidden></section><div class="sb-rest"></div>';
  const top = app.querySelector('.sb-top');
  const box = app.querySelector('.player');
  const rest = app.querySelector('.sb-rest');
  // Remembering the division is a nicety: some phones block storage inside the club site's frame.
  const saved = (() => { try { const s = window.localStorage; s.getItem('x'); return s; } catch { return null; } })();
  const linked = decodeURIComponent(location.hash.slice(1)); // a link to one age group, e.g. #U13
  const state = { snapshot: null, streams: {}, division: linked || saved?.getItem('ncbcc_division') || '', open: new Map(), failed: false, watching: null };
  let firstLoad = true;
  const track = (name, params) => window.gtag?.('event', name, params);
  const intervals = [];
  const every = (fn, ms) => { if (timers) intervals.push(setInterval(fn, ms)); };

  // The page's name (header, browser tab) and, once the event is over, the note at the bottom.
  // After the event the header is one line, the full name with the year ("NorCal Badminton Club
  // Championship 2026"), taken from the line under it, which then steps aside.
  const brand = document.getElementById('brand');
  const sub = document.getElementById('brand-sub');
  const foot = document.getElementById('foot');
  const name = () => {
    const ev = eventName(state.snapshot);
    if (!isFinal(state.snapshot)) {
      document.title = `${ev} Live Scores`;
      if (brand) brand.textContent = `${ev} Live`;
      if (sub) sub.hidden = false;
      return;
    }
    document.title = `${ev} Results`;
    if (brand) brand.textContent = sub ? `${sub.textContent.trim()} ${finalWhen(state.snapshot.updatedAt).year}` : ev;
    if (sub) sub.hidden = true;
    const done = finalWhen(state.snapshot.updatedAt);
    if (foot) {
      // The date and time stay together (no-break spaces), so a narrow phone breaks the line after the name.
      foot.textContent = `Final results of ${ev}, ${`${done.date}, ${done.time}`.replace(/ /g, '\u00a0')}.`;
      foot.classList.add('final'); // on the right
    }
  };
  const draw = () => {
    if (!state.snapshot) return;
    name();
    const parts = renderParts(state.snapshot, { division: state.division, open: state.open, streams: state.streams, watching: state.watching });
    top.innerHTML = parts.top;
    rest.innerHTML = parts.rest + (state.failed ? '<p class="note">Couldn\'t refresh just now; trying again.</p>' : '');
  };
  const load = async () => {
    const get = (path) => fetcher(`data/${path}?t=${Date.now()}`, { cache: 'no-store' });
    const [live, streams] = await Promise.allSettled([
      get('live.json').then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }),
      get('streams.json').then((r) => (r.ok ? r.json() : {})),
    ]);
    if (streams.status === 'fulfilled') {
      state.streams = activeStreams(streams.value);
      // A switch (Twitch ⇄ YouTube, a new link, or "off") reaches a video that's already open.
      if (state.watching) {
        const now = streamSource(state.streams[state.watching]);
        if (!now) closeVideo();
        else if (!sameSource(now, showing)) openVideo(state.watching, null, { swap: true });
      }
    }
    if (live.status === 'fulfilled') {
      state.snapshot = live.value;
      state.failed = false;
      // After the event everyone starts with no age group picked (the overall table is on top),
      // whatever this browser looked at on the day; a link to one age group still opens it.
      const final = isFinal(state.snapshot);
      if (final && firstLoad && !linked) state.division = '';
      firstLoad = false;
      if (!state.snapshot.divisions.some((d) => d.name === state.division)) state.division = final ? '' : state.snapshot.divisions[0]?.name ?? '';
    } else {
      state.failed = true;
      if (!state.snapshot) top.innerHTML = '<p class="note">Couldn\'t load the scores. Check your connection; trying again.</p>';
    }
    draw();
  };

  // The video: one at a time, for the division whose Watch was tapped.
  let player = null;
  let minutes = null;
  let showing = null; // what the open video plays
  let opening = 0; // bumped on every open and close, so a player still loading knows it's stale
  const closeVideo = () => {
    opening += 1;
    showing = null;
    clearInterval(minutes);
    minutes = null;
    try { player?.destroy?.(); } catch { /* already gone */ }
    player = null;
    state.watching = null;
    app.classList.remove('watching');
    box.classList.remove('ended');
    box.hidden = true;
    box.innerHTML = '';
  };
  // A camera's name when its division has two: "U17/U19" is court A once "U17/U19 B" is listed.
  const cameraName = (key) => {
    const second = /^(.+) ([A-Z])$/.exec(key);
    if (second && streamSource(state.streams?.[second[1]])) return `${second[1]} court ${second[2]}`;
    const hasB = Object.keys(state.streams ?? {}).some((k) => k.startsWith(`${key} `) && streamSource(state.streams[k]));
    return hasB ? `${key} court A` : key;
  };
  // `swap`: the streams file changed under an open video, so it changes over quietly (no tap to
  // count, no scrolling the viewer back up).
  const openVideo = async (division, placement, { swap = false } = {}) => {
    const source = streamSource(state.streams?.[division]);
    if (!source) return;
    if (!swap && state.watching === division) { box.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); return; }
    closeVideo();
    const final = isFinal(state.snapshot);
    if (final && source.kind === 'twitch') {
      // The event is over: a Twitch channel would only show "offline", so the box says so instead.
      state.watching = division;
      showing = source; // so the 30-second check sees nothing new and leaves the box alone
      if (!swap) track('watch_live', { division, placement });
      const ev = eventName(state.snapshot);
      box.classList.add('ended');
      box.innerHTML = `<div class="player-head"><b>▶ ${escapeHtml(division)} Live</b>
        <button class="player-close" data-close aria-label="Close">✕</button></div>
        <p class="ended-note">The live stream has ended. ${escapeHtml(ev)} was streamed live on ${source.kind === 'twitch' ? 'Twitch' : 'YouTube'} on ${finalWhen(state.snapshot.updatedAt).day} — thanks for watching!</p>`;
      box.hidden = false;
      draw();
      if (!swap) box.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      return;
    }
    const ticket = opening;
    state.watching = division;
    showing = source;
    app.classList.add('watching');
    if (!swap) track('watch_live', { division, placement });
    // After the event a YouTube link is the recording: "▶ U11 recording", or "▶ U17/U19 court B recording".
    const title = final ? `▶ ${escapeHtml(cameraName(division))} recording` : `▶ ${escapeHtml(division)} Live`;
    box.innerHTML = `<div class="player-head"><b>${title}</b>
      <button class="player-close" data-close aria-label="Close the video">✕</button></div>
      <div class="player-frame"><div class="player-video"></div></div>`;
    box.hidden = false;
    draw();
    if (!swap) box.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    // YouTube starts muted so it starts by itself (inside the club site's frames, browsers allow sound
    // only after a tap on the video; its speaker icon turns sound on). Twitch's player waits for a tap
    // on ▶ even when muted (tested 12/4), so it starts with sound and that one tap is all it takes.
    let played = false;
    const playing = (isPlaying) => {
      if (!played) { played = true; track('watch_play', { division }); }
      minutes ??= setInterval(() => { if (isPlaying()) track('watch_minute', { division }); }, 60_000);
    };
    if (source.kind === 'twitch') {
      let Twitch;
      try { Twitch = await twitchApi(); } catch { return; }
      if (ticket !== opening) return; // closed or switched while Twitch loaded
      player = new Twitch.Player(box.querySelector('.player-video'), {
        channel: source.channel,
        parent: twitchParents(location.hostname, location.ancestorOrigins),
        width: '100%',
        height: '100%',
        autoplay: true,
      });
      player.addEventListener(Twitch.Player.PLAYING, () => playing(() => player?.isPaused?.() === false));
      return;
    }
    const YT = await youTubeApi();
    if (ticket !== opening) return; // closed or switched while YouTube loaded
    player = new YT.Player(box.querySelector('.player-video'), {
      videoId: source.id,
      width: '100%',
      height: '100%',
      playerVars: { playsinline: 1, rel: 0, autoplay: 1, mute: 1, ...(source.start > 0 ? { start: source.start } : {}) },
      events: {
        onStateChange: (e) => {
          if (e.data === YT.PlayerState.PLAYING) playing(() => player?.getPlayerState?.() === YT.PlayerState.PLAYING);
        },
      },
    });
  };

  const onClick = (e) => {
    const watch = e.target.closest('[data-watch]');
    if (watch) {
      openVideo(watch.dataset.division, watch.dataset.watch);
      return;
    }
    if (e.target.closest('[data-close]')) {
      closeVideo();
      draw();
      return;
    }
    const div = e.target.closest('[data-div]');
    if (div) {
      state.division = div.dataset.div;
      try { saved?.setItem('ncbcc_division', state.division); } catch { /* full or blocked */ }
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
  };
  app.addEventListener('click', onClick);
  // The corner count: this page's own count on GitHub, a separate one when previewing elsewhere.
  let session;
  try { session = window.sessionStorage; session.getItem('x'); } catch { const m = new Map(); session = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; }
  const ns = location.hostname.endsWith('github.io') ? `ncbcc-live-${location.hostname.split('.')[0]}` : 'ncbcc-live-preview';
  const corner = document.createElement('div');
  corner.className = 'views';
  corner.hidden = true;
  document.body.appendChild(corner);
  const views = async (opened) => {
    const n = await countView({ fetcher, session, ns, opened });
    if (n !== null) { corner.textContent = viewsText(n); corner.hidden = false; }
  };
  views(true);
  every(() => views(false), 60_000);

  load();
  every(load, 30_000);
  every(draw, 30_000); // keep "2 min ago" honest between updates
  const onVisible = () => { if (!document.hidden) load(); };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    intervals.forEach(clearInterval);
    closeVideo();
    app.removeEventListener('click', onClick);
    document.removeEventListener('visibilitychange', onVisible);
    corner.remove();
  };
}
if (typeof document !== 'undefined' && document.getElementById('app')) start();

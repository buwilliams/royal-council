/* The Royal Council — client session + API layer.
 * Session (who am I + PIN) lives in localStorage; all shared data lives on the
 * server as flat-file JSON and is fetched fresh on load/focus/mutation. */

const SESSION_KEY = 'council.session.v1';

const SCROLL_KINDS = [
  { key: 'delight', label: 'Delight sighting', glyph: '❧' },
  { key: 'special', label: 'Special resolution', glyph: '✦' },
  { key: 'remember', label: 'To remember', glyph: '✎' },
  { key: 'logistics', label: 'Logistics', glyph: '⚖' },
];

const AXES = [
  { key: 'us', label: 'Us' },
  { key: 'family', label: 'Family' },
  { key: 'friends', label: 'Friends' },
  { key: 'hobbies', label: 'Hobbies' },
  { key: 'exploration', label: 'Exploration' },
  { key: 'relaxation', label: 'Relaxation' },
];

const Store = {
  session: null,        // { user, pin, users: [...] }
  council: null,        // { members, scroll, decrees }
  courts: [],           // ledger metas (newest first)
  activeCourt: null,    // full open court doc, if any
  offline: false,

  loadSession() {
    try { this.session = JSON.parse(localStorage.getItem(SESSION_KEY)); } catch (e) { this.session = null; }
  },
  saveSession() {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(this.session)); } catch (e) {}
  },
  logout() {
    this.session = null;
    this.council = null;
    this.courts = [];
    this.activeCourt = null;
    try { localStorage.removeItem(SESSION_KEY); } catch (e) {}
  },

  get me() { return this.session ? this.session.user : null; },
  member(user) {
    const m = (this.council && this.council.members[user]) || {};
    return { title: m.title || 'Keeper of the Realm', name: m.name || user };
  },
  get myStyle() { return this.member(this.me); },

  async api(path, method, body) {
    const res = await fetch(path, {
      method: method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        'x-pin': this.session ? this.session.pin : '',
        'x-user': this.session ? this.session.user : '',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 401) { this.logout(); render(); throw new Error('Unauthorized'); }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  },

  async login(user, pin) {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Login failed');
    this.session = { user, pin, users: data.users };
    this.saveSession();
  },

  async refresh() {
    const s = await this.api('/api/state');
    this.council = s.council;
    this.courts = s.courts;
    this.activeCourt = s.activeCourt;
    this.session.users = s.users;
    this.offline = false;
  },

  /* Council mutations — server returns the updated council doc; keep it. */
  async mutateCouncil(path, method, body) {
    this.council = await this.api(path, method, body);
    return this.council;
  },

  /* Court mutations — server returns the updated court doc; keep it. */
  async mutateCourt(body) {
    this.activeCourt = await this.api('/api/courts/' + this.activeCourt.id, 'PATCH', body);
    return this.activeCourt;
  },

  async callCourt(type) {
    this.activeCourt = await this.api('/api/courts', 'POST', { type });
    return this.activeCourt;
  },

  async closeCourt(verdict, consumeScrollIds) {
    const out = await this.api('/api/courts/' + this.activeCourt.id + '/close', 'POST', { verdict, consumeScrollIds });
    this.council = out.council;
    const closed = out.court;
    this.activeCourt = null;
    this.courts = [{ id: closed.id, type: closed.type, startedAt: closed.startedAt, closedAt: closed.closedAt, verdict: closed.verdict }, ...this.courts.filter((c) => c.id !== closed.id)];
    return closed;
  },

  async dissolveCourt() {
    const id = this.activeCourt.id;
    await this.api('/api/courts/' + id, 'DELETE');
    this.activeCourt = null;
    this.courts = this.courts.filter((c) => c.id !== id);
  },
};

/* ---------- derived helpers ---------- */

function scrollByKind(kind) {
  return ((Store.council && Store.council.scroll) || []).filter((x) => x.kind === kind);
}

function openDecrees() {
  return ((Store.council && Store.council.decrees) || []).filter((d) => !d.done);
}

/* The unbroken reign: consecutive weeks (ending no earlier than last week)
 * in which a Sunday Court was held and adjourned. */
function reignStreak() {
  const held = Store.courts
    .filter((c) => c.type === 'sunday' && c.closedAt)
    .map((c) => weekStamp(new Date(c.closedAt)));
  if (!held.length) return 0;
  const weeks = [...new Set(held)].sort().reverse(); // newest first, e.g. "2026-32"
  let cursor = weekStamp(new Date());
  if (weeks[0] !== cursor) {
    cursor = weekStamp(new Date(Date.now() - 7 * 86400000));
    if (weeks[0] !== cursor) return 0; // reign broken: nothing this week or last
  }
  let streak = 0;
  for (const w of weeks) {
    if (w !== cursor) break;
    streak++;
    cursor = prevWeekStamp(cursor);
  }
  return streak;
}

/* ISO-ish week key: year + Monday-based week of the year. */
function weekStamp(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() + 3 - ((x.getDay() + 6) % 7)); // shift to Thursday of this week
  const jan4 = new Date(x.getFullYear(), 0, 4);
  const week = 1 + Math.round(((x - jan4) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
  return x.getFullYear() + '-' + String(week).padStart(2, '0');
}

function prevWeekStamp(stamp) {
  const [y, w] = stamp.split('-').map(Number);
  const jan4 = new Date(y, 0, 4);
  const monday = new Date(jan4);
  monday.setDate(jan4.getDate() - ((jan4.getDay() + 6) % 7) + (w - 1) * 7 - 7);
  return weekStamp(monday);
}

/* Balance scan: for each axis, how many closed Sunday Courts have passed since
 * it was last touched. null = never touched. The quietest axes get flagged. */
let axisCache = null;
async function axisGaps() {
  const sundays = Store.courts.filter((c) => c.type === 'sunday' && c.closedAt);
  const key = sundays.map((c) => c.id).join(',');
  if (!axisCache || axisCache.key !== key) {
    const gaps = {};
    AXES.forEach((a) => { gaps[a.key] = null; });
    for (let i = 0; i < sundays.length; i++) { // newest first
      try {
        const doc = await Store.api('/api/courts/' + sundays[i].id);
        (doc.axes || []).forEach((a) => { if (gaps[a] === null) gaps[a] = i; });
      } catch (e) { break; }
      if (AXES.every((a) => gaps[a.key] !== null)) break;
      if (i >= 7) break; // eight courts of history is plenty for a gentle nudge
    }
    axisCache = { key, gaps, total: sundays.length };
  }
  return axisCache;
}

/* ---------- formatting ---------- */

function fmtDay(ts) {
  return new Date(ts).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}
function fmtShort(ts) {
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
function fmtDue(due) {
  if (!due) return '';
  const [y, m, d] = due.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

function styled(user) {
  const m = Store.member(user);
  return m.title + ', ' + m.name;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

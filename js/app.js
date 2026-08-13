/* The Royal Council — UI. One render() into #app, screens as functions,
 * one delegated click handler dispatching on data-act.
 * The ceremony screen is linear and calm: one proceeding at a time. */

const $app = document.getElementById('app');

const UI = {
  screen: 'home',      // home | ceremony | ledger | court | council
  pendingUsers: null,  // login step 2
  pendingMembers: null, // titles for the announce screen
  pinDraft: '',
  viewCourt: null,     // full doc for a ledger entry
  axisInfo: null,      // { gaps, total } for the balance scan
  busy: false,
};

/* ---------- boot ---------- */

async function boot() {
  Store.loadSession();
  render();
  if (Store.session) await initialLoad();
}

async function initialLoad() {
  try {
    await Store.refresh();
    Store.offline = false;
    if (Store.activeCourt) UI.screen = 'ceremony';
  } catch (e) {
    if (Store.session) Store.offline = true;
  }
  render();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Store.session && !UI.busy) {
    Store.refresh().then(render).catch(() => {});
  }
});

/* ---------- dispatch ---------- */

const ACTIONS = {};

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const fn = ACTIONS[el.dataset.act];
  if (fn) fn(el.dataset.arg, el);
});

/* Court fields persist as they're edited (blur/change), not only on Proceed. */
document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.dataset.field && Store.activeCourt) {
    Store.mutateCourt({ [el.dataset.field]: el.value }).catch(() => {});
  }
});

function toast(msg, good) {
  const t = document.createElement('div');
  t.className = 'toast' + (good ? ' toast-good' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2200);
}

async function withBusy(fn) {
  if (UI.busy) return;
  UI.busy = true;
  try { await fn(); }
  catch (e) { toast(e.message || 'Something went wrong'); }
  UI.busy = false;
  render();
}

/* ---------- fanfare (WebAudio — no assets, no dependencies) ---------- */

let audioCtx = null;

function playFanfare(closing) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t0 = audioCtx.currentTime + 0.05;
    // A herald's call: two brassy voices in fourths, rising (or resolving, at close).
    const opening = [[262, 0, .22], [349, .2, .22], [440, .4, .22], [523, .6, .5], [659, .62, .48]];
    const close = [[523, 0, .3], [392, .28, .3], [330, .56, .3], [262, .84, .7], [392, .86, .68]];
    for (const [freq, at, dur] of (closing ? close : opening)) {
      for (const [mult, gain, type] of [[1, .12, 'sawtooth'], [2, .04, 'square']]) {
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = type;
        o.frequency.value = freq * mult;
        g.gain.setValueAtTime(0, t0 + at);
        g.gain.linearRampToValueAtTime(gain, t0 + at + 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + at + dur);
        o.connect(g).connect(audioCtx.destination);
        o.start(t0 + at);
        o.stop(t0 + at + dur + 0.05);
      }
    }
  } catch (e) { /* silence is also ceremonial */ }
}

/* ---------- falling petals (verdict of choice) ---------- */

function fallPetals() {
  const box = document.getElementById('petals');
  if (!box) return;
  for (let i = 0; i < 42; i++) {
    const p = document.createElement('span');
    p.className = 'petal';
    p.textContent = ['❧', '✿', '❀'][i % 3];
    p.style.left = Math.random() * 100 + 'vw';
    p.style.fontSize = 14 + Math.random() * 14 + 'px';
    p.style.animationDuration = 3 + Math.random() * 3.5 + 's';
    p.style.animationDelay = Math.random() * 1.8 + 's';
    p.style.setProperty('--drift', (Math.random() * 160 - 80) + 'px');
    p.style.setProperty('--spin', (Math.random() * 520 - 260) + 'deg');
    p.style.color = i % 4 ? 'var(--oxblood)' : 'var(--gold)';
    box.appendChild(p);
    setTimeout(() => p.remove(), 8000);
  }
}

/* ---------- render ---------- */

let lastScreenKey = null;

function render() {
  let html;
  const screenKey = !Store.session ? (UI.pendingUsers ? 'announce' : 'gate') : UI.screen;
  UI.animate = screenKey !== lastScreenKey;
  lastScreenKey = screenKey;
  if (!Store.session) html = UI.pendingUsers ? screenAnnounce() : screenGate();
  else if (Store.offline) html = screenOffline();
  else if (!Store.council) html = sheet('<p class="dim center" style="padding:60px 0">The heralds are fetching the record&hellip;</p>');
  else {
    const s = {
      home: screenHome, ceremony: screenCeremony, ledger: screenLedger,
      court: screenCourtDetail, council: screenCouncil,
    }[UI.screen] || screenHome;
    html = s();
  }
  $app.innerHTML = html;
  const focusEl = $app.querySelector('[data-autofocus]');
  if (focusEl) focusEl.focus();
}

function sheet(inner) {
  return `<div class="charter"><div class="inner${UI.animate ? ' anim' : ''}">${inner}</div></div>`;
}

function crest(sub) {
  return `<div class="crest"><span class="mark">♛</span>${sub || 'The Charter &amp; Order of'}</div>`;
}

function divider(g) { return `<div class="divider"><span>${g || '❧'}</span></div>`; }

function topbar(title, back) {
  return `<div class="topbar">
    <button class="linklike" data-act="nav" data-arg="${back || 'home'}">‹ Return</button>
    <h2>${esc(title)}</h2>
  </div>`;
}

ACTIONS.nav = (arg) => { UI.screen = arg; render(); };

/* ---------- the gate (login) ---------- */

function screenGate() {
  return sheet(`
    ${crest()}
    <h1>The Royal Council</h1>
    <p class="subtitle">Convening the Sunday Court &mdash; and Impromptu sessions as the realm requires</p>
    <p class="creed">We place the delight first, and let the rest fit around it.</p>
    ${divider()}
    <div class="section-label">The Gate of the Court</div>
    <label class="field"><span class="lab">The household PIN</span>
      <input type="password" id="pin" inputmode="numeric" autocomplete="current-password" placeholder="Speak the number, softly" data-autofocus>
    </label>
    <button class="btn btn-royal" data-act="gate">Open the Gate</button>
  `);
}

ACTIONS.gate = () => withBusy(async () => {
  const pin = document.getElementById('pin').value.trim();
  if (!pin) throw new Error('The gate requires the PIN.');
  const res = await fetch('/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Login failed');
  UI.pendingUsers = data.users;
  UI.pendingMembers = data.members || {};
  UI.pinDraft = pin;
});

function screenAnnounce() {
  return sheet(`
    ${crest('The Law of Introduction')}
    <h1>Announce Thyself</h1>
    <p class="law">Before any soul may enter, they shall announce themselves:
      <br><span class="speak">&ldquo;It is I, &lt;title&gt;, &lt;name&gt;.&rdquo;</span></p>
    ${divider('✦')}
    ${UI.pendingUsers.map((u) => {
      const m = (UI.pendingMembers || {})[u] || {};
      return `<button class="intro-btn" data-act="announce" data-arg="${esc(u)}">&ldquo;It is I, ${esc(m.title || 'Keeper of the Realm')}, <b>${esc(m.name || u)}</b>.&rdquo;</button>`;
    }).join('')}
  `);
}

ACTIONS.announce = (user) => withBusy(async () => {
  await Store.login(user, UI.pinDraft);
  UI.pendingUsers = null;
  UI.pendingMembers = null;
  UI.pinDraft = '';
  await initialLoad();
});

function screenOffline() {
  return sheet(`
    ${crest()}
    <h1>The Roads Are Washed Out</h1>
    <p class="creed">No word reaches the Court. Check the connection and try again.</p>
    ${divider()}
    <button class="btn btn-royal" data-act="retry">Send the Herald Again</button>
    <div class="gap"></div>
    <button class="btn btn-quiet" data-act="logout">Leave the Court</button>
  `);
}

ACTIONS.retry = () => withBusy(() => Store.refresh());
ACTIONS.logout = () => { Store.logout(); UI.screen = 'home'; render(); };

/* ---------- home: between Courts (capture mode) ---------- */

function screenHome() {
  const me = Store.myStyle;
  const streak = reignStreak();
  const specials = scrollByKind('special');
  const delights = scrollByKind('delight');
  const remembers = scrollByKind('remember');
  const logistics = scrollByKind('logistics');
  const decrees = Store.council.decrees.slice().sort((a, b) => (a.done - b.done) || (b.at - a.at)).slice(0, 12);

  return sheet(`
    ${crest('The Standing Court of')}
    <h1>The Royal Council</h1>
    <p class="subtitle">Welcome, ${esc(me.title)}, ${esc(me.name)}</p>
    ${streak ? `<div class="reign" style="margin-top:10px"><div class="num">${streak}</div><div class="lab">week${streak === 1 ? '' : 's'} of unbroken reign</div></div>` : ''}
    ${divider()}

    ${Store.activeCourt ? `
      <div class="proclaim"><b>The Court is in session.</b></div>
      <div class="gap"></div>
      <button class="btn btn-royal" data-act="resume">Rejoin the Proceedings</button>
    ` : `
      <button class="btn btn-royal" data-act="call" data-arg="sunday">♛ &nbsp;Call the Sunday Court to Session</button>
      <div class="gap"></div>
      <button class="btn btn-quiet" data-act="call" data-arg="impromptu">Convene an Impromptu Court</button>
    `}

    ${divider('✦')}
    <div class="section-label">Add to the Scroll</div>
    <label class="field"><input type="text" id="scrollText" placeholder="What must the Court hear of?" autocomplete="off"></label>
    <div class="chips" id="kindChips">
      ${SCROLL_KINDS.map((k, i) => `<button class="chip${i === 0 ? ' on' : ''}" data-act="pickKind" data-arg="${k.key}">${k.glyph} ${k.label}</button>`).join('')}
    </div>
    <div class="gap"></div>
    <button class="btn btn-gold" data-act="addScroll">Inscribe upon the Scroll</button>

    ${(delights.length || specials.length) ? `
      ${divider()}
      <div class="section-label">The Scroll &mdash; of Delight</div>
      ${delights.map(scrollRow).join('') || '<p class="dim small italic">No delights sighted yet this week.</p>'}
      ${specials.length ? `<div class="gap"></div><div class="section-label">Special Resolutions in Waiting</div>${specials.map(scrollRow).join('')}` : ''}
    ` : ''}

    ${(remembers.length || logistics.length || decrees.length) ? `
      ${divider()}
      <div class="section-label duty">Of Duty &mdash; kept beneath delight</div>
      <div class="duty-cap">
        ${[...remembers, ...logistics].map(scrollRow).join('')}
        ${decrees.map(decreeRow).join('')}
      </div>
    ` : ''}

    ${divider()}
    <div class="btn-row">
      <button class="btn btn-quiet" data-act="nav" data-arg="ledger">The Ledger</button>
      <button class="btn btn-quiet" data-act="nav" data-arg="council">The Council</button>
    </div>
    <p class="center" style="margin-top:14px"><button class="linklike" data-act="logout">Depart the Court</button></p>
  `);
}

function scrollRow(x) {
  const k = SCROLL_KINDS.find((s) => s.key === x.kind) || SCROLL_KINDS[2];
  return `<div class="scroll-item">
    <span class="glyph">${k.glyph}</span>
    <span class="txt">${esc(x.text)} <span class="who">&mdash; ${esc(Store.member(x.author).name)}</span></span>
    <button class="del" data-act="delScroll" data-arg="${x.id}" aria-label="Strike from the Scroll">✕</button>
  </div>`;
}

function decreeRow(d) {
  return `<label class="decree${d.done ? ' done' : ''}">
    <input type="checkbox" ${d.done ? 'checked' : ''} data-act="toggleDecree" data-arg="${d.id}">
    <span class="txt">${esc(d.text)}</span>
    <span class="meta">${esc(Store.member(d.assignee).name)}${d.due ? ' · by ' + fmtDue(d.due) : ''}</span>
  </label>`;
}

let kindDraft = 'delight';
ACTIONS.pickKind = (arg, el) => {
  kindDraft = arg;
  el.parentElement.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === el));
};

ACTIONS.addScroll = () => withBusy(async () => {
  const input = document.getElementById('scrollText');
  const text = input.value.trim();
  if (!text) throw new Error('The Scroll accepts no blank entries.');
  await Store.mutateCouncil('/api/scroll', 'POST', { kind: kindDraft, text });
  toast('Inscribed upon the Scroll', true);
});

ACTIONS.delScroll = (id) => withBusy(() => Store.mutateCouncil('/api/scroll/' + id, 'DELETE'));

ACTIONS.toggleDecree = (id, el) => withBusy(async () => {
  await Store.mutateCouncil('/api/decrees/' + id, 'PATCH', { done: el.checked });
});

ACTIONS.call = (type) => withBusy(async () => {
  await Store.callCourt(type);
  UI.screen = 'ceremony';
  playFanfare();
});

ACTIONS.resume = () => { UI.screen = 'ceremony'; render(); };

/* ---------- the ceremony ---------- */

/* Sunday follows the full seven proceedings; Impromptu is a lightweight session
 * for a single decision — but the frame (opening, closing) is never skippable. */
const SUNDAY_RITES = [1, 2, 3, 4, 5, 6, 7];
const IMPROMPTU_RITES = [1, 5, 6, 7];

function rites() { return Store.activeCourt.type === 'sunday' ? SUNDAY_RITES : IMPROMPTU_RITES; }

function screenCeremony() {
  const c = Store.activeCourt;
  if (!c) { UI.screen = 'home'; return screenHome(); }
  const order = rites();
  const idx = Math.max(0, order.indexOf(c.step));
  const step = order[idx];

  const body = {
    1: riteProclamation, 2: riteMusic, 3: riteCall, 4: riteStandard,
    5: riteSpecial, 6: riteSummary, 7: riteConclusion,
  }[step](c);

  const names = {
    1: ['Proclamation', 'The opening is spoken. The Court is in session.'],
    2: ['Music &amp; Symbols', 'Sound the music, take up the regalia, crowns on.'],
    3: ['The Call for Special Resolutions', 'Named now, debated in their turn.'],
    4: ['Standard Resolutions', 'Delight is heard first; duty after, and kept brief.'],
    5: [c.type === 'impromptu' ? 'The Matter at Hand' : 'Special Resolutions', c.type === 'impromptu' ? 'The single question this Court was convened to decide.' : 'The larger matters named earlier are now taken up and decided.'],
    6: ['Resolution Summary', 'Decrees and their assignees, recorded plainly. Kept brief.'],
    7: ['Conclusion Pronouncement', 'The Verdict is asked, and the Court is closed in the manner appointed.'],
  }[step];

  return sheet(`
    ${crest(c.type === 'sunday' ? 'The Sunday Court &mdash; in session' : 'An Impromptu Court &mdash; in session')}
    <div class="rite-progress">${order.map((s, i) => `<i class="${i < idx ? 'past' : i === idx ? 'here' : ''}"></i>`).join('')}</div>
    <div class="rite-head">
      <div class="rite-num">${ROMAN[step - 1]}</div>
      <div class="rite-name">${names[0]}</div>
      <p class="rite-desc">${names[1]}</p>
    </div>
    ${divider('✦')}
    ${body}
    ${divider()}
    <div class="btn-row">
      ${idx > 0 ? `<button class="btn btn-quiet" data-act="rite" data-arg="${order[idx - 1]}">‹ Back</button>` : ''}
      ${idx < order.length - 1 ? `<button class="btn btn-royal" data-act="rite" data-arg="${order[idx + 1]}">Proceed ›</button>` : ''}
    </div>
    ${idx === 0 ? `<p class="center" style="margin-top:14px"><button class="linklike" data-act="dissolve">Dissolve this session</button></p>` : ''}
  `);
}

ACTIONS.rite = (arg) => withBusy(() => Store.mutateCourt({ step: parseInt(arg, 10) }));

ACTIONS.dissolve = () => withBusy(async () => {
  if (!confirm('Dissolve this Court without record? The Scroll keeps its entries.')) return;
  await Store.dissolveCourt();
  UI.screen = 'home';
});

/* I. Proclamation */
function riteProclamation(c) {
  return `
    <div class="proclaim"><b>Hear ye, hear ye</b> &mdash; the Royal Council calls the ${c.type === 'sunday' ? 'Sunday' : 'Impromptu'} Court to session.</div>
    <p class="law"><b>The Law of Introduction.</b> Before any soul may speak, they shall announce themselves. Tap as each member speaks:</p>
    ${Store.session.users.map((u) => {
      const done = c.introduced.includes(u);
      const m = Store.member(u);
      return `<button class="intro-btn${done ? ' spoken' : ''}" data-act="introduce" data-arg="${esc(u)}">
        &ldquo;It is I, <b>${esc(m.title)}</b>, ${esc(m.name)}.&rdquo; ${done ? '&nbsp;✦' : ''}
      </button>`;
    }).join('')}
  `;
}

ACTIONS.introduce = (user) => withBusy(async () => {
  const c = Store.activeCourt;
  const list = c.introduced.includes(user) ? c.introduced.filter((u) => u !== user) : [...c.introduced, user];
  await Store.mutateCourt({ introduced: list });
});

/* II. Music & Symbols */
function riteMusic() {
  return `
    <div class="section-label">The Regalia of the Court</div>
    <div class="symbols">
      <span class="sym">Signage</span><span class="sym">Sceptres</span><span class="sym">Crowns</span>
      <span class="sym">Mugs</span><span class="sym">Music</span>
    </div>
    <p class="law">The week is set aside; the Court begins. Take up the regalia, crowns on, mugs filled.</p>
    <div class="gap"></div>
    <button class="btn btn-gold" data-act="fanfare">♪ &nbsp;Sound the Fanfare</button>
  `;
}

ACTIONS.fanfare = () => playFanfare();

/* III. The Call for Special Resolutions */
function riteCall(c) {
  const specials = scrollByKind('special');
  if (!specials.length) {
    return `<p class="law italic">&ldquo;Are there any special resolutions to discuss?&rdquo;</p>
      <p class="center dim small" style="margin-top:10px">The queue stands empty. New matters may be inscribed on the Scroll and heard at a later Court.</p>`;
  }
  return `
    <p class="law italic">&ldquo;Are there any special resolutions to discuss?&rdquo; Choose which are heard today:</p>
    <div class="gap"></div>
    ${specials.map((x) => {
      const on = c.specialIds.includes(x.id);
      return `<button class="intro-btn${on ? ' spoken' : ''}" data-act="pickSpecial" data-arg="${x.id}">
        ${on ? '✦ ' : ''}${esc(x.text)} <span class="who">&mdash; raised by ${esc(Store.member(x.author).name)}</span>
      </button>`;
    }).join('')}
  `;
}

ACTIONS.pickSpecial = (id) => withBusy(async () => {
  const c = Store.activeCourt;
  const ids = c.specialIds.includes(id) ? c.specialIds.filter((x) => x !== id) : [...c.specialIds, id];
  await Store.mutateCourt({ specialIds: ids });
});

/* IV. Standard Resolutions */
function riteStandard(c) {
  const delights = scrollByKind('delight');
  const duties = [...scrollByKind('remember'), ...scrollByKind('logistics')];
  const info = UI.axisInfo;
  if (!info) axisGaps().then((g) => { UI.axisInfo = g; if (UI.screen === 'ceremony') render(); }).catch(() => {});

  return `
    <div class="res-head delight">Of Delight &mdash; asked first</div>
    ${delights.length ? `<div style="margin:4px 0 10px">${delights.map((x) => `<div class="scroll-item"><span class="glyph">❧</span><span class="txt">${esc(x.text)} <span class="who">&mdash; ${esc(Store.member(x.author).name)}</span></span></div>`).join('')}</div>` : ''}
    <label class="field"><span class="lab">Celebrate &mdash; what made this week worth living?</span>
      <textarea data-field="celebrate" placeholder="Let it be recorded&hellip;">${esc(c.celebrate)}</textarea></label>
    <label class="field"><span class="lab">Correct &mdash; where did the week chafe?</span>
      <textarea data-field="chafe" placeholder="Name the friction&hellip;">${esc(c.chafe)}</textarea></label>
    <label class="field"><span class="lab">Choose &mdash; what delight shall we hold space for?</span>
      <textarea data-field="choose" placeholder="The delight we appoint&hellip;">${esc(c.choose)}</textarea></label>

    <div class="res-head delight">The Balance Scan &mdash; which has gone quiet?</div>
    <p class="dim small italic" style="margin-bottom:6px">Tap the realms this week's delights touched. ${info && info.total ? 'Quiet realms are marked.' : ''}</p>
    <div class="chips">
      ${AXES.map((a) => {
        const on = c.axes.includes(a.key);
        const gap = info ? info.gaps[a.key] : null;
        const quiet = info && info.total >= 2 && (gap === null || gap >= 2);
        const tag = quiet ? ` <span class="quiet-tag">(${gap === null ? 'never yet heard' : 'quiet ' + gap + ' courts'})</span>` : '';
        return `<button class="chip${on ? ' on' : ''}" data-act="axis" data-arg="${a.key}">${a.label}${tag}</button>`;
      }).join('')}
    </div>

    ${divider('⚖')}
    <div class="res-head duty">Of Duty &mdash; asked after, kept short</div>
    ${duties.length ? `<div class="duty-cap" style="margin:4px 0 10px">${duties.map((x) => `<div class="scroll-item"><span class="glyph">⚖</span><span class="txt">${esc(x.text)} <span class="who">&mdash; ${esc(Store.member(x.author).name)}</span></span></div>`).join('')}</div>` : ''}
    <label class="field"><span class="lab">What must we tend to &mdash; money, household, logistics?</span>
      <textarea data-field="duty" placeholder="Briefly&hellip;">${esc(c.duty)}</textarea></label>
    <label class="field"><span class="lab">What can we drop? <i>(To add anything, we remove something.)</i></span>
      <textarea data-field="drop" placeholder="Let something go&hellip;">${esc(c.drop)}</textarea></label>
  `;
}

ACTIONS.axis = (key) => withBusy(async () => {
  const c = Store.activeCourt;
  const axes = c.axes.includes(key) ? c.axes.filter((a) => a !== key) : [...c.axes, key];
  await Store.mutateCourt({ axes });
});

/* V. Special Resolutions (Sunday) / The Matter (Impromptu) */
function riteSpecial(c) {
  if (c.type === 'impromptu') {
    return `<label class="field"><span class="lab">The matter before the Court</span>
      <textarea data-field="matter" placeholder="State the question, and what was decided&hellip;" data-autofocus>${esc(c.matter)}</textarea></label>`;
  }
  const chosen = Store.council.scroll.filter((x) => c.specialIds.includes(x.id));
  if (!chosen.length) return '<p class="center dim italic">No special resolutions were called today. Proceed.</p>';
  return chosen.map((x) => `
    <div class="entry">
      <div class="lab">✦ ${esc(x.text)}</div>
      <label class="field" style="margin-top:4px">
        <textarea data-act-note="${x.id}" placeholder="The Court's discussion and decision&hellip;">${esc(c.specialNotes[x.id] || '')}</textarea>
      </label>
    </div>
  `).join('');
}

document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.dataset.actNote && Store.activeCourt) {
    Store.mutateCourt({ specialNotes: { [el.dataset.actNote]: el.value } }).catch(() => {});
  }
});

/* VI. Resolution Summary — draft the decrees */
function riteSummary(c) {
  return `
    ${c.decreeDrafts.length ? c.decreeDrafts.map((d) => `
      <div class="scroll-item">
        <span class="glyph">⚑</span>
        <span class="txt">${esc(d.text)} <span class="who">&mdash; ${esc(Store.member(d.assignee).name)}${d.due ? ', by ' + fmtDue(d.due) : ''}</span></span>
        <button class="del" data-act="dropDraft" data-arg="${d.id}">✕</button>
      </div>
    `).join('') : '<p class="center dim italic">No decrees drafted yet. This is permitted — not every Court issues orders.</p>'}
    ${divider('⚑')}
    <div class="section-label duty">Draft a Decree</div>
    <label class="field"><span class="lab">The decree</span><input type="text" id="draftText" placeholder="What shall be done&hellip;"></label>
    <div class="btn-row" style="align-items:flex-end">
      <label class="field" style="flex:1;margin:0"><span class="lab">Assigned to</span>
        <select id="draftWho">${Store.session.users.map((u) => `<option value="${esc(u)}"${u === Store.me ? ' selected' : ''}>${esc(Store.member(u).name)}</option>`).join('')}</select></label>
      <label class="field" style="flex:1;margin:0"><span class="lab">By (optional)</span><input type="date" id="draftDue"></label>
    </div>
    <div class="gap"></div>
    <button class="btn btn-gold" data-act="addDraft">Seal the Decree</button>
  `;
}

ACTIONS.addDraft = () => withBusy(async () => {
  const text = document.getElementById('draftText').value.trim();
  if (!text) throw new Error('A decree must say something.');
  const drafts = [...Store.activeCourt.decreeDrafts, {
    text, assignee: document.getElementById('draftWho').value, due: document.getElementById('draftDue').value || null,
  }];
  await Store.mutateCourt({ decreeDrafts: drafts });
});

ACTIONS.dropDraft = (id) => withBusy(() => Store.mutateCourt({
  decreeDrafts: Store.activeCourt.decreeDrafts.filter((d) => d.id !== id),
}));

/* VII. Conclusion Pronouncement */
function riteConclusion(c) {
  const sunday = c.type === 'sunday';
  return `
    ${sunday ? `
      <div class="verdict">
        <div class="vl">The Verdict of the Court</div>
        <div class="vq">Did we live more by choice this week than last?</div>
      </div>
      <div class="btn-row">
        <button class="btn btn-royal" data-act="adjourn" data-arg="choice">More by choice ❧</button>
        <button class="btn btn-quiet" data-act="adjourn" data-arg="held">Not this week</button>
      </div>
    ` : `
      <p class="law">The matter is decided. The Court prepares to rise.</p>
      <div class="gap"></div>
      <button class="btn btn-royal" data-act="adjourn" data-arg="held">Adjourn the Court</button>
    `}
    <div class="gap"></div>
    <div class="section-label">The Closing &mdash; Call &amp; Response</div>
    <div class="cr"><span class="who">The one who calls</span><span class="line">&ldquo;The ${sunday ? 'Sunday' : ''} Court is adjourned.&rdquo;</span></div>
    <div class="cr both"><span class="who">All, together &mdash; mugs raised</span><span class="line">&ldquo;Long live the life we choose.&rdquo;</span></div>
  `;
}

ACTIONS.adjourn = (verdict) => withBusy(async () => {
  // Heard delights/logistics/reminders are filed into this Court's record.
  const consumed = Store.council.scroll
    .filter((x) => x.kind !== 'special' || Store.activeCourt.specialIds.includes(x.id))
    .filter((x) => Store.activeCourt.type === 'sunday' || Store.activeCourt.specialIds.includes(x.id))
    .map((x) => x.id);
  await Store.closeCourt(verdict, consumed);
  UI.screen = 'home';
  UI.axisInfo = null;
  playFanfare(true);
  if (verdict === 'choice') fallPetals();
  toast('The Court is adjourned. Long live the life we choose.', true);
});

/* ---------- the Ledger ---------- */

function screenLedger() {
  const closed = Store.courts.filter((c) => c.closedAt);
  return sheet(`
    ${topbar('The Ledger')}
    <p class="subtitle" style="text-align:left">The archive of Courts past &mdash; what was celebrated, what chafed, the verdicts rendered.</p>
    ${divider()}
    ${closed.length ? closed.map((c) => `
      <button class="ledger-row" data-act="openCourt" data-arg="${c.id}">
        <span class="date">${fmtShort(c.closedAt)}</span>
        <span class="tag">${c.type === 'sunday' ? 'Sunday Court' : 'Impromptu'}</span>
        ${c.type === 'sunday' ? `<span class="v ${c.verdict}">${c.verdict === 'choice' ? '❧ by choice' : 'held'}</span>` : ''}
      </button>
    `).join('') : '<p class="center dim italic">No Courts have yet been held. The Ledger awaits its first entry.</p>'}
  `);
}

ACTIONS.openCourt = (id) => withBusy(async () => {
  UI.viewCourt = await Store.api('/api/courts/' + id);
  UI.screen = 'court';
});

function screenCourtDetail() {
  const c = UI.viewCourt;
  if (!c) { UI.screen = 'ledger'; return screenLedger(); }
  const entry = (lab, val, duty) => val && val.trim()
    ? `<div class="entry"><div class="lab${duty ? ' duty' : ''}">${lab}</div><p>${esc(val)}</p></div>` : '';
  const specials = (c.scrollHeard || []).filter((x) => (c.specialIds || []).includes(x.id));
  return sheet(`
    ${topbar(fmtShort(c.closedAt), 'ledger')}
    <p class="subtitle" style="text-align:left">${c.type === 'sunday' ? 'Sunday Court' : 'Impromptu Court'} &mdash; ${fmtDay(c.closedAt)}</p>
    ${c.type === 'sunday' ? `
      <div class="verdict" style="margin-top:14px">
        <div class="vl">The Verdict</div>
        <div class="vq">${c.verdict === 'choice' ? '&ldquo;More by choice.&rdquo; ❧' : '&ldquo;Not this week &mdash; the reign continues.&rdquo;'}</div>
      </div>` : ''}
    ${entry('Celebrated', c.celebrate)}
    ${entry('Where the week chafed', c.chafe)}
    ${entry('The delight appointed', c.choose)}
    ${c.axes && c.axes.length ? `<div class="entry"><div class="lab">Realms touched</div><div class="chips" style="margin-top:4px">${c.axes.map((a) => `<span class="chip">${esc((AXES.find((x) => x.key === a) || {}).label || a)}</span>`).join('')}</div></div>` : ''}
    ${entry('Tended to', c.duty, true)}
    ${entry('Let go', c.drop, true)}
    ${entry('The matter at hand', c.matter)}
    ${specials.map((x) => entry('✦ ' + esc(x.text), c.specialNotes[x.id] || '(decided without record)')).join('')}
    ${c.decreeDrafts && c.decreeDrafts.length ? `
      <div class="entry"><div class="lab duty">Decrees issued</div>
      ${c.decreeDrafts.map((d) => `<div class="decree"><span class="txt">⚑ ${esc(d.text)}</span><span class="meta">${esc(Store.member(d.assignee).name)}${d.due ? ' · by ' + fmtDue(d.due) : ''}</span></div>`).join('')}</div>` : ''}
    <span class="wax">♛</span>
  `);
}

/* ---------- the Council (my title + the seated members) ---------- */

function screenCouncil() {
  const me = Store.myStyle;
  return sheet(`
    ${topbar('The Council')}
    <p class="law">By what style shall the Court know you?
      <br><span class="speak">&ldquo;It is I, ${esc(me.title)}, ${esc(me.name)}.&rdquo;</span></p>
    ${divider('✦')}
    <label class="field"><span class="lab">My title</span>
      <input type="text" id="titleDraft" value="${esc(me.title)}" placeholder="Duchess of the Long Sunday"></label>
    <label class="field"><span class="lab">My name</span>
      <input type="text" id="nameDraft" value="${esc(me.name)}"></label>
    <button class="btn btn-royal" data-act="saveTitle">Let It Be Known</button>

    ${divider()}
    <div class="section-label">The Seated Members</div>
    ${Store.session.users.map((u) => {
      const m = Store.member(u);
      return `<div class="scroll-item">
        <span class="glyph">♛</span>
        <span class="txt">${esc(m.name)} <span class="who">&mdash; ${esc(m.title)}${u === Store.me ? ' (you)' : ''}</span></span>
        ${u === Store.me ? '' : `<button class="del" data-act="unseat" data-arg="${esc(u)}" aria-label="Unseat">✕</button>`}
      </div>`;
    }).join('')}
    <div class="gap"></div>
    <div class="section-label">Seat a New Member</div>
    <label class="field"><input type="text" id="memberDraft" placeholder="Their name" autocomplete="off"></label>
    <button class="btn btn-gold" data-act="seat">Seat at the Council Table</button>
  `);
}

ACTIONS.seat = () => withBusy(async () => {
  const name = document.getElementById('memberDraft').value.trim();
  if (!name) throw new Error('A member must have a name.');
  const council = await Store.mutateCouncil('/api/members', 'POST', { name });
  Store.session.users = Object.keys(council.members);
  Store.saveSession();
  toast(name + ' is seated at the Council', true);
});

ACTIONS.unseat = (user) => withBusy(async () => {
  if (!confirm('Unseat ' + Store.member(user).name + ' from the Council? Their past words remain in the Ledger.')) return;
  const council = await Store.mutateCouncil('/api/members/' + encodeURIComponent(user), 'DELETE');
  Store.session.users = Object.keys(council.members);
  Store.saveSession();
});

ACTIONS.saveTitle = () => withBusy(async () => {
  await Store.mutateCouncil('/api/members/me', 'PUT', {
    title: document.getElementById('titleDraft').value.trim(),
    name: document.getElementById('nameDraft').value.trim(),
  });
  UI.screen = 'home';
  toast('So it is proclaimed', true);
});

boot();

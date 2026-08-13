/* The Royal Council — static host + flat-file JSON API.
 * Local:  node server.js            → http://localhost:8080  (data in ./data)
 * Fly:    run via Dockerfile CMD    (PORT set by platform, DATA_DIR=/data volume)
 *
 * Same architecture as Boring Challenge: zero dependencies, PIN in the `x-pin`
 * header, acting user in `x-user`, atomic flat-file writes.
 *
 * Data layout:
 *   DATA_DIR/council.json      — members, the Scroll, decrees
 *   DATA_DIR/courts/<id>.json  — one file per Court session (the Ledger)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 8080;
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const COURT_DIR = path.join(DATA_DIR, 'courts');
const COUNCIL_PATH = path.join(DATA_DIR, 'council.json');
const PIN = String(process.env.PIN || '9090');
// Seed roster for a fresh install only — after that, members live in council.json
// and are managed in-app (seat/unseat from the Council screen).
const SEED_USERS = String(process.env.USERS || 'Buddy,Casey').split(',').map((s) => s.trim()).filter(Boolean);

fs.mkdirSync(COURT_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/* ---------- flat-file helpers (sync = naturally serialized, data is tiny) ---------- */

function atomicWrite(p, doc) {
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(doc, null, 2));
  fs.renameSync(tmp, p); // atomic on the same filesystem
}

function readCouncil() {
  if (!fs.existsSync(COUNCIL_PATH)) {
    const fresh = {
      members: Object.fromEntries(SEED_USERS.map((u) => [u, { title: 'Keeper of the Realm', name: u }])),
      scroll: [],   // { id, kind: delight|special|remember|logistics, text, author, at }
      decrees: [],  // { id, text, assignee, due, done, courtId, at }
    };
    atomicWrite(COUNCIL_PATH, fresh);
    return fresh;
  }
  return JSON.parse(fs.readFileSync(COUNCIL_PATH, 'utf8'));
}

function writeCouncil(doc) { atomicWrite(COUNCIL_PATH, doc); }

function courtPath(id) {
  if (!/^[a-z0-9]+$/.test(id)) return null; // ids are our own uid() output only
  return path.join(COURT_DIR, id + '.json');
}

function readCourt(id) {
  const p = courtPath(id);
  if (!p || !fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function writeCourt(doc) { atomicWrite(courtPath(doc.id), doc); }

function listCourts() {
  return fs.readdirSync(COURT_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      try {
        const d = JSON.parse(fs.readFileSync(path.join(COURT_DIR, f), 'utf8'));
        return { id: d.id, type: d.type, startedAt: d.startedAt, closedAt: d.closedAt, verdict: d.verdict };
      } catch (e) { return null; }
    })
    .filter(Boolean)
    .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
}

function uid() {
  return Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
}

/* ---------- request plumbing ---------- */

function pinOk(candidate) {
  const a = Buffer.from(String(candidate || ''));
  const b = Buffer.from(PIN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function sendJSON(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 1e6) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(new Error('invalid JSON')); }
    });
    req.on('error', reject);
  });
}

const SCROLL_KINDS = ['delight', 'special', 'remember', 'logistics'];
const AXES = ['us', 'family', 'friends', 'hobbies', 'exploration', 'relaxation'];

/* ---------- API ---------- */

async function handleAPI(req, res, urlPath) {
  const seg = urlPath.split('/').filter(Boolean); // ['api', ...]
  const method = req.method;

  if (seg[1] === 'login' && method === 'POST') {
    const body = await readBody(req);
    if (!pinOk(body.pin)) return sendJSON(res, 401, { error: 'The gate does not open. Wrong PIN.' });
    const c = readCouncil();
    return sendJSON(res, 200, { ok: true, users: Object.keys(c.members), members: c.members });
  }

  // Everything below requires the PIN header and a seated member.
  if (!pinOk(req.headers['x-pin'])) return sendJSON(res, 401, { error: 'Unauthorized' });
  const council = readCouncil();
  const members = () => Object.keys(council.members);
  const actor = String(req.headers['x-user'] || '');
  if (!members().includes(actor)) return sendJSON(res, 401, { error: 'Unknown user' });

  // GET /api/state — everything the client needs in one fetch
  if (seg[1] === 'state' && method === 'GET') {
    const courts = listCourts();
    const active = courts.find((c) => !c.closedAt);
    return sendJSON(res, 200, {
      council,
      courts,
      activeCourt: active ? readCourt(active.id) : null,
      users: members(),
    });
  }

  // PUT /api/members/me — set your own title/name
  if (seg[1] === 'members' && seg[2] === 'me' && method === 'PUT') {
    const body = await readBody(req);
    if (body.title != null) council.members[actor].title = String(body.title).slice(0, 60) || 'Keeper of the Realm';
    if (body.name != null) council.members[actor].name = String(body.name).slice(0, 40) || actor;
    writeCouncil(council);
    return sendJSON(res, 200, council);
  }

  // POST /api/members { name } — seat a new member at the Council table
  if (seg[1] === 'members' && seg.length === 2 && method === 'POST') {
    const body = await readBody(req);
    const name = String(body.name || '').replace(/[/\\]/g, '').trim().slice(0, 40);
    if (!name) return sendJSON(res, 400, { error: 'A member must have a name' });
    if (council.members[name]) return sendJSON(res, 400, { error: name + ' is already seated' });
    council.members[name] = { title: 'Keeper of the Realm', name };
    writeCouncil(council);
    return sendJSON(res, 200, council);
  }

  // DELETE /api/members/:name — unseat a member (never yourself, never the last)
  if (seg[1] === 'members' && seg.length === 3 && method === 'DELETE') {
    const name = seg[2];
    if (!council.members[name]) return sendJSON(res, 404, { error: 'No such member' });
    if (name === actor) return sendJSON(res, 400, { error: 'You cannot unseat yourself' });
    if (members().length <= 1) return sendJSON(res, 400, { error: 'The Council cannot be emptied' });
    delete council.members[name];
    writeCouncil(council);
    return sendJSON(res, 200, council);
  }

  // /api/scroll — the running inbox between Courts
  if (seg[1] === 'scroll') {
    if (seg.length === 2 && method === 'POST') {
      const body = await readBody(req);
      const text = String(body.text || '').trim();
      if (!text || !SCROLL_KINDS.includes(body.kind)) return sendJSON(res, 400, { error: 'kind and text required' });
      council.scroll.push({ id: uid(), kind: body.kind, text: text.slice(0, 500), author: actor, at: Date.now() });
      writeCouncil(council);
      return sendJSON(res, 200, council);
    }
    if (seg.length === 3 && method === 'DELETE') {
      council.scroll = council.scroll.filter((x) => x.id !== seg[2]);
      writeCouncil(council);
      return sendJSON(res, 200, council);
    }
  }

  // /api/decrees — action items; toggle done, strike from the record
  if (seg[1] === 'decrees' && seg.length === 3) {
    const d = council.decrees.find((x) => x.id === seg[2]);
    if (!d) return sendJSON(res, 404, { error: 'No such decree' });
    if (method === 'PATCH') {
      const body = await readBody(req);
      if (body.done != null) d.done = !!body.done;
      writeCouncil(council);
      return sendJSON(res, 200, council);
    }
    if (method === 'DELETE') {
      council.decrees = council.decrees.filter((x) => x.id !== seg[2]);
      writeCouncil(council);
      return sendJSON(res, 200, council);
    }
  }

  // /api/courts — sessions of the Court
  if (seg[1] === 'courts') {
    // POST /api/courts { type } — call the Court to session (or resume the open one)
    if (seg.length === 2 && method === 'POST') {
      const open = listCourts().find((c) => !c.closedAt);
      if (open) return sendJSON(res, 200, readCourt(open.id));
      const body = await readBody(req);
      const type = body.type === 'impromptu' ? 'impromptu' : 'sunday';
      const doc = {
        id: uid(),
        type,
        startedAt: Date.now(),
        closedAt: null,
        step: 1,
        introduced: [],       // users who spoke the Law of Introduction
        specialIds: [],       // scroll ids chosen to be heard today
        celebrate: '', chafe: '', choose: '',
        axes: [],             // balance-scan axes touched this Court
        duty: '', drop: '',
        specialNotes: {},     // scrollId -> decision text
        matter: '',           // impromptu: the single matter at hand
        decreeDrafts: [],     // { id, text, assignee, due }
        verdict: null,        // 'choice' | 'held'
        scrollHeard: [],      // snapshot of consumed scroll items, filed at close
      };
      writeCourt(doc);
      return sendJSON(res, 200, doc);
    }
    if (seg.length === 2 && method === 'GET') return sendJSON(res, 200, listCourts());

    if (seg.length >= 3) {
      const doc = readCourt(seg[2]);
      if (!doc) return sendJSON(res, 404, { error: 'No such court' });

      if (seg.length === 3 && method === 'GET') return sendJSON(res, 200, doc);

      // PATCH — advance the ceremony / record proceedings
      if (seg.length === 3 && method === 'PATCH') {
        if (doc.closedAt) return sendJSON(res, 400, { error: 'This Court is adjourned' });
        const body = await readBody(req);
        if (body.step != null) doc.step = Math.max(1, Math.min(7, parseInt(body.step, 10) || doc.step));
        for (const k of ['celebrate', 'chafe', 'choose', 'duty', 'drop', 'matter']) {
          if (body[k] != null) doc[k] = String(body[k]).slice(0, 2000);
        }
        if (Array.isArray(body.specialIds)) doc.specialIds = body.specialIds.map(String).slice(0, 50);
        if (Array.isArray(body.axes)) doc.axes = body.axes.filter((a) => AXES.includes(a));
        if (Array.isArray(body.introduced)) doc.introduced = body.introduced.filter((u) => members().includes(u));
        if (body.specialNotes && typeof body.specialNotes === 'object') {
          for (const [k, v] of Object.entries(body.specialNotes)) doc.specialNotes[String(k)] = String(v).slice(0, 1000);
        }
        if (Array.isArray(body.decreeDrafts)) {
          doc.decreeDrafts = body.decreeDrafts.slice(0, 30).map((d) => ({
            id: d.id && /^[a-z0-9]+$/.test(String(d.id)) ? String(d.id) : uid(),
            text: String(d.text || '').slice(0, 300),
            assignee: members().includes(d.assignee) ? d.assignee : actor,
            due: /^\d{4}-\d{2}-\d{2}$/.test(String(d.due || '')) ? d.due : null,
          })).filter((d) => d.text.trim());
        }
        writeCourt(doc);
        return sendJSON(res, 200, doc);
      }

      // POST /api/courts/:id/close { verdict, consumeScrollIds } — adjourn & file into the Ledger
      if (seg.length === 4 && seg[3] === 'close' && method === 'POST') {
        if (doc.closedAt) return sendJSON(res, 400, { error: 'Already adjourned' });
        const body = await readBody(req);
        doc.verdict = body.verdict === 'choice' ? 'choice' : 'held';
        doc.closedAt = Date.now();
        const consume = new Set(Array.isArray(body.consumeScrollIds) ? body.consumeScrollIds.map(String) : []);
        doc.specialIds.forEach((id) => consume.add(id));
        doc.scrollHeard = council.scroll.filter((x) => consume.has(x.id));
        council.scroll = council.scroll.filter((x) => !consume.has(x.id));
        for (const d of doc.decreeDrafts) {
          council.decrees.push({ id: d.id, text: d.text, assignee: d.assignee, due: d.due, done: false, courtId: doc.id, at: Date.now() });
        }
        writeCouncil(council);
        writeCourt(doc);
        return sendJSON(res, 200, { court: doc, council });
      }

      // DELETE — dissolve a Court (abandon an open session or expunge a record)
      if (seg.length === 3 && method === 'DELETE') {
        fs.unlinkSync(courtPath(doc.id));
        return sendJSON(res, 200, { ok: true });
      }
    }
  }

  return sendJSON(res, 404, { error: 'Not found' });
}

/* ---------- server ---------- */

http.createServer(async (req, res) => {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);

  if (urlPath.startsWith('/api/')) {
    try { await handleAPI(req, res, urlPath); }
    catch (e) { sendJSON(res, 400, { error: e.message || 'Bad request' }); }
    return;
  }

  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.join(ROOT, path.normalize(urlPath));
  if (!filePath.startsWith(ROOT) || filePath.startsWith(DATA_DIR)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    const ext = path.extname(filePath).toLowerCase();
    // sw.js must never be cached by intermediaries or the app can't update itself.
    const cache = ext === '.html' || filePath.endsWith('sw.js')
      ? 'no-cache'
      : 'public, max-age=3600';
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': cache,
    });
    res.end(data);
  });
}).listen(PORT, () => console.log('The Royal Council holds session at http://localhost:' + PORT));

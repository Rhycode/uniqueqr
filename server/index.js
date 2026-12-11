// Gate server: Express + better-sqlite3.   npm start   (or ./start.sh for HTTPS)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';
import os from 'node:os';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import express from 'express';
import * as core from './core.js';
import { runGenerate } from './generate.js';

const HERE = path.dirname(fileURLToPath(import.meta.url)), DIST = path.join(HERE, '..', 'dist');
const CFG = core.loadConfig(), db = core.db();
export const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

const A = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => res.status(e.status || 500).json({ detail: e.message }));
const fail = (status, msg) => Object.assign(new Error(msg), { status });
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// ------------------------------------------------------------------ auth
const failures = new Map();   // ip -> {n, until}
app.post('/api/login', A((req, res) => {
  const ip = req.ip, f = failures.get(ip) || { n: 0, until: 0 };
  if (f.until > Date.now()) throw fail(429, `Too many wrong PINs. Wait ${Math.ceil((f.until - Date.now()) / 1000)}s`);
  const pin = String(req.body?.pin ?? '').trim(); let name = null, role = null;
  if (eq(pin, CFG.admin_pin)) { name = 'Admin'; role = 'admin'; }
  else for (const [n, p] of Object.entries(CFG.staff)) if (eq(pin, p)) { name = n; role = 'staff'; break; }
  if (!name) { f.n++; f.until = f.n >= 5 ? Date.now() + 30000 : 0; failures.set(ip, f); throw fail(401, 'Wrong PIN'); }
  failures.delete(ip);
  const token = crypto.randomBytes(24).toString('base64url');
  db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(token, name, role, core.nowIso());
  res.json({ token, name, role });
}));
const who = (req, res, next) => {
  const tok = req.get('x-auth') || req.query.t, u = tok && db.prepare('SELECT name, role FROM sessions WHERE token=?').get(tok);
  if (!u) return res.status(401).json({ detail: 'Login required' });
  req.user = u; next();
};
const admin = (req, res, next) => who(req, res, () => (req.user.role === 'admin' ? next() : res.status(403).json({ detail: 'Admin PIN required' })));

// ------------------------------------------------------------------ scan logic (single place where an entry decision is made)
const tinfo = (t) => ({ serial: t.serial, tier: t.tier, price: t.price });
const log = (ts, serial, result, scanner, source, note = '', cid = null) =>
  db.prepare('INSERT INTO scans(ts,received_at,serial,result,scanner,source,note,cid) VALUES(?,?,?,?,?,?,?,?)').run(ts, core.nowIso(), serial ?? null, result, scanner, source, note ?? '', cid ?? null);

/** result: ok | used | invalid | void | unsold | early | valid */
export function process_({ payload, serial, scanner, ts, source = 'online', admit = true, cid = null }) {
  ts = ts || core.nowIso();
  if (cid) {                                              // idempotent replay of an already-synced scan
    const prev = db.prepare('SELECT serial, result FROM scans WHERE cid=? LIMIT 1').get(cid);
    if (prev) {
      const t = prev.serial && db.prepare('SELECT * FROM tickets WHERE serial=?').get(prev.serial);
      return { result: prev.result, replay: true, ...(t ? { ...tinfo(t), entered_at: t.entered_at, entered_by: t.entered_by } : {}) };
    }
  }
  let t;
  if (payload != null) {
    const token = core.verifyPayload(CFG.secret_key, payload);
    t = token && db.prepare('SELECT * FROM tickets WHERE token=?').get(token);
    if (!t) { log(ts, null, 'invalid', scanner, source, 'bad signature or unknown token', cid); return { result: 'invalid' }; }
  } else {
    t = db.prepare('SELECT * FROM tickets WHERE serial=?').get(String(serial || '').trim().toUpperCase());
    if (!t) { log(ts, serial, 'invalid', scanner, source, 'unknown serial', cid); return { result: 'invalid' }; }
  }
  const base = tinfo(t);
  if (t.void) { log(ts, t.serial, 'void', scanner, source, '', cid); return { result: 'void', ...base }; }
  if (CFG.require_sold_to_enter && t.sale !== 'sold') { log(ts, t.serial, 'unsold', scanner, source, '', cid); return { result: 'unsold', ...base }; }
  const startMs = CFG.scan_start ? Date.parse(CFG.scan_start) : NaN;
  if (Number.isFinite(startMs) && Date.parse(ts) < startMs) {
    log(ts, t.serial, 'early', scanner, source, `starts ${CFG.scan_start}`, cid);
    return { result: 'early', scan_start: CFG.scan_start, ...base };
  }
  if (t.entered_at) {
    log(ts, t.serial, 'used', scanner, source, `first entry ${t.entered_at} by ${t.entered_by}`, cid);
    return { result: 'used', entered_at: t.entered_at, entered_by: t.entered_by, ...base };
  }
  if (!admit) return { result: 'valid', sale: t.sale, ...base };
  const r = db.prepare('UPDATE tickets SET entered_at=?, entered_by=?, entered_via=? WHERE serial=? AND entered_at IS NULL').run(ts, scanner, source, t.serial);
  if (r.changes === 0) {                                  // lost a race with another phone
    t = db.prepare('SELECT * FROM tickets WHERE serial=?').get(t.serial);
    log(ts, t.serial, 'used', scanner, source, `race; first entry ${t.entered_at} by ${t.entered_by}`, cid);
    return { result: 'used', entered_at: t.entered_at, entered_by: t.entered_by, ...base };
  }
  log(ts, t.serial, 'ok', scanner, source, '', cid);
  return { result: 'ok', entered_at: ts, entered_by: scanner, sale: t.sale, ...base };
}

app.post('/api/scan', who, A((req, res) => res.json(process_({ payload: String(req.body.payload ?? ''), scanner: req.user.name }))));
app.post('/api/manual', who, A((req, res) => res.json(process_({ serial: req.body.serial, scanner: req.user.name, source: 'manual', admit: !!req.body.admit }))));
app.post('/api/sync', who, A((req, res) => {
  const scans = [...(req.body.scans || [])].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));   // oldest first
  const results = scans.map((s) => ({ ...process_({ payload: s.payload ?? undefined, serial: s.serial, scanner: s.scanner || req.user.name, ts: s.ts, source: s.payload ? 'sync' : 'sync-manual', cid: s.cid }), cid: s.cid }));
  res.json({ results });
}));
app.get('/api/event', (req, res) => res.json({ ...CFG.event, scan_start: CFG.scan_start || null }));
app.get('/api/tickets/list', who, A((req, res) => {
  const rows = db.prepare('SELECT * FROM tickets ORDER BY tier DESC, seq').all();
  res.json({ event: CFG.event, require_sold: !!CFG.require_sold_to_enter, scan_start: CFG.scan_start || null, generated_at: core.nowIso(),
    tickets: rows.map((r) => ({ s: r.serial, h: core.payloadHash(core.makePayload(CFG.secret_key, r.token)), t: r.tier, p: r.price, sl: r.sale, v: r.void, e: r.entered_at, b: r.entered_by })) });
}));

// ------------------------------------------------------------------ admin
app.get('/api/admin/stats', admin, A((req, res) => {
  const tiers = db.prepare(`SELECT tier, price, COUNT(*) total, COALESCE(SUM(entered_at IS NOT NULL),0) entered,
     COALESCE(SUM(sale='sold'),0) sold, COALESCE(SUM(void),0) void FROM tickets GROUP BY tier ORDER BY price DESC`).all().map((r) => ({ ...r }));
  const sum = (k) => tiers.reduce((a, t) => a + t[k], 0), buckets = {};
  for (const { entered_at } of db.prepare('SELECT entered_at FROM tickets WHERE entered_at IS NOT NULL').all()) {
    const d = new Date(entered_at); d.setMinutes(Math.floor(d.getMinutes() / 10) * 10, 0, 0);
    const k = d.toISOString(); buckets[k] = (buckets[k] || 0) + 1;
  }
  const rejected = db.prepare("SELECT COUNT(*) n FROM scans WHERE result IN ('used','invalid','void','unsold','early')").get().n;
  res.json({ tiers, total: sum('total'), entered: sum('entered'), sold: sum('sold'), void: sum('void'), rejected,
    timeline: Object.entries(buckets).sort().slice(-18), event: CFG.event });
}));
app.get('/api/admin/scans', admin, A((req, res) => {
  const lim = Math.min(+req.query.limit || 100, 1000), r = req.query.result;
  res.json(db.prepare(`SELECT s.*, t.tier, t.price FROM scans s LEFT JOIN tickets t ON t.serial=s.serial ${r ? 'WHERE s.result=?' : ''} ORDER BY s.id DESC LIMIT ?`).all(...(r ? [r, lim] : [lim])).map((x) => ({ ...x })));
}));
const tdict = (r) => ({ serial: r.serial, tier: r.tier, price: r.price, sale: r.sale, void: !!r.void, entered_at: r.entered_at, entered_by: r.entered_by, entered_via: r.entered_via, status: core.statusOf(r) });
app.get('/api/admin/tickets', admin, A((req, res) => {
  const { q = '', tier = '', status = '' } = req.query; let sql = 'SELECT * FROM tickets WHERE 1=1'; const a = [];
  if (q) { sql += ' AND serial LIKE ?'; a.push(`%${String(q).trim().toUpperCase()}%`); }
  if (tier) { sql += ' AND tier=?'; a.push(tier); }
  if (status === 'entered') sql += ' AND entered_at IS NOT NULL AND void=0';
  else if (status === 'void') sql += ' AND void=1';
  else if (status === 'sold' || status === 'unsold') { sql += ' AND sale=? AND void=0 AND entered_at IS NULL'; a.push(status); }
  sql += ' ORDER BY tier DESC, seq LIMIT ?'; a.push(Math.min(+req.query.limit || 100, 800));
  res.json({ tickets: db.prepare(sql).all(...a).map(tdict) });
}));
app.patch('/api/admin/ticket/:serial', admin, A((req, res) => {
  const s = req.params.serial, b = req.body;
  if (!db.prepare('SELECT 1 FROM tickets WHERE serial=?').get(s)) throw fail(404, 'No such ticket');
  if (b.sale === 'sold' || b.sale === 'unsold') db.prepare('UPDATE tickets SET sale=? WHERE serial=?').run(b.sale, s);
  if (typeof b.void === 'boolean') db.prepare('UPDATE tickets SET void=? WHERE serial=?').run(+b.void, s);
  if (b.reset_entry) db.prepare('UPDATE tickets SET entered_at=NULL, entered_by=NULL, entered_via=NULL WHERE serial=?').run(s);
  log(core.nowIso(), s, 'admin', req.user.name, 'admin', `sale=${b.sale} void=${b.void} reset_entry=${!!b.reset_entry}`);
  res.json(tdict(db.prepare('SELECT * FROM tickets WHERE serial=?').get(s)));
}));
app.post('/api/admin/bulk', admin, A((req, res) => {
  const { tier, first, last, sale } = req.body;
  if (sale !== 'sold' && sale !== 'unsold') throw fail(400, 'sale must be sold/unsold');
  const r = db.prepare('UPDATE tickets SET sale=? WHERE tier=? AND seq BETWEEN ? AND ?').run(sale, tier, first, last);
  log(core.nowIso(), null, 'admin', req.user.name, 'admin', `bulk ${tier} ${first}-${last} -> ${sale}`);
  res.json({ updated: r.changes });
}));
const csv = (rows) => rows.map((r) => r.map((v) => { v = v ?? ''; return /[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v; }).join(',')).join('\n') + '\n';
app.get('/api/admin/export/:kind.csv', admin, A((req, res) => {
  let rows;
  if (req.params.kind === 'entries') rows = [['time', 'received_at', 'serial', 'tier', 'price', 'result', 'scanner', 'source', 'note'],
    ...db.prepare('SELECT s.*, t.tier, t.price FROM scans s LEFT JOIN tickets t ON t.serial=s.serial ORDER BY s.id').all().map((r) => [r.ts, r.received_at, r.serial, r.tier, r.price, r.result, r.scanner, r.source, r.note])];
  else if (req.params.kind === 'entered') rows = [['serial', 'tier', 'price', 'entered_at', 'entered_by', 'via'],
    ...db.prepare('SELECT * FROM tickets WHERE entered_at IS NOT NULL ORDER BY entered_at').all().map((r) => [r.serial, r.tier, r.price, r.entered_at, r.entered_by, r.entered_via])];
  else throw fail(404, 'unknown export');
  res.type('text/csv').set('Content-Disposition', `attachment; filename="${req.params.kind}-${Date.now()}.csv"`).send(csv(rows));
}));
app.get('/api/admin/config', admin, (req, res) => res.json({ event: CFG.event, tiers: CFG.tiers, label: CFG.label, existing: core.existingCounts(), require_sold_to_enter: !!CFG.require_sold_to_enter, scan_start: CFG.scan_start || null }));
app.put('/api/admin/config', admin, A((req, res) => {
  const b = req.body;
  if (b.event) for (const k of ['name', 'date', 'venue']) if (k in b.event) CFG.event[k] = String(b.event[k]);
  if ('scan_start' in b) CFG.scan_start = b.scan_start ? String(b.scan_start).trim() : null;
  if (Array.isArray(b.tiers)) CFG.tiers = b.tiers.map((t) => ({ prefix: String(t.prefix), price: +t.price, quantity: +t.quantity }));
  if (b.label) for (const k of Object.keys(CFG.label)) if (k in b.label) CFG.label[k] = b.label[k];
  if (typeof b.require_sold_to_enter === 'boolean') CFG.require_sold_to_enter = b.require_sold_to_enter;
  core.saveConfig(CFG); res.json({ ok: true });
}));
app.post('/api/admin/generate', admin, A(async (req, res) => {
  let r; try { r = await runGenerate({ tiers: CFG.tiers, sample: !!req.body.sample, reprint: req.body.reprint || null }); } catch (e) { throw fail(400, e.message); }
  const d = r.dir && path.basename(r.dir);
  res.json({ ...r, dir: d, urls: r.files.map((f) => `/api/admin/download/${d}/${f}`), zip: d ? `/api/admin/download-zip/${d}` : null });
}));
app.post('/api/admin/reset-tickets', admin, A((req, res) => {
  db.exec('DELETE FROM scans; DELETE FROM tickets;');
  fs.rmSync(path.join(core.ROOT, 'output'), { recursive: true, force: true });
  fs.rmSync(path.join(core.ROOT, 'private', 'master.csv'), { force: true });
  res.json({ ok: true });
}));
app.get('/api/admin/outputs', admin, (req, res) => {
  const base = path.join(core.ROOT, 'output'); if (!fs.existsSync(base)) return res.json([]);
  res.json(fs.readdirSync(base).sort().reverse().slice(0, 20).filter((d) => fs.statSync(path.join(base, d)).isDirectory())
    .map((d) => ({ dir: d, files: fs.readdirSync(path.join(base, d)).filter((f) => f.endsWith('.pdf')).sort() })));
});
const safe = (...p) => { const base = path.resolve(core.ROOT, 'output'), x = path.resolve(base, ...p); if (!x.startsWith(base + path.sep)) throw fail(400, 'bad path'); return x; };
app.get('/api/admin/download/:d/:f', admin, A((req, res) => {
  const p = safe(req.params.d, req.params.f); if (!p.endsWith('.pdf') || !fs.existsSync(p)) throw fail(404, 'not found'); res.download(p);
}));
// minimal stored-ZIP writer (PDFs only - never the master CSV)
function zip(files) {
  const parts = [], central = []; let off = 0;
  for (const [name, data] of files) {
    const n = Buffer.from(name), crc = zlib.crc32 ? zlib.crc32(data) : 0, h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, n, data); central.push(c, n); off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
app.get('/api/admin/download-zip/:d', admin, A((req, res) => {
  const p = safe(req.params.d); if (!fs.existsSync(p)) throw fail(404, 'not found');
  const files = fs.readdirSync(p).filter((f) => f.endsWith('.pdf')).map((f) => [f, fs.readFileSync(path.join(p, f))]);
  res.type('application/zip').set('Content-Disposition', `attachment; filename="${req.params.d}-for-print-house.zip"`).send(zip(files));
}));
app.get('/api/admin/backup', admin, A((req, res) => {
  const dst = path.join(core.ROOT, 'private', `backup-${Date.now()}.db`); db.exec(`VACUUM INTO '${dst.replace(/'/g, "''")}'`); res.download(dst);
}));

// ------------------------------------------------------------------ static (built React app)
const noCache = { 'Cache-Control': 'no-cache' };
app.get('/', (req, res) => res.set(noCache).sendFile(path.join(DIST, 'index.html')));
app.get('/admin', (req, res) => res.set(noCache).sendFile(path.join(DIST, 'admin.html')));
app.get('/sw.js', (req, res) => res.set(noCache).type('application/javascript').sendFile(path.join(DIST, 'sw.js')));
app.use(express.static(DIST, { index: false, maxAge: '1h' }));
app.use('/api', (req, res) => res.status(404).json({ detail: 'not found' }));

// ------------------------------------------------------------------ start
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) console.warn('dist/ missing - run `npm run build` first (./start.sh does it).');
  const useHttp = ['1', 'true', 'yes'].includes(String(process.env.HTTP || '').toLowerCase()) || !!process.env.RENDER;
  const port = +process.env.PORT || (useHttp ? 8000 : 8443), host = process.env.HOST || '0.0.0.0';
  const ip = Object.values(os.networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal)?.address || 'localhost';
  let server;
  if (useHttp) server = http.createServer(app);
  else {
    const certDir = path.join(core.ROOT, 'private', 'cert'), kf = path.join(certDir, 'key.pem'), cf = path.join(certDir, 'cert.pem');
    if (!fs.existsSync(kf)) {
      const selfsigned = (await import('selfsigned')).default; fs.mkdirSync(certDir, { recursive: true });
      const pems = selfsigned.generate([{ name: 'commonName', value: 'gate-scanner' }], { days: 365, keySize: 2048, algorithm: 'sha256',
        extensions: [{ name: 'subjectAltName', altNames: [{ type: 7, ip }, { type: 7, ip: '127.0.0.1' }, { type: 2, value: 'localhost' }] }] });
      fs.writeFileSync(kf, pems.private, { mode: 0o600 }); fs.writeFileSync(cf, pems.cert);
    }
    server = https.createServer({ key: fs.readFileSync(kf), cert: fs.readFileSync(cf) }, app);
  }
  server.listen(port, host, () => {
    const proto = useHttp ? 'http' : 'https', shownHost = host === '0.0.0.0' ? ip : host;
    console.log(`\n  Scanner (open on phones):  ${proto}://${shownHost}:${port}/\n  Admin dashboard:           ${proto}://${shownHost}:${port}/admin\n  PINs are in config.json. Phones: accept the certificate warning once.\n`);
  });
}

// Core logic shared by the generator (CLI/web) and the gate server.
// Security model: config.json holds a random secret key (created once, never printed).
// Each ticket has a random 16-char token. QR payload = "<token>.<sig>", sig = base64url(HMAC-SHA256(secret, token)).slice(0,22).
// Phones working offline hold SHA-256 hashes of valid payloads, never the secret.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

export const ROOT = process.env.TICKET_HOME || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CONFIG_PATH = path.join(ROOT, 'config.json');
export const DB_PATH = process.env.TICKET_DB || path.join(ROOT, 'private', 'tickets.db');

export const DEFAULT_CONFIG = {
  event: { name: 'Your Event Name', date: 'Event Date', venue: 'Kalyani Rittik Sadan' },
  tiers: [
    { prefix: '700', price: 700, quantity: 130 },
    { prefix: '500', price: 500, quantity: 269 },
    { prefix: '300', price: 300, quantity: 346 },
  ],
  serial_width: 3,
  require_sold_to_enter: false,
  scan_start: null,
  label: { page_w: 210, page_h: 297, label_w: 45, label_h: 55, cols: 4, rows: 5, margin_left: null, margin_top: null,
           gap_x: 0, gap_y: 0, qr_mm: 30, quiet_modules: 4, guides: true },
  admin_pin: null,
  staff: {},
};

export function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), { mode: 0o600 });
}

export function loadConfig() {
  let cfg = fs.existsSync(CONFIG_PATH) ? JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) : structuredClone(DEFAULT_CONFIG);
  let changed = !fs.existsSync(CONFIG_PATH);
  if (process.env.SECRET_KEY && cfg.secret_key !== process.env.SECRET_KEY) { cfg.secret_key = process.env.SECRET_KEY; changed = true; }
  if (process.env.ADMIN_PIN && cfg.admin_pin !== process.env.ADMIN_PIN) { cfg.admin_pin = String(process.env.ADMIN_PIN).trim(); changed = true; }
  if (!cfg.secret_key) { cfg.secret_key = crypto.randomBytes(32).toString('hex'); changed = true; }   // never printed
  if (!cfg.admin_pin) { cfg.admin_pin = Array.from({ length: 6 }, () => crypto.randomInt(10)).join(''); changed = true; }
  if (!cfg.staff || !Object.keys(cfg.staff).length) { cfg.staff = { 'Gate 1': '1111', 'Gate 2': '2222', 'Gate 3': '3333' }; changed = true; }
  for (const [k, v] of Object.entries(DEFAULT_CONFIG)) if (!(k in cfg)) { cfg[k] = structuredClone(v); changed = true; }
  for (const [k, v] of Object.entries(DEFAULT_CONFIG.label)) if (!(k in cfg.label)) { cfg.label[k] = v; changed = true; }
  if (changed) saveConfig(cfg);
  return cfg;
}

// ---------------------------------------------------------------- crypto
export const sign = (secretHex, token) =>
  crypto.createHmac('sha256', Buffer.from(secretHex, 'hex')).update(token).digest('base64url').slice(0, 22);
export const makePayload = (secretHex, token) => `${token}.${sign(secretHex, token)}`;
export function verifyPayload(secretHex, payload) {
  if (typeof payload !== 'string' || payload.length > 80 || payload.split('.').length !== 2) return null;
  const [token, sig] = payload.split('.');
  if (token.length < 16) return null;
  const a = Buffer.from(sig), b = Buffer.from(sign(secretHex, token));
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? token : null;
}
export const payloadHash = (p) => crypto.createHash('sha256').update(p).digest('hex');

// ---------------------------------------------------------------- database
const SCHEMA = `
CREATE TABLE IF NOT EXISTS tickets(
  serial TEXT PRIMARY KEY, tier TEXT NOT NULL, price INTEGER NOT NULL, seq INTEGER NOT NULL,
  token TEXT UNIQUE NOT NULL, sig TEXT NOT NULL, sale TEXT NOT NULL DEFAULT 'unsold', void INTEGER NOT NULL DEFAULT 0,
  batch TEXT, created_at TEXT NOT NULL, entered_at TEXT, entered_by TEXT, entered_via TEXT);
CREATE TABLE IF NOT EXISTS scans(
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, received_at TEXT NOT NULL, serial TEXT, result TEXT NOT NULL,
  scanner TEXT, source TEXT, note TEXT, cid TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_scans_cid ON scans(cid);`;

let _db;
export function db() {
  if (_db) return _db;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  _db = new DatabaseSync(DB_PATH);
  _db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=30000;');
  _db.exec(SCHEMA);
  return _db;
}
export function nowIso() {                       // local time with offset, e.g. 2026-12-12T19:00:00+05:30
  const d = new Date(), p = (n) => String(n).padStart(2, '0'), off = -d.getTimezoneOffset(), a = Math.abs(off);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` +
         `${off >= 0 ? '+' : '-'}${p(Math.floor(a / 60))}:${p(a % 60)}`;
}
export const existingCounts = () => Object.fromEntries(db().prepare('SELECT tier, COUNT(*) n FROM tickets GROUP BY tier').all().map((r) => [r.tier, r.n]));

/** Top each tier up to its `quantity` (TOTAL wanted). Never duplicates serials/tokens. Returns the new ticket rows. */
export function createTickets(cfg, tiers, batch) {
  const d = db(), width = cfg.serial_width || 3, out = [];
  d.exec('BEGIN IMMEDIATE');
  try {
    for (const t of tiers) {
      const prefix = String(t.prefix).trim(), price = parseInt(t.price), qty = parseInt(t.quantity);
      if (!prefix || prefix.includes('-') || prefix.includes('.')) throw new Error(`bad prefix ${JSON.stringify(prefix)}`);
      const row = d.prepare('SELECT COALESCE(MAX(seq),0) m, MAX(price) p, COUNT(*) n FROM tickets WHERE tier=?').get(prefix);
      if (row.n && row.p !== price) throw new Error(`tier ${prefix} already exists with price ${row.p}; use a new prefix for a new price`);
      const ins = d.prepare('INSERT INTO tickets(serial,tier,price,seq,token,sig,batch,created_at) VALUES(?,?,?,?,?,?,?,?)');
      for (let seq = row.m + 1; seq <= row.m + Math.max(0, qty - row.n); seq++) {
        let token; do { token = crypto.randomBytes(12).toString('base64url'); } while (d.prepare('SELECT 1 FROM tickets WHERE token=?').get(token));
        const serial = `${prefix}-${String(seq).padStart(width, '0')}`, created_at = nowIso();
        ins.run(serial, prefix, price, seq, token, sign(cfg.secret_key, token), batch, created_at);
        out.push({ serial, tier: prefix, price, seq, token, batch, created_at });
      }
    }
    d.exec('COMMIT');
  } catch (e) { d.exec('ROLLBACK'); throw e; }
  return out;
}

export const statusOf = (r) => (r.void ? 'void' : r.entered_at ? 'entered' : r.sale);

export function writeMasterCsv(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const rows = db().prepare('SELECT * FROM tickets ORDER BY tier DESC, seq').all();
  fs.writeFileSync(file, ['serial,tier,price,token,status', ...rows.map((r) => [r.serial, r.tier, r.price, r.token, statusOf(r)].join(','))].join('\n') + '\n', { mode: 0o600 });
}

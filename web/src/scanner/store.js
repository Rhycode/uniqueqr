// Scanner brain (framework-free). Online: server decides. Offline: local list of payload hashes decides and scans are queued.
import { api, sha256 } from '../lib.js';

const LS = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full/blocked */ } return null; };
export const S = {
  sess: LS('sess'), list: LS('list'), queue: LS('queue') || [], conflicts: LS('conflicts') || [], mine: LS('mine') || 0,
  online: navigator.onLine, result: null, sheet: null, toast: null, busy: false, event: LS('event'),
};
const subs = new Set();
export const subscribe = (f) => (subs.add(f), () => subs.delete(f));
export const emit = () => { S.v = (S.v || 0) + 1; subs.forEach((f) => f()); };
let byHash = {}, bySerial = {};
export const tierOrder = () => { const pr = {}; (S.list?.tickets || []).forEach((t) => (pr[t.t] = t.p)); return Object.keys(pr).sort((a, b) => pr[b] - pr[a]); };
export function indexList() { byHash = {}; bySerial = {}; for (const t of S.list?.tickets || []) { byHash[t.h] = t; bySerial[t.s] = t; } }

/* ---------- feedback: one tone for success, a different one for failure ---------- */
let actx;
export function unlockAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch { /* no audio */ } }
export function beep(kind) {
  try {
    unlockAudio(); let t = actx.currentTime;
    const tone = (f, d, type, vol) => { const o = actx.createOscillator(), g = actx.createGain(); o.type = type; o.frequency.value = f; o.connect(g); g.connect(actx.destination);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.start(t); o.stop(t + d + 0.02); };
    if (kind === 'ok') { tone(880, 0.09, 'sine', 0.6); t += 0.09; tone(1320, 0.16, 'sine', 0.6); }
    else { tone(180, 0.35, 'sawtooth', 0.6); tone(130, 0.35, 'square', 0.3); }
  } catch { /* ignore */ }
  try { navigator.vibrate?.(kind === 'ok' ? 70 : [220, 90, 220, 90, 220]); } catch { /* ignore */ }
}

export function toast(text) { S.toast = text; emit(); setTimeout(() => { if (S.toast === text) { S.toast = null; emit(); } }, 2400); }
export function setOnline(v) { S.online = v; emit(); }
window.addEventListener('online', () => { setOnline(true); syncNow(true); });
window.addEventListener('offline', () => setOnline(false));

/* ---------- login ---------- */
export async function login(pin) {
  S.sess = await api('/api/login', { method: 'POST', body: { pin } }); LS('sess', S.sess); emit(); await afterLogin();
}
export function logout() {
  if (S.queue.length && !confirm(`${S.queue.length} scans are not synced yet. Log out anyway?`)) return;
  localStorage.removeItem('sess'); S.sess = null; emit();
}
export async function afterLogin() { if (S.online) { await downloadList(true); syncNow(true); } }

/* ---------- decisions ---------- */
export async function handlePayload(payload) {
  let r;
  if (S.online) {
    try { r = await api('/api/scan', { method: 'POST', body: { payload }, timeout: 3500 }, S.sess.token); applyLocal(r); }
    catch (e) { if (e.status === 401) r = { result: 'invalid', note: 'Session expired - log in again' }; else setOnline(false); }
  }
  if (!r) r = await offlineDecision(payload);
  present(r);
}
function scanStartBlock() {
  const at = S.list?.scan_start || S.event?.scan_start;
  const ms = at ? Date.parse(at) : NaN;
  return Number.isFinite(ms) && Date.now() < ms ? at : null;
}
async function offlineDecision(payload, serial) {
  if (!S.list) return { result: 'invalid', note: 'No ticket list on this phone - go online and download it' };
  const t = payload ? byHash[await sha256(payload)] : bySerial[(serial || '').trim().toUpperCase()];
  if (!t) return { result: 'invalid' };
  const base = { serial: t.s, tier: t.t, price: t.p };
  if (t.v) return { result: 'void', ...base };
  if (S.list.require_sold && t.sl !== 'sold') return { result: 'unsold', ...base };
  const earlyAt = scanStartBlock();
  if (earlyAt) return { result: 'early', scan_start: earlyAt, ...base };
  if (t.e) return { result: 'used', entered_at: t.e, entered_by: t.b, ...base };
  const ts = new Date().toISOString(); t.e = ts; t.b = S.sess.name; LS('list', S.list); S.mine++; LS('mine', S.mine);
  S.queue.push({ cid: crypto.randomUUID?.() || String(Math.random()).slice(2) + Date.now(), ts, scanner: S.sess.name, ...(payload ? { payload } : { serial: t.s }) });
  LS('queue', S.queue);
  return { result: 'ok', entered_at: ts, entered_by: S.sess.name, offline: true, ...base };
}
function applyLocal(r) {
  const t = r.serial && bySerial[r.serial]; if (!t) return;
  if (r.result === 'ok') { t.e = r.entered_at; t.b = r.entered_by; S.mine++; LS('mine', S.mine); }
  if (r.result === 'used') { t.e = r.entered_at; t.b = r.entered_by; }
  LS('list', S.list);
}
let rTimer;
export function present(r) {
  S.result = { ...r, at: new Date().toISOString(), who: S.sess.name }; S.busy = true; emit(); beep(r.result === 'ok' ? 'ok' : 'bad');
  clearTimeout(rTimer); rTimer = setTimeout(dismissResult, r.result === 'ok' ? 1800 : 5000);
}
export function dismissResult() { clearTimeout(rTimer); S.result = null; S.busy = !!S.sheet; emit(); }
export const onCode = (() => { let last = '', at = 0; return (text) => { const now = Date.now(); if (S.busy || (text === last && now - at < 3000)) return; last = text; at = now; S.busy = true; handlePayload(text); }; })();

/* ---------- manual entry ---------- */
export function openSheet(name) { S.sheet = name; S.busy = true; emit(); }
export function closeSheets() { S.sheet = null; S.busy = false; emit(); }
export async function manualCheck(serial) {
  serial = serial.trim().toUpperCase(); let r;
  if (S.online) { try { r = await api('/api/manual', { method: 'POST', body: { serial, admit: false }, timeout: 3500 }, S.sess.token); } catch { setOnline(false); } }
  if (!r) { const t = bySerial[serial], b = t && { serial: t.s, tier: t.t, price: t.p }, earlyAt = scanStartBlock();
    r = !t ? { result: 'invalid' } : t.v ? { result: 'void', ...b } : earlyAt ? { result: 'early', scan_start: earlyAt, ...b } : t.e ? { result: 'used', ...b, entered_at: t.e, entered_by: t.b } : { result: 'valid', ...b, sale: t.sl }; }
  if (r.result !== 'valid') beep('bad');
  return r;
}
export async function manualAdmit(serial) {
  let r;
  if (S.online) { try { r = await api('/api/manual', { method: 'POST', body: { serial, admit: true }, timeout: 3500 }, S.sess.token); applyLocal(r); } catch { setOnline(false); } }
  if (!r) r = await offlineDecision(null, serial);
  S.sheet = null; present(r);
}

/* ---------- list download + sync ---------- */
export async function downloadList(quiet) {
  try { S.list = await api('/api/tickets/list', { timeout: 20000 }, S.sess.token); LS('list', S.list); S.event = S.list.event; LS('event', S.event); indexList(); emit(); if (!quiet) toast(`Downloaded ${S.list.tickets.length} tickets`); }
  catch (e) { if (!quiet) toast('Download failed: ' + e.message); }
}
let syncing = false;
export async function syncNow(quiet) {
  if (syncing || !S.sess) return;
  if (!S.queue.length) { if (!quiet) await downloadList(); return; }
  syncing = true;
  try {
    const batch = S.queue.slice(0, 200);
    const { results } = await api('/api/sync', { method: 'POST', body: { scans: batch }, timeout: 20000 }, S.sess.token);
    const done = new Set(results.map((r) => r.cid));
    for (const r of results) if (r.result !== 'ok' && !r.replay) S.conflicts.push({ serial: r.serial || '?', result: r.result, first: r.entered_at, by: r.entered_by });
    S.queue = S.queue.filter((q) => !done.has(q.cid)); LS('queue', S.queue); LS('conflicts', S.conflicts); S.online = true;
    await downloadList(true); if (!quiet) toast(`Synced ${results.length} scans`);
  } catch (e) { if (!quiet) toast('Sync failed: ' + (e.message || 'offline')); if (!e.status) S.online = false; }
  finally { syncing = false; emit(); if (S.queue.length && S.online) setTimeout(() => syncNow(true), 1500); }
}
setInterval(() => { if (S.sess && S.queue.length && navigator.onLine) syncNow(true); }, 15000);
setInterval(() => { if (S.sess && navigator.onLine && !S.queue.length && !S.busy) api('/api/event').then(() => setOnline(true)).catch(() => setOnline(false)); }, 12000);

indexList();
api('/api/event').then((e) => { S.event = e; LS('event', e); emit(); }).catch(() => {});
if (S.sess && S.online) afterLogin();
// handy for tests / design rendering
window.__app = { handlePayload, openManual: () => openSheet('manual'), openSync: () => openSheet('sync'), closeSheets, setOnline, get S() { return S; } };

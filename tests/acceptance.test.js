import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'tickettest-'));
process.env.TICKET_HOME = HOME;
const core = await import('../server/core.js');
const { runGenerate } = await import('../server/generate.js');
const { makePdf } = await import('../server/labels.js');
const { app } = await import('../server/index.js');
const CFG = core.loadConfig(), db = core.db();
const server = app.listen(0); const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => server.close());

const call = async (method, url, body, headers = {}) => {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const ct = r.headers.get('content-type') || ''; return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
};
const login = async (pin) => ({ 'x-auth': (await call('POST', '/api/login', { pin })).body.token });
const staff = (n = 'Gate 1') => login(CFG.staff[n]), adminH = () => login(CFG.admin_pin);
const payloadOf = (serial) => core.makePayload(CFG.secret_key, db.prepare('SELECT token FROM tickets WHERE serial=?').get(serial).token);
const count = (sql, ...a) => db.prepare(sql).get(...a);

let gen;
test('01 generating 130+269+346 gives 745 unique serials and tokens', async () => {
  gen = await runGenerate();
  const r = count('SELECT COUNT(*) n, COUNT(DISTINCT serial) s, COUNT(DISTINCT token) t FROM tickets');
  assert.deepEqual([r.n, r.s, r.t], [745, 745, 745]);
  assert.deepEqual(gen.created, { 300: 346, 500: 269, 700: 130 });
  const toks = db.prepare('SELECT token FROM tickets ORDER BY seq').all().map((x) => x.token);
  assert.ok(toks.every((t) => t.length >= 16));
  assert.notDeepEqual(toks, [...toks].sort());                               // not sequential
  const pdfs = fs.readdirSync(gen.dir).filter((f) => f.endsWith('.pdf')); assert.equal(pdfs.length, 3);
  assert.ok(fs.existsSync(path.join(HOME, 'private', 'master.csv')));
  for (const f of pdfs) assert.ok(!fs.readFileSync(path.join(gen.dir, f)).includes(CFG.secret_key));   // secret never in outputs
});

test('02 re-running creates nothing; adding more continues the numbering', async () => {
  assert.equal(Object.keys((await runGenerate()).created).length, 0);
  assert.deepEqual((await runGenerate({ add: { 300: 5 } })).created, { 300: 5 });
  assert.equal(count('SELECT COUNT(*) n, COUNT(DISTINCT token) t FROM tickets').t, 750);
  assert.equal(count("SELECT MAX(seq) m FROM tickets WHERE tier='300'").m, 351);
  db.prepare("DELETE FROM tickets WHERE tier='300' AND seq>346").run();
  CFG.tiers.find((t) => t.prefix === '300').quantity = 346; core.saveConfig(CFG);
});

test('03 scanning the same QR twice: second is RED already used', async () => {
  const p = payloadOf('500-010');
  const a = (await call('POST', '/api/scan', { payload: p }, await staff('Gate 1'))).body;
  assert.equal(a.result, 'ok'); assert.equal(a.tier, '500'); assert.equal(a.price, 500); assert.equal(a.serial, '500-010');
  const b = (await call('POST', '/api/scan', { payload: p }, await staff('Gate 2'))).body;
  assert.equal(b.result, 'used'); assert.equal(b.entered_by, 'Gate 1'); assert.equal(b.entered_at, a.entered_at);
});

test('04 editing any single character of a QR is INVALID', async () => {
  const h = await staff(), p = payloadOf('700-005'); let n = 0;
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '.') continue;
    const bad = p.slice(0, i) + (p[i] !== 'A' ? 'A' : 'B') + p.slice(i + 1);
    assert.equal((await call('POST', '/api/scan', { payload: bad }, h)).body.result, 'invalid', `position ${i}`); n++;
  }
  assert.ok(n >= 38);
  for (const junk of ['', 'hello', p + 'x', p.split('.')[0], '.' + p.split('.')[1], p.toUpperCase()]) assert.equal((await call('POST', '/api/scan', { payload: junk }, h)).body.result, 'invalid');
  assert.equal((await call('POST', '/api/scan', { payload: p }, h)).body.result, 'ok');   // invalid attempts never consume the ticket
});

test('05 offline queue syncs; a duplicate from another phone shows USED; retries are idempotent', async () => {
  const ha = await staff('Gate 2'), hb = await staff('Gate 3'), t0 = '2026-12-12T19:00:00+05:30', t1 = '2026-12-12T19:00:09+05:30', p = payloadOf('300-020');
  const ra = (await call('POST', '/api/sync', { scans: [{ cid: 'a1', ts: t0, payload: p }, { cid: 'a2', ts: t0, payload: payloadOf('300-021') }] }, ha)).body.results;
  assert.deepEqual(ra.map((x) => x.result), ['ok', 'ok']);
  const rb = (await call('POST', '/api/sync', { scans: [{ cid: 'b1', ts: t1, payload: p }, { cid: 'b2', ts: t1, serial: '300-022' }] }, hb)).body.results;
  assert.equal(rb[0].result, 'used'); assert.equal(rb[0].entered_by, 'Gate 2'); assert.equal(rb[1].result, 'ok');
  assert.equal((await call('POST', '/api/sync', { scans: [{ cid: 'a1', ts: t0, payload: p }] }, ha)).body.results[0].result, 'ok');
  const e = count("SELECT entered_by, entered_at FROM tickets WHERE serial='300-020'"); assert.deepEqual([e.entered_by, e.entered_at], ['Gate 2', t0]);
  assert.equal(count("SELECT COUNT(*) n FROM scans WHERE cid='a1'").n, 1);
});

test('06 void, manual entry, auth and admin endpoints', async () => {
  const ah = await adminH(), h = await staff();
  await call('PATCH', '/api/admin/ticket/500-030', { void: true }, ah);
  assert.equal((await call('POST', '/api/scan', { payload: payloadOf('500-030') }, h)).body.result, 'void');
  assert.equal((await call('POST', '/api/manual', { serial: '500-031', admit: false }, h)).body.result, 'valid');
  assert.equal((await call('POST', '/api/manual', { serial: '500-031', admit: true }, h)).body.result, 'ok');
  assert.equal((await call('POST', '/api/manual', { serial: '999-999' }, h)).body.result, 'invalid');
  const st = (await call('GET', '/api/admin/stats', null, ah)).body;
  assert.equal(st.total, 745); assert.ok(st.entered >= 5); assert.deepEqual(st.tiers.map((t) => t.tier).sort(), ['300', '500', '700']);
  assert.equal((await call('GET', '/api/admin/stats', null, h)).status, 403);
  assert.equal((await call('GET', '/api/admin/stats')).status, 401);
  assert.equal((await call('POST', '/api/scan', { payload: 'x' })).status, 401);
  const csv = (await call('GET', '/api/admin/export/entries.csv', null, ah)).body; assert.ok(csv.includes('500-010') && csv.split('\n').length > 10);
  const lst = (await call('GET', '/api/tickets/list', null, h)).body.tickets; assert.equal(lst.length, 745); assert.equal(new Set(lst.map((t) => t.h)).size, 745);
  const zipRes = await fetch(`${base}/api/admin/download-zip/${path.basename(gen.dir)}?t=${ah['x-auth']}`); assert.equal(zipRes.status, 200);
  assert.ok(!(Buffer.from(await zipRes.arrayBuffer()).includes('master.csv')));
});

test('07 a printed 25 mm QR decodes (rendered from the PDF)', async (t) => {
  try { execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' }); } catch { return t.skip('pdftoppm not installed'); }
  const cfg = core.loadConfig(); cfg.label.qr_mm = 25;
  const row = db.prepare("SELECT * FROM tickets WHERE serial='500-100'").get(), pdf = path.join(HOME, 'one.pdf');
  assert.equal(await makePdf(pdf, [row], cfg), 25);
  const expected = core.makePayload(cfg.secret_key, row.token), res = {};
  for (const dpi of [600, 300, 200]) {
    execFileSync('pdftoppm', ['-r', String(dpi), '-png', '-singlefile', pdf, path.join(HOME, `p${dpi}`)]);
    const png = PNG.sync.read(fs.readFileSync(path.join(HOME, `p${dpi}.png`)));
    res[dpi] = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data === expected;
  }
  const png = PNG.sync.read(fs.readFileSync(path.join(HOME, 'p300.png')));        // phone-like noise on the 300 dpi render
  let s = 12345; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 40;
  const d = new Uint8ClampedArray(png.data); for (let i = 0; i < d.length; i += 4) { const n = rnd(); d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  res.noisy = jsQR(d, png.width, png.height)?.data === expected;
  assert.ok(res[600] && res[300] && res[200] && res.noisy, JSON.stringify(res));
});

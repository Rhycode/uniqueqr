#!/usr/bin/env node
// QR ticket generator (CLI + used by the admin page).
//   npm run generate                          top up every tier in config.json to its quantity
//   npm run generate -- --tier 700:700:130 --tier 500:500:269    prefix:price:total quantity
//   npm run generate -- --add 300:50          add 50 MORE tickets to tier 300
//   npm run generate -- --sample              10-ticket test-print PDF
//   npm run generate -- --reprint 500         rebuild the PDF of ALL tickets of tier 500
// Re-running never duplicates serials or tokens. The secret key is never printed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as core from './core.js';
import { makePdf } from './labels.js';

const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };

export async function runGenerate({ tiers, add, sample = false, reprint = null, persistTiers = true } = {}) {
  const cfg = core.loadConfig(), d = core.db(); tiers = tiers || cfg.tiers;
  if (add) { const have = core.existingCounts(); tiers = tiers.map((t) => (t.prefix in add ? { ...t, quantity: (have[t.prefix] || 0) + add[t.prefix] } : t)); }
  const batch = stamp(), res = { batch, files: [], created: {}, dir: null }, out = path.join(core.ROOT, 'output');
  if (sample) {
    const rows = d.prepare('SELECT * FROM tickets ORDER BY seq, tier DESC LIMIT 10').all();
    if (!rows.length) throw new Error('No tickets yet - generate first.');
    const dir = path.join(out, `sample-${batch}`); fs.mkdirSync(dir, { recursive: true });
    await makePdf(path.join(dir, 'sample-10.pdf'), rows, cfg, { title: 'SAMPLE', sample: true });
    return { ...res, dir, files: ['sample-10.pdf'] };
  }
  if (reprint) {
    const rows = d.prepare('SELECT * FROM tickets WHERE tier=? ORDER BY seq').all(reprint);
    const dir = path.join(out, `reprint-${reprint}-${batch}`); fs.mkdirSync(dir, { recursive: true });
    await makePdf(path.join(dir, `tier-${reprint}.pdf`), rows, cfg, { title: `Tier ${reprint}` });
    return { ...res, dir, files: [`tier-${reprint}.pdf`], created: { [reprint]: rows.length } };
  }
  const fresh = core.createTickets(cfg, tiers, batch);
  if (persistTiers) { cfg.tiers = tiers.map((t) => ({ prefix: String(t.prefix), price: +t.price, quantity: +t.quantity })); core.saveConfig(cfg); }
  core.writeMasterCsv(path.join(core.ROOT, 'private', 'master.csv'));
  const dir = path.join(out, `batch-${batch}`); if (fresh.length) fs.mkdirSync(dir, { recursive: true });
  const by = {}; for (const t of fresh) (by[t.tier] ||= []).push(t);
  for (const [tier, rows] of Object.entries(by)) {          // one PDF per tier -> the print house can't mix them up
    const name = `tier-${tier}-${rows[0].serial}_to_${rows.at(-1).serial}.pdf`;
    await makePdf(path.join(dir, name), rows, cfg, { title: `Tier ${tier} Rs ${rows[0].price}  ${rows[0].serial} - ${rows.at(-1).serial}` });
    res.files.push(name); res.created[tier] = rows.length;
  }
  return { ...res, dir };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), get = (f) => a.flatMap((x, i) => (x === f ? [a[i + 1]] : []));
  const tiers = get('--tier').length ? get('--tier').map((s) => { const [prefix, price, quantity] = s.split(':'); return { prefix, price: +price, quantity: +quantity }; }) : undefined;
  const add = get('--add').length ? Object.fromEntries(get('--add').map((s) => { const [p, n] = s.split(':'); return [p, +n]; })) : undefined;
  const r = await runGenerate({ tiers, add, sample: a.includes('--sample'), reprint: get('--reprint')[0] });
  if (a.includes('--sample') || get('--reprint').length) console.log(`Wrote ${r.dir}/${r.files[0]}`);
  else {
    const total = Object.values(r.created).reduce((x, y) => x + y, 0);
    console.log(`Created ${total} new tickets`, total ? r.created : '(nothing new - already up to date)');
    if (total) { console.log(`Print-house PDFs (send ONLY these): ${r.dir}`); r.files.forEach((f) => console.log('   ', f)); }
    console.log(`Master CSV (keep private): ${path.join(core.ROOT, 'private', 'master.csv')}`);
  }
}

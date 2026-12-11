import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { api, tierColor, hhmmss, hhmm } from '../lib.js';

const Ctx = React.createContext(null);
const useAuth = () => React.useContext(Ctx);
const useToast = () => { const [t, setT] = useState(null); return [t, (x) => { setT(x); setTimeout(() => setT(null), 2600); }]; };
const TierChip = ({ tier, order }) => <span className="tier" style={{ '--tc': tierColor(tier, order) }}>{tier}</span>;

/* ================= dashboard ================= */
function Dashboard() {
  const { A, order, setOrder } = useAuth(); const [d, setD] = useState(null);
  useEffect(() => {
    let on = true;
    const load = async () => { const [st, sc] = await Promise.all([A('/api/admin/stats'), A('/api/admin/scans?limit=9')]); if (on) { setOrder(st.tiers.map((t) => String(t.tier))); setD({ st, sc }); } };
    load().catch(() => {}); const t = setInterval(() => load().catch(() => {}), 3000); return () => { on = false; clearInterval(t); };
  }, []);
  if (!d) return null;
  const { st, sc } = d, pct = st.total ? Math.round((st.entered / st.total) * 100) : 0, R = 54, C = 2 * Math.PI * R, mx = Math.max(1, ...st.timeline.map((x) => x[1]));
  return (
    <>
      <div className="flex items-end justify-between gap-4 mb-[22px]">
        <div><h1 className="m-0 text-[28px] font-bold tracking-tight">{st.event.name}</h1><p className="mt-1 text-mute">{st.event.date} · {st.event.venue}</p></div>
        <div className="flex gap-2.5"><span className="pill on"><i />Live · refreshes every 3s</span><a className="btn sm" href={`/api/admin/export/entries.csv?t=${useAuth().token}`}>Export entry log CSV</a></div>
      </div>
      <div className="grid grid-cols-4 gap-4 mb-4">
        <div className="kpi panel col-span-2 flex items-center gap-[26px]">
          <svg width="132" height="132" viewBox="0 0 132 132"><circle cx="66" cy="66" r={R} fill="none" stroke="#232a3a" strokeWidth="14" /><circle cx="66" cy="66" r={R} fill="none" stroke="#ffb224" strokeWidth="14" strokeLinecap="round" strokeDasharray={`${(C * pct) / 100} ${C}`} transform="rotate(-90 66 66)" /><text x="66" y="74" textAnchor="middle" fill="#eef1f8" fontSize="28" fontWeight="900">{pct}%</text></svg>
          <div><div className="text-[13px] text-mute font-semibold">ENTERED / TOTAL</div><div className="text-[40px] font-black tracking-tight">{st.entered}<small className="text-lg text-mute font-bold"> / {st.total}</small></div><div className="text-[13px] text-mute">{st.total - st.entered} tickets still outside</div></div>
        </div>
        <div className="kpi panel"><div className="text-[13px] text-mute font-semibold">SOLD</div><div className="text-[40px] font-black tracking-tight">{st.sold}<small className="text-lg text-mute font-bold"> / {st.total}</small></div><div className="text-[13px] text-mute">{st.total - st.sold} unsold</div></div>
        <div className="kpi panel"><div className="text-[13px] text-mute font-semibold">REJECTED SCANS</div><div className="text-[40px] font-black tracking-tight text-[#ff9a93]">{st.rejected}</div><div className="text-[13px] text-mute">{st.void} voided tickets</div></div>
      </div>
      <div className="grid grid-cols-3 gap-4 mb-4">
        {st.tiers.map((t) => { const c = tierColor(t.tier, order); return (
          <div key={t.tier} className="panel" style={{ '--tc': c }}>
            <div className="flex justify-between items-center mb-3"><span className="tier" style={{ '--tc': c }}>TIER {t.tier}</span><b className="text-lg">Rs {t.price}</b></div>
            <div className="text-[30px] font-black my-2">{t.entered}<small className="text-mute text-[15px] font-bold"> / {t.total} entered</small></div>
            <div className="bar"><i style={{ width: `${t.total ? (t.entered / t.total) * 100 : 0}%` }} /></div>
            <div className="flex justify-between text-mute text-xs mt-2.5"><span>{t.sold} sold</span><span>{t.total - t.entered} left</span><span>{t.void} void</span></div>
          </div>); })}
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: '1.4fr 1fr' }}>
        <div className="panel"><h3>Entries per 10 minutes</h3>
          {st.timeline.length ? <div className="flex items-end gap-1.5 h-[300px] mb-[30px]">{st.timeline.map(([k, n]) => (
            <div key={k} title={n} className="flex-1 rounded-t-md rounded-b-sm min-h-[3px] relative bg-gradient-to-b from-gold to-[#a35f00]" style={{ height: `${Math.max(3, (n / mx) * 100)}%` }}>
              <span className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-[10px] text-dim whitespace-nowrap">{hhmm(k)}</span></div>))}</div>
            : <div className="text-mute py-10">No entries yet</div>}
        </div>
        <div className="panel"><h3>Recent scans</h3>
          {sc.length ? sc.map((s) => { const ok = s.result === 'ok'; return (
            <div key={s.id} className="flex items-center gap-3 py-2.5 border-t border-line first:border-0">
              <div className={`w-[34px] h-[34px] rounded-[10px] grid place-items-center ${ok ? 'bg-[#0c2a1e] text-[#6ee7a8]' : 'bg-[#2a1214] text-[#ff9a93]'}`}>{ok ? '✓' : '✕'}</div>
              <div><b className="font-mono">{s.serial || '—'}</b> <span className={`res ${s.result}`}>{s.result.toUpperCase()}</span><div className="text-xs text-mute">{s.scanner} · {s.source}</div></div>
              <div className="ml-auto text-mute text-xs">{hhmmss(s.ts)}</div></div>); }) : <div className="text-mute">No scans yet</div>}
        </div>
      </div>
    </>
  );
}

/* ================= tickets ================= */
function Tickets() {
  const { A, order, setOrder, token } = useAuth(); const [toast, say] = useToast();
  const [F, setF] = useState({ q: '', tier: '', status: '' }); const [rows, setRows] = useState([]); const [bulk, setBulk] = useState({ tier: '', first: '', last: '' });
  const load = useCallback(async () => { const r = await A(`/api/admin/tickets?q=${encodeURIComponent(F.q)}&tier=${F.tier}&status=${F.status}&limit=60`); setRows(r.tickets); }, [F]);
  useEffect(() => { A('/api/admin/stats').then((s) => { const o = s.tiers.map((t) => String(t.tier)); setOrder(o); setBulk((b) => ({ ...b, tier: b.tier || o[0] })); }); }, []);
  useEffect(() => { const t = setTimeout(() => load().catch(() => {}), 150); return () => clearTimeout(t); }, [load]);
  const patch = async (s, b) => { await A(`/api/admin/ticket/${s}`, { method: 'PATCH', body: b }); say(`${s} updated`); load(); };
  const doBulk = async (sale) => { const r = await A('/api/admin/bulk', { method: 'POST', body: { tier: bulk.tier, first: +bulk.first, last: +bulk.last, sale } }); say(`${r.updated} tickets marked ${sale}`); load(); };
  return (
    <>
      <div className="mb-[22px]"><h1 className="m-0 text-[28px] font-bold tracking-tight">Tickets</h1><p className="mt-1 text-mute">Search by serial, mark sold, void, or reset a test entry.</p></div>
      <div className="flex gap-2.5 items-center mb-4 flex-wrap">
        <div className="flex-1 min-w-[220px] flex items-center gap-2.5 bg-bg2 border border-line2 rounded-xl px-3.5">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8d97ae" strokeWidth="2.4" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
          <input className="flex-1 bg-transparent border-0 py-3 outline-0 font-mono text-[15px] uppercase text-[#eef1f8]" placeholder="Search serial e.g. 500-04" value={F.q} onChange={(e) => setF({ ...F, q: e.target.value })} /></div>
        <div className="seg">{[['', 'All tiers'], ...order.map((t) => [t, `Tier ${t}`])].map(([v, l]) => <button key={v} className={F.tier === v ? 'on' : ''} onClick={() => setF({ ...F, tier: v })}>{l}</button>)}</div>
        <div className="seg">{[['', 'All'], ['sold', 'Sold'], ['unsold', 'Unsold'], ['entered', 'Entered'], ['void', 'Void']].map(([v, l]) => <button key={v} className={F.status === v ? 'on' : ''} onClick={() => setF({ ...F, status: v })}>{l}</button>)}</div>
      </div>
      <div className="panel !py-2 !px-3.5"><table className="w-full border-collapse text-sm"><thead><tr>{['Serial', 'Tier', 'Price', 'Status', 'Entry'].map((h) => <th key={h}>{h}</th>)}<th className="!text-right">Actions</th></tr></thead>
        <tbody id="tb">{rows.map((t) => (
          <tr key={t.serial}><td className="font-mono"><b>{t.serial}</b></td><td><TierChip tier={t.tier} order={order} /></td><td>Rs {t.price}</td>
            <td><span className={`res ${t.status}`}>{t.status.toUpperCase()}</span></td>
            <td className="text-mute text-[13px]">{t.entered_at ? `${hhmmss(t.entered_at)} · ${t.entered_by}` : '—'}</td>
            <td className="text-right whitespace-nowrap space-x-1.5">
              <button className="btn sm" onClick={() => patch(t.serial, { sale: t.sale === 'sold' ? 'unsold' : 'sold' })}>{t.sale === 'sold' ? 'Mark unsold' : 'Mark sold'}</button>
              <button className="btn sm red" onClick={() => patch(t.serial, { void: !t.void })}>{t.void ? 'Un-void' : 'Void'}</button>
              {t.entered_at && <button className="btn sm" onClick={() => confirm(`Reset entry for ${t.serial}? (for test scans only)`) && patch(t.serial, { reset_entry: true })}>Reset entry</button>}</td></tr>))}
          {!rows.length && <tr><td colSpan="6" className="text-mute">No tickets match</td></tr>}</tbody></table></div>
      <div className="panel mt-4"><h3>Bulk mark sold / unsold</h3>
        <div className="flex gap-2.5 items-center flex-wrap"><select className="in" value={bulk.tier} onChange={(e) => setBulk({ ...bulk, tier: e.target.value })}>{order.map((t) => <option key={t}>{t}</option>)}</select>
          <input className="in w-[110px]" type="number" placeholder="from #" value={bulk.first} onChange={(e) => setBulk({ ...bulk, first: e.target.value })} />
          <input className="in w-[110px]" type="number" placeholder="to #" value={bulk.last} onChange={(e) => setBulk({ ...bulk, last: e.target.value })} />
          <button className="btn sm" onClick={() => doBulk('sold')}>Mark sold</button><button className="btn sm" onClick={() => doBulk('unsold')}>Mark unsold</button></div></div>
      {toast && <div className="fixed right-[22px] bottom-[22px] bg-card2 border border-line2 px-4 py-3 rounded-xl font-bold z-[99]">{toast}</div>}
    </>
  );
}

/* ================= scan log ================= */
function Log() {
  const { A, order, setOrder, token } = useAuth(); const [f, setF] = useState(''); const [rows, setRows] = useState([]);
  useEffect(() => { A('/api/admin/stats').then((s) => setOrder(s.tiers.map((t) => String(t.tier)))); }, []);
  useEffect(() => { A(`/api/admin/scans?limit=300${f ? `&result=${f}` : ''}`).then(setRows); }, [f]);
  return (
    <>
      <div className="flex items-end justify-between gap-4 mb-[22px]">
        <div><h1 className="m-0 text-[28px] font-bold tracking-tight">Scan log</h1><p className="mt-1 text-mute">Every scan attempt, accepted or rejected, newest first.</p></div>
        <div className="flex gap-2.5"><a className="btn sm" href={`/api/admin/export/entered.csv?t=${token}`}>Entered tickets CSV</a><a className="btn sm gold" href={`/api/admin/export/entries.csv?t=${token}`}>Full entry log CSV</a></div></div>
      <div className="flex gap-2.5 mb-4"><div className="seg">{[['', 'All'], ['ok', 'Entered'], ['used', 'Already used'], ['invalid', 'Invalid'], ['void', 'Void']].map(([v, l]) => <button key={v} className={f === v ? 'on' : ''} onClick={() => setF(v)}>{l}</button>)}</div></div>
      <div className="panel !py-2 !px-3.5"><table className="w-full border-collapse text-sm"><thead><tr>{['Time', 'Serial', 'Tier', 'Result', 'Scanner', 'Source', 'Note'].map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((s) => (
          <tr key={s.id}><td className="font-mono">{hhmmss(s.ts)}</td><td className="font-mono"><b>{s.serial || '—'}</b></td><td>{s.tier && <TierChip tier={s.tier} order={order} />}</td>
            <td><span className={`res ${s.result}`}>{s.result.toUpperCase()}</span></td><td>{s.scanner}</td><td className="text-mute">{s.source}</td><td className="text-mute text-[13px]">{s.note}</td></tr>))}</tbody></table></div>
    </>
  );
}

/* ================= generate & print ================= */
function Generate() {
  const { A, token } = useAuth(); const [cfg, setCfg] = useState(null); const [outs, setOuts] = useState([]); const [toast, say] = useToast();
  const reload = async () => { setCfg(await A('/api/admin/config')); setOuts(await A('/api/admin/outputs')); };
  useEffect(() => { reload(); }, []);
  if (!cfg) return null;
  const L = cfg.label, set = (k, v) => setCfg({ ...cfg, [k]: v });
  const setTier = (i, k, v) => set('tiers', cfg.tiers.map((t, j) => (j === i ? { ...t, [k]: v } : t)));
  const save = async (msg) => { await A('/api/admin/config', { method: 'PUT', body: { event: cfg.event, scan_start: cfg.scan_start || null, tiers: cfg.tiers.filter((t) => String(t.prefix).trim()), label: L } }); if (msg) say('Settings saved'); };
  const run = async (sample) => {
    try { await save(); const r = await A('/api/admin/generate', { method: 'POST', body: { sample }, timeout: 120000 }); const n = Object.values(r.created || {}).reduce((a, b) => a + b, 0);
      say(sample ? 'Sample PDF ready' : n ? `Created ${n} new tickets` : 'Nothing new - already up to date'); reload(); } catch (e) { say('Error: ' + e.message); }
  };
  const resetAll = async () => {
    if (!confirm('Delete ALL generated tickets, scan logs, and PDFs so you can start fresh? This cannot be undone.')) return;
    try { await A('/api/admin/reset-tickets', { method: 'POST' }); say('All tickets & logs deleted'); reload(); } catch (e) { say('Error: ' + e.message); }
  };
  const lf = (k, label, step = 1) => <label className="block text-xs text-mute font-bold">{label}<input className="in block w-full mt-[5px] text-[15px] font-semibold" type="number" step={step} value={L[k] ?? ''} onChange={(e) => set('label', { ...L, [k]: +e.target.value })} /></label>;
  const localDt = (iso) => { if (!iso) return ''; const d = new Date(iso); if (isNaN(d)) return ''; const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  return (
    <>
      <div className="mb-[22px]"><h1 className="m-0 text-[28px] font-bold tracking-tight">Generate &amp; print</h1><p className="mt-1 text-mute">Create signed QR tickets, then send the per-tier PDFs to the print house.</p></div>
      <div className="grid gap-4" style={{ gridTemplateColumns: '1.5fr 1fr' }}>
        <div className="grid gap-4">
          <div className="panel"><h3>Event</h3><div className="grid grid-cols-3 gap-3">
            {[['name', 'Event name'], ['date', 'Date'], ['venue', 'Venue']].map(([k, l]) => <label key={k} className="block text-xs text-mute font-bold">{l}<input className="in block w-full mt-[5px] text-[15px] font-semibold" value={cfg.event[k]} onChange={(e) => set('event', { ...cfg.event, [k]: e.target.value })} /></label>)}</div>
            <div className="mt-3 flex items-end gap-2.5">
              <label className="block flex-1 text-xs text-mute font-bold">Scan start date &amp; time (optional — blocks scanning before this time)
                <input className="in block w-full mt-[5px] text-[15px] font-semibold" type="datetime-local" value={localDt(cfg.scan_start)} onChange={(e) => set('scan_start', e.target.value ? new Date(e.target.value).toISOString() : null)} />
              </label>
              {cfg.scan_start && <button type="button" className="btn sm" onClick={() => set('scan_start', null)}>Clear</button>}
            </div></div>
          <div className="panel"><h3>Ticket tiers</h3>
            <table className="w-full border-collapse"><thead><tr><th>Serial prefix</th><th>Price (Rs)</th><th>Total quantity</th><th>Already made</th><th /></tr></thead>
              <tbody id="tt">{cfg.tiers.map((t, i) => (
                <tr key={i}><td className="!p-1.5"><input className="in w-full font-mono" value={t.prefix} onChange={(e) => setTier(i, 'prefix', e.target.value)} /></td>
                  <td className="!p-1.5"><input className="in w-full" type="number" value={t.price} onChange={(e) => setTier(i, 'price', e.target.value)} /></td>
                  <td className="!p-1.5"><input className="in w-full" type="number" value={t.quantity} onChange={(e) => setTier(i, 'quantity', e.target.value)} /></td>
                  <td className="!p-1.5 font-mono text-mute">{cfg.existing[t.prefix] || 0}</td>
                  <td className="!p-1.5"><button className="btn sm red" onClick={() => set('tiers', cfg.tiers.filter((_, j) => j !== i))}>✕</button></td></tr>))}</tbody></table>
            <div className="flex justify-between items-center mt-3"><button className="btn sm" onClick={() => set('tiers', [...cfg.tiers, { prefix: '', price: 0, quantity: 0 }])}>+ Add tier</button><span className="text-mute text-[13px]">Raise a quantity and run again: only the new tickets are created.</span></div></div>
          <div className="panel"><h3>Label sheet layout (mm)</h3>
            <div className="grid grid-cols-4 gap-3">{lf('label_w', 'Label width')}{lf('label_h', 'Label height')}{lf('cols', 'Columns')}{lf('rows', 'Rows')}{lf('qr_mm', 'QR size (incl. quiet zone)')}{lf('gap_x', 'Gap X', 0.5)}{lf('gap_y', 'Gap Y', 0.5)}{lf('page_w', 'Page width')}</div>
            <div className="text-mute text-[13px] mt-3">{L.cols * L.rows} labels per A4 sheet · {L.label_w} × {L.label_h} mm · QR {L.qr_mm} mm. Margins default to a centred grid.</div></div>
        </div>
        <div className="grid gap-4 content-start">
          <div className="panel"><h3>Run</h3><div className="grid gap-2.5">
            <button className="btn gold block" onClick={() => run(false)}>Generate tickets &amp; PDFs</button><button className="btn block" onClick={() => run(true)}>10-ticket sample PDF (test print)</button><button className="btn block" onClick={() => save(true)}>Save settings only</button><button className="btn red block" onClick={resetAll}>Delete all tickets &amp; reset</button></div>
            <div className="flex gap-3 p-3.5 rounded-[14px] mt-3.5 bg-[#2b1b08] border border-[#6b3d0a] text-[#ffd7a8] text-sm leading-normal"><span>⚠</span><span>Send the PDFs only. The master CSV (tokens) stays on your laptop in <b className="font-mono">private/</b>.</span></div></div>
          <div className="panel"><h3>Print-house files</h3>
            {outs.length ? outs.map((o) => (
              <div key={o.dir} className="mb-3.5"><div className="text-xs text-mute mb-1.5 font-mono">{o.dir}</div>
                {o.files.map((f) => <a key={f} href={`/api/admin/download/${o.dir}/${f}?t=${token}`} target="_blank" className="flex items-center gap-3 px-3.5 py-3 rounded-xl bg-bg2 border border-line mb-2 text-[#eef1f8] no-underline font-semibold text-sm hover:border-gold"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ffb224" strokeWidth="2"><path d="M6 3h9l4 4v14H6z" /></svg>{f}<em className="ml-auto text-mute not-italic text-xs">PDF</em></a>)}
                <a href={`/api/admin/download-zip/${o.dir}?t=${token}`} className="flex items-center px-3.5 py-3 rounded-xl bg-bg2 border border-[#6b3d0a] mb-2 text-[#eef1f8] no-underline font-semibold text-sm">Download all as ZIP<em className="ml-auto text-mute not-italic text-xs">for print house</em></a></div>)) : <div className="text-mute">Nothing generated yet</div>}</div>
        </div>
      </div>
      {toast && <div className="fixed right-[22px] bottom-[22px] bg-card2 border border-line2 px-4 py-3 rounded-xl font-bold z-[99]">{toast}</div>}
    </>
  );
}

/* ================= shell ================= */
const NAV = [['dashboard', 'Dashboard', 'M4 13h6V4H4zM14 20h6V4h-6zM4 20h6v-3H4z'], ['tickets', 'Tickets', 'M3 7a2 2 0 012-2h14a2 2 0 012 2v2.5a2.5 2.5 0 000 5V17a2 2 0 01-2 2H5a2 2 0 01-2-2v-2.5a2.5 2.5 0 000-5z'],
  ['log', 'Scan log', 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h5'], ['generate', 'Generate & print', 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h3v3h-3zM19 14v6h-2']];
const VIEWS = { dashboard: Dashboard, tickets: Tickets, log: Log, generate: Generate };

function LoginView({ onAuth }) {
  const [pin, setPin] = useState(''); const [msg, setMsg] = useState(''); const [ev, setEv] = useState({});
  useEffect(() => { api('/api/event').then(setEv).catch(() => {}); }, []);
  const go = async () => { try { const s = await api('/api/login', { method: 'POST', body: { pin } }); if (s.role !== 'admin') throw new Error('That is a staff PIN - admin PIN required'); sessionStorage.setItem('adm', JSON.stringify(s)); onAuth(s); } catch (e) { setMsg(e.message); } };
  return (
    <div className="panel max-w-[400px] mx-auto mt-[14vh] text-center !p-9">
      <div className="w-16 h-16 rounded-[20px] mx-auto mb-[18px] grid place-items-center text-goldink bg-gradient-to-br from-[#ffcc5c] to-[#ff9a1f]"><svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor"><path d="M3 7a2 2 0 012-2h14a2 2 0 012 2v2.5a2.5 2.5 0 000 5V17a2 2 0 01-2 2H5a2 2 0 01-2-2v-2.5a2.5 2.5 0 000-5V7zm5 1v8h2V8H8zm4 0v8h1V8h-1zm3 0v8h2V8h-2z" /></svg></div>
      <h1 className="m-0 mb-1.5 text-2xl font-bold">{ev.name || 'Gate Admin'}</h1><div className="text-mute mb-[22px]">Admin dashboard · enter admin PIN</div>
      <input id="aPin" className="field !text-[26px] !tracking-[.3em]" type="password" inputMode="numeric" placeholder="••••••" value={pin} onChange={(e) => setPin(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} />
      <div className="min-h-5 my-3 text-[#ff9a93] text-sm font-semibold">{msg}</div>
      <button className="btn gold block" onClick={go}>Unlock dashboard</button>
    </div>
  );
}

function App() {
  const [sess, setSess] = useState(() => JSON.parse(sessionStorage.getItem('adm') || 'null')); const [view, setView] = useState(location.hash.slice(1) || 'dashboard'); const [order, setOrder] = useState([]);
  const A = useCallback((p, o) => api(p, o, sess?.token).catch((e) => { if (e.status === 401) { sessionStorage.removeItem('adm'); setSess(null); } throw e; }), [sess]);
  const go = (v) => { location.hash = v; setView(v); };
  useEffect(() => { window.__admin = { go }; });
  useEffect(() => { if (sess) api('/api/admin/stats', {}, sess.token).catch(() => { sessionStorage.removeItem('adm'); setSess(null); }); }, []);
  if (!sess) return <LoginView onAuth={setSess} />;
  const View = VIEWS[view] || Dashboard;
  const backup = async () => { const r = await fetch('/api/admin/backup', { headers: { 'X-Auth': sess.token } }); const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'tickets-backup.db'; a.click(); };
  return (
    <Ctx.Provider value={{ A, token: sess.token, order, setOrder }}>
      <div className="grid min-h-screen grid-cols-[240px_1fr]" style={{ background: 'linear-gradient(90deg,#0f121a 240px,#090b10 240px)' }}>
        <aside className="bg-bg2 border-r border-line px-4 py-[22px] flex flex-col gap-1.5 sticky top-0 h-screen">
          <div className="flex items-center gap-2.5 font-extrabold tracking-[.14em] text-xs text-gold uppercase px-2 pb-[22px]"><span className="w-[30px] h-[30px] rounded-[9px] grid place-items-center text-goldink bg-gradient-to-br from-[#ffcc5c] to-[#ff9a1f] text-[9px]">TKT</span>Gate Admin</div>
          <nav>{NAV.map(([id, label, d]) => (
            <a key={id} onClick={() => go(id)} className={`flex items-center gap-3 px-3 py-[11px] rounded-xl font-bold text-sm cursor-pointer ${view === id ? 'bg-card2 text-[#eef1f8] shadow-[inset_3px_0_0_#ffb224]' : 'text-mute hover:bg-card'}`}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill={id === 'log' ? 'none' : 'currentColor'} stroke={id === 'log' ? 'currentColor' : 'none'} strokeWidth="2"><path d={d} /></svg>{label}</a>))}</nav>
          <div className="flex-1" /><button className="btn sm" onClick={backup}>Download DB backup</button>
          <div className="text-xs text-mute px-2 pt-2.5 mt-2 border-t border-line">Signed in as Admin<br />PIN protected</div>
        </aside>
        <main className="px-[34px] pt-[26px] pb-[60px] max-w-[1280px] w-full"><View key={view} /></main>
      </div>
    </Ctx.Provider>
  );
}
createRoot(document.getElementById('root')).render(<App />);

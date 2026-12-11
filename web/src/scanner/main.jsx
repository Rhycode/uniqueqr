import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import '../index.css';
import { tierColor, hhmmss } from '../lib.js';
import * as st from './store.js';

const useS = () => { useSyncExternalStore(st.subscribe, () => st.S.v); return st.S; };
const Ico = {
  ticket: <svg width="38" height="38" viewBox="0 0 24 24" fill="currentColor"><path d="M3 7a2 2 0 012-2h14a2 2 0 012 2v2.5a2.5 2.5 0 000 5V17a2 2 0 01-2 2H5a2 2 0 01-2-2v-2.5a2.5 2.5 0 000-5V7zm5 1v8h2V8H8zm4 0v8h1V8h-1zm3 0v8h2V8h-2z" /></svg>,
  keyboard: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="2.5" y="6" width="19" height="12" rx="2.5" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></svg>,
  sync: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 11a8 8 0 00-14.5-4M4 13a8 8 0 0014.5 4" /><path d="M5 3v4h4M19 21v-4h-4" /></svg>,
  out: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 8l-4 4 4 4M6 12h10" /></svg>,
  check: <svg width="76" height="76" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>,
  x: <svg width="76" height="76" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>,
  used: <svg width="76" height="76" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
};

/* ------------------------------------------------ login */
function Login() {
  const s = useS(); const [pin, setPin] = useState(''); const [msg, setMsg] = useState('');
  const goRef = useRef(null);
  const go = async (currentPin = pin) => {
    if (!currentPin) return;
    setMsg('');
    try { await st.login(currentPin); }
    catch (e) { setMsg(e.status ? e.message : 'No connection - log in once while online'); st.beep('bad'); }
    setPin('');
  };
  const press = (k) => {
    st.unlockAudio();
    if (k === '⌫') setPin((p) => p.slice(0, -1));
    else if (k === 'OK') go();
    else setPin((p) => (p.length < 8 ? p + k : p));
  };
  goRef.current = { press, go };
  useEffect(() => {
    const onKey = (e) => {
      if (e.key >= '0' && e.key <= '9') goRef.current.press(e.key);
      else if (e.key === 'Backspace') goRef.current.press('⌫');
      else if (e.key === 'Enter') goRef.current.go();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const ev = s.event || {};
  return (
    <section className="fixed inset-0 overflow-y-auto flex flex-col items-center justify-center sm:justify-between gap-4 px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="text-center mt-1 sm:mt-[4vh]">
        <div className="w-14 h-14 sm:w-[72px] sm:h-[72px] rounded-[18px] sm:rounded-[22px] mx-auto mb-3 sm:mb-[18px] grid place-items-center text-goldink bg-gradient-to-br from-[#ffcc5c] to-[#ff9a1f] shadow-[0_18px_50px_#ff9a1f40]">{Ico.ticket}</div>
        <h1 className="text-xl sm:text-[26px] font-bold m-0 mb-1 tracking-tight">{ev.name || 'Gate Scanner'}</h1>
        <div className="text-mute text-xs sm:text-sm">{[ev.date, ev.venue].filter(Boolean).join(' · ')}  ·  Enter staff PIN</div>
        <div className="flex gap-3 sm:gap-3.5 justify-center mt-4 sm:mt-[26px] mb-2 h-[18px]">
          {Array.from({ length: Math.max(4, pin.length) }, (_, i) => <i key={i} className={`w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-full border-2 ${i < pin.length ? 'bg-gold border-gold' : 'border-line2'}`} />)}
        </div>
        <div className="min-h-5 text-center text-[#ff9a93] text-xs sm:text-sm font-semibold">{msg}</div>
      </div>
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3 w-full max-w-[320px] sm:max-w-[340px]">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map((k) => (
          <button key={k} data-k={k} onClick={() => press(k)} className={`h-12 sm:h-16 rounded-2xl sm:rounded-[18px] bg-card border border-line hover:border-line2 active:bg-card2 transition ${isNaN(k) ? 'text-sm sm:text-[15px] text-mute' : 'text-xl sm:text-[26px] font-semibold'}`}>{k}</button>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------ scan screen */
function Scan() {
  const s = useS();
  const reader = useRef(null);
  const [hint, setHint] = useState('Point the camera at the ticket QR');
  const [torch, setTorch] = useState(null);
  const [cameras, setCameras] = useState([]);
  const [camIdx, setCamIdx] = useState(0);

  useEffect(() => {
    Html5Qrcode.getCameras().then((list) => { if (list?.length) setCameras(list); }).catch(() => {});
  }, []);

  useEffect(() => {
    const r = new Html5Qrcode('reader', {
      formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
      experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      verbose: false,
    });
    let active = true;
    let started = false;
    const camIdOrConfig = cameras[camIdx]?.id || { facingMode: { ideal: 'environment' } };
    const scanCfg = {
      fps: 20,
      disableFlip: false,
      videoConstraints: cameras[camIdx]?.id
        ? { deviceId: { exact: cameras[camIdx].id }, width: { ideal: 1280 }, height: { ideal: 720 } }
        : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    };
    const startCamera = (cfg) => r.start(camIdOrConfig, cfg, st.onCode, () => {});

    startCamera(scanCfg)
      .catch(() => startCamera({ fps: 20, disableFlip: false }))
      .then(() => {
        if (!active) { r.stop().catch(() => {}); return; }
        started = true;
        reader.current = r;
        setHint('Point the camera at the ticket QR');
        try {
          setTorch(r.getRunningTrackCapabilities()?.torch ? false : null);
        } catch { setTorch(null); }
      })
      .catch(() => {
        if (active) setHint('Camera unavailable - allow camera access (needs HTTPS) or use Manual entry');
      });

    return () => {
      active = false;
      if (started) r.stop().catch(() => {});
    };
  }, [camIdx, cameras]);

  const toggleTorch = async () => { try { await reader.current.applyVideoConstraints({ advanced: [{ torch: !torch }] }); setTorch(!torch); } catch { /* ignore */ } };
  const switchCam = () => { if (cameras.length > 1) setCamIdx((i) => (i + 1) % cameras.length); };
  const ev = s.event || {}, inside = s.list ? s.list.tickets.filter((t) => t.e).length : 0;
  const startAt = s.list?.scan_start || ev.scan_start;
  const isEarly = startAt && Number.isFinite(Date.parse(startAt)) && Date.now() < Date.parse(startAt);
  const startLabel = isEarly ? new Date(startAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';

  return (
    <section id="scan" className="fixed inset-0 overflow-hidden flex flex-col landscape:grid landscape:grid-cols-[1fr_260px] sm:landscape:grid-cols-[1fr_300px] lg:grid lg:grid-cols-[1fr_360px] landscape:grid-rows-[auto_1fr] lg:grid-rows-[auto_1fr] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="shrink-0 flex items-center justify-between gap-2.5 px-3.5 sm:px-4 pt-3 pb-2 landscape:col-start-2 landscape:row-start-1 lg:col-start-2 lg:row-start-1">
        <div className="min-w-0">
          <b className="block text-sm sm:text-[15px] truncate">{ev.name || 'Gate Scanner'}</b>
          <span className="block text-[11px] sm:text-xs text-mute truncate">{[ev.date, ev.venue].filter(Boolean).join(' · ')}</span>
        </div>
        <span className={`pill shrink-0 ${s.online ? 'on' : 'off'}`}><i /><span>{s.online ? 'Online' : 'Offline'}</span></span>
      </div>

      <div className="viewport relative flex-1 min-h-0 mx-3 sm:mx-3.5 my-1 landscape:col-start-1 landscape:row-span-2 landscape:my-3 landscape:mr-0 lg:col-start-1 lg:row-span-2 lg:my-4 lg:mr-0 rounded-[22px] sm:rounded-[26px] overflow-hidden bg-[#05070b] border border-line">
        <div id="reader" className="absolute inset-0 w-full h-full [&_img]:hidden" />
        <div className="absolute inset-0 pointer-events-none grid place-items-center">
          <div className="w-[min(68cqw,68cqh)] max-w-[300px] aspect-square relative">
            {['top-0 left-0 border-r-0 border-b-0 rounded-tl-2xl', 'top-0 right-0 border-l-0 border-b-0 rounded-tr-2xl', 'bottom-0 left-0 border-r-0 border-t-0 rounded-bl-2xl', 'bottom-0 right-0 border-l-0 border-t-0 rounded-br-2xl']
              .map((c) => <i key={c} className={`absolute w-7 h-7 sm:w-[38px] sm:h-[38px] border-4 border-gold ${c}`} />)}
            <u className="absolute left-[6%] right-[6%] h-0.5 no-underline bg-gradient-to-r from-transparent via-gold to-transparent shadow-[0_0_18px_#ffb224] animate-sweep" />
          </div>
        </div>
        <div className="absolute right-3 top-3 flex gap-2">
          {cameras.length > 1 && <button onClick={switchCam} title="Switch camera" className="w-10 h-10 sm:w-11 sm:h-11 rounded-[14px] bg-black/60 backdrop-blur border border-white/20 grid place-items-center text-sm">🔄</button>}
          {torch !== null && <button onClick={toggleTorch} title="Toggle flash" className="w-10 h-10 sm:w-11 sm:h-11 rounded-[14px] bg-black/60 backdrop-blur border border-white/20 grid place-items-center">⚡</button>}
        </div>
        <div id="hint" className="absolute inset-x-3 bottom-3 sm:bottom-4 text-center text-xs sm:text-[13px] text-[#cfd6e6] [text-shadow:0_1px_6px_#000]">
          {isEarly ? <span className="inline-block bg-[#2b1b08]/90 border border-[#6b3d0a] text-[#ffc78a] px-3 py-1.5 rounded-full font-semibold">Scanning starts {startLabel}</span> : hint}
        </div>
      </div>

      <div className="flex flex-col justify-end gap-2 px-3 sm:px-3.5 pb-3 pt-1.5 landscape:col-start-2 landscape:row-start-2 landscape:justify-between landscape:overflow-y-auto landscape:py-3 lg:col-start-2 lg:row-start-2 lg:justify-between lg:overflow-y-auto lg:py-4">
        <div className="grid grid-cols-3 landscape:grid-cols-1 lg:grid-cols-1 gap-2">
          {[[s.mine, 'My entries'], [inside, 'Inside'], [s.queue.length, 'Pending sync']].map(([n, l]) => (
            <div key={l} className="bg-card border border-line rounded-[14px] px-2.5 sm:px-3.5 py-2 sm:py-2.5 flex flex-col landscape:flex-row landscape:items-center landscape:justify-between lg:flex-row lg:items-center lg:justify-between">
              <b className="block text-lg sm:text-xl leading-tight">{n}</b>
              <span className="text-[10px] sm:text-[11px] text-mute uppercase tracking-[.06em] sm:tracking-[.08em] truncate">{l}</span>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-3 landscape:grid-cols-1 lg:grid-cols-1 gap-2 sm:gap-2.5">
          {[[Ico.keyboard, 'Manual', () => st.openSheet('manual'), 0], [Ico.sync, 'Sync', () => st.openSheet('sync'), s.queue.length], [Ico.out, s.sess.name, st.logout, 0]].map(([ic, l, fn, badge]) => (
            <button key={l} onClick={fn} className="relative flex flex-col landscape:flex-row lg:flex-row items-center justify-center landscape:justify-start lg:justify-start gap-1 sm:gap-2.5 py-2.5 sm:py-3 px-2 sm:px-4 rounded-2xl bg-card border border-line hover:border-line2 text-xs sm:text-sm font-bold text-mute transition">
              <span className="text-[#eef1f8]">{ic}</span><span className="truncate max-w-full">{l}</span>
              {badge > 0 && <em className="absolute top-1.5 right-2.5 landscape:static landscape:ml-auto lg:static lg:ml-auto min-w-5 h-5 rounded-[10px] bg-gold text-goldink text-[11px] font-extrabold grid place-items-center px-[5px] not-italic">{badge}</em>}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------ result (full-screen green / red) */
function Result() {
  const s = useS(), r = s.result; if (!r) return null;
  const ok = r.result === 'ok', order = st.tierOrder();
  const T = { ok: ['VALID', 'ENTER', Ico.check], used: ['ALREADY USED', 'Do not admit', Ico.used], invalid: ['INVALID', 'Do not admit', Ico.x], void: ['VOIDED', 'Ticket cancelled', Ico.x], unsold: ['NOT SOLD', 'Not paid / not issued', Ico.x], early: ['NOT OPEN YET', 'Scanning starts later', Ico.used] }[r.result] || ['ERROR', '', Ico.x];
  return (
    <section id="result" onClick={st.dismissResult} className={`fixed inset-0 z-50 overflow-y-auto flex flex-col items-center justify-between gap-4 text-center text-white px-5 pt-[calc(env(safe-area-inset-top)+24px)] pb-[calc(env(safe-area-inset-bottom)+20px)] ${ok
      ? 'bg-[radial-gradient(90%_55%_at_50%_22%,#22d985_0,#0c9a58_55%,#067647_100%)]' : 'bg-[radial-gradient(90%_55%_at_50%_22%,#ff6a5f_0,#d92d20_55%,#912018_100%)]'}`}>
      <div className="text-xs sm:text-[13px] tracking-[.28em] font-extrabold opacity-85 uppercase mt-1">{T[1]}</div>
      <div className="my-auto">
        <div className="w-24 h-24 sm:w-[132px] sm:h-[132px] rounded-full bg-white/15 grid place-items-center mx-auto shadow-[0_0_0_12px_#ffffff12]">{T[2]}</div>
        <h2 className="mt-2 text-3xl sm:text-[46px] leading-none font-black tracking-tight">{T[0]}</h2>
        {r.serial && <>
          <div className="font-mono text-4xl sm:text-[62px] font-extrabold tracking-wide mt-2 mb-1 break-all">{r.serial}</div>
          <span className="inline-block bg-black/20 border border-white/25 rounded-xl px-4 sm:px-[18px] py-1.5 sm:py-[7px] font-extrabold tracking-[.12em] text-sm sm:text-[15px]" style={ok ? { boxShadow: `inset 0 0 0 2px ${tierColor(r.tier, order)}55` } : {}}>TIER {r.tier}</span>
          <div className="text-2xl sm:text-[30px] font-extrabold mt-2.5">Rs {r.price}</div>
        </>}
        {r.result === 'used' && <div className="bg-black/15 border border-white/20 rounded-[18px] px-4 py-3 mt-3 mx-auto max-w-[340px] text-sm sm:text-base leading-relaxed"><div>First entry <b>{hhmmss(r.entered_at)}</b></div><div>Scanner <b>{r.entered_by}</b></div></div>}
        {r.result === 'early' && <div className="bg-black/15 border border-white/20 rounded-[18px] px-4 py-3 mt-3 mx-auto max-w-[340px] text-sm sm:text-base leading-relaxed"><div>Scanning opens</div><div><b>{new Date(r.scan_start).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</b></div></div>}
        {r.result === 'invalid' && <div className="bg-black/15 border border-white/20 rounded-[18px] px-4 py-3 mt-3 mx-auto max-w-[340px] text-sm sm:text-base">{r.note || 'Signature failed or ticket unknown'}</div>}
      </div>
      <div><div className="text-xs sm:text-[13px] opacity-85">{r.who} · {hhmmss(r.at)}{r.offline ? ' · saved offline' : ''}</div><div className="mt-1.5 text-[11px] sm:text-xs tracking-[.18em] opacity-70 uppercase">Tap to scan next</div></div>
    </section>
  );
}

/* ------------------------------------------------ bottom sheets */
const Sheet = ({ title, sub, children }) => (
  <div>
    <div className="fixed inset-0 bg-black/65 z-[39]" onClick={st.closeSheets} />
    <div className="fixed inset-x-0 bottom-0 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:bottom-6 sm:w-full sm:max-w-lg sm:rounded-[26px] sm:border z-40 bg-bg2 border-t border-line2 rounded-t-[26px] px-[18px] pt-2.5 pb-[calc(env(safe-area-inset-bottom)+20px)] shadow-[0_-30px_80px_#000c] max-h-[88dvh] overflow-auto">
      <div className="w-11 h-[5px] rounded-sm bg-line2 mx-auto mb-3.5 sm:hidden" />
      <h3 className="m-0 mb-1 text-xl font-bold">{title}</h3><p className="m-0 mb-3.5 text-mute text-sm">{sub}</p>{children}
    </div>
  </div>
);
function Manual() {
  const [serial, setSerial] = useState(''); const [r, setR] = useState(null); const inp = useRef(null);
  useEffect(() => { setTimeout(() => inp.current?.focus(), 50); }, []);
  const check = async () => { if (serial.trim()) setR(await st.manualCheck(serial)); };
  const msg = r && { used: `Already used at ${hhmmss(r.entered_at)} by ${r.entered_by}`, invalid: 'No ticket with that serial', void: 'Ticket was voided', unsold: 'Ticket is not marked sold', early: `Scanning starts ${new Date(r.scan_start).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` }[r.result];
  return (
    <Sheet title="Manual entry" sub="Type the serial printed under the QR, e.g. 500-042">
      <input id="mSerial" ref={inp} className="field" placeholder="500-042" value={serial} onChange={(e) => { setSerial(e.target.value); setR(null); }} onKeyDown={(e) => e.key === 'Enter' && check()} autoComplete="off" autoCapitalize="characters" spellCheck="false" />
      {r?.result === 'valid' && <div className="bg-card border border-line rounded-[18px] p-4 mt-3.5">
        <div className="font-mono text-[34px] font-extrabold">{r.serial}</div>
        <div className="mt-1.5 mb-3 text-mute">Tier {r.tier} · Rs {r.price} · {r.sale === 'sold' ? 'sold' : <b className="text-[#ffc78a]">not marked sold</b>}</div>
        <button className="btn green block" onClick={() => st.manualAdmit(r.serial)}>ADMIT THIS TICKET</button></div>}
      {r && r.result !== 'valid' && <div className="bg-[#1f1012] border border-[#6b1e22] rounded-[18px] p-4 mt-3.5"><div className="font-mono text-[34px] font-extrabold text-[#ff9a93]">{r.result === 'invalid' ? 'NOT FOUND' : r.serial}</div><div className="mt-1.5">{msg}</div></div>}
      <div className="grid grid-cols-2 gap-2.5 mt-3"><button className="btn" onClick={st.closeSheets}>Cancel</button><button className="btn gold" onClick={check}>Check ticket</button></div>
    </Sheet>
  );
}
function SyncSheet() {
  const s = useS(), L = s.list;
  const kv = [['Ticket list', L ? `${L.tickets.length} tickets` : 'not downloaded'], ['Downloaded', L ? new Date(L.generated_at).toLocaleString('en-GB') : 'never'], ['Waiting to sync', `${s.queue.length} scans`], ['Connection', s.online ? 'Online' : 'Offline']];
  return (
    <Sheet title="Offline data & sync" sub="Download the ticket list before the event. Scans made offline sync automatically.">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 mt-1.5 mb-4 text-[15px]">{kv.map(([k, v]) => <React.Fragment key={k}><dt className="text-mute">{k}</dt><dd className="m-0 text-right font-bold">{v}</dd></React.Fragment>)}</dl>
      {s.conflicts.length > 0 && <div className="bg-[#2b1b08] border border-[#6b3d0a] text-[#ffc78a] rounded-xl px-3 py-2.5 text-[13px] mb-3"><b>{s.conflicts.length} duplicate{s.conflicts.length > 1 ? 's' : ''}</b> found after sync: {s.conflicts.slice(-4).map((c) => c.serial).join(', ')} had already entered on another phone.</div>}
      <div className="grid grid-cols-2 gap-2.5"><button className="btn" onClick={() => st.downloadList()}>Download ticket list</button><button className="btn gold" onClick={() => st.syncNow()}>Sync now</button></div>
    </Sheet>
  );
}

function App() {
  const s = useS();
  return (
    <>
      {!s.sess ? <Login /> : <Scan />}
      {s.sess && s.sheet === 'manual' && <Manual />}
      {s.sess && s.sheet === 'sync' && <SyncSheet />}
      {s.sess && <Result />}
      {s.toast && <div className="fixed left-1/2 -translate-x-1/2 top-[70px] bg-card2 border border-line2 px-4 py-2.5 rounded-xl font-bold z-[99]">{s.toast}</div>}
    </>
  );
}
createRoot(document.getElementById('root')).render(<App />);

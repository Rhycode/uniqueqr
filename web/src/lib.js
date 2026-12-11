export const TIER_COLORS = ['#ffb224', '#2dd4bf', '#ff7a59', '#9b8afb', '#5eb0ff', '#f472b6'];
export const tierColor = (tier, order) => TIER_COLORS[Math.max(0, order.indexOf(String(tier))) % TIER_COLORS.length];
export const hhmmss = (iso) => { try { return new Date(iso).toLocaleTimeString('en-GB'); } catch { return iso || ''; } };
export const hhmm = (iso) => { try { return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };

export async function api(path, opts = {}, token) {
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), opts.timeout || 6000);
  try {
    const r = await fetch(path, { method: opts.method || 'GET', signal: ctl.signal, body: opts.body ? JSON.stringify(opts.body) : undefined,
      headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Auth': token } : {}) } });
    let j = null; try { j = await r.json(); } catch { /* not json */ }
    if (!r.ok) throw Object.assign(new Error((j && j.detail) || r.statusText), { status: r.status });
    return j;
  } finally { clearTimeout(to); }
}
export const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('/sw.js').catch(() => {});

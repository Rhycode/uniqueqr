// Print-ready label sheets (PDF): vector QR codes, crop marks and cut guides. pdfkit works in points, origin top-left.
import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { makePayload } from './core.js';

const MM = 72 / 25.4;

export function layout(L) {
  const gw = L.cols * L.label_w + (L.cols - 1) * L.gap_x, gh = L.rows * L.label_h + (L.rows - 1) * L.gap_y;
  if (gw > L.page_w || gh > L.page_h) throw new Error(`label grid ${gw}x${gh} mm does not fit page ${L.page_w}x${L.page_h} mm`);
  return { gw, gh, ml: L.margin_left ?? (L.page_w - gw) / 2, mt: L.margin_top ?? (L.page_h - gh) / 2 };
}

function drawQR(doc, payload, x, y, sizeMm, quiet) {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size, mod = (sizeMm * MM) / (n + 2 * quiet);
  doc.rect(x, y, sizeMm * MM, sizeMm * MM).fill('#ffffff');
  doc.fillColor('#000000');
  for (let r = 0; r < n; r++) {
    let c0 = null;
    for (let c = 0; c <= n; c++) {                       // merge horizontal runs -> no hairline seams
      const v = c < n && qr.modules.get(r, c);
      if (v && c0 === null) c0 = c;
      else if (!v && c0 !== null) { doc.rect(x + (quiet + c0) * mod, y + (quiet + r) * mod, (c - c0) * mod, mod * 1.001).fill(); c0 = null; }
    }
  }
  return mod / MM;
}

function cropMarks(doc, L, g) {
  doc.lineWidth(0.25).strokeColor('#000').undash();
  const xs = [...Array(L.cols).keys()].map((i) => g.ml + i * (L.label_w + L.gap_x)).concat(g.ml + g.gw);
  const ys = [...Array(L.rows).keys()].map((j) => g.mt + j * (L.label_h + L.gap_y)).concat(g.mt + g.gh);
  const tick = 3, room = (v) => v > tick + 2;
  for (const x of xs) {
    if (room(g.mt)) doc.moveTo(x * MM, (g.mt - 1) * MM).lineTo(x * MM, (g.mt - 1 - tick) * MM).stroke();
    if (room(L.page_h - g.mt - g.gh)) doc.moveTo(x * MM, (g.mt + g.gh + 1) * MM).lineTo(x * MM, (g.mt + g.gh + 1 + tick) * MM).stroke();
  }
  for (const y of ys) {
    if (room(g.ml)) doc.moveTo((g.ml - 1) * MM, y * MM).lineTo((g.ml - 1 - tick) * MM, y * MM).stroke();
    if (room(L.page_w - g.ml - g.gw)) doc.moveTo((g.ml + g.gw + 1) * MM, y * MM).lineTo((g.ml + g.gw + 1 + tick) * MM, y * MM).stroke();
  }
}

/** One PDF = the tickets passed in (caller splits per tier). Resolves when the file is fully written. */
export function makePdf(file, tickets, cfg, { title = 'Tickets', sample = false } = {}) {
  const L = cfg.label, g = layout(L), perPage = L.cols * L.rows;
  const qrMm = Math.min(L.qr_mm, L.label_w - 2, L.label_h - 14);
  if (qrMm < 22) throw new Error('QR would be smaller than 22 mm - enlarge the label');
  const doc = new PDFDocument({ size: [L.page_w * MM, L.page_h * MM], margin: 0, autoFirstPage: false, info: { Title: title, Author: 'QR Ticket System' } });
  const ws = fs.createWriteStream(file); doc.pipe(ws);
  const pages = Math.max(1, Math.ceil(tickets.length / perPage));
  tickets.forEach((t, i) => {
    const k = i % perPage;
    if (k === 0) {
      doc.addPage();
      if (L.guides) cropMarks(doc, L, g);
      doc.font('Helvetica').fontSize(5).fillColor('#737373').text(`${title}   page ${Math.floor(i / perPage) + 1}/${pages}`, 6 * MM, (L.page_h - 4.5) * MM, { lineBreak: false });
    }
    const col = k % L.cols, row = Math.floor(k / L.cols);
    const x = (g.ml + col * (L.label_w + L.gap_x)) * MM, y = (g.mt + row * (L.label_h + L.gap_y)) * MM, w = L.label_w * MM, h = L.label_h * MM;
    if (L.guides) { doc.lineWidth(0.2).strokeColor('#999').dash(1.5, { space: 1.5 }).rect(x, y, w, h).stroke().undash(); }
    doc.fillColor('#000').font('Helvetica-Bold').fontSize(10).text(`Rs ${t.price}`, x, y + 3.4 * MM, { width: w, align: 'center', lineBreak: false });
    doc.font('Helvetica').fontSize(6).text(`TIER ${t.tier}`, x, y + 7.6 * MM, { width: w, align: 'center', lineBreak: false });
    const avail = L.label_h - 10.5 - 8.5, qy = y + (10.5 + (avail - qrMm) / 2) * MM;
    drawQR(doc, makePayload(cfg.secret_key, t.token), x + (w - qrMm * MM) / 2, qy, qrMm, L.quiet_modules);
    doc.fillColor('#000').font('Helvetica-Bold').fontSize(9).text(t.serial, x, y + h - 6.2 * MM, { width: w, align: 'center', lineBreak: false });
    if (sample) doc.fillColor('#cc0000').fontSize(5).text('SAMPLE - TEST PRINT', x, y + h - 2.6 * MM, { width: w, align: 'center', lineBreak: false });
  });
  if (!tickets.length) doc.addPage();
  doc.end();
  return new Promise((res, rej) => { ws.on('finish', () => res(qrMm)); ws.on('error', rej); });
}

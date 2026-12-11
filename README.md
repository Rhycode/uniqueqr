# QR Ticket System - React + Tailwind + Node.js

Everything is JavaScript: **React 18 + Tailwind CSS 4** (Vite) for the scanner PWA and admin dashboard, **Node.js** (Express + built-in `node:sqlite`) for the server and ticket generator (`qrcode` + `pdfkit` for the print PDFs). Requires **Node 22.13+**. Page designs are in `design/`.

## 1. First start (one command)
```
./start.sh            # installs, builds the React app, starts HTTPS on port 8443
```
It creates `config.json` (your **secret key, admin PIN, staff PINs**), a self-signed certificate, and prints the URLs. Open `https://<laptop-ip>:8443/` on phones (accept the certificate warning once) and `https://<laptop-ip>:8443/admin` for the dashboard. `HTTP=1 ./start.sh` runs plain http on :8000 (cameras only work on localhost then). On Windows run the same three steps by hand: `npm install`, `npm run build`, `node server/index.js`.
* Edit event name/date/venue, tiers and label size in Admin -> **Generate & print**, or in `config.json`.
* Change staff PINs (`staff`) and `admin_pin` in `config.json`, then restart.
* **Never share `config.json`** (HMAC secret). Back it up: without it printed QRs can no longer be verified.
* Developing the UI: `npm run dev:web` (Vite, proxies /api to :8000 - start the server with `HTTP=1`).

## 2. Generate tickets
Admin -> Generate & print -> set tiers (prefix, price, **total** quantity) -> *Generate tickets & PDFs*. Or:
```
npm run generate                              # top up every tier in config.json
npm run generate -- --add 300:50              # 50 MORE tickets in tier 300 (300-347 ...)
npm run generate -- --sample                  # 10-ticket test-print PDF
npm run generate -- --reprint 500             # rebuild the PDF of all tier-500 tickets
```
* Re-running never duplicates serials/tokens. A tier's price is fixed once made; use a new prefix for a new price.
* Serial `700-001`; token = 16 random chars; QR = `token.signature` (HMAC-SHA256 with your secret). No price or personal data in the QR.
* Outputs: `output/batch-<time>/tier-<prefix>-<first>_to_<last>.pdf` (one PDF per tier) and `private/master.csv` (serial, tier, price, token, status - **yours only**).
* Label size, columns, rows, page size, gaps, QR size: `config.json -> label` or the admin form. Default A4, 4 x 5 labels of 45 x 55 mm, QR 30 mm; for a 25 mm QR set `qr_mm` to 25. QR is vector (sharp at any dpi) with a 4-module quiet border; cut guides and crop marks included.

## 3. Send to the print house
1. Print the **10-ticket sample** on the real sticker sheets, check alignment, test-scan. (Sample tickets are real: afterwards use Admin -> Tickets -> *Reset entry*.)
2. Send **only** the PDFs (admin has *Download all as ZIP for print house* - PDFs only). Ask for 100% / "actual size", black on white.
3. Never send `private/master.csv` or `config.json`.

## 4. Event day
**Day before (online):** start the server, log in on each scanner phone with its staff PIN, open **Sync -> Download ticket list**, add the page to the home screen. Optionally mark tickets sold (bulk range in Admin) and set `"require_sold_to_enter": true` to refuse unsold tickets.
**At the gate:** GREEN = admit (tier, price, serial). RED ALREADY USED = first entry time + scanner. RED INVALID = fake/edited/unknown. Different tone and vibration for success and failure. Damaged QR: **Manual** -> serial -> Check -> Admit.
**Offline:** the phone decides from its downloaded list and queues scans; they sync automatically when the connection returns (or *Sync now*). If two phones admitted the same ticket while offline, the first to sync wins and the other phone shows a duplicate warning - keep one gate per tier if possible and sync often.
Offline verification never puts the secret on phones: they hold SHA-256 hashes of valid payloads, so an edited character fails the lookup (INVALID) and a lost phone can't forge tickets. The server checks the real HMAC on every online scan.
**Admin dashboard:** live entered/total per tier, chart, recent scans, search, sold/unsold, void, reset entry, CSV export.

## 5. Backup
Admin -> *Download DB backup*, or copy `private/tickets.db` (plus `-wal`/`-shm` while running). Back up every ~30 min on event day, and keep `config.json` safe.

## 6. Tests
`npm test` - 745 unique serials/tokens, re-run adds nothing, scan twice -> used, every single-character edit -> invalid, offline queue sync with duplicates and idempotent retries, void/manual/auth/CSV/ZIP, and a 25 mm QR decoded from the rendered PDF (needs `pdftoppm`; skipped if missing). Do one physical check: print the sample and scan a 25 mm QR from ~30 cm with your real phones.

## Notes
Phones need HTTPS (or localhost) for the camera. 5 wrong PINs lock that IP for 30 s. Regenerate the design PNGs with the server running on demo data: `python3 tools/seed_demo.py && python3 tools/render_designs.py http://localhost:8000` (Python + Playwright needed, design tooling only - not part of the system).

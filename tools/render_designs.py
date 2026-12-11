"""Render PNG designs of every page from the RUNNING app (demo data).  python tools/render_designs.py http://localhost:8000"""
import base64, hashlib, hmac, io, json, os, sqlite3, subprocess, sys
from pathlib import Path
import qrcode
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000"
OUT = ROOT / "design"; OUT.mkdir(exist_ok=True)
cfg = json.loads((ROOT / "config.json").read_text()); con = sqlite3.connect(ROOT / "private" / "tickets.db"); con.row_factory = sqlite3.Row
def payload(token):
    sig = base64.urlsafe_b64encode(hmac.new(bytes.fromhex(cfg["secret_key"]), token.encode(), hashlib.sha256).digest()).decode().rstrip("=")[:22]
    return f"{token}.{sig}"
def pay(where):
    r = con.execute(f"SELECT token, serial FROM tickets WHERE {where} LIMIT 1").fetchone(); return payload(r["token"]), r["serial"]
def reset():
    con.execute("UPDATE tickets SET entered_at=NULL,entered_by=NULL,entered_via=NULL WHERE entered_at LIKE '%Z' OR entered_at > '2026-12-10T22:00'")
    con.execute("DELETE FROM scans WHERE received_at > '2026-12-10T22:00'"); con.commit()
reset()
fresh, _ = pay("entered_at IS NULL AND void=0 AND tier='700' AND sale='sold'")
fresh2, fresh2_serial = pay("entered_at IS NULL AND void=0 AND tier='500' AND sale='sold'")
used, _ = pay("entered_at IS NOT NULL AND tier='500' AND void=0 ORDER BY entered_at DESC")
bad = fresh[:10] + ("A" if fresh[10] != "A" else "B") + fresh[11:]
manual_serial = con.execute("SELECT serial FROM tickets WHERE entered_at IS NULL AND void=0 AND tier='300' AND sale='sold' LIMIT 1").fetchone()[0]
buf = io.BytesIO(); qrcode.make(fresh2, border=2, box_size=10).save(buf, format="PNG")
QR = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
FAKE_CAM = """
const v=document.querySelector('.viewport'); document.querySelector('#reader').style.cssText='position:absolute;inset:0;background:radial-gradient(80% 60% at 50% 40%,#2b3347 0,#0b0e15 70%)';
v.insertAdjacentHTML('afterbegin',`<div style="position:absolute;z-index:1;left:50%;top:46%;transform:translate(-50%,-50%) rotate(-5deg);background:#fff;border-radius:14px;padding:10px;box-shadow:0 30px 60px #000c"><img src="__QR__" style="width:170px;height:170px;display:block"><div style="text-align:center;font:800 15px ui-monospace,monospace;color:#111;padding:4px 0 2px">__SER__</div></div>`);
document.querySelector('#hint').textContent='Point the camera at the ticket QR';
""".replace("__QR__", QR).replace("__SER__", fresh2_serial)
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)
    pg = ctx.new_page(); pg.on("pageerror", lambda e: print("PAGEERROR", e)); pg.on("console", lambda m: m.type == "error" and print("CONSOLE", m.text[:200]))
    pg.goto(BASE + "/"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_selector("[data-k]"); pg.wait_for_timeout(500)
    for k in "111": pg.click(f'[data-k="{k}"]')
    pg.screenshot(path=OUT / "scanner-1-login.png")
    pg.click('[data-k="1"]'); pg.click('[data-k="OK"]'); pg.wait_for_selector("#scan"); pg.wait_for_timeout(1500)
    pg.evaluate(FAKE_CAM); pg.screenshot(path=OUT / "scanner-2-scan.png")
    def shot(name, pl):
        pg.evaluate("p => window.__app.handlePayload(p)", pl); pg.wait_for_selector("#result"); pg.wait_for_timeout(250)
        pg.screenshot(path=OUT / name); pg.click("#result"); pg.wait_for_timeout(250)
    shot("scanner-3-valid.png", fresh); shot("scanner-4-already-used.png", used); shot("scanner-5-invalid.png", bad)
    pg.evaluate("window.__app.openManual()"); pg.fill("#mSerial", manual_serial); pg.click("text=Check ticket"); pg.wait_for_selector("text=ADMIT THIS TICKET")
    pg.screenshot(path=OUT / "scanner-6-manual-entry.png"); pg.evaluate("window.__app.closeSheets()")
    ctx.set_offline(True); pg.evaluate("window.__app.setOnline(false)")
    for r in con.execute("SELECT token FROM tickets WHERE entered_at IS NULL AND void=0 AND sale='sold' AND tier='700' LIMIT 4").fetchall()[1:]:
        pg.evaluate("p => window.__app.handlePayload(p)", payload(r["token"])); pg.wait_for_selector("#result"); pg.click("#result"); pg.wait_for_timeout(200)
    pg.evaluate("window.__app.openSync()"); pg.wait_for_timeout(300); pg.screenshot(path=OUT / "scanner-7-offline-sync.png")
    ctx.close(); reset()
    ctx = b.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2)
    pg = ctx.new_page(); pg.on("pageerror", lambda e: print("PAGEERROR", e))
    pg.goto(BASE + "/admin"); pg.wait_for_selector("#aPin"); pg.wait_for_timeout(400); pg.screenshot(path=OUT / "admin-1-login.png")
    pg.fill("#aPin", cfg["admin_pin"]); pg.click("text=Unlock dashboard"); pg.wait_for_selector(".kpi"); pg.wait_for_timeout(600)
    pg.screenshot(path=OUT / "admin-2-dashboard.png", full_page=True)
    pg.evaluate("window.__admin.go('tickets')"); pg.wait_for_selector("#tb tr"); pg.wait_for_timeout(500); pg.screenshot(path=OUT / "admin-3-tickets.png")
    pg.evaluate("window.__admin.go('log')"); pg.wait_for_selector("tbody tr"); pg.wait_for_timeout(500); pg.screenshot(path=OUT / "admin-4-scan-log.png")
    pg.evaluate("window.__admin.go('generate')"); pg.wait_for_selector("#tt tr"); pg.wait_for_timeout(500); pg.screenshot(path=OUT / "admin-5-generate.png", full_page=True)
    ctx.close(); b.close()
d = subprocess.run(["node", "--no-warnings", str(ROOT / "server/generate.js"), "--sample"], cwd=ROOT, capture_output=True, text=True).stdout.strip().split()[-1]
subprocess.run(["pdftoppm", "-r", "130", "-png", "-singlefile", d, str(OUT / "print-label-sheet")], check=True)
print("done")

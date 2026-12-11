from PIL import Image, ImageDraw
from pathlib import Path
D = Path(__file__).resolve().parent.parent / "design"
def L(n, h):
    i = Image.open(D / f"{n}.png").convert("RGB"); return i.resize((int(i.width * h / i.height), h), Image.LANCZOS)
mob = [L(n, 1100) for n in ['scanner-1-login','scanner-2-scan','scanner-3-valid','scanner-4-already-used','scanner-5-invalid','scanner-6-manual-entry','scanner-7-offline-sync']]
adm = [L(n, 720) for n in ['admin-1-login','admin-2-dashboard','admin-3-tickets','admin-4-scan-log','admin-5-generate']]
pr = L('print-label-sheet', 1100); pad = 30
rowa, rowb = adm[:3], adm[3:] + [pr]
W = max(sum(i.width for i in mob), sum(i.width for i in rowa)) + pad * 9
H = pad + 60 + 1100 + pad + 80 + 720 + pad + 30 + 1100 + pad
S = Image.new('RGB', (W, H), '#05060a'); d = ImageDraw.Draw(S)
y = pad + 60; d.text((pad, 20), "SCANNER (phone PWA): login / scan / valid / already used / invalid / manual / offline sync", fill="#ffb224"); x = pad
for i in mob: S.paste(i, (x, y)); x += i.width + pad
y += 1100 + pad + 80; d.text((pad, y - 22), "ADMIN (desktop): login / dashboard / tickets", fill="#ffb224"); x = pad
for i in rowa: S.paste(i, (x, y)); x += i.width + pad
y += 720 + pad + 30; d.text((pad, y - 22), "ADMIN: scan log / generate & print      PRINT: label sheet (A4)", fill="#ffb224"); x = pad
for i in rowb: S.paste(i, (x, y)); x += i.width + pad
S.crop((0, 0, W, y + 1100 + pad)).save(D / "00-overview-all-pages.png")

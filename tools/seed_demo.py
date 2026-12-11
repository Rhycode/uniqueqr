"""Fill the DB with realistic DEMO data (for design screenshots only).  python tools/seed_demo.py"""
import random, sqlite3, datetime as dt, pathlib
random.seed(7)
c = sqlite3.connect(pathlib.Path(__file__).resolve().parent.parent / 'private' / 'tickets.db'); c.row_factory = sqlite3.Row
for r in c.execute("select serial from tickets").fetchall():
    if random.random() < 0.86: c.execute("update tickets set sale='sold' where serial=?", (r['serial'],))
sold = [r for r in c.execute("select serial from tickets where sale='sold'")]; random.shuffle(sold)
base = dt.datetime(2026, 12, 10, 17, 30).astimezone(); gates = ['Gate 1', 'Gate 2', 'Gate 3']
def ins(ts, serial, res, g, note=''): c.execute("insert into scans(ts,received_at,serial,result,scanner,source,note) values(?,?,?,?,?,?,?)", (ts, ts, serial, res, g, 'online', note))
for r in sold[:338]:
    ts = (base + dt.timedelta(minutes=max(0, min(int(random.gauss(95, 38)), 170)), seconds=random.randint(0, 59))).isoformat(timespec='seconds'); g = random.choice(gates)
    c.execute("update tickets set entered_at=?,entered_by=?,entered_via='online' where serial=?", (ts, g, r['serial'])); ins(ts, r['serial'], 'ok', g)
    if random.random() < 0.03: ins((dt.datetime.fromisoformat(ts) + dt.timedelta(seconds=random.randint(20, 300))).isoformat(timespec='seconds'), r['serial'], 'used', random.choice(gates), 'first entry ' + ts)
    if random.random() < 0.015: ins((dt.datetime.fromisoformat(ts) + dt.timedelta(seconds=40)).isoformat(timespec='seconds'), None, 'invalid', random.choice(gates), 'bad signature or unknown token')
c.execute("update tickets set void=1 where serial in ('500-014','300-101')"); c.commit()
print('seeded', c.execute("select count(*) from tickets where entered_at is not null").fetchone()[0])

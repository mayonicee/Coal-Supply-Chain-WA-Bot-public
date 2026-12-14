#!/usr/bin/env python3
"""PARITY CHECK — struktur 6 BAGIAN + invarian aritmetika.

Dijalankan:  /root/.hermes/scraper-venv/bin/python scm_parity_check.py

Yang diperiksa:
  A. Urutan & keberadaan 6 bagian (1 achievement, 2 outlook CG, 3 barging/
     shipment, 4 stock, 5 issue, 6 critical activity).
  B. Bagian 1 = 7 blok (CG daily/MTD/YTD, Hauling daily/MTD, Barging daily/MTD).
  C. Bagian 4 = 2 sub-blok (CPP + Pit ROM).
  D. Bagian 6 = 13 baris, tanpa subtask, tanpa penanda daftar terpisah.
  E. Panjang pesan <= 4096 unit UTF-16 (batas 1 pesan WhatsApp).
  F. Aritmetika: total CG outlook = jumlah per site; total barging = jumlah
     per site; total stock = jumlah CPP per site (BMO 1&2 termasuk Suaran).
  G. Tidak ada artefak: 'None', 'nan', '{', '}', '=0 kton'.

Angka harian TIDAK di-hardcode lagi (sheet berubah tiap sync) — invarian
aritmetika yang dijaga, bukan nilai per tanggal.
"""
import sys, re, subprocess, os

GEN = "/root/.hermes/scripts/scm_supply_chain_report.py"
PY = "/root/.hermes/scraper-venv/bin/python"

# 'nan' dicek sebagai KATA, bukan substring: "bulanan" mengandung "nan".
BANNED = ['None', '{', '}', '=0 kton']
BANNED_RE = [r'\bnan\b', r'\bNaN\b', r'\binf\b']

ORDER = [
    "BAGIAN 1 · ACHIEVEMENT PRODUKSI",
    "BAGIAN 2 · OUTLOOK COAL GETTING",
    "BAGIAN 3 · OUTLOOK BARGING/SHIPMENT",
    "BAGIAN 4 · OUTLOOK STOCK",
    "BAGIAN 5 · ISSUE",
    "BAGIAN 6 · CRITICAL ACTIVITY",
]

SUB1 = [r"\*1\. Coal Getting Daily", r"\*2\. Coal Getting MTD",
        r"\*3\. Coal Getting YTD", r"\*4\. Coal Hauling Daily",
        r"\*5\. Coal Hauling BinSua MTD", r"\*6\. Coal Barging Daily",
        r"\*7\. Coal Barging MTD"]


def run(mode="parent"):
    env = dict(os.environ, SCM_CLICKUP_MODE=mode)
    r = subprocess.run([PY, GEN], capture_output=True, text=True,
                       timeout=300, env=env)
    if r.returncode != 0:
        print("❌ generator gagal:", r.stderr[-1500:])
        return None
    return r.stdout.rstrip('\n')


def u16(s):
    return len(s.encode('utf-16-le')) // 2


def num(s):
    return float(s.replace('.', '').replace(',', '.'))


def main():
    msg = run()
    if msg is None:
        return 1
    ok = True

    def cek(label, cond, detail=""):
        nonlocal ok
        print(("   ✓ " if cond else "   ❌ ") + label + (f" — {detail}" if detail and not cond else ""))
        if not cond:
            ok = False

    print("=== A. Urutan 6 bagian")
    pos = [msg.find(t) for t in ORDER]
    for t, p in zip(ORDER, pos):
        cek(t, p >= 0)
    cek("urutan naik (1→6)", pos == sorted(pos) and all(p >= 0 for p in pos), str(pos))

    print("=== B. Bagian 1 = 7 blok")
    b1 = msg.split(ORDER[0])[1].split(ORDER[1])[0]
    for pat in SUB1:
        cek(pat, re.search(pat, b1) is not None)
    cek("blok berurutan", [re.search(p, b1).start() for p in SUB1] ==
        sorted(re.search(p, b1).start() for p in SUB1))

    print("=== C. Bagian 4 = CPP + Pit ROM")
    b4 = msg.split(ORDER[3])[1].split(ORDER[4])[0]
    cek("sub-blok CPP", "Stockpile CPP" in b4)
    cek("sub-blok Pit ROM", "Pit ROM" in b4)

    print("=== D. Bagian 6")
    b6 = msg.split(ORDER[5])[1].split("🔗")[0]
    n6 = len([l for l in b6.split("\n") if l[:2] in ("⛔ ", "⏳ ", "🗓")])
    cek(f"13 baris (dapat {n6})", n6 == 13)
    SUBTASK = ["Land Acquisition BMO", "Include PAK RKT 10.2", "Lean Concrete",
               "Construct", "Instal HDPE", "Finishing Block 05-14",
               "Finishing Blok Utara", "IPD S2 Utara", "Penambahan 3 unit MTL",
               "Area Parapatan 2 Stg 1", "Opsi ketika IPPKH", "PAK ·", "RKT ·"]
    leak = [n for n in SUBTASK if n in b6]
    cek("tanpa subtask", not leak, str(leak))
    cek("tanpa penanda daftar terpisah",
        "urgent lain di luar daftar awal" not in msg and "▫️" not in msg)

    print("=== E. Panjang pesan (yang DIKIRIM = CG & CS terpisah)")
    n = u16(msg)
    print(f"   info: laporan penuh {n} u16 (memang >4096, tidak pernah dikirim utuh)")
    # Yang wajib di bawah batas adalah bagian yang benar-benar dikirim pipeline.
    sys.path.insert(0, os.path.dirname(GEN))
    import importlib.util
    spec = importlib.util.spec_from_file_location("genmod", GEN)
    G = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(G)
    try:
        book = G.load_book()
        tasks = G.fetch_clickup()
        import datetime as _dt, zoneinfo as _zi
        nw = _dt.datetime.now(_zi.ZoneInfo("Asia/Makassar"))
        for part in ("CG", "CS"):
            t = G.build_part(book, tasks, nw, part)
            cek(f"bagian {part} <= 4096 unit UTF-16 (dapat {u16(t)})", u16(t) <= 4096)
    except Exception as e:
        cek(f"gagal ukur bagian CG/CS: {type(e).__name__}: {e}", False)

    print("=== F. Aritmetika")
    # Bagian 2: total = jumlah per site
    b2 = msg.split(ORDER[1])[1].split(ORDER[2])[0]
    sites2 = re.findall(r"▪ (\S+(?: 1&2)?)\s+([\d.,]+) Mt", b2)
    tot2 = re.search(r"\*Total ([\d.,]+) Mt\*", b2)
    if sites2 and tot2:
        s = sum(num(v) for _, v in sites2)
        cek(f"Σ CG site {s:.2f} = total {num(tot2.group(1)):.2f}",
            abs(s - num(tot2.group(1))) <= 0.02)

    # Bagian 3: total barging = jumlah per site (nilai pertama tiap baris)
    b3 = msg.split(ORDER[2])[1].split(ORDER[3])[0]
    rows3 = re.findall(r"▪ (\S+(?: 1&2)?)\s+([\d.,]+) / ([\d.,]+)", b3)
    tot3 = re.search(r"\*Total ([\d.,]+) / ([\d.,]+) Mt\*", b3)
    if rows3 and tot3:
        sb = sum(num(a) for _, a, _ in rows3)
        sh = sum(num(b) for _, _, b in rows3)
        cek(f"Σ barging {sb:.2f} = total {num(tot3.group(1)):.2f}",
            abs(sb - num(tot3.group(1))) <= 0.02)
        cek(f"Σ shipment {sh:.2f} = total {num(tot3.group(2)):.2f}",
            abs(sh - num(tot3.group(2))) <= 0.02)

    # Bagian 4: total CPP closing = jumlah per site (BMO 1&2 sudah + Suaran)
    b4c = b4.split("Pit ROM")[0]
    rows4 = re.findall(r"▪ (\S+(?: 1&2)?) (?:[\d.,]+|−[\d.,]+|\*−[\d.,]+\*) kton", b4c)
    m_cl = re.search(r"closing (\d[\d.,]*) kton\*", b4c)
    vals = []
    for line in b4c.split("\n"):
        mo = re.match(r"▪ (\S+(?: 1&2)?) \*?(−?[\d.,]+)\*? kton", line)
        if mo:
            v = mo.group(2)
            vals.append(-num(v[1:]) if v.startswith("−") else num(v))
    if vals and m_cl:
        s = sum(vals)
        cek(f"Σ CPP {s:.0f} = closing {num(m_cl.group(1)):.0f}",
            abs(s - num(m_cl.group(1))) <= 1)

    print("=== G. Artefak")
    bad = [b for b in BANNED if b in msg]
    bad += [m.group(0) for pat in BANNED_RE for m in re.finditer(pat, msg)]
    cek("tanpa artefak", not bad, str(bad))

    print("\npanjang:", len(msg), "char /", u16(msg), "UTF-16")
    print("HASIL:", "LULUS" if ok else "GAGAL")
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())

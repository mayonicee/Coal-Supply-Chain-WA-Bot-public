#!/usr/bin/env python3
"""Uji KONTRAK H-1 — regresi untuk bug 1 Des 2026.

Bug yang dijaga di sini: laporan 1 Des 2026 terkirim ke Trial Karina DAN
Mining Operations Kemilau dengan baris `Aktual s.d. 29 Nov`, padahal
seharusnya 30 Nov. Kedelapan pemeriksaan saat itu LULUS semua, karena:
  - setiap cek membandingkan data dengan data lain (konsisten), dan
  - tidak ada satu pun yang membandingkan tanggal aktual dengan KALENDER.
Gerbang yang tidak punya acuan tanggal eksternal akan selalu meloloskan data
yang konsisten tapi basi.

Jalankan: /root/.hermes/scraper-venv/bin/python _uji_h1.py
"""
import os
import re
import sys

sys.path.insert(0, "/root/.hermes/scripts")
# --- JID grup dummy untuk tes (JID tidak lagi hardcoded di kode) -----------
import os as _os
_os.environ.setdefault("SCM_GROUP_TRIAL", "000000000000000001@g.us")
_os.environ.setdefault("SCM_GROUP_OPS", "000000000000000002@g.us")
_os.environ.setdefault("SCM_GROUP_STATUS", "000000000000000003@g.us")

import scm_completeness as C
import scm_snapshot as S

PASS = FAIL = 0


def ok(m):
    global PASS
    PASS += 1
    print(f"  PASS {m}")


def bad(m):
    global FAIL
    FAIL += 1
    print(f"  FAIL {m}")


print("════════ 1 · cek 9 menolak data yang lebih tua dari H-1 ════════")
snap = {"h1": "2026-11-30", "cg_last": "2026-11-29", "h1_sel_tanpa_sync": []}
h = C.cek_9_h1(snap, "2026-11-29")
if not h.lolos:
    ok(f"cg_last 29 Nov vs H-1 30 Nov -> GAGAL: {h.temuan[0]}")
else:
    bad("cek 9 meloloskan data 29 Nov padahal H-1 = 30 Nov")

print("\n════════ 2 · cek 9 menerima data yang sudah mencapai H-1 ════════")
snap = {"h1": "2026-11-30", "cg_last": "2026-11-30", "h1_sel_tanpa_sync": []}
h = C.cek_9_h1(snap, "2026-11-30")
if h.lolos:
    ok("cg_last = H-1 -> LULUS")
else:
    bad(f"cek 9 menolak data yang sudah benar: {h.temuan}")

print("\n════════ 3 · cek 9 menolak saat sel H-1 ada tapi tidak disync ════════")
snap = {"h1": "2026-11-30", "cg_last": "2026-11-30",
        "h1_sel_tanpa_sync": ["section RTC tidak disync di 2026-11-30"]}
h = C.cek_9_h1(snap, "2026-11-30")
if not h.lolos:
    ok("sel berisi tapi sync tidak ada -> GAGAL (angka tidak dipercaya)")
else:
    bad("cek 9 meloloskan sel tanpa sync")

print("\n════════ 4 · cek 9 menolak saat tanggal tidak bisa ditentukan ════════")
for snap, kasus in (({"h1": None, "cg_last": "2026-11-30"}, "H-1 tak diketahui"),
                    ({"h1": "2026-11-30", "cg_last": None}, "cg_last tak terbaca")):
    h = C.cek_9_h1(snap, "2026-11-30")
    if not h.lolos:
        ok(f"{kasus} -> GAGAL (fail closed)")
    else:
        bad(f"{kasus} -> lolos (harus menolak)")

print("\n════════ 5 · cek 9 terdaftar di asses() sebagai gerbang ke-9 ════════")
import inspect
src = inspect.getsource(C.asses)
if "cek_9_h1" in src:
    ok("asses() memanggil cek_9_h1")
else:
    bad("cek_9_h1 TIDAK dipanggil asses() — gerbang tidak aktif")

print("\n════════ 6 · H-1 dihitung di WITA, bukan zona server ════════")
h1 = S._h1_expected()
import datetime
wita = datetime.timezone(datetime.timedelta(hours=8))
expect = (datetime.datetime.now(wita).date() - datetime.timedelta(days=1)).isoformat()
if h1 == expect:
    ok(f"H-1 = {h1} (dihitung di WITA)")
else:
    bad(f"H-1 {h1} != {expect}")

print("\n════════ 7 · label laporan memuat penanda saat data tertinggal ════════")
try:
    import scm_supply_chain_report as R
    b = R.load_book()
    import scm_pipeline as P
    txt, _ = P.generate("CG")
    baris2 = txt.split("\n")[1]
    h1 = S._h1_expected()
    # Kontrak BARU: label selalu memakai H-1 (tanggal pengiriman), bukan
    # cg_last. Jadi yang diuji adalah: apakah tanggal yang DICETAK sama
    # dengan H-1, dan apakah kekosongan hari itu diakui secara eksplisit.
    _bln = {"Jan": 1, "Feb": 2, "Mar": 3, "Apr": 4, "Mei": 5, "Jun": 6,
            "Jul": 7, "Agu": 8, "Sep": 9, "Okt": 10, "Nov": 11, "Des": 12}
    _m = re.search(r"Aktual s\.d\. (\d+) (\w+)", baris2)
    if not _m:
        bad(f"label tidak menyebut tanggal: {baris2}")
    else:
        _d = f"{h1[:4]}-{_bln[_m.group(2)]:02d}-{int(_m.group(1)):02d}"
        if _d == h1:
            ok(f"label = H-1 ({h1}): {baris2[:70]}")
        else:
            bad(f"label {_d} != H-1 {h1}: {baris2}")
    # Kalau cg_last < H-1, hari H-1 memang kosong -> harus ada n/a atau
    # penanda. Yang DILARANG: diam-diam memakai angka plan H-1 sebagai aktual.
    if b.cg_last and b.cg_last < h1:
        if "n/a" in txt or "belum masuk" in txt:
            ok("data H-1 kosong diakui eksplisit (n/a / penanda), bukan plan")
        else:
            bad("data H-1 kosong tapi tidak ada n/a maupun penanda")
    else:
        ok("data sudah mencapai H-1")
except Exception as e:
    bad(f"gagal membuat laporan: {type(e).__name__}: {e}")

print(f"\n════════ HASIL: PASS={PASS} FAIL={FAIL} ════════")
print("SEMUA LULUS" if FAIL == 0 else "ADA YANG GAGAL")
sys.exit(0 if FAIL == 0 else 1)

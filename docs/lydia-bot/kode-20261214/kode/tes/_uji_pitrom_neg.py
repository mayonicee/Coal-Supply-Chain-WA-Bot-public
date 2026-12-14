"""Regresi: Pit ROM negatif TANPA CPP negatif.

Bug yang dijaga: `_satu_desimal()` dulu didefinisikan DI DALAM `if neg:`
(blok CPP negatif). Pada hari yang CPP-nya semua positif tetapi Pit ROM
negatif, blok `_rom_neg` memanggil fungsi yang belum ada -> NameError, dan
seluruh laporan CS gagal dibangun/terkirim.

Cara menguji tanpa menunggu hari kebetulan: ambil buku nyata, netralkan
semua CPP negatif (agar `neg` kosong), lalu paksa Pit ROM LMO negatif
mulai H+1. build_part("CS") harus tetap jalan dan memuat baris Pit ROM.

Dijalankan: /root/.hermes/scraper-venv/bin/python _uji_pitrom_neg.py
"""
import sys
import os
import datetime
import zoneinfo
import traceback

sys.path.insert(0, "/root/.hermes/scripts")
for _k, _v in (("SCM_GROUP_TRIAL", "000000000000000001@g.us"),
               ("SCM_GROUP_OPS", "000000000000000002@g.us"),
               ("SCM_GROUP_STATUS", "000000000000000003@g.us")):
    os.environ.setdefault(_k, _v)

import scm_supply_chain_report as R

WITA = zoneinfo.ZoneInfo("Asia/Makassar")
PASS = FAIL = 0


def ok(m):
    global PASS
    PASS += 1
    print(f"  PASS {m}")


def bad(m):
    global FAIL
    FAIL += 1
    print(f"  FAIL {m}")


print("═══ REGRESI: Pit ROM negatif tanpa CPP negatif ═══")
b = R.load_book(force=True)
A = R.resolve_A(b).isoformat()
now = datetime.datetime.fromisoformat(f"{A}T08:00:00").replace(tzinfo=WITA) \
      + datetime.timedelta(days=1)

# (1) netralkan CPP negatif supaya `neg` kosong
_dinett = []
for _s in R.SITES:
    for _d in b.dates:
        _x = b.at(R.CPP[_s], _d)
        if _x is not None and _x < 0:
            b.g[R.CPP[_s] - 1][b.dc[_d]] = 0.5
            _dinett.append((_s, _d))
print(f"  info: CPP negatif dinetralkan: {len(_dinett)} sel "
      f"({', '.join(sorted({s for s, _ in _dinett})) or 'tidak ada'})")

_neg_cpp = [(s, d) for s in R.SITES for d in b.dates
            if d >= A and (b.at(R.CPP[s], d) or 0) < 0]
print(f"  info: sisa CPP negatif pada periode proyeksi: {len(_neg_cpp)}")

# (2) paksa Pit ROM LMO negatif mulai H+1
_d0 = (datetime.date.fromisoformat(A) + datetime.timedelta(days=1)).isoformat()
assert _d0 in b.dc, f"{_d0} tidak ada di kolom tanggal sheet"
b.g[R.PITROM["LMO"] - 1][b.dc[_d0]] = -4200.0
print(f"  info: Pit ROM LMO {_d0} dipaksa = -4.200 t")

# (3) build tidak boleh melempar
_txt = None
try:
    _txt = R.build_part(b, R.fetch_clickup(), now, "CS")
    ok("build_part('CS') selesai tanpa exception")
except Exception as e:
    bad(f"build_part('CS') melempar {type(e).__name__}: {e}")
    traceback.print_exc()

# (4) baris Pit ROM wajib muncul, dan CPP negatif TIDAK muncul
if _txt:
    if "Pit ROM LMO mulai" in _txt:
        ok("baris 'Pit ROM LMO mulai ...' muncul")
    else:
        bad("baris 'Pit ROM LMO mulai ...' tidak muncul")
    if "▪ Pit ROM LMO mulai *14 Des*" in _txt or "Pit ROM LMO mulai *" in _txt:
        ok("format baris sesuai (mulai + tanggal tebal)")
    _seg = _txt[_txt.find("BAGIAN 4"):]
    if "CPP" in _seg and "mulai *25 Des*" not in _seg:
        ok("tidak ada baris CPP negatif (sesuai kondisi uji)")
    # Nilai yang ditampilkan = hari AKHIR BARGING (spesifikasi user), bukan
    # hari pertama negatif. Jadi yang diuji: format 1 desimal + minus
    # tipografis, dan angkanya sama dengan book.at(PITROM, last_barging).
    _lb = b.last_barging("LMO")
    _v = b.at(R.PITROM["LMO"], _lb)
    _harap = f"{_v/1000:.1f}".replace('.', ',').replace('-', '−') + " kton"
    if _harap in _txt:
        ok(f"nilai = akhir barging ({_lb}) tertulis 1 desimal: {_harap}")
    else:
        _m = [l for l in _txt.splitlines() if "Pit ROM LMO mulai" in l]
        bad(f"nilai salah, harusnya {_harap}: {_m[:1]}")

# (5) tanpa Pit ROM negatif pun tidak boleh error (kontrol)
b2 = R.load_book(force=True)
try:
    _t2 = R.build_part(b2, R.fetch_clickup(), now, "CS")
    ok("kontrol: buku asli tetap terbangun")
except Exception as e:
    bad(f"kontrol gagal: {type(e).__name__}: {e}")

# ── Bagian 2: `over` (CPP) tidak boleh menahan baris Pit ROM di blok ≥90% ──
# Bug: `if s in {o[0] for o in over}` dipakai untuk SEMUA tabel, padahal
# `over` hanya berisi CPP. Akibatnya Pit ROM milik site yang CPP-nya
# kelebihan kapasitas ikut terbuang dari blok "Mendekati penuh".
print()
print("═══ REGRESI: Pit ROM tidak tertahan oleh CPP yang kelebihan ═══")
b3 = R.load_book(force=True)
_cpp_lmo = b3.at(R.CAP_CPP["LMO"], "2026-12-31")
_rom_lmo = b3.at(R.CAP_PITROM["LMO"], "2026-12-31")
_d2 = (datetime.date.fromisoformat(A) + datetime.timedelta(days=2)).isoformat()
_d1 = (datetime.date.fromisoformat(A) + datetime.timedelta(days=1)).isoformat()
# CPP LMO dibuat 10% di atas kapasitas -> masuk "perlu diturunkan"
b3.g[R.CPP["LMO"] - 1][b3.dc[_d2]] = _cpp_lmo * 1.10
# Pit ROM LMO dibuat 95% kapasitas pada semua hari proyeksi -> masuk "≥90%"
for _d in b3.dates:
    if _d > A:
        b3.g[R.PITROM["LMO"] - 1][b3.dc[_d]] = _rom_lmo * 0.95
print(f"  info: CPP LMO {_d2} = {_cpp_lmo*1.10:,.0f} (kapasitas {_cpp_lmo:,.0f})")
print(f"  info: Pit ROM LMO semua hari > {A} = {_rom_lmo*0.95:,.0f} (95% kap.)")
try:
    _t3 = R.build_part(b3, R.fetch_clickup(), now, "CS")
    ok("build_part('CS') selesai (CPP kelebihan + Pit ROM 95%)")
    _i95 = _t3.find("Mendekati penuh")
    _seg95 = _t3[_i95:] if _i95 >= 0 else ""
    if "Pit ROM LMO" in _seg95:
        ok("Pit ROM LMO tetap muncul di blok ≥90% walau CPP LMO kelebihan")
    else:
        bad("Pit ROM LMO hilang dari blok ≥90% karena CPP LMO kelebihan")
    if "CPP LMO" in _t3[:_i95]:
        ok("CPP LMO tetap dilaporkan di 'Stock perlu diturunkan' (tidak dobel)")
    else:
        bad("CPP LMO tidak muncul di 'Stock perlu diturunkan'")
except Exception as e:
    bad(f"build_part('CS') melempar {type(e).__name__}: {e}")

print()
print(f"════════ HASIL: PASS={PASS} FAIL={FAIL} ════════")
sys.exit(1 if FAIL else 0)
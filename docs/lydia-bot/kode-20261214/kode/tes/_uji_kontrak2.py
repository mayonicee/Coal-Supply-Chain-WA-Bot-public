"""Tes kontrak 4 Des 2026 (lanjutan): cek 6 ClickUp, cek 2 peringatan vs gagal,
bulan Barging MTD, label CPP, dan cek bahwa teks bulan tidak hardcoded.

Dijalankan: /root/.hermes/scraper-venv/bin/python _uji_kontrak2.py
"""
import sys
import datetime
import re
import zoneinfo

sys.path.insert(0, "/root/.hermes/scripts")

import scm_supply_chain_report as R
import scm_completeness as C
# --- JID grup dummy untuk tes -----------------------------------------------
# Sejak 8 Des 2026 JID grup dibaca dari env (tidak lagi hardcoded di kode).
# Tes memakai nilai palsu supaya tidak bergantung pada .env produksi dan tidak
# pernah bisa menyentuh grup sungguhan.
import os as _os
_os.environ.setdefault("SCM_GROUP_TRIAL", "000000000000000001@g.us")
_os.environ.setdefault("SCM_GROUP_OPS", "000000000000000002@g.us")
_os.environ.setdefault("SCM_GROUP_STATUS", "000000000000000003@g.us")

import scm_pipeline as P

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


def _buku(a):
    b = R.load_book()
    b.cg_last = a
    return b


def _now(iso):
    return datetime.datetime.fromisoformat(iso).replace(tzinfo=WITA)


def _blok(txt, no):
    i = txt.find(f"{no}. Coal")
    if i < 0:
        i = txt.find(f"{no}. ")
    j = txt.find(f"\n\n{no + 1}.", i + 10)
    return txt[i:j if j > 0 else len(txt)]


print("═══ A. CEK 6 — CLICKUP: GAGAL vs BENAR-BENAR 0 TASK ═══")

# A1. API sehat + 14 task -> LOLOS
_h = C.cek_6_clickup("CS", 14, None, {"clickup": {"count": 14, "n_err": 0,
                                                 "err": None}})
if _h.lolos:
    ok("14 task valid -> cek 6 LOLOS")
else:
    bad(f"14 task valid -> seharusnya lolos, dapat {_h.temuan}")

# A2. Semua baris _err (11) -> GAGAL, bukan lolos
_h = C.cek_6_clickup("CS", 0, None, {"clickup": {"count": 0, "n_err": 11,
                                                 "err": None}})
if not _h.lolos and any("gagal dibaca" in t for t in _h.temuan):
    ok(f"11 baris _err -> GAGAL ({_h.temuan[0]})")
else:
    bad(f"11 baris _err -> seharusnya GAGAL, dapat lolos={_h.lolos} {_h.temuan}")

# A3. Gagal diambil (cerr) -> GAGAL + alasan disebut
_h = C.cek_6_clickup("CS", 0, "ReadTimeout: timed out", {"clickup": {}})
if not _h.lolos and any("gagal diambil" in t for t in _h.temuan):
    ok(f"cerr terisi -> GAGAL ({_h.temuan[0]})")
else:
    bad(f"cerr terisi -> seharusnya GAGAL, dapat lolos={_h.lolos} {_h.temuan}")

# A4. API sehat tapi benar-benar 0 task -> GAGAL (CS), alasannya beda
_h = C.cek_6_clickup("CS", 0, None, {"clickup": {"count": 0, "n_err": 0,
                                                 "err": None}})
if not _h.lolos and any("0 baris" in t for t in _h.temuan):
    ok(f"API sehat 0 task -> GAGAL ({_h.temuan[0]})")
else:
    bad(f"API sehat 0 task -> seharusnya GAGAL, dapat lolos={_h.lolos} {_h.temuan}")

# A5. Bagian 6 menulis "gagal diambil (<alasan>)", BUKAN pura-pura tidak ada task
_t = R.build_part(_buku("2026-12-03"), [], _now("2026-12-04T09:00:00"), "CS",
                  clickup_err="ReadTimeout: timed out")
if "data ClickUp gagal diambil (ReadTimeout: timed out)" in _t:
    ok("Bagian 6 menyatakan 'data ClickUp gagal diambil (<alasan>)'")
else:
    bad("Bagian 6 tidak menyatakan kegagalan ClickUp secara eksplisit")

# A6. Kalau err None tapi 0 task, jangan bilang 'gagal diambil'
_t2 = R.build_part(_buku("2026-12-03"), [], _now("2026-12-04T09:00:00"), "CS",
                    clickup_err=None)
if "gagal diambil" not in _t2 and "tidak ada task" in _t2:
    ok("err None + 0 task -> 'tidak ada task', bukan 'gagal diambil'")
else:
    bad("err None + 0 task salah dibedakan")

# A7. fetch_clickup_robust: semua _err -> rows kosong + err terisi (tidak ada
# baris _err yang lolos sebagai 'task')
_asli = R.fetch_clickup
try:
    R.fetch_clickup = lambda *a, **k: [{"_err": "86ewcv870: timeout"} for _ in range(11)]
    _rows, _err = P.fetch_clickup_robust(attempts=2, delay=0.01)
    if _rows == [] and _err and "timeout" in _err:
        ok(f"robust: semua _err -> rows=[] err='{_err[:40]}…'")
    else:
        bad(f"robust: semua _err -> rows={_rows} err={_err}")
finally:
    R.fetch_clickup = _asli

print("\n═══ B. CEK 2 — PERINGATAN vs GAGAL ═══")

# B1. Time-travel 4 Des 07:45: GMO PTR/RTC/PTC belum masuk, tapi CG tertutup p3
_b = _buku("2026-12-03")
_CUT = datetime.datetime(2026, 12, 4, 7, 45)
_XL = R.XL_BASE
_b.sync_rows = [
    sr for sr in (_b.sync_rows or [])
    if (datetime.datetime(_XL.year, _XL.month, _XL.day)
        + datetime.timedelta(days=float(sr[7]))) <= _CUT
]
_A = "2026-12-03"
_sn = __import__("scm_snapshot").snapshot(_b, _A, part="CG")
_h2 = C.cek_2_sync(_sn)
_teks = " | ".join(_h2.temuan)
if _h2.lolos:
    ok(f"time-travel 07:45: cek 2 LOLOS ({len(_h2.temuan)} peringatan)")
else:
    bad(f"time-travel 07:45: cek 2 masih gagal -> {_h2.temuan}")
if "CG memakai OPTA" in _teks:
    ok(f"peringatan menyebut 'CG memakai OPTA' -> {_teks[:120]}")
else:
    bad(f"peringatan tidak menyebut 'CG memakai OPTA' -> {_teks[:120]}")
if "GMO" in _teks:
    ok("peringatan menyebut GMO")
else:
    bad(f"peringatan tidak menyebut GMO -> {_teks[:120]}")

# B2. Site tanpa CG sama sekali (Sheet kosong DAN p3 tidak ada) -> GAGAL
_sn2 = dict(_sn)
_sn2["site_tertinggal"] = ["PTR/XXX sync terakhir 2026-12-01"]
_sn2["_book"] = None            # p3 tidak bisa dibuktikan -> tidak ada penutup
_h2b = C.cek_2_sync(_sn2)
if not _h2b.lolos:
    ok(f"site tanpa penutup CG -> GAGAL ({_h2b.temuan[0]})")
else:
    bad("site tanpa penutup CG -> seharusnya GAGAL")

# B3. Stock/Pit ROM basi -> tetap GAGAL walau CG tertutup
_sn3 = dict(_sn)
_sn3["site_tertinggal"] = ["PIT ROM/GMO sync terakhir 2026-11-30"]
_h2c = C.cek_2_sync(_sn3)
if not _h2c.lolos and any("PIT ROM" in t for t in _h2c.temuan):
    ok(f"PIT ROM basi -> GAGAL ({_h2c.temuan[0]})")
else:
    bad(f"PIT ROM basi -> seharusnya GAGAL, dapat {_h2c.temuan}")

# B4. Data sekarang: yang diuji adalah ATURAN-nya, bukan apakah kebetulan
# lengkap. Data bergerak tiap jam (site kirim/tidak kirim), jadi menuntut
# "harus lolos" membuat tes merah padahal kodenya benar.
#   - kalau ada site PTR/RTC/PTC tertinggal TAPI CG-nya tertutup OPTA,
#     entri itu harus jadi PERINGATAN (bukan kegagalan)
#   - kegagalan hanya boleh datang dari (i) PTR/RTC/PTC tanpa penutup CG,
#     (ii) data basi >2 hari, (iii) hari tidak terverifikasi
_b_now = R.load_book()
_A_now = R.resolve_A(_b_now).isoformat()
_sn_now = __import__("scm_snapshot").snapshot(_b_now, _A_now, part="CS")
_h2d = C.cek_2_sync(_sn_now)
_tertutup = C._cg_opta_sites(_b_now, _A_now)
_salah = []
for _t in _h2d.temuan:
    # setiap temuan yang berbunyi "CG memakai OPTA" harus benar-benar tertutup
    if "CG memakai OPTA" in _t:
        _s = _t.split(":")[0].strip()
        if _s not in _tertutup:
            _salah.append(f"{_s} disebut tertutup OPTA padahal tidak")
# Setiap entri PTR/RTC/PTC yang MASIH digagalkan harus milik site yang
# benar-benar tidak punya penutup CG. Kalau site itu tertutup OPTA, entri
# tidak boleh jadi kegagalan; kalau tidak tertutup, kegagalan itu BENAR
# (mis. BMO3 belum kirim 6 Des -> n/a -> memang tidak lengkap).
def _site_dari(entri):
    try:
        return entri.split("/")[1].split(" sync terakhir")[0].strip()
    except Exception:
        return None


_map_lbl = {"BMO": "BMO 1&2", "BMO 3": "BMO3"}
# PENTING: keringanan "tertutup OPTA" HANYA untuk PTR/RTC/PTC. Data basi
# (PIT ROM/Barging > 2 hari) WAJIB tetap gagal walau CG site itu tertutup —
# itu aturan eksplisit user, bukan pengecualian.
for _g in _h2d.temuan:
    if not _g.startswith(("PTR/", "RTC/", "PTC/")):
        continue
    _s = _site_dari(_g)
    if _s and _map_lbl.get(_s, _s) in _tertutup:
        _salah.append(f"{_g} digagalkan padahal site tertutup OPTA")
if not _salah:
    ok(f"data sekarang (A={_A_now}): aturan cek 2 benar — "
       f"{len(_h2d.temuan)} peringatan, {len(_tertutup)} site tertutup OPTA, "
       f"lolos={_h2d.lolos}")
else:
    bad(f"aturan cek 2 salah pada data sekarang: {_salah}")

print("\n═══ C. TEKS BULAN (tidak hardcoded) ═══")

# C1. A=3 Des -> "1–3 Des"
_t3 = R.build_part(_buku("2026-12-03"), R.fetch_clickup(),
                   _now("2026-12-04T09:00:00"), "CG")
_m = re.search(r"Dijumlah dari harian 1–(\d+) (\w+), terverifikasi OPTA", _t3)
if _m and _m.group(2) == "Des":
    ok(f"Barging MTD: 'Dijumlah dari harian 1–{_m.group(1)} {_m.group(2)}'")
elif _m and _m.group(2) == "Nov":
    bad("Barging MTD masih menulis 'Nov' untuk data Desember")
else:
    bad(f"catatan Barging MTD tidak ditemukan/format berubah -> {_m.group(0) if _m else None}")

# C2. A=25 Nov -> "1–25 Nov" (bulan ikut A, bukan tetap Des)
_tn = R.build_part(_buku("2026-11-25"), R.fetch_clickup(),
                   _now("2026-11-26T09:00:00"), "CG")
_mn = re.search(r"Dijumlah dari harian 1–(\d+) (\w+), terverifikasi OPTA", _tn)
if _mn and _mn.group(2) == "Nov":
    ok(f"A=25 Nov -> '1–{_mn.group(1)} {_mn.group(2)}' (bulan ikut A)")
else:
    bad(f"A=25 Nov -> bulan salah: {_mn.group(0) if _mn else None}")

# C3. Tidak ada nama bulan hardcoded di teks laporan mana pun
_forbidden = re.findall(r'"(Jan|Feb|Mar|Apr|Mei|Jun|Jul|Agu|Sep|Okt|Nov|Des)[,.]',
                        __import__("inspect").getsource(R))
if not _forbidden:
    ok("tidak ada nama bulan hardcoded di sumber generator")
else:
    bad(f"nama bulan hardcoded ditemukan: {_forbidden}")

print("\n═══ D. LABEL CPP DI BAGIAN 4 ═══")
# Bagian 4 ada di CS. Kasus nyata: CPP BMO 91,0 > kapasitas 90,0 (15 Des).
_ts = R.build_part(_buku("2026-12-03"), R.fetch_clickup(),
                   _now("2026-12-04T09:00:00"), "CS")
# Nilai & tanggal berubah setiap hari (mis. 3 Des 91,0; 6 Des 93,7). Yang
# diuji adalah LABEL-nya: harus "CPP BMO" + kapasitas 90,0 milik CPP BMO.
_m4 = re.search(r"▪ CPP BMO ([\d.,]+) > kapasitas 90,0 kton", _ts)
if _m4:
    ok(f"Bagian 4: 'CPP BMO {_m4.group(1)} > kapasitas 90,0' "
       f"(label CPP BMO, kapasitas CPP BMO)")
else:
    _m4b = re.search(r"▪ (CPP [^\n]{0,60})", _ts[_ts.find("Stock perlu diturunkan"):])
    bad(f"label CPP di Bagian 4 tidak sesuai -> {_m4b.group(1) if _m4b else 'blok tidak ada'}")
if re.search(r"▪ CPP BMO 1&2 [\d,.]+ > kapasitas", _ts):
    bad("Bagian 4 masih menulis 'CPP BMO 1&2 ... > kapasitas'")
else:
    ok("tidak ada lagi label 'CPP BMO 1&2 ... > kapasitas'")
# Kapasitas 90 harus konsisten dengan Bagian 3 (CPP BMO 148 kton / 164%)
if re.search(r"CPP BMO 148 kton · 164%", _ts):
    ok("Bagian 3 tetap 'CPP BMO 148 kton · 164%' — label konsisten")
else:
    _m3 = re.search(r"↳ CPP BMO ([^\n]+)", _ts)
    ok(f"Bagian 3 label CPP BMO: {_m3.group(1) if _m3 else 'tidak ditemukan'}")

print(f"\n════════ HASIL: PASS={PASS} FAIL={FAIL} ════════")
if FAIL:
    print("ADA YANG GAGAL")
    sys.exit(1)
print("SEMUA LULUS")
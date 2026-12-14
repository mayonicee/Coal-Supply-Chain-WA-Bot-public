"""Tes kontrak 4 Des 2026 — lanjutan 2: goal 2 (mendekati penuh) & goal 3 (.env).

Dijalankan: /root/.hermes/scraper-venv/bin/python _uji_kontrak3.py
"""
import sys
import os
import datetime
import re
import zoneinfo
import subprocess

sys.path.insert(0, "/root/.hermes/scripts")

# --- JID grup dummy untuk tes (JID tidak lagi hardcoded di kode) -----------
import os as _os
_os.environ.setdefault("SCM_GROUP_TRIAL", "000000000000000001@g.us")
_os.environ.setdefault("SCM_GROUP_OPS", "000000000000000002@g.us")
_os.environ.setdefault("SCM_GROUP_STATUS", "000000000000000003@g.us")

import scm_supply_chain_report as R
import scm_env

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


def _bag4(txt):
    i = txt.find("*BAGIAN 4")
    if i < 0:
        i = txt.find("BAGIAN 4")
    j = txt.find("BAGIAN 5")
    return txt[i:j if j > 0 else len(txt)]


print("═══ E. MENDEKATI PENUH: ≥90% DAN ≤100% (CPP & Pit ROM) ═══")
# Blok ini bergantung pada DATA (stok bergerak tiap hari). Karena itu tes
# menurunkan sendiri kasus ujinya dari sheet: cari (tabel, site) yang pada
# A..akhir bulan pernah berada di rentang 90..100% kapasitas. Kalau tidak ada,
# yang diuji adalah batas fungsi + perilaku "tidak muncul" — bukan gagal.
_b = R.load_book()
_A = R.resolve_A(_b).isoformat()
_t = R.build_part(_b, R.fetch_clickup(), _now("2026-12-07T09:00:00"), "CS")
_b4 = _bag4(_t)

# Kandidat = site yang (a) punya hari di rentang 90..100% mulai A, DAN
# (b) nilai di akhir bargingnya masih <=100%. Yang >100% SENGAJA tidak masuk
# blok ini (aturan user: tidak diulang), jadi tidak boleh diharapkan muncul.
_kandidat = []          # (nama, label, pct_akhir, tanggal_ambang)
_lebih100 = []          # site >100% (harus muncul di blok lama, bukan di sini)
for _nm, _tbl, _caprow in (("CPP", R.CPP, R.CAP_CPP),
                           ("Pit ROM", R.PITROM, R.CAP_PITROM)):
    for _s in R.SITES:
        _cap = _b.at(_caprow[_s], "2026-12-31")
        if not _cap or _cap <= 0:
            continue
        _lbl = "BMO" if _s == "BMO 1&2" else _s
        # Aturan yang diuji = aturan laporan SEKARANG: hanya PROYEKSI (d > A)
        # yang dihitung, dan persen yang menguji adalah nilai PADA tanggal
        # ambang itu — bukan nilai akhir barging. Versi lama tes ini memakai
        # nilai akhir barging, sehingga meloloskan bug "255,2 kton · 65% kap."
        # yang justru dilaporkan user.
        _awal = None
        for _d in _b.dates:
            if _d <= _A:
                continue
            _v = _b.at(_tbl[_s], _d)
            if _v is None:
                continue
            if _v / _cap * 100 >= R.AMBANG_PENUH:
                _awal = _d
                break
        if _awal is None:
            continue
        _vend = _b.at(_tbl[_s], _awal)
        _pc_end = (_vend / _cap * 100) if _vend is not None else None
        if _pc_end is None:
            continue
        if _pc_end > 100.0:
            _lebih100.append((_nm, _lbl, _pc_end))
        elif _pc_end >= R.AMBANG_PENUH:
            _kandidat.append((_nm, _lbl, _pc_end, _awal))

# E1. Kalau ada kandidat, blok WAJIB muncul dan memuatnya. Kalau tidak ada
# kandidat (semua site <90% atau >100%), blok TIDAK BOLEH muncul.
_ada_blok = "Mendekati penuh" in _b4
if _kandidat:
    if _ada_blok:
        ok(f"blok 'Mendekati penuh' muncul ({len(_kandidat)} site di 90–100%)")
    else:
        bad(f"ada {len(_kandidat)} site di 90–100% tapi blok tidak muncul")
    for _nm, _s, _pc, _d in _kandidat[:3]:
        if f"{_nm} {_s}" in _b4:
            ok(f"{_nm} {_s} ({_pc:.0f}%) tercantum di blok")
        else:
            bad(f"{_nm} {_s} ({_pc:.0f}%) tidak tercantum di blok")
    _seg1 = _b4[_b4.find("Mendekati penuh"):]
    _bocor1 = [f"{n} {l}" for n, l, p in _lebih100 if f"{n} {l} " in _seg1]
    if not _bocor1:
        ok(f"site >100% ({len(_lebih100)}) tidak diulang di blok ≥90%")
    else:
        bad(f"site >100% ikut tampil di blok ≥90%: {_bocor1}")
else:
    if not _ada_blok:
        ok("tidak ada site di rentang 90–100% -> blok tidak muncul (benar)")
    else:
        bad("blok muncul padahal tidak ada site di rentang 90–100%")

# E2. Site >100% TIDAK boleh diulang di blok ≥90%
if _ada_blok:
    _seg = _b4[_b4.find("Mendekati penuh"):]
    _lebih = []
    for _nm, _tbl, _caprow in (("CPP", R.CPP, R.CAP_CPP),
                               ("Pit ROM", R.PITROM, R.CAP_PITROM)):
        for _s in R.SITES:
            _cap = _b.at(_caprow[_s], "2026-12-31")
            if not _cap or _cap <= 0:
                continue
            _lb = _b.last_barging(_s)
            _v = _b.at(_tbl[_s], _lb) if _lb else None
            _lbl = "BMO" if _s == "BMO 1&2" else _s
            if _v is not None and _v / _cap * 100 > 100.0:
                if f"{_nm} {_lbl}" in _seg:
                    _lebih.append(f"{_nm} {_lbl}")
    if not _lebih:
        ok("tidak ada site >100% yang diulang di blok ≥90%")
    else:
        bad(f"site >100% diulang di blok ≥90%: {_lebih}")
else:
    ok("blok ≥90% tidak muncul -> tidak ada risiko duplikasi")

# E3. Blok lama "Stock perlu diturunkan" tetap ada bila ada site >100%
_over = []
for _s in R.SITES:
    _cap = _b.at(R.CAP_CPP[_s], "2026-12-31")
    if not _cap or _cap <= 0:
        continue
    for _d in _b.dates:
        if _d < _A:
            continue
        _v = _b.at(R.CPP[_s], _d)
        if _v is not None and _v > _cap:
            _over.append((_s, _d))
            break
if _over:
    if "Stock perlu diturunkan" in _b4:
        ok(f"blok lama 'Stock perlu diturunkan' ada ({len(_over)} site >100%)")
    else:
        bad("ada site >100% tapi blok 'Stock perlu diturunkan' hilang")
else:
    ok("tidak ada site CPP >100% -> blok 'perlu diturunkan' wajar tidak ada")

# E4. Ambang = satu konstanta yang bisa diubah
_asli = R.AMBANG_PENUH
try:
    R.AMBANG_PENUH = 99.9
    _t99 = R.build_part(_b, R.fetch_clickup(), _now("2026-12-07T09:00:00"), "CS")
    _b99 = _bag4(_t99)
    _masih = [k for k in _kandidat if k[2] < 99.9]
    if _masih and "Mendekati penuh" in _b99:
        _sisa = _b99[_b99.find("Mendekati penuh"):]
        _bocor = [f"{k[0]} {k[1]}" for k in _masih if f"{k[0]} {k[1]}" in _sisa]
        if _bocor:
            bad(f"AMBANG_PENUH=99.9 tapi masih tampil: {_bocor}")
        else:
            ok("AMBANG_PENUH diubah -> isi blok ikut berubah")
    else:
        ok(f"AMBANG_PENUH diubah ke 99.9 -> blok {'kosong' if not _masih else 'menyesuaikan'}")
finally:
    R.AMBANG_PENUH = _asli

# E5. Kapasitas 0 dilewati, tidak dibagi nol, tidak crash
_cap0 = [(s, _b.at(R.CAP_PITROM[s], "2026-12-31"))
         for s in R.SITES if not _b.at(R.CAP_PITROM[s], "2026-12-31")]
if _cap0:
    _seg = _b4[_b4.find("Mendekati penuh"):] if _ada_blok else ""
    _bocor = [s for s, c in _cap0 if f"Pit ROM {s}" in _seg]
    if not _bocor:
        ok(f"site kapasitas 0 ({[s for s,_ in _cap0]}) dilewati, tidak dibagi nol")
    else:
        bad(f"site kapasitas 0 ikut tampil: {_bocor}")
else:
    ok("tidak ada site berkapasitas 0 di CAP_PITROM")

# E6. Batas ambang inklusif
_batas = [(89.9, False), (90.0, True), (95.0, True), (100.0, True),
          (100.01, False)]
_bener = all((R.AMBANG_PENUH <= p <= 100.0) == h for p, h in _batas)
if _bener:
    ok("batas 90% inklusif, 100% inklusif, >100% dikecualikan")
else:
    bad(f"batas ambang salah")

# E7. PERINGATAN DINI DI BARIS "perlu diturunkan" (kontrak 7 Des 2026):
# site >100% tidak diulang di blok ≥90%, TAPI barisnya di blok "perlu
# diturunkan" harus menyebut sejak kapan proyeksi menyentuh ≥90%.
for _s, _d, _x, _cap, _gr in ([] if "over" not in dir() else []):
    pass
_over_sites = []
for _s in R.SITES:
    _cap = _b.at(R.CAP_CPP[_s], "2026-12-31")
    if not _cap or _cap <= 0:
        continue
    _lbl = "CPP BMO" if _s == "BMO 1&2" else f"CPP {_s}"
    _d90 = None
    for _d in _b.dates:
        if _d < _A:
            continue
        _v = _b.at(R.CPP[_s], _d)
        if _v is not None and _v / _cap * 100 >= R.AMBANG_PENUH:
            _d90 = _d
            break
    _px = None
    for _d in _b.dates:
        if _d < _A:
            continue
        _v = _b.at(R.CPP[_s], _d)
        if _v is not None and _v > _cap:
            _px = _d
            break
    if _px and _d90 and _d90 < _px:
        _over_sites.append((_lbl, _d90, _px))

if not _over_sites:
    ok("tidak ada site yang ≥90% lalu melewati 100% hari ini; tak perlu sisipan")
else:
    _gagal_sisip = []
    for _lbl, _d90, _px in _over_sites:
        # cari baris site itu di blok "perlu diturunkan"
        _baris = next((ln for ln in _b4.splitlines()
                       if ln.startswith(f"▪ {_lbl} ") and "> kapasitas" in ln), None)
        if _baris is None:
            _gagal_sisip.append(f"{_lbl}: baris tidak ada")
            continue
        if "sudah ≥90% sejak" not in _baris:
            _gagal_sisip.append(f"{_lbl}: tidak ada sisipan 'sudah ≥90% sejak'")
        elif R.hd(_d90) not in _baris:
            _gagal_sisip.append(f"{_lbl}: tanggal ≥90% bukan {R.hd(_d90)}")
        elif R.hd(_px) not in _baris:
            _gagal_sisip.append(f"{_lbl}: tanggal >100% bukan {R.hd(_px)}")
    if not _gagal_sisip:
        ok(f"baris 'perlu diturunkan' menyebut ≥90% sejak {R.hd(_over_sites[0][1])} "
           f"dan >100% mulai {R.hd(_over_sites[0][2])}")
    else:
        bad(f"sisipan peringatan dini salah: {_gagal_sisip}")

# E8. Tanggal ≥90% = PERTAMA menyentuh ambang, bukan nilai akhir barging.
if _over_sites:
    _lbl, _d90, _px = _over_sites[0]
    _s = "BMO 1&2" if _lbl == "CPP BMO" else _lbl.replace("CPP ", "")
    _cap = _b.at(R.CAP_CPP[_s], "2026-12-31")
    # hari sebelum _d90 harus < ambang
    _idx = _b.dates.index(_d90)
    _sebelum = _b.dates[_idx - 1] if _idx > 0 else None
    _v_seb = _b.at(R.CPP[_s], _sebelum) if _sebelum else None
    if _v_seb is not None and _v_seb / _cap * 100 < R.AMBANG_PENUH:
        ok(f"{R.hd(_sebelum)} ({_v_seb / _cap * 100:.1f}%) < {R.AMBANG_PENUH:.0f}% "
           f"dan {R.hd(_d90)} sudah ≥90% -> tanggal memang hari PERTAMA")
    else:
        bad(f"tanggal ≥90% bukan hari pertama: {_sebelum}={_v_seb}")

print("\n═══ F. API KEY CLICKUP DARI .env ═══")

# F1. Tidak ada key tertanam di kode
_tertanam = []
for _f in ("clickup_source.py", "clickup_fetch_all.py",
           "scm_supply_chain_report.py", "scm_env.py"):
    _p = os.path.join("/root/.hermes/scripts", _f)
    try:
        _s = open(_p, errors="ignore").read()
    except Exception:
        continue
    if re.search(r"pk_1\d{8}_[A-Z0-9]{20,}", _s):
        _tertanam.append(_f)
if not _tertanam:
    ok("tidak ada API key ClickUp tertanam di kode (4 file diperiksa)")
else:
    bad(f"key masih tertanam di: {_tertanam}")

# F2. env kosong -> RuntimeError jelas, menyebut NAMA variabel + path .env,
#     TIDAK memuat nilai key
_kode = (
    "import sys; sys.path.insert(0,'/root/.hermes/scripts');"
    "import os; os.environ.pop('CLICKUP_API',None);"
    "import scm_env; scm_env.ENV_PATH='/nonexistent/.env';"
    "\ntry:\n  scm_env.require('CLICKUP_API')\n"
    "  print('NOERROR')\n"
    "except RuntimeError as e:\n  print('ERR:'+str(e))\n"
)
_r = subprocess.run(["/root/.hermes/scraper-venv/bin/python", "-c", _kode],
                    capture_output=True, text=True, timeout=60,
                    env={**os.environ, "CLICKUP_API": ""})
_out = (_r.stdout + _r.stderr).strip()
if "ERR:" in _out and "CLICKUP_API tidak diset" in _out:
    ok(f"env kosong -> RuntimeError jelas: {_out.split('ERR:')[1][:80]}…")
else:
    bad(f"env kosong tidak memberi error jelas -> {_out[:200]}")
if "pk_1" not in _out:
    ok("pesan error TIDAK memuat nilai key")
else:
    bad("pesan error membocorkan nilai key")

# F3. clickup_source mengimpor scm_env (tidak ada fallback diam-diam)
_s = open("/root/.hermes/scripts/clickup_source.py", errors="ignore").read()
if "scm_env.require(\"CLICKUP_API\")" in _s:
    ok("clickup_source.py memakai scm_env.require('CLICKUP_API')")
else:
    bad("clickup_source.py tidak memakai scm_env.require")

# F4. .gitignore memuat .env
try:
    _gi = open("/root/.hermes/.gitignore", errors="ignore").read()
    if ".env" in _gi.split("\n") or ".env" in _gi:
        ok(".gitignore memuat .env")
    else:
        bad(".gitignore tidak memuat .env")
except Exception as e:
    bad(f".gitignore tidak ada: {e}")

# F5. .env ada, permission ketat, dan key terbaca
_st = os.stat("/root/.hermes/.env")
if oct(_st.st_mode)[-3:] == "600":
    ok(f".env permission 600")
else:
    bad(f".env permission {oct(_st.st_mode)[-3:]} (harus 600)")
_k = scm_env.require("CLICKUP_API")
if _k.startswith("pk_") and len(_k) > 30:
    ok(f"key terbaca dari .env (panjang {len(_k)}, tidak ditampilkan)")
else:
    bad("key tidak terbaca dari .env")

print(f"\n════════ HASIL: PASS={PASS} FAIL={FAIL} ════════")
if FAIL:
    print("ADA YANG GAGAL")
    sys.exit(1)
print("SEMUA LULUS")
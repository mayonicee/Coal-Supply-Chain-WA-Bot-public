"""Tes kontrak 7 Des 2026: 5 sesi, baris status, satu kiriman per slot.

Dijalankan: /root/.hermes/scraper-venv/bin/python _uji_slot.py

Menguji ATURAN, bukan potret data:
  A. peta slot 5 sesi + session_of_role
  B. baris status: 4 bentuk (trial lengkap/tidak, ops lengkap/tidak)
  C. run_trial: SELALU kirim ke Trial, selalu ada baris status, tidak ada
     handoff ready_text
  D. run_ops: lengkap -> OPS saja (tanpa catatan internal);
     tidak lengkap -> TRIAL saja dengan "slot dilewati"; tidak pernah keduanya
  E. satu slot = satu kiriman (idempotensi per sesi)
  F. tidak ada kiriman ke OPS di jam trial
  G. batas 4096 tetap dipatuhi dan baris status tidak terpotong
"""
import sys
import os
import json
import datetime
import zoneinfo

sys.path.insert(0, "/root/.hermes/scripts")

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


# ------------------------------------------------------------------ harness
SENT = []          # [(chat_id, text)]
TMP_STATE = "/tmp/_uji_slot_state"


JAM = {"now": None}


def _pukul(h, m):
    JAM["now"] = datetime.datetime(2026, 12, 7, h, m).replace(tzinfo=WITA)


def _patch(complete=True, gen_ok=True):
    """Ganti I/O: kirim WA ditangkap, state di tmp, generate/snapshot di-mock."""
    SENT.clear()
    os.makedirs(TMP_STATE, exist_ok=True)
    import shutil
    for f in os.listdir(TMP_STATE):
        _p = os.path.join(TMP_STATE, f)
        shutil.rmtree(_p) if os.path.isdir(_p) else os.remove(_p)
    P.STATE_DIR = TMP_STATE
    P.SENT_LOG = None

    def _send(cid, text):
        SENT.append((cid, text))
        return True, json.dumps([f"MID{len(SENT)}"])

    P.send_wa = _send
    P.notify_status = lambda *a, **k: None
    P.fetch_clickup_robust = lambda *a, **k: ([], None)

    def _gen(part, attempts=2, tasks=None, clickup_err=None):
        if not gen_ok:
            return None, "ReadTimeout: timed out"
        return f"TEKS {part} contoh\n" + ("isi baris\n" * 40), None

    P.generate = _gen
    P.VALIDATORS = {"CG": lambda t: (True, []), "CS": lambda t: (True, [])}

    def _snap(part, text=None):
        return (object(), "2026-12-07",
                {"tersedia": True, "hash": "H", "site_tertinggal": []}, 14, None)

    P._snapshot_for = _snap
    P.na_findings = lambda part: [] if complete else [
        {"blok": "1. Coal Getting Daily", "site": "GMO", "field": "actual",
         "alasan": "belum dikirim site ke OPTA"}]

    import scm_completeness as C

    def _asses(part, text, finds, snap, book, A, cup, clickup_err=None,
               today=None):
        # `today` harus diterima: pipeline meneruskannya sejak 7 Des 2026.
        # Mock yang tidak menerimanya membuat TypeError -> res jatuh ke
        # "fail closed" (tidak lengkap) -> seluruh alur di tes ini salah.
        if complete:
            return {"complete": True, "n_gagal": 0, "n_total": 9, "n_lolos": 9,
                    "ringkas": [], "checks": []}
        return {"complete": False, "n_gagal": 1, "n_total": 9, "n_lolos": 8,
                "ringkas": ["cek 2 gagal: PIT ROM/SMO basi 3 hari"], "checks": []}

    C.asses = _asses


TEXT = "TEKS CG contoh\n" + ("isi baris\n" * 40)

print("═══ A. PETA SLOT 5 SESI ═══")
_harap = {
    ("CG", "trial"): ["07:45", "08:45", "09:45", "10:45", "11:45"],
    ("CG", "ops"): ["08:00", "09:00", "10:00", "11:00", "12:00"],
    ("CS", "trial"): ["11:15", "12:15", "13:15", "14:15", "15:15"],
    ("CS", "ops"): ["11:30", "12:30", "13:30", "14:30", "15:30"],
}
_got = {k: [P._hhmm(x) for x in v] for k, v in P.SLOT_JAM.items()}
if _got == _harap:
    ok("4 peta slot (CG/CS x trial/ops) 5 sesi persis sesuai tabel")
else:
    bad(f"peta slot salah: {_got}")

# jarak trial->ops = 15 menit untuk semua sesi
_jarak = []
for part in ("CG", "CS"):
    for i in range(5):
        t = P.SLOT_JAM[(part, "trial")][i]
        o = P.SLOT_JAM[(part, "ops")][i]
        _jarak.append(((o[0] * 60 + o[1]) - (t[0] * 60 + t[1])) == 15)
if all(_jarak):
    ok("setiap slot ops = slot trial + 15 menit (10 pasangan)")
else:
    bad(f"jarak trial->ops tidak seragam: {_jarak}")

# session_of_role memakai jam asli
_asli_now = P.now_wita
P.now_wita = lambda: JAM["now"] or _asli_now()
P.today_str = lambda: (JAM["now"] or _asli_now()).strftime("%Y-%m-%d")


def _jam(h, m):
    return datetime.datetime(2026, 12, 7, h, m).replace(tzinfo=WITA)


_uji_sesi = []
for part, role, hm, harap_s in (
        ("CG", "trial", (7, 45), 1), ("CG", "trial", (8, 47), 2),
        ("CG", "trial", (10, 50), 4), ("CG", "trial", (11, 45), 5),
        ("CG", "ops", (8, 0), 1), ("CG", "ops", (12, 2), 5),
        ("CS", "trial", (11, 16), 1), ("CS", "trial", (15, 20), 5),
        ("CS", "ops", (14, 31), 4), ("CS", "ops", (15, 30), 5)):
    P.now_wita = lambda h=hm[0], m=hm[1], _f=_jam: _f(h, m)
    got = P.session_of_role(part, role)
    P.now_wita = lambda: JAM["now"] or _asli_now()
    _uji_sesi.append(got == harap_s)
    if got != harap_s:
        print(f"      {part}/{role} {hm[0]:02d}:{hm[1]:02d} -> {got}, harap {harap_s}")
if all(_uji_sesi):
    ok("session_of_role benar untuk 10 jam uji (termasuk jalan terlambat)")
else:
    bad(f"session_of_role salah di {_uji_sesi.count(False)} kasus")

print("\n═══ B. BARIS STATUS — 4 BENTUK ═══")
_res_ok = {"ringkas": []}
_res_no = {"ringkas": ["cek 2 gagal: PIT ROM/SMO basi 3 hari"]}
_finds = [{"blok": "1. Coal Getting Daily", "site": "GMO", "field": "actual",
           "alasan": "belum dikirim site ke OPTA"}]

_b = P._baris_status("CG", "trial", 2, True, _res_ok, [])
if _b == "✅ Data lengkap: akan diteruskan ke Mining Operations pukul 09:00":
    ok(f"trial/lengkap: {_b}")
else:
    bad(f"trial/lengkap salah: {_b!r}")

_b = P._baris_status("CG", "trial", 2, False, _res_no, _finds)
if _b.startswith("⚠️ Data belum lengkap: TIDAK diteruskan ke Mining Operations.") \
        and "Kurang:" in _b and "GMO" in _b:
    ok(f"trial/tidak: {_b[:95]}…")
else:
    bad(f"trial/tidak salah: {_b!r}")

_b = P._baris_status("CG", "ops", 2, True, _res_ok, [])
if _b is None:
    ok("ops/lengkap: TIDAK ada baris status (Grup Utama bersih)")
else:
    bad(f"ops/lengkap masih memberi baris status: {_b!r}")

_b = P._baris_status("CG", "ops", 2, False, _res_no, _finds)
if _b.startswith("⚠️ Slot Mining Operations 09:00 dilewati, data belum lengkap.") \
        and "Kurang:" in _b:
    ok(f"ops/tidak: {_b[:95]}…")
else:
    bad(f"ops/tidak salah: {_b!r}")

print("\n═══ C. run_trial — SELALU kirim, selalu ada status ═══")
for _c, _nm in ((True, "lengkap"), (False, "tidak lengkap")):
    _patch(complete=_c)
    P.run_trial("CG", 1)
    _to_trial = [t for c, t in SENT if c == P.TRIAL]
    _to_ops = [t for c, t in SENT if c == P.OPS]
    if len(_to_trial) == 1 and not _to_ops:
        ok(f"trial/{_nm}: 1 kiriman ke Grup Uji, 0 ke Grup Utama")
    else:
        bad(f"trial/{_nm}: trial={len(_to_trial)} ops={len(_to_ops)} (harap 1/0)")
    _tail = _to_trial[0].strip().split("\n")[-1] if _to_trial else ""
    _harap_tag = "✅ Data lengkap" if _c else "⚠️ Data belum lengkap"
    if _harap_tag in _tail:
        ok(f"trial/{_nm}: baris status di akhir pesan ({_tail[:52]}…)")
    else:
        bad(f"trial/{_nm}: baris status tidak ada/salah -> {_tail[:80]!r}")

# tidak ada ready_text yang diwariskan
_st = P.load_state("CG")
if "ready_text" not in _st or not _st.get("ready_text"):
    ok("trial tidak lagi menyimpan ready_text (tidak ada handoff teks)")
else:
    bad("trial masih menyimpan ready_text")

print("\n═══ D. run_ops — satu slot, satu kiriman ═══")
# D1. lengkap -> OPS saja, tanpa catatan internal
_patch(complete=True)
_pukul(*P.SLOT_JAM[("CG", "trial")][0])
P.run_trial("CG", 1)          # sesi trial dulu (seperti cron sebenarnya)
SENT.clear()
_pukul(*P.SLOT_JAM[("CG", "ops")][0])
P.run_ops("CG", 1)
_to_ops = [t for c, t in SENT if c == P.OPS]
_to_trial = [t for c, t in SENT if c == P.TRIAL]
if len(_to_ops) == 1 and not _to_trial:
    ok("ops/lengkap: 1 kiriman ke Grup Utama, 0 ke Grup Uji")
else:
    _st = P.load_state("CG")
    bad(f"ops/lengkap: ops={len(_to_ops)} trial={len(_to_trial)} (harap 1/0) "
        f"| ops_sent={_st.get('ops_sent_session')} closed={_st.get('closed')} "
        f"telat={P.menit_terlambat('CG','ops',1)} "
        f"jam={P.now_wita().strftime('%H:%M')}")
for _tanda in ("Data lengkap", "belum lengkap", "dilewati", "Kurang:",
               "Sesi", "Trial"):
    if _tanda in (_to_ops[0] if _to_ops else ""):
        bad(f"ops/lengkap: pesan Grup Utama memuat catatan internal {_tanda!r}")
        break
else:
    ok("ops/lengkap: Grup Utama bersih dari catatan internal tim uji")

# D2. tidak lengkap -> TRIAL saja dengan 'slot dilewati'
_patch(complete=False)
P.run_trial("CG", 2)
SENT.clear()
_pukul(*P.SLOT_JAM[("CG", "ops")][1])
P.run_ops("CG", 2)
_to_ops = [t for c, t in SENT if c == P.OPS]
_to_trial = [t for c, t in SENT if c == P.TRIAL]
if len(_to_trial) == 1 and not _to_ops:
    ok("ops/tidak lengkap: 1 kiriman ke Grup Uji, 0 ke Grup Utama")
else:
    bad(f"ops/tidak lengkap: trial={len(_to_trial)} ops={len(_to_ops)} (harap 1/0)")
_tail = _to_trial[0].strip().split("\n")[-1] if _to_trial else ""
if "dilewati" in _tail and "Kurang:" in _tail:
    ok(f"ops/tidak lengkap: baris 'slot dilewati' ({_tail[:70]}…)")
else:
    bad(f"ops/tidak lengkap: baris status salah -> {_tail[:90]!r}")

# D3. penarikan gagal -> kabar ke Grup Uji saja
_patch(complete=True, gen_ok=False)
SENT.clear()
_pukul(*P.SLOT_JAM[("CG", "ops")][2])
P.run_ops("CG", 3)
_to_ops = [t for c, t in SENT if c == P.OPS]
_to_trial = [t for c, t in SENT if c == P.TRIAL]
if len(_to_trial) == 1 and not _to_ops and "gagal" in _to_trial[0].lower():
    ok("ops/penarikan gagal: pemberitahuan error ke Grup Uji saja")
else:
    bad(f"ops/penarikan gagal: trial={len(_to_trial)} ops={len(_to_ops)}")

print("\n═══ E. SATU SLOT = SATU KIRIMAN (idempotensi) ═══")
_patch(complete=True)
P.run_trial("CG", 3)
P.run_ops("CG", 3)
_n1 = len(SENT)
P.run_ops("CG", 3)            # tick kedua untuk slot yang sama
_n2 = len(SENT)
if _n1 == 2 and _n2 == 2:
    ok(f"run_ops diulang untuk sesi sama tidak menambah kiriman ({_n1}->{_n2})")
else:
    bad(f"run_ops mengirim ganda: {_n1}->{_n2}")

# E2. ATURAN FINAL 8 Des 2026: setelah Grup Utama menerima, sesi berikutnya
# BERHENTI TOTAL (dulu: "setiap sesi berdiri sendiri"). Ini pembalikan kontrak
# yang disengaja, jadi tesnya juga dibalik — jangan disalahkan sebagai regresi.
_pukul(*P.SLOT_JAM[("CG", "trial")][3])
P.run_trial("CG", 4)
SENT.clear()
_pukul(*P.SLOT_JAM[("CG", "ops")][3])
P.run_ops("CG", 4)
if len(SENT) == 0:
    ok("sesi berikutnya BERHENTI setelah Utama menerima (maks 1 CG/hari)")
else:
    bad(f"sesi 4 masih mengirim setelah CLOSED: {[c for c,_ in SENT]}")

# E3. Sesi 5 pun berhenti (bukan dikecualikan) bila harian sudah tutup.
_pukul(*P.SLOT_JAM[("CG", "trial")][4])
P.run_trial("CG", 5)
SENT.clear()
_pukul(*P.SLOT_JAM[("CG", "ops")][4])
P.run_ops("CG", 5)
if len(SENT) == 0:
    ok("sesi 5 juga berhenti bila Utama sudah menerima (tidak dobel)")
else:
    bad(f"sesi 5 mengirim lagi: {[c for c,_ in SENT]}")

print("\n═══ F. TIDAK ADA KIRIMAN KE GRUP UTAMA DI JAM TRIAL ═══")
_patch(complete=True)
for s in (1, 2, 3, 4, 5):
    _pukul(*P.SLOT_JAM[("CG", "trial")][s - 1])
    P.run_trial("CG", s)
_to_ops = [t for c, t in SENT if c == P.OPS]
if not _to_ops:
    ok("5 sesi trial: 0 kiriman ke Grup Utama")
else:
    bad(f"{len(_to_ops)} kiriman ke Grup Utama dari sesi trial")
if len([1 for c, _ in SENT if c == P.TRIAL]) == 5:
    ok("5 sesi trial: 5 kiriman ke Grup Uji (selalu kirim)")
else:
    bad("sesi trial tidak selalu kirim")

print("\n═══ G. BATAS 4096 & BARIS STATUS TIDAK TERPOTONG ═══")
_patch(complete=True)
P.generate = lambda part, attempts=2, tasks=None, clickup_err=None: (
    "X" * 4200, None)
SENT.clear()
P.run_trial("CS", 5)
_t = SENT[0][1] if SENT else ""
if len(_t) <= 4096:
    ok(f"pesan dipangkas ke {len(_t)} char (<=4096)")
else:
    bad(f"pesan {len(_t)} char melebihi 4096")
# Sejak 8 Des 2026 sesi 5 memakai baris "sesi terakhir: dikirim apa adanya",
# bukan lagi "✅ Data lengkap". Yang diuji tetap hal yang sama: baris penutup
# tidak boleh ikut terpotong saat pesan panjang dipangkas.
if "Sesi terakhir" in _t or "apa adanya" in _t:
    ok("baris sesi terakhir tetap utuh walau pesan dipangkas")
else:
    bad("baris penutup sesi 5 hilang saat pesan dipangkas")

print(f"\n════════ HASIL: PASS={PASS} FAIL={FAIL} ════════")
if FAIL:
    print("ADA YANG GAGAL")
    sys.exit(1)
print("SEMUA LULUS")
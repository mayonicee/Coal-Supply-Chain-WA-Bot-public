"""Suite aturan FINAL pengiriman (kontrak 8 Des 2026).

Menguji ATURAN, bukan potret data. Semua I/O di-mock: WA ditangkap, state di
direktori sementara, generate/asses/snapshot dipalsukan.

Skenario wajib dari user:
  (a) lengkap di S2  -> S3-S5 tidak mengirim apa pun
  (b) tidak lengkap sampai S5 -> S5 trial ke UJI, S5 slot ke UTAMA (dengan
      catatan), UJI tidak dobel
  (c) lengkap baru di S5 -> S5 slot ke UTAMA tanpa catatan
  (d) bot restart setelah UTAMA terkirim -> tidak ada kiriman ulang
  (e) pergantian hari -> penanda reset
  (f) CG selesai tidak memengaruhi CS

Plus: tabel 10 slot per skenario, batas 1 pesan CG + 1 CS per hari,
job terlambat, dan nilai 0 sah.
"""
import sys
import os
import json
import shutil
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
TMP = "/tmp/_uji_final"


def ok(m):
    global PASS
    PASS += 1
    print(f"  PASS {m}")


def bad(m):
    global FAIL
    FAIL += 1
    print(f"  FAIL {m}")


# ------------------------------------------------------------------ harness
SENT = []                    # [(chat, text)]
JAM = {"now": None}          # waktu palsu
LENGKAP = {"trial": True, "ops": True}   # kelengkapan yang dipakai mock


def fresh(trial=True, ops=True, hari=7, jam=(7, 45)):
    """Siapkan satu skenario BERSIH: state baru, mock terpasang, waktu dipatok.

    Satu panggilan per skenario. Jangan menghapus state di tengah skenario —
    itu menghapus justru hal yang sedang diuji (penanda harian).
    """
    SENT.clear()
    shutil.rmtree(TMP, ignore_errors=True)
    os.makedirs(TMP, exist_ok=True)
    P.STATE_DIR = TMP
    LENGKAP["trial"], LENGKAP["ops"] = trial, ops
    pukul(jam[0], jam[1], hari)

    def _send(cid, text):
        SENT.append((cid, text))
        return True, json.dumps([f"MID{len(SENT)}"])

    P.send_wa = _send
    P.notify_status = lambda *a, **k: None
    P.fetch_clickup_robust = lambda *a, **k: ([], None)
    P.generate = lambda part, attempts=2, tasks=None, clickup_err=None: (
        "TEKS laporan\n" + ("isi\n" * 20), None)
    P.VALIDATORS = {"CG": lambda t: (True, []), "CS": lambda t: (True, [])}

    def _snap(part, text=None):
        return (object(), "2026-12-07",
                {"tersedia": True, "hash": "H", "site_tertinggal": []}, 14, None)

    P._snapshot_for = _snap

    def _na(part):
        return ([] if LENGKAP["trial"] else [
            {"blok": "1. Coal Getting Daily", "site": "BMO3", "field": "actual",
             "kode": "a", "alasan": "BMO3: belum dikirim site ke OPTA"}])

    P.na_findings = _na

    import scm_completeness as C

    def _asses(part, text, finds, snap, book, A, cup, clickup_err=None,
               today=None):
        # Kelengkapan DIBACA saat dipanggil, bukan ditangkap saat mock dibuat,
        # supaya satu skenario bisa berubah lengkap di tengah (mis. lengkap
        # baru di slot sesi 5).
        _ok = LENGKAP["ops"] if _from_ops else LENGKAP["trial"]
        if _ok:
            return {"complete": True, "n_gagal": 0, "n_total": 9, "n_lolos": 9,
                    "ringkas": [], "checks": []}
        return {"complete": False, "n_gagal": 1, "n_total": 9, "n_lolos": 8,
                "ringkas": ["2. PIT ROM/GMO sync terakhir 2026-12-02"],
                "checks": []}

    C.asses = _asses


# Penanda jalur mana yang sedang dinilai (dipasang di run_* pembungkus).
_from_ops = [False]


def pukul(h, m, hari=7):
    JAM["now"] = datetime.datetime(2026, 12, hari, h, m, tzinfo=WITA)
    return JAM["now"]


_orig_now = P.now_wita
P.now_wita = lambda: JAM["now"] or _orig_now()
P.today_str = lambda: (JAM["now"] or _orig_now()).strftime("%Y-%m-%d")


def _wrap():
    """Bungkus run_trial/run_ops supaya mock tahu jalur mana yang menilai."""
    _rt, _ro = P.run_trial, P.run_ops

    def rt(part, session):
        _from_ops[0] = False
        return _rt(part, session)

    def ro(part, session):
        _from_ops[0] = True
        return _ro(part, session)

    P.run_trial, P.run_ops = rt, ro


def uji():
    return [t for c, t in SENT if c == P.TRIAL]


def ops():
    return [t for c, t in SENT if c == P.OPS]


def kiriman():
    return len(uji()), len(ops())


def sesi(part, s, trial_ok, ops_ok, hari=7):
    """Jalankan satu sesi utuh: jam trial, lalu (bila belum tutup) jam slot.

    Mengembalikan jumlah kiriman tiap tahap dan apakah harian sudah ditutup.
    """
    SENT.clear()
    LENGKAP["trial"], LENGKAP["ops"] = trial_ok, ops_ok
    _j = P.SLOT_JAM[(part, "trial")][s - 1]
    pukul(_j[0], _j[1], hari)
    P.run_trial(part, s)
    _u1, _o1 = kiriman()
    if P.sudah_terkirim_utama(P.load_state(part)):
        return {"trial_uji": _u1, "trial_utama": _o1, "slot_uji": 0,
                "slot_utama": 0, "berhenti": True}
    SENT.clear()
    LENGKAP["trial"], LENGKAP["ops"] = trial_ok, ops_ok
    _j2 = P.SLOT_JAM[(part, "ops")][s - 1]
    pukul(_j2[0], _j2[1], hari)
    P.run_ops(part, s)
    _u2, _o2 = kiriman()
    return {"trial_uji": _u1, "trial_utama": _o1,
            "slot_uji": _u2, "slot_utama": _o2,
            "berhenti": P.sudah_terkirim_utama(P.load_state(part))}


def tabel(nama, hasil):
    """Tabel 10 slot: 5 trial + 5 slot, Uji=?/Utama=?"""
    rows = []
    for s in range(1, 6):
        h = hasil.get(s) or {"trial_uji": 0, "trial_utama": 0,
                             "slot_uji": 0, "slot_utama": 0}
        rows.append(f"    S{s} trial  Uji={h['trial_uji']} Utama={h['trial_utama']}"
                    + ("   <-- STOP" if h.get("berhenti") else ""))
        rows.append(f"    S{s} slot   Uji={h['slot_uji']} Utama={h['slot_utama']}")
    print(f"\n  ── {nama} ──")
    print("\n".join(rows))


_wrap()

# ================================================================== SKENARIO
print("═══ (a) LENGKAP DI S2 -> S3-S5 TIDAK MENGIRIM APA PUN ═══")
# S1 tidak lengkap (trial+slot), S2 lengkap -> harian ditutup di S2.
fresh(trial=False, ops=False)
hasil = {}
for s in (1, 2, 3, 4, 5):
    _ok = (s == 2)
    hasil[s] = sesi("CG", s, _ok, _ok)
tabel("(a) CG lengkap di S2", hasil)
if hasil[1]["slot_utama"] == 0 and not hasil[1]["berhenti"]:
    ok("S1 tidak lengkap: Utama=0, harian belum ditutup")
else:
    bad(f"S1 salah: {hasil[1]}")
if hasil[2]["slot_utama"] == 1 and hasil[2]["berhenti"]:
    ok("S2 slot -> Utama 1, harian DITUTUP")
else:
    bad(f"S2 salah: {hasil[2]}")
for s in (3, 4, 5):
    h = hasil[s]
    if h["trial_uji"] == 0 and h["trial_utama"] == 0 and h["slot_uji"] == 0 \
            and h["slot_utama"] == 0:
        ok(f"S{s} berhenti total (0 kiriman, tidak ke Uji juga)")
    else:
        bad(f"S{s} masih mengirim: {h}")
if P.load_state("CG").get("ops_sent_session") == 2:
    ok("penanda harian: ops_sent_session=2 (sesi penutup)")
else:
    bad(f"penanda harian salah: {P.load_state('CG').get('ops_sent_session')}")

print("\n═══ (b) TIDAK LENGKAP SAMPAI S5 -> S5 trial UJI, S5 slot UTAMA ═══")
fresh(trial=False, ops=False)
hasil = {}
for s in (1, 2, 3, 4):
    hasil[s] = sesi("CG", s, False, False)
# S5 trial
SENT.clear()
pukul(*P.SLOT_JAM[("CG", "trial")][4])
P.run_trial("CG", 5)
_t5u, _t5o = kiriman()
# S5 slot: apa adanya
SENT.clear()
pukul(*P.SLOT_JAM[("CG", "ops")][4])
P.run_ops("CG", 5)
_s5u, _s5o = kiriman()
hasil[5] = {"trial_uji": _t5u, "trial_utama": _t5o,
            "slot_uji": _s5u, "slot_utama": _s5o,
            "berhenti": P.sudah_terkirim_utama(P.load_state("CG"))}
tabel("(b) CG tidak lengkap s/d S5", hasil)
if _t5u == 1 and _t5o == 0:
    ok("S5 trial: 1 kiriman ke Grup Uji, 0 ke Utama")
else:
    bad(f"S5 trial salah: Uji={_t5u} Utama={_t5o}")
if _s5o == 1 and _s5u == 0:
    ok("S5 slot: 1 kiriman ke Utama, 0 ke Uji (UJI tidak dobel)")
else:
    bad(f"S5 slot salah: Uji={_s5u} Utama={_s5o}")
_teks_utama = ops()[0] if ops() else ""
if "Sebagian data belum masuk" in _teks_utama:
    ok("S5 slot ke Utama memuat SATU baris catatan awam")
else:
    bad(f"S5 slot ke Utama tanpa catatan awam: {_teks_utama[-160:]!r}")
for jarg in ("cek 2", "[blok", "Terkirim", "n_gagal"):
    if jarg in _teks_utama:
        bad(f"catatan Utama memuat jargon internal: {jarg}")
        break
else:
    ok("catatan Utama bebas jargon internal")

print("\n═══ (c) LENGKAP BARU DI S5 -> S5 slot UTAMA TANPA CATATAN ═══")
fresh(trial=False, ops=False)
hasil = {}
for s in (1, 2, 3, 4):
    hasil[s] = sesi("CG", s, False, False)
SENT.clear()
pukul(*P.SLOT_JAM[("CG", "trial")][4])
P.run_trial("CG", 5)
_t5u, _t5o = kiriman()
SENT.clear()
LENGKAP["ops"] = True          # data masuk antara jam trial dan jam slot
pukul(*P.SLOT_JAM[("CG", "ops")][4])
P.run_ops("CG", 5)
_s5u, _s5o = kiriman()
hasil[5] = {"trial_uji": _t5u, "trial_utama": _t5o,
            "slot_uji": _s5u, "slot_utama": _s5o,
            "berhenti": P.sudah_terkirim_utama(P.load_state("CG"))}
tabel("(c) CG lengkap baru di S5", hasil)
if _s5o == 1 and _s5u == 0:
    ok("S5 slot (lengkap): 1 kiriman ke Utama, 0 ke Uji")
else:
    bad(f"S5 slot lengkap salah: Uji={_s5u} Utama={_s5o}")
if "Sebagian data belum masuk" not in (ops()[0] if ops() else ""):
    ok("S5 slot (lengkap): TANPA catatan — pesan normal")
else:
    bad("S5 slot lengkap masih memakai catatan")

print("\n═══ (d) RESTART BOT SETELAH UTAMA TERKIRIM -> TIDAK KIRIM ULANG ═══")
fresh(trial=True, ops=True)
pukul(*P.SLOT_JAM[("CG", "trial")][0])
P.run_trial("CG", 1)
pukul(*P.SLOT_JAM[("CG", "ops")][0])
P.run_ops("CG", 1)
_n_awal = len(SENT)
if ops() and _n_awal == 2:
    ok(f"sebelum restart: {_n_awal} kiriman (1 Uji + 1 Utama)")
else:
    bad(f"sebelum restart salah: {_n_awal}")
# Simulasi restart: muat ulang modul dari disk (fungsi + state dibaca ulang)
import importlib
importlib.reload(P)
P.STATE_DIR = TMP
P.now_wita = lambda: JAM["now"]
P.today_str = lambda: JAM["now"].strftime("%Y-%m-%d")
P.send_wa = lambda c, t: (SENT.append((c, t)) or (True, json.dumps(["MID"])))
P.notify_status = lambda *a, **k: None
P.fetch_clickup_robust = lambda *a, **k: ([], None)
P.generate = lambda part, attempts=2, tasks=None, clickup_err=None: (
    "TEKS laporan\n" + ("isi\n" * 20), None)
P.VALIDATORS = {"CG": lambda t: (True, []), "CS": lambda t: (True, [])}
P._snapshot_for = lambda part, text=None: (
    object(), "2026-12-07", {"tersedia": True, "hash": "H"}, 14, None)
P.na_findings = lambda part: []
SENT.clear()
pukul(*P.SLOT_JAM[("CG", "ops")][0])
P.run_ops("CG", 1)          # slot sama diulang
pukul(*P.SLOT_JAM[("CG", "trial")][1])
P.run_trial("CG", 2)        # sesi berikutnya
if len(SENT) == 0:
    ok("setelah restart: 0 kiriman ulang (penanda dibaca dari file state)")
else:
    bad(f"setelah restart masih kirim: {kiriman()}")

print("\n═══ (e) PERGANTIAN HARI -> PENANDA RESET ═══")
fresh(trial=True, ops=True, hari=7)
pukul(*P.SLOT_JAM[("CG", "trial")][0], hari=7)
P.run_trial("CG", 1)
pukul(*P.SLOT_JAM[("CG", "ops")][0], hari=7)
P.run_ops("CG", 1)
if P.load_state("CG").get("ops_sent_session") == 1:
    ok("hari 7: penanda terisi (ops_sent_session=1)")
else:
    bad(f"hari 7 penanda salah: {P.load_state('CG').get('ops_sent_session')}")
SENT.clear()
pukul(*P.SLOT_JAM[("CG", "trial")][0], hari=8)
P.run_trial("CG", 1)
_st8 = P.load_state("CG")
if _st8.get("date") == "2026-12-08" and not _st8.get("ops_sent_session"):
    ok("hari 8: penanda harian ter-reset (ops_sent_session kosong)")
else:
    bad(f"reset harian gagal: date={_st8.get('date')} "
        f"ops={_st8.get('ops_sent_session')}")
if len(SENT) == 1:
    ok("hari 8: sesi 1 trial jalan lagi (1 kiriman ke Uji)")
else:
    bad(f"hari 8 tidak jalan: {len(SENT)} kiriman")

print("\n═══ (f) CG SELESAI TIDAK MEMENGARUHI CS ═══")
fresh(trial=True, ops=True)
pukul(*P.SLOT_JAM[("CG", "trial")][0])
P.run_trial("CG", 1)
pukul(*P.SLOT_JAM[("CG", "ops")][0])
P.run_ops("CG", 1)
_cg_done = P.sudah_terkirim_utama(P.load_state("CG"))
SENT.clear()
pukul(*P.SLOT_JAM[("CS", "trial")][0])
P.run_trial("CS", 1)
_cs_u, _cs_o = kiriman()
_cs_done = P.sudah_terkirim_utama(P.load_state("CS"))
if _cg_done and _cs_u == 1 and _cs_o == 0 and not _cs_done:
    ok("CG selesai, CS sesi 1 tetap jalan (Uji=1, Utama=0)")
else:
    bad(f"CG memengaruhi CS: cg={_cg_done} cs_uji={_cs_u} cs_ops={_cs_o}")
SENT.clear()
pukul(*P.SLOT_JAM[("CS", "ops")][0])
P.run_ops("CS", 1)
if len(ops()) == 1:
    ok("CS slot sesi 1 -> Utama 1 (penandanya sendiri)")
else:
    bad(f"CS slot salah: {kiriman()}")

print("\n═══ MAKS 1 CG + 1 CS KE UTAMA PER HARI ═══")
fresh(trial=True, ops=True)
pukul(*P.SLOT_JAM[("CG", "trial")][0])
P.run_trial("CG", 1)
pukul(*P.SLOT_JAM[("CG", "ops")][0])
P.run_ops("CG", 1)
pukul(*P.SLOT_JAM[("CS", "trial")][0])
P.run_trial("CS", 1)
pukul(*P.SLOT_JAM[("CS", "ops")][0])
P.run_ops("CS", 1)
# Coba paksa sesi berikutnya untuk kedua bagian
pukul(*P.SLOT_JAM[("CG", "trial")][1])
P.run_trial("CG", 2)
pukul(*P.SLOT_JAM[("CS", "ops")][1])
P.run_ops("CS", 2)
_n_ops = len(ops())
if _n_ops == 2:
    ok(f"Utama menerima tepat 2 pesan (1 CG + 1 CS): {_n_ops}")
else:
    bad(f"jumlah pesan Utama salah: {_n_ops}")

print("\n═══ JOB TERLAMBAT ═══")
fresh(trial=True, ops=True)
_j = P.SLOT_JAM[("CG", "ops")][0]     # 08:00
pukul(_j[0], _j[1] + 20)              # 08:20, >10 menit
P.run_ops("CG", 1)
_u, _o = kiriman()
if _o == 0 and _u == 1 and "terlambat" in " ".join(uji()).lower():
    ok("S1 slot terlambat 20 menit: Utama=0, Uji=1 dengan kata 'terlambat'")
else:
    bad(f"terlambat sesi 1-4 salah: Uji={_u} Utama={_o}")
if not P.sudah_terkirim_utama(P.load_state("CG")):
    ok("terlambat TIDAK menutup harian (sesi berikutnya masih bisa)")
else:
    bad("terlambat menutup harian")

fresh(trial=False, ops=False)
_j = P.SLOT_JAM[("CG", "ops")][4]     # 12:00
pukul(_j[0], _j[1] + 20)              # 12:20, <= 30
P.run_ops("CG", 5)
_u, _o = kiriman()
if _o == 1 and _u == 0:
    ok("S5 slot terlambat 20 menit (<=30): tetap ke Utama")
else:
    bad(f"S5 terlambat 20 menit salah: Uji={_u} Utama={_o}")

fresh(trial=False, ops=False)
pukul(_j[0], _j[1] + 45)
P.run_ops("CG", 5)
_u, _o = kiriman()
if _o == 0 and _u == 1:
    ok("S5 slot terlambat 45 menit (>30): Utama=0, Uji=1")
else:
    bad(f"S5 terlambat 45 menit salah: Uji={_u} Utama={_o}")

print("\n═══ NILAI 0 'TERKIRIM' = AKTUAL SAH ═══")
import scm_audit_fix as F
_rec0 = {"ton": 0.0, "n_null": 0, "n_row": 1}
_recK = {"ton": 0.0, "n_null": 8, "n_row": 8}
if F._has_data(_rec0) and not F._has_data(_recK):
    ok("_has_data: 0 dgn baris bernilai = SAH; 0 dari NULL = belum kirim")
else:
    bad("_has_data salah membedakan 0 sah vs NULL")
_sel = F._alamat(None, 31, "2026-12-06")
if _sel is None:
    ok("_alamat aman saat book kosong (tidak meledak)")
else:
    bad(f"_alamat book None aneh: {_sel}")

print("\n═══ BATAS 4096 & CATATAN PENUTUP UTUH ═══")
fresh(trial=False, ops=False)
P.generate = lambda part, attempts=2, tasks=None, clickup_err=None: (
    "X" * 4200, None)
pukul(*P.SLOT_JAM[("CG", "ops")][4])
P.run_ops("CG", 5)
_t = ops()[0] if ops() else ""
if _t and len(_t) <= 4096:
    ok(f"pesan Utama dipangkas ke {len(_t)} char (<=4096)")
else:
    bad(f"pesan {len(_t)} char / kosong")
if "Sebagian data belum masuk" in _t:
    ok("catatan awam tetap utuh walau pesan dipangkas")
else:
    bad("catatan awam hilang saat dipangkas")

print("\n═══ CATATAN: UTAMA tanpa alamat sel / angka, UJI boleh ═══")
_finds = [
    {"blok": "6. Coal Barging Daily", "site": "BMO3", "field": "actual",
     "kode": "b", "sel": "BS31", "day": "2026-12-06",
     "alasan": "OPTA 0 (Terkirim) tapi sheet 1.881; sel tidak berasal dari OPTA"},
    {"blok": "2. PIT ROM", "site": "GMO", "field": "actual", "kode": "a",
     "alasan": "GMO: PTR/RTC/PTC 6 Des belum dikirim site; CG memakai OPTA"},
]
_res = {"complete": False, "n_gagal": 2, "n_total": 9}
_u = P._catatan_awam("CG", _res, _finds, rinci=False)
_uji_txt = P._catatan_awam("CG", _res, _finds, rinci=True)
_bocor = [x for x in ("BS31", "1.881", "sel ", "OPTA", "!=") if x in _u]
if not _bocor:
    ok(f"Utama bersih dari sel/angka/jargon: {_u}")
else:
    bad(f"Utama membocorkan: {_bocor}")
if "BS31" in _uji_txt and "1.881" in _uji_txt:
    ok(f"Grup Uji memuat sel + angka: {_uji_txt[:80]}…")
else:
    bad(f"Grup Uji tidak memuat sel/angka: {_uji_txt}")

print("\n═══ FORMAT ANGKA INDONESIA ═══")
import scm_audit_fix as _F
for _n, _d, _harap in ((1881, 0, "1.881"), (91.6, 1, "91,6"),
                       (1234567, 0, "1.234.567"), (25964.865, 3, "25.964,865")):
    _got = _F._id(_n, _d)
    if _got == _harap:
        ok(f"_id({_n}, {_d}) = {_got}")
    else:
        bad(f"_id({_n}, {_d}) = {_got}, harap {_harap}")

print("\n═══ ALAMAT SEL DIHITUNG DARI DATA, BUKAN DISALIN ═══")
# _col_letters harus benar untuk batas alfabet ganda (Z -> AA)
for _c, _huruf in ((1, "A"), (26, "Z"), (27, "AA"), (71, "BS"), (98, "CT")):
    _got = _F._col_letters(_c)
    if _got == _huruf:
        ok(f"kolom ke-{_c} = {_got}")
    else:
        bad(f"kolom ke-{_c} = {_got}, harap {_huruf}")
# alamat untuk tanggal berbeda harus bergeser (bukti dihitung, bukan konstanta)
class _B:
    dc = {"2026-12-05": 69, "2026-12-06": 70}
if _F._alamat(_B, 31, "2026-12-06") == "BS31" \
        and _F._alamat(_B, 31, "2026-12-05") == "BR31":
    ok("tanggal bergeser -> kolom bergeser (BS31 vs BR31), alamat dihitung")
else:
    bad("alamat tidak mengikuti tanggal")

print(f"\n════════ HASIL: PASS={PASS} FAIL={FAIL} ════════")
shutil.rmtree(TMP, ignore_errors=True)
if FAIL:
    print("ADA YANG GAGAL")
    sys.exit(1)
print("SEMUA LULUS")

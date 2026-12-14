#!/usr/bin/env python3
"""Uji WAJIB workflow v2 (18 skenario, instruksi user §11).

TIDAK mengirim pesan sungguhan. Semua pengiriman dialihkan ke list di memori
lewat P.send_wa, state memakai direktori temporer, dan grup produksi tidak
pernah disentuh.

Jalankan: /root/.hermes/scraper-venv/bin/python _uji_v2.py
Exit 0 = semua lulus.
"""
import hashlib
import json
import os
import shutil
import sys
import tempfile
from unittest import mock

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

# ---- jam palsu: setiap run_* otomatis dipatok ke jam slotnya --------------
# Suite ini ditulis sebelum ada aturan "job terlambat" dan "maks 1 per hari".
# Tanpa jam palsu, run_ops dianggap jalan berjam-jam terlambat (jam dinding),
# sehingga semua kiriman dialihkan ke Grup Uji dan tes gagal karena alasan yang
# tidak ada hubungannya dengan logika yang diuji.
import datetime as _dt
import zoneinfo as _zi

_WITA = _zi.ZoneInfo("Asia/Makassar")
_JAM = {"now": _dt.datetime(2026, 12, 7, 7, 45, tzinfo=_WITA)}
_rt0, _ro0 = P.run_trial, P.run_ops
P.now_wita = lambda: _JAM["now"]
P.today_str = lambda: _JAM["now"].strftime("%Y-%m-%d")


def _rt(part, session):
    h, mi = P.SLOT_JAM[(part, "trial")][session - 1]
    _JAM["now"] = _JAM["now"].replace(hour=h, minute=mi, second=0,
                                      microsecond=0)
    return _rt0(part, session)


def _ro(part, session):
    h, mi = P.SLOT_JAM[(part, "ops")][session - 1]
    _JAM["now"] = _JAM["now"].replace(hour=h, minute=mi, second=0,
                                      microsecond=0)
    return _ro0(part, session)


P.run_trial, P.run_ops = _rt, _ro

PASS = FAIL = 0
HASIL = []


def ok(no, m):
    global PASS
    PASS += 1
    HASIL.append((no, True, m))
    print(f"  PASS [{no}] {m}")


def bad(no, m):
    global FAIL
    FAIL += 1
    HASIL.append((no, False, m))
    print(f"  FAIL [{no}] {m}")


T = tempfile.mkdtemp(prefix="uji_v2_")
P.STATE_DIR = T
P.SENT_LOG = os.path.join(T, "sent.log")
sent = []


def fake_send(cid, txt):
    sent.append((cid, txt))
    return True, '["MOCK1"]'


P.send_wa = fake_send
status_msgs = []
_orig_notify = P.notify_status


def fake_notify(t):
    status_msgs.append(t)
    return True


P.notify_status = fake_notify


def reset():
    for f in os.listdir(T):
        p = os.path.join(T, f)
        shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)
    sent.clear()
    status_msgs.clear()


TEXT_OK = "📊 *Monitoring Coal Supply Chain 2026 – All Site (As of 30 Nov 2026)*\n" \
          "🗓️ _Aktual s.d. 29 Nov · Plan R3MMP 30 Nov–30 Nov_\n" \
          "*1. Coal Getting Daily* _kton_\n▪ LMO 16,2/10,1 · 159%\n" \
          "🔗 Dashboard: https://x\n📁 _Sumber: x · sync x · dihitung x_"
TEXT_NA = TEXT_OK.replace("16,2/10,1", "n/a/10,1") + "\nn/a = belum sync"


def gen_factory(text):
    def g(part, attempts=2):
        return text, None
    return g


def snap_factory(complete, alasan=None):
    def s(part, text=None):
        snap = {"tersedia": complete, "alasan": alasan, "hash": "SNAP",
                "site_tertinggal": [] if complete else ["PTC/BMO3 sync 2026-11-27"],
                "ditutup_koreksi": [], "proyeksi_basis_lama": [], "cpP_statis": []}
        return object(), "2026-11-29", snap, 13, None
    return s


def asses_factory(complete, ringkas=()):
    # Signature WAJIB sama dengan scm_completeness.asses: parameter terakhir
    # bernama `today` (diteruskan sejak 7 Des 2026) dan sebelumnya
    # `clickup_err`. Kalau mock tidak menerima `today`, run_trial/run_ops yang
    # memanggilnya akan TypeError -> dianggap "tidak lengkap" -> tes gagal
    # padahal logikanya benar.
    def a(part, text, finds, snap, book, A, cup, clickup_err=None,
          today=None):
        n_gagal = 0 if complete else (len(ringkas) or 1)
        return {"complete": complete, "n_gagal": n_gagal,
                # Kontrak nyata scm_completeness.asses: selalu menyertakan
                # n_lolos & n_total. Mock WAJIB menirunya, kalau tidak
                # notifikasi KeyError dan tes lolos karena crash, bukan logika.
                "n_lolos": 9 - n_gagal, "n_total": 9,
                "ringkas": list(ringkas) or ["gagal cek"], "checks": []}
    return a


def patch_all(complete=True, text=TEXT_OK, ringkas=(), approved=True):
    P.generate = gen_factory(text)
    P._snapshot_for = snap_factory(complete)
    P.na_findings = lambda part: [] if complete else [
        {"blok": "6. Coal Barging Daily", "site": "SMO", "field": "actual",
         "alasan": "belum disync"}]
    import scm_completeness
    scm_completeness.asses = asses_factory(complete, ringkas)
    P.VALIDATORS = {"CG": lambda t: (True, []), "CS": lambda t: (True, [])}
    # Gerbang approval manusia SUDAH DICABUT (user 2 Des 2026: "gaperlu nunggu
    # approve dari reviewer... langsung kirim aja sesuai cron job"). Parameter
    # `approved` dipertahankan hanya supaya pemanggil lama tidak pecah, tapi
    # TIDAK lagi menulis/menghapus file approval — run_ops tidak membacanya.
    _ = approved
    for _p in ("CG", "CS"):
        P.revoke_approval(_p)


def ops_sent():
    return [t for c, t in sent if c == P.OPS]


def trial_sent():
    return [t for c, t in sent if c == P.TRIAL]


print("════════ GRUP 1 · SETIAP SESI BERDIRI SENDIRI ════════")
# Kontrak 7 Des 2026: TIDAK ada lagi "stop after sent". Sesi 1 terkirim lengkap
# ke Grup Utama TIDAK menghentikan sesi 2/3 — masing-masing tetap jalan dengan
# data terbaru. Yang dijaga hanya anti-duplikat PER SESI.
reset()
patch_all(complete=False, ringkas=["1. ada n/a: BMO3"])
P.run_trial("CG", 1)
if len(trial_sent()) == 1 and not ops_sent():
    ok(1, "CG S1 belum lengkap -> Grup Uji 1 pesan, Grup Utama 0")
else:
    bad(1, f"CG S1: trial={len(trial_sent())} ops={len(ops_sent())}")

reset()
patch_all(complete=False, ringkas=["1. ada n/a: BMO3"])
P.run_trial("CG", 2)
P.run_ops("CG", 2)
# tidak lengkap -> slot BALIK ke Grup Uji (1 pesan), Grup Utama 0
if len(trial_sent()) == 2 and not ops_sent():
    ok(2, "CG S2 belum lengkap -> trial 1 + slot-balik 1 = Grup Uji 2, Grup Utama 0")
else:
    bad(2, f"CG S2: trial={len(trial_sent())} ops={len(ops_sent())}")

reset()
patch_all(complete=True)
P.run_trial("CG", 3)
P.run_ops("CG", 3)
st = P.load_state("CG")
if len(trial_sent()) == 1 and len(ops_sent()) == 1 and st["closed"]:
    ok(3, "CG S3 lengkap -> Grup Uji 1x, Grup Utama 1x, ditandai CLOSED")

else:
    bad(3, f"CG S3: trial={len(trial_sent())} ops={len(ops_sent())} closed={st['closed']}")

print("\n════════ GRUP 2 · CS + SESI SETELAH CLOSED TETAP JALAN ════════")
reset()
patch_all(complete=False, ringkas=["2. plan placeholder"])
P.run_trial("CS", 1)
if len(trial_sent()) == 1 and not ops_sent():
    ok(4, "CS S1 belum lengkap -> Grup Uji 1x, Grup Utama 0")
else:
    bad(4, f"CS S1: trial={len(trial_sent())} ops={len(ops_sent())}")

reset()
patch_all(complete=True)
P.run_trial("CS", 2)
P.run_ops("CS", 2)
if len(trial_sent()) == 1 and len(ops_sent()) == 1:
    ok(5, "CS S2 lengkap -> Grup Uji 1x, Grup Utama 1x")
else:
    bad(5, f"CS S2: trial={len(trial_sent())} ops={len(ops_sent())}")

# ATURAN FINAL 8 Des 2026: setelah Utama menerima pesan bagian itu, SEMUA sesi
# berikutnya berhenti (maks 1 CS/hari). Dulu sesi 3 wajib tetap jalan; sekarang
# justru sebaliknya, jadi tesnya dibalik dengan sadar.
sent.clear()
SENT_MARK = len(sent)
P.run_trial("CS", 3)
P.run_ops("CS", 3)
if len(trial_sent()) == 0 and len(ops_sent()) == 0 and len(sent) == SENT_MARK:
    ok(6, "CS S3 setelah CLOSED -> berhenti total (maks 1 CS/hari)")
else:
    bad(6, f"CS S3 masih mengirim: trial={len(trial_sent())} "
           f"ops={len(ops_sent())}")

print("\n════════ GRUP 3 · PENEKANAN DATA ════════")
for no, (nama, kw) in enumerate([
        (7, ("ada n/a", dict(complete=False, text=TEXT_NA, ringkas=["1. n/a"]))),
        (9, ("OPTA gagal sync", dict(complete=False,
                                     ringkas=["2. PTC/BMO3 sync 2026-11-27"]))),
        (10, ("angka plan placeholder", dict(complete=False,
                                             ringkas=["3. GMO 27 Nov = plan"]))),
        ], start=1):
    pass

# 7. n/a -> Grup Utama TIDAK menerima. Grup Uji menerima DUA pesan: sesi trial
#    + pesan slot yang dilewati (kontrak 7 Des: slot tidak lengkap balik ke Uji).
reset(); patch_all(complete=False, text=TEXT_NA, ringkas=["1. teks memuat n/a"])
P.run_trial("CG", 1); P.run_ops("CG", 1)
_balik = trial_sent()
if len(_balik) == 2 and not ops_sent() and "dilewati" in _balik[-1]:
    ok(7, "Data n/a -> Grup Utama 0; Grup Uji 2 (trial + 'slot dilewati')")
else:
    bad(7, f"n/a: trial={len(_balik)} ops={len(ops_sent())}")

# 8. nol valid
reset(); patch_all(complete=True, text=TEXT_OK.replace("16,2/10,1", "0,0/10,1"))
P.run_trial("CG", 1); P.run_ops("CG", 1)
if len(ops_sent()) == 1:
    ok(8, "Nol valid dari sumber -> lolos (bukan dianggap kosong), Kemilau 1x")
else:
    bad(8, f"nol valid: ops={len(ops_sent())}")

# 9. OPTA gagal sync
reset(); patch_all(complete=False, ringkas=["2. CPP/BMO sync 2026-11-26"])
P.run_trial("CG", 1); P.run_ops("CG", 1)
if not ops_sent():
    ok(9, "OPTA gagal sync -> Kemilau TIDAK menerima")
else:
    bad(9, f"gagal sync: ops={len(ops_sent())}")

# 10. plan placeholder
reset(); patch_all(complete=False, ringkas=["3. GMO 27 Nov = plan 25.521,938"])
P.run_trial("CG", 1); P.run_ops("CG", 1)
if not ops_sent():
    ok(10, "Angka plan placeholder -> Kemilau TIDAK menerima")
else:
    bad(10, f"placeholder: ops={len(ops_sent())}")

print("\n════════ GRUP 3b · GERBANG APPROVAL DICABUT (kontrak baru) ════════")
# User 2 Des 2026: "gaperlu nunggu approve dari reviewer, jika datanya sudah
# lengkap langsung kirim aja sesuai cron job. Jangan kirim duplikat dan
# diluar cron job". Jadi yang diuji sekarang kebalikannya: TIDAK ADA file
# approval sama sekali, dan Kemilau HARUS tetap menerima.

# 10b. Data lengkap, TANPA file approval -> Kemilau LANGSUNG menerima.
reset(); patch_all(complete=True)
P.run_trial("CG", 1); P.run_ops("CG", 1)
st = P.load_state("CG")
if len(ops_sent()) == 1 and st["closed"] and st["ops_sent_session"] == 1:
    ok("10b", "Data lengkap tanpa approval -> Kemilau LANGSUNG menerima")
else:
    bad("10b", f"masih tertahan: ops={len(ops_sent())} "
               f"closed={st['closed']} ready={st.get('ready_session')}")

# 10c. Tidak boleh ada file approval yang dibuat sendiri oleh kode.
reset(); patch_all(complete=True)
P.run_trial("CG", 1); P.run_ops("CG", 1)
if not os.path.exists(P._approve_path("CG")):
    ok("10c", "run_ops tidak membuat file approval (gerbang benar-benar dicabut)")
else:
    bad("10c", "run_ops masih menulis file approval")

# 10d. Data BELUM lengkap -> Kemilau tetap TIDAK menerima (gerbang kelengkapan
# tetap ada, bukan berarti semua dikirim).
reset(); patch_all(complete=False, ringkas=["1. ada n/a: SMO"])
P.run_trial("CG", 1); P.run_ops("CG", 1)
st = P.load_state("CG")
if not ops_sent() and not st["closed"]:
    ok("10d", "Data belum lengkap -> Kemilau tetap TIDAK menerima")
else:
    bad("10d", f"data tidak lengkap tapi terkirim: ops={len(ops_sent())}")

# 10e. ANTI-DUPLIKAT: run_ops dipanggil 3x untuk sesi yang sama -> 1 pesan.
reset(); patch_all(complete=True)
P.run_trial("CG", 1)
for _ in range(3):
    P.run_ops("CG", 1)
if len(ops_sent()) == 1:
    ok("10e", "run_ops 3x sesi sama -> Kemilau tetap 1 pesan (anti-duplikat)")
else:
    bad("10e", f"DUPLIKAT: ops={len(ops_sent())} pesan")

# 10f. ATURAN FINAL 8 Des 2026: maksimal SATU pesan CG ke Grup Utama per hari.
# Sesi 1 lengkap -> Utama menerima 1, lalu sesi 2 dan 3 BERHENTI. Dulu tes ini
# menuntut 3 pesan (satu per sesi); sekarang justru 1, dan itu disengaja.
reset(); patch_all(complete=True)
P.run_trial("CG", 1); P.run_ops("CG", 1)
P.run_trial("CG", 2); P.run_ops("CG", 2)
P.run_trial("CG", 3); P.run_ops("CG", 3)
if len(ops_sent()) == 1:
    ok("10f", "3 sesi lengkap -> Grup Utama TEPAT 1 pesan (maks 1 CG/hari)")
else:
    bad("10f", f"jumlah pesan Utama salah: ops={len(ops_sent())} (harap 1)")

# 10g. Gagal kirim -> status TIDAK CLOSED, dan percobaan berikutnya boleh ulang.
reset(); patch_all(complete=True)
_real = P.send_wa
P.send_wa = lambda c, t: (False, "mock down") if c == P.OPS else fake_send(c, t)
P.run_trial("CG", 1); P.run_ops("CG", 1)
st = P.load_state("CG")
_tertahan = (not st["closed"]) and st.get("delivery_failed")
P.send_wa = _real
P.run_ops("CG", 1)   # setelah pulih, boleh kirim
st2 = P.load_state("CG")   # load ULANG — `st` snapshot sebelum retry
if _tertahan and len(ops_sent()) == 1 and st2["closed"]:
    ok("10g", "Gagal kirim -> tidak CLOSED; setelah pulih terkirim 1x")
else:
    bad("10g", f"tertahan={bool(_tertahan)} ops={len(ops_sent())} closed={st2['closed']}")

# 10h. NILAI ULANG SAAT SLOT (pengganti tes "teks basi").
# Dulu: teks trial disimpan sebagai ready_text lalu diteruskan ke Grup Utama,
# sehingga bisa basi. Sekarang run_ops menarik & menilai ULANG. Yang diuji:
# data LENGKAP saat trial, lalu TIDAK LENGKAP saat slot -> slot harus DILEWATI
# walau sesi trial-nya dulu lengkap.
reset(); patch_all(complete=True)
P.run_trial("CG", 1)                      # trial: lengkap
_trial_ok = len(trial_sent()) == 1
sent.clear()
import scm_completeness as _C
_C.asses = asses_factory(False, ["2. sync SMO tertinggal"])   # slot: jadi tidak lengkap
P.run_ops("CG", 1)
if _trial_ok and not ops_sent() and len(trial_sent()) == 1 and "dilewati" in trial_sent()[0]:
    ok("10h", "lengkap saat trial, tidak lengkap saat slot -> slot DILEWATI (balik ke Uji)")
else:
    bad("10h", f"trial_ok={_trial_ok} ops={len(ops_sent())} trial={len(trial_sent())}")

print("\n════════ GRUP 4 · KEGAGALAN KIRIM ════════")
# 11. Slot Grup Utama TIDAK bergantung pada keberhasilan kiriman ke Grup Uji.
#
# Kontrak 7 Des 2026 menghapus handoff teks: run_ops menarik & menilai ULANG
# data sendiri. Jadi kalau bridge ke Grup Uji sedang mati, slot Grup Utama
# tetap boleh mengirim asalkan datanya lengkap — dan sebaliknya, kegagalan
# kiriman ke Grup Uji tidak boleh menyandera Grup Utama.
# (Aturan lama "trial gagal -> Kemilau tidak" hanya masuk akal saat teks
#  diteruskan dari pesan trial. Itu sudah tidak ada.)
reset(); patch_all(complete=True)
P.send_wa = lambda c, t: (False, "mock trial down") if c == P.TRIAL else fake_send(c, t)
_r1 = P.run_trial("CG", 1)          # gagal kirim ke Uji
_r2 = P.run_ops("CG", 1)            # slot tetap jalan sendiri
if _r1 == 1 and _r2 == 0 and len(ops_sent()) == 1:
    ok(11, "Grup Uji gagal dihubungi -> slot Utama tetap mengirim (independen)")
else:
    bad(11, f"rc_trial={_r1} rc_ops={_r2} ops={len(ops_sent())}")
P.send_wa = fake_send

# 12. Kemilau gagal -> tidak CLOSED
reset(); patch_all(complete=True)
P.send_wa = lambda c, t: (False, "mock ops down") if c == P.OPS else fake_send(c, t)
P.run_trial("CG", 1); P.run_ops("CG", 1)
st = P.load_state("CG")
if not st["closed"] and st.get("delivery_failed"):
    ok(12, "Kemilau gagal -> status TIDAK CLOSED (DELIVERY FAILED)")
else:
    bad(12, f"ops gagal: closed={st['closed']} df={st.get('delivery_failed')}")
P.send_wa = fake_send

# 13. Kemilau berhasil -> CLOSED
reset(); patch_all(complete=True)
P.run_trial("CG", 1); P.run_ops("CG", 1)
st = P.load_state("CG")
if st["closed"] and st["ops_sent_session"] == 1:
    ok(13, "Kemilau berhasil -> CLOSED + ops_sent_session=1")
else:
    bad(13, f"ops sukses: closed={st['closed']} sesi={st['ops_sent_session']}")

print("\n════════ GRUP 5 · RESTART & ISOLASI ════════")
# 14. restart -> tidak duplikasi
sent.clear()
P.run_trial("CG", 1); P.run_ops("CG", 1)
if not trial_sent() and not ops_sent():
    ok(14, "Restart service (jalankan ulang sesi sama) -> tidak ada duplikasi")
else:
    bad(14, f"restart: trial={len(trial_sent())} ops={len(ops_sent())}")

# 15. CG dan CS tidak saling memengaruhi (state terpisah).
reset()
patch_all(complete=True)
P.run_trial("CG", 1); P.run_ops("CG", 1)          # CG: lengkap -> Utama
cg = P.load_state("CG")
patch_all(complete=False, ringkas=["1. n/a CS"])
sent.clear()
P.run_trial("CS", 1); P.run_ops("CS", 1)          # CS: tidak lengkap -> Uji
cs = P.load_state("CS")
if cg["closed"] and not cs["closed"] and not ops_sent() and len(trial_sent()) == 2:
    ok(15, "CG CLOSED tidak mengubah CS; CS tidak lengkap -> hanya Grup Uji")
else:
    bad(15, f"isolasi: cg={cg['closed']} cs={cs['closed']} "
            f"trial={len(trial_sent())} ops={len(ops_sent())}")

print("\n════════ GRUP 6 · TIGA TEMUAN AUDIT §5 ════════")
# 16. CPP statis tidak direkalkulasi -> tidak lolos
reset(); patch_all(complete=False, ringkas=["CPP historis statis 25–29 Nov: tidak terekonsiliasi"])
P.run_trial("CG", 1); P.run_ops("CG", 1)
if not ops_sent():
    ok(16, "CPP statis tidak terekonsiliasi -> tidak lolos ke Kemilau")
else:
    bad(16, "CPP statis lolos")

# 17. GMO 30 Nov placeholder
reset(); patch_all(complete=False, ringkas=["3. GMO 30 Nov masih 25.521,938 = plan"])
P.run_trial("CG", 1); P.run_ops("CG", 1)
if not ops_sent():
    ok(17, "GMO 30 Nov placeholder -> tidak lolos ke Kemilau")
else:
    bad(17, "GMO 30 Nov lolos")

# 18. Outlook tidak pakai plan sebagai actual
reset(); patch_all(complete=False, ringkas=["3. Outlook membawa 589,624 ton plan"])
P.run_trial("CS", 1); P.run_ops("CS", 1)
if not ops_sent():
    ok(18, "Outlook membawa angka plan -> tidak lolos")
else:
    bad(18, "outlook plan lolos")

print("\n════════ TAMBAHAN · IDENTITAS TEKS & ARSIP ════════")
reset(); patch_all(complete=True)
P.run_trial("CG", 1)
teks_trial = trial_sent()[0]
P.run_ops("CG", 1)
teks_ops = ops_sent()[0]
# Kontrak 7 Des 2026: pesan Grup Uji PUNYA baris status; pesan Grup Utama TIDAK.
# Keduanya boleh berbeda — yang wajib: Utama bersih dari catatan internal.
_ada_status_uji = "Data lengkap" in teks_trial
_ada_status_utama = any(x in teks_ops for x in
                        ("Data lengkap", "belum lengkap", "dilewati", "Kurang:"))
if _ada_status_uji and not _ada_status_utama:
    ok("A", "Grup Uji punya baris status; Grup Utama bersih (boleh beda isi)")
else:
    bad("A", f"status di Uji={_ada_status_uji}, catatan internal di Utama={_ada_status_utama}")

st = P.load_state("CG")
sess = st["sessions"].get("1", {})
if sess.get("snapshot_hash") and sess.get("hash") and sess.get("arsip"):
    ok("B", f"Snapshot+hash+arsip tersimpan per sesi (hash {sess['hash'][:12]})")
else:
    bad("B", f"metadata sesi tidak lengkap: {list(sess)}")

arsip = []
for root, _, files in os.walk(os.path.join(T, "arsip")):
    arsip += [f for f in files if f.startswith("cg_")]
if len(arsip) >= 2:
    ok("C", f"Arsip terpisah per sesi+peran ({len(arsip)} file)")
else:
    bad("C", f"arsip kurang: {len(arsip)}")

# status tidak memakai WAITING FOR VALIDATION
teks_status = " ".join(status_msgs)
if "WAITING FOR VALIDATION" not in teks_status:
    ok("D", "Tidak ada status WAITING FOR VALIDATION di alur v2")
else:
    bad("D", "masih ada WAITING FOR VALIDATION")

print(f"\n════════ HASIL: PASS={PASS} FAIL={FAIL} ════════")
json.dump({"pass": PASS, "fail": FAIL,
           "detail": [{"no": n, "lolos": o, "pesan": m} for n, o, m in HASIL]},
          open("/root/.hermes/state/scm_gate/hasil_uji_v2.json", "w"), indent=1)
shutil.rmtree(T, ignore_errors=True)
print("SEMUA LULUS" if FAIL == 0 else "ADA YANG GAGAL")
sys.exit(0 if FAIL == 0 else 1)
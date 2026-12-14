#!/usr/bin/env python3
"""Uji END-TO-END gerbang kelengkapan dengan engine SUNGGUHAN.

Berbeda dari _uji_v2.py (mock): di sini `_snapshot_for`, `asses`, `generate`,
dan generator asli semuanya dipakai apa adanya. Hanya pengiriman WhatsApp yang
dialihkan (SCM_SENT_LOG), jadi tidak ada pesan nyata.

Yang dibuktikan:
  E1. Data asli hari ini -> 9 pemeriksaan dijalankan, hasilnya tercatat.
      (cek 9 = kontrak H-1; ditambahkan setelah laporan 1 Des lolos dengan
       data 29 Nov karena tidak ada cek yang membandingkan ke tanggal kalender)
  E2. n/a dipaksa muncul -> gerbang menolak (complete=False) dan Kemilau diam.
  E3. Snapshot tidak tersedia (mis. cg_last mundur) -> gerbang menolak.
  E4. ClickUp 0 task -> gerbang menolak (cek 6).
  E5. Teks tanpa blok -> gerbang menolak (cek 8).
"""
import os
import shutil
import sys
import tempfile

T = tempfile.mkdtemp(prefix="uji_e2e_")
os.environ["SCM_STATE_DIR"] = T
os.environ["SCM_SENT_LOG"] = os.path.join(T, "sent.log")
os.environ["SCM_TEST_HOUR"] = "8"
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

PASS = FAIL = 0


def ok(m):
    global PASS
    PASS += 1
    print(f"  PASS {m}")


def bad(m):
    global FAIL
    FAIL += 1
    print(f"  FAIL {m}")


def sent_ops():
    p = os.path.join(T, "sent.log")
    if not os.path.exists(p):
        return 0
    return sum(1 for l in open(p) if l.startswith("OPS|"))


def sent_trial():
    p = os.path.join(T, "sent.log")
    if not os.path.exists(p):
        return 0
    return sum(1 for l in open(p) if l.startswith("TRIAL|"))


def reset():
    for f in os.listdir(T):
        q = os.path.join(T, f)
        shutil.rmtree(q) if os.path.isdir(q) else os.remove(q)


print("════════ E1 · GERBANG ASLI, DATA ASLI ════════")
reset()
book, A, snap, cup, cerr = P._snapshot_for("CG")
print(f"  A={A} tersedia={snap['tersedia']} clickup={cup} err={cerr}")
txt, err = P.generate("CG")
print(f"  generate: {'OK' if txt else 'GAGAL'} ({len(txt or '')} char) err={err}")
import scm_completeness as C
res = C.asses("CG", txt, P.na_findings("CG"), snap, book, A, cup, cerr)
print(f"  complete={res['complete']} gagal={res['n_gagal']}")
for c in res["checks"]:
    print(f"    {c['no']}. {'LULUS' if c['lolos'] else 'GAGAL'} {c['nama']}")
    for t in c["temuan"][:2]:
        print(f"        - {t}")
if len(res["checks"]) == 9:
    ok("E1: 9 pemeriksaan benar-benar dijalankan pada data asli")
else:
    bad(f"E1: hanya {len(res['checks'])} pemeriksaan")
E1_COMPLETE = res["complete"]

print("\n════════ E2 · n/a DIPAKSA MUNCUL -> TOLAK ════════")
# PENTING: temuan n/a harus dipasang SEBELUM snapshot/gerbang dinilai.
# Versi lama memasangnya setelah run_trial, jadi run_trial menilai data
# bersih -> sesi dianggap lengkap. Tes itu dulu "lulus" semata-mata karena
# gerbang approval menahan kiriman, bukan karena gerbang kelengkapan.
reset()
_nf = P.na_findings
P.na_findings = lambda part: [{"blok": "1. CG Daily", "site": "LMO",
                               "field": "actual", "alasan": "uji paksa n/a"}]
P.generate = lambda part, attempts=2: (txt.replace("▪ LMO 16,2/10,1 · 159%",
                                                  "▪ LMO n/a/10,1 · n/a"), None)
P.run_trial("CG", 1)
P.run_ops("CG", 1)
st = P.load_state("CG")
s1 = st["sessions"].get("1", {})
print(f"  status sesi1={s1.get('status')} complete={s1.get('complete')} "
      f"trial={sent_trial()} ops={sent_ops()}")
# Kontrak 7 Des 2026: slot yang tidak lengkap BALIK ke Grup Uji, jadi
# sent_trial() = 2 (pesan sesi + pesan "slot dilewati"), dan Grup Utama 0.
if sent_trial() == 2 and sent_ops() == 0 and s1.get("complete") is False:
    ok("E2: n/a -> Utama DITOLAK gerbang asli; Uji terima 2 (sesi + slot dilewati)")
else:
    bad(f"E2: trial={sent_trial()} ops={sent_ops()} complete={s1.get('complete')}")

reset()
P.run_trial("CG", 1)
P.run_ops("CG", 1)
st = P.load_state("CG")
s1 = st["sessions"].get("1", {})
print(f"  (varian temuan na_findings) status={s1.get('status')} ops={sent_ops()}")
if sent_ops() == 0 and s1.get("complete") is False:
    ok("E2b: temuan n/a dari generator -> Kemilau ditolak")
else:
    bad(f"E2b: ops={sent_ops()} complete={s1.get('complete')}")
P.na_findings = _nf

print("\n════════ E3 · SNAPSHOT TIDAK TERSEDIA -> TOLAK ════════")
reset()
_orig_snap = P._snapshot_for


def snap_bad(part, text=None):
    b, A2, sn, cup2, cerr2 = _orig_snap(part, text)
    sn = dict(sn)
    sn["tersedia"] = False
    sn["alasan"] = "data aktual terakhir 2026-11-27, belum mencakup 2026-11-29"
    return b, A2, sn, cup2, cerr2


P._snapshot_for = snap_bad
P.generate = lambda part, attempts=2: (txt, None)
P.run_trial("CG", 1)
P.run_ops("CG", 1)
st = P.load_state("CG")
s1 = st["sessions"].get("1", {})
if sent_ops() == 0 and s1.get("complete") is False:
    ok("E3: snapshot tidak tersedia -> Kemilau ditolak")
else:
    bad(f"E3: ops={sent_ops()} complete={s1.get('complete')}")
P._snapshot_for = _orig_snap

print("\n════════ E4 · CLICKUP 0 TASK -> TOLAK ════════")
reset()


def snap_nocup(part, text=None):
    b, A2, sn, cup2, cerr2 = _orig_snap(part, text)
    sn = dict(sn)
    sn["clickup"] = {"count": 0, "err": None}
    return b, A2, sn, 0, None


P._snapshot_for = snap_nocup
P.run_trial("CS", 1)
P.run_ops("CS", 1)
st = P.load_state("CS")
s1 = st["sessions"].get("1", {})
if sent_ops() == 0 and s1.get("complete") is False:
    ok("E4: ClickUp 0 task -> Kemilau ditolak (cek 6)")
else:
    bad(f"E4: ops={sent_ops()} complete={s1.get('complete')}")
P._snapshot_for = _orig_snap

print("\n════════ E5 · TEKS TANPA BLOK -> TOLAK ════════")
reset()
P.generate = lambda part, attempts=2: ("📊 *Monitoring Coal Supply Chain 2026*\n"
                                       "🗓️ _Aktual s.d. 29 Nov" + "x" * 50, None)
P.run_trial("CG", 1)
P.run_ops("CG", 1)
if sent_ops() == 0:
    ok("E5: teks tanpa 7 blok -> Kemilau ditolak (cek 8)")
else:
    bad(f"E5: ops={sent_ops()}")

print("\n════════ E6 · DATA ASLI LENGKAP -> KEMILAU BOLEH (simulasi) ════════")
reset()
P.generate = lambda part, attempts=2: (txt, None)
if E1_COMPLETE:
    P.run_trial("CG", 1)
    P.run_ops("CG", 1)
    st = P.load_state("CG")
    if sent_trial() == 1 and sent_ops() == 1 and st["closed"]:
        ok("E6: data asli lengkap -> Trial 1x, Kemilau 1x, CLOSED (tanpa approval)")
    else:
        bad(f"E6: trial={sent_trial()} ops={sent_ops()} closed={st['closed']}")
else:
    P.run_trial("CG", 1)
    P.run_ops("CG", 1)
    st = P.load_state("CG")
    if sent_ops() == 0:
        ok("E6: data asli belum lengkap -> Kemilau ditahan (perilaku benar)")
    else:
        bad("E6: data belum lengkap tapi Kemilau dikirimi")

print(f"\n════════ HASIL: PASS={PASS} FAIL={FAIL} ════════")
shutil.rmtree(T, ignore_errors=True)
print("SEMUA LULUS" if FAIL == 0 else "ADA YANG GAGAL")
sys.exit(0 if FAIL == 0 else 1)
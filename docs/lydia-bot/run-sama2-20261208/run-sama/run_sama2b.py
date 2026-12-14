"""Satu proses: 5 pembacaan Sheet + teks CG + teks CS + rawlog + cache R3MMP.

Urutan yang dijaga ketat:
  1. hash cache R3MMP SEBELUM apa pun
  2. pasang penangkap get_service
  3. load_book(force=True)  -> 5 values().get tercatat, Book di-cache
  4. generate('CG') lalu generate('CS') pada proses yang SAMA
     (Book dari langkah 3 dipakai ulang lewat cache TTL, jadi teks yang
      dihasilkan benar-benar memakai sheet yang tercatat di langkah 3)
  5. hash cache R3MMP SESUDAH + simpan semua
"""
import sys, os, json, hashlib, datetime, shutil

sys.path.insert(0, "/root/.hermes/scripts")
sys.path.insert(0, "/root/lydia-export/run-sama")
for k, v in (("SCM_GROUP_TRIAL", "000000000000000001@g.us"),
             ("SCM_GROUP_OPS", "000000000000000002@g.us"),
             ("SCM_GROUP_STATUS", "000000000000000003@g.us")):
    os.environ.setdefault(k, v)

import gcreds
import scm_opta_plan as O
import scm_supply_chain_report as R
import scm_pipeline as P
import scm_rawlog as L
import scm_sheetdump as SD

OUT = "/root/lydia-export/run-sama"
TAG = "2026-12-08_run2"
CACHE = ("opta_r3mmp_2026.json", "opta_r3mmp_2026_barg.json")


def snap_cache():
    out = []
    for f in CACHE:
        p = f"/root/.hermes/state/{f}"
        if os.path.isfile(p):
            out.append({"berkas": f,
                        "sha256": hashlib.sha256(open(p, "rb").read()).hexdigest(),
                        "mtime": datetime.datetime.fromtimestamp(
                            os.path.getmtime(p)).isoformat(timespec="seconds")})
    return out


before = snap_cache()
for f in CACHE:
    src = f"/root/.hermes/state/{f}"
    if os.path.isfile(src):
        shutil.copy2(src, f"{OUT}/{TAG}_cache_{f}")

# --- 1) tangkap 5 pembacaan sheet -----------------------------------------
rec = SD.pasang(gcreds)
t_before = P.now_wita().strftime("%Y-%m-%d %H:%M:%S")
book = R.load_book(force=True)          # paksa baca, jangan pakai cache
t_after = P.now_wita().strftime("%Y-%m-%d %H:%M:%S")

print("range tertangkap:", len(rec))
for r, v in rec.items():
    print(f"   {r:32} {len(v):5} baris, kolom maks {max((len(x) for x in v), default=0)}")
DIMINTA = ["'Skenario 0'!A1:CT140", "'Plan'!A1:R110", "'OPTA_sync_log'!K1",
           "'OPTA_sync_log'!H2:H2000", "'OPTA_sync_log'!A2:H2000"]
hilang = [r for r in DIMINTA if r not in rec]
if hilang:
    print("!! TIDAK tertangkap:", hilang)

# --- 2) CG & CS pada proses yang sama, Book dari langkah 1 ----------------
hasil = {}
for part in ("CG", "CS"):
    P._CU_CACHE.update(t=0.0, tasks=None, err=None)
    path = f"{OUT}/{TAG}_rawlog_{part}.json"
    L.mulai(path)
    L.pasang(R, O)
    L._meta = {"part": part, "peran": "run-sama-2", "session": 1,
               "tanggal_laporan": P.today_str(),
               "jam_jalan_wita": P.now_wita().strftime("%Y-%m-%d %H:%M:%S")}
    t_now = P.now_wita()
    P.fetch_clickup_robust()
    t, err = P.generate(part)
    L.catat_k1(getattr(R, "_LAST_K1", None))
    h = L.simpan(L._meta)
    open(f"{OUT}/{TAG}_teks_{part}.txt", "w", encoding="utf-8").write(t or "")
    hasil[part] = {"len": len(t) if t else 0, "err": err, "rawlog": h,
                   "now_dipakai": t_now.strftime("%Y-%m-%d %H:%M:%S") + " WITA",
                   "now_iso": t_now.isoformat(),
                   "tanggal_A": book.sync_k1}

after = snap_cache()

meta = {
    "dibuat": P.now_wita().strftime("%Y-%m-%d %H:%M:%S") + " WITA",
    "load_book_mulai": t_before,
    "load_book_selesai": t_after,
    "sync_k1": book.sync_k1,
    "cg_last": book.cg_last,
    "jumlah_kolom_tanggal": len(book.dc),
    "baris_skenario0": len(book.g),
    "baris_plan": len(book.plan),
    "baris_sync_log": len(book.sync_rows or []),
    "cache_sebelum": before,
    "cache_sesudah": after,
    "hasil": hasil,
}
SD.simpan(f"{OUT}/{TAG}_sheet.json", rec,
          meta=meta,
          tambahan={"cache_r3mmp": {"sebelum": before, "sesudah": after}})

json.dump(meta, open(f"{OUT}/{TAG}_META.json", "w"), indent=2, ensure_ascii=False)
print()
print(json.dumps(hasil, ensure_ascii=False, indent=1))
print("cache sama sebelum/sesudah:",
      [b["sha256"][:12] == a["sha256"][:12] for b, a in zip(before, after)])
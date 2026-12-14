"""Penangkap hasil mentah: jawaban Metabase & ClickUp + jam sync K1.

Dipasang sebagai pembungkus (monkeypatch) di sisi pemanggil, jadi TIDAK
mengubah satu baris pun kode produksi. Setiap SQL Metabase yang benar-benar
dikirim dicatat apa adanya bersama hasilnya; setiap payload ClickUp dicatat
sebelum dipangkas jadi baris laporan.

Aturan penyimpanan:
  * Nilai kredensial tidak pernah ditulis. Hanya SQL, payload, dan metadata.
  * Berkas ditulis per (bagian, tanggal) supaya satu set = satu laporan.
  * Kalau pemanggilan gagal, error-nya ikut disimpan — bukti "kenapa kosong"
    lebih berguna daripada berkas kosong tanpa keterangan.
"""
import json
import os
import threading
import traceback

_D = {"sql": [], "clickup": [], "k1": None}
_LOCK = threading.Lock()
PATH = None


def mulai(path):
    """Mulai sesi tangkap. Path = berkas JSON tujuan."""
    global PATH
    with _LOCK:
        PATH = path
        _D["sql"] = []
        _D["clickup"] = []
        _D["k1"] = None
    os.makedirs(os.path.dirname(path), exist_ok=True)


def catat_k1(isi):
    with _LOCK:
        _D["k1"] = isi


def catat_sql(sql, hasil, error=None, db_id=None):
    with _LOCK:
        _D["sql"].append({
            "db_id": db_id,
            "sql": sql.strip(),
            "n_baris": len(hasil) if isinstance(hasil, list) else None,
            "hasil": hasil,
            "error": error,
        })


def catat_clickup(rows, error=None, mode=None):
    with _LOCK:
        _D["clickup"].append({
            "mode": mode,
            "n_task": len(rows) if isinstance(rows, list) else None,
            "error": error,
            "rows": rows,
        })


def simpan(meta=None):
    """Tulis berkas. Return path atau None kalau belum `mulai`."""
    with _LOCK:
        if not PATH:
            return None
        isi = {
            "meta": meta or {},
            "opta_sync_log_K1": _D["k1"],
            "metabase": _D["sql"],
            "clickup": _D["clickup"],
        }
        n_sql = len(_D["sql"])
        n_cu = len(_D["clickup"])
    with open(PATH, "w", encoding="utf-8") as f:
        json.dump(isi, f, indent=2, ensure_ascii=False, default=str)
    return {"path": PATH, "n_sql": n_sql, "n_clickup": n_cu,
            "bytes": os.path.getsize(PATH)}


def pasang(report_mod, opta_mod, pipeline_mod=None):
    """Bungkus klien Metabase & pengambil ClickUp di modul yang sudah diimpor.

    Aman dipanggil berkali-kali: kalau sudah dibungkus, tidak dibungkus lagi
    (mencegah rekursi tak berujung dan payload tercatat dobel).

    PENTING: `fetch_clickup_robust` hidup di scm_pipeline, bukan di
    scm_supply_chain_report. Membungkus modul yang salah tidak error — ia
    hanya tidak pernah terpanggil, dan berkas hasil jadi kosong tanpa sebab
    yang jelas.
    """
    # --- Metabase: dataset() & dataset_full() ---
    for nama in ("dataset", "dataset_full"):
        asli = getattr(opta_mod.Metabase, nama, None)
        if asli is None or getattr(asli, "_tercatat", False):
            continue

        def buat(fn, label):
            def bungkus(self, sql, *a, **kw):
                try:
                    hasil = fn(self, sql, *a, **kw)
                except Exception as e:
                    catat_sql(sql, None,
                              error=f"{type(e).__name__}: {e}",
                              db_id=getattr(self, "_db_id", None))
                    raise
                catat_sql(sql, hasil, db_id=getattr(self, "_db_id", None))
                return hasil
            bungkus._tercatat = True
            bungkus._asli = fn
            bungkus.__name__ = getattr(fn, "__name__", label)
            return bungkus

        setattr(opta_mod.Metabase, nama, buat(asli, nama))

    # --- ClickUp level teratas (sumber payload mentah) ---
    asli_fc = getattr(report_mod, "fetch_clickup", None)
    if asli_fc is not None and not getattr(asli_fc, "_tercatat", False):
        def bungkus_fc(*a, **kw):
            try:
                rows = asli_fc(*a, **kw)
            except Exception as e:
                catat_clickup(None, error=f"{type(e).__name__}: {e}")
                raise
            catat_clickup(rows)
            return rows
        bungkus_fc._tercatat = True
        bungkus_fc._asli = asli_fc
        report_mod.fetch_clickup = bungkus_fc

    # --- ClickUp level pipeline (yang benar-benar dipanggil run_trial/run_ops) ---
    # TIDAK dibungkus: `fetch_clickup_robust` adalah pembungkus retry di atas
    # `fetch_clickup`, jadi membungkus keduanya membuat payload yang sama
    # tercatat dua kali dan pembaca mengira ada dua pengambilan berbeda.
    # Yang dicatat hanya sumber mentahnya (`fetch_clickup`).


def ringkas_untuk_wa(hasil):
    """Satu paragraf pendek untuk dilampirkan di pesan WA."""
    if not hasil:
        return "penangkap tidak aktif"
    return (f"{hasil['n_sql']} query Metabase + {hasil['n_clickup']} payload "
            f"ClickUp · {hasil['bytes']} byte")

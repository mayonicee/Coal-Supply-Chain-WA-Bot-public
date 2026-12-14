#!/usr/bin/env python3
"""Snapshot & pemeriksaan sumber data untuk sesi CG/CS (kontrak v2).

Menghasilkan dict yang dipakai `scm_completeness.asses()`:

    {
      "tanggal": "2026-11-29",
      "tersedia": True,
      "alasan": None,
      "audit_gagal": None,
      "site_tertinggal": [...],          # site yang sync-nya belum di tanggal A
      "hari_tidak_terverifikasi": [...], # sel yang belum terbukti dari OPTA
      "placeholder": [...],              # sel = plan / angka statis
      "cpP_statis": [...],               # CPP historis yang bukan formula
      "clickup": {"count": n, "err": msg},
      "hash": "…",                       # sidik jari snapshot
    }

Semua pemeriksaan di sini FAIL CLOSED: error apa pun -> tersedia=False atau
temuan bertambah, tidak pernah "dianggap bersih".
"""
import datetime
import hashlib
import json
import os


import datetime as _dt

XL_BASE_DT = _dt.datetime(1899, 12, 30)

# Ketika opsi ini 1, CG yang sudah terbukti dari OPTA (p3) dianggap AVAILABLE
# walau penanda sheet (cg_last) masih tertinggal. Default 0 = perilaku lama.
OPTA_COUNTS = os.environ.get("SCM_CG_OPTA_COUNTS", "0") == "1"


def _cg_proof_opta(book, A):
    """(n_site_terbukti, n_site_total) untuk CG harian di tanggal A.

    Kenapa perlu: `cg_last` hanyalah penanda sync SHEET. Kiriman PTR/RTC/PTC
    ke sheet sering baru masuk 09:20-10:50, sedangkan Coal Getting (p3) sudah
    ada di OPTA sejak malam. Akibatnya pukul 08:00 penanda sheet masih
    "8 Des" padahal laporan sudah mencetak 9 Des lengkap bertanda (OPTA).
    Tanpa pembeda ini, gate memblokir sesi 1-2 dengan alasan yang menyesatkan
    ("data aktual terakhir 8 Des") padahal datanya ada.
    """
    if not A:
        return 0, 0
    try:
        import scm_audit_fix as F
        import scm_supply_chain_report as R
        y, m = int(A[:4]), int(A[5:7])
        p3 = F.fetch_cg_p3(y, m, A)
        alias = {"BMO 1&2": ("BMO 1", "BMO 2", "BMO 1 & 2"), "BMO3": ("BMO 3",)}
        n = 0
        for s in R.SITES:
            if any(p3.get(x) is not None for x in alias.get(s, (s,))):
                n += 1
        return n, len(R.SITES)
    except Exception:
        return 0, 0


def _hash(d):
    raw = json.dumps(d, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(raw.encode()).hexdigest()[:16]


def snapshot(book, A, clickup_rows=None, clickup_err=None, part="CG"):
    """Bangun snapshot untuk tanggal A. Tidak pernah menulis ke sheet."""
    out = {"tanggal": A, "tersedia": False, "alasan": None,
           "cg_last": None, "h1": None, "h1_ok": None,
           "audit_gagal": None, "site_tertinggal": [],
           "hari_tidak_terverifikasi": [], "placeholder": [],
           "cpP_statis": [], "ditutup_koreksi": [], "proyeksi_basis_lama": [],
           "h1_sel_tanpa_sync": [],
           "opta_cg_terbukti": None,
           "catatan_opta": None,
           "clickup": {"count": 0, "err": None},
           "hash": None}
    if book is None:
        out["alasan"] = "book tidak terbaca"
        return out

    try:
        import scm_supply_chain_report as R
    except Exception as e:
        out["alasan"] = f"generator tidak bisa diimpor: {e}"
        return out

    # ---- 0. KONTRAK H-1 ---------------------------------------------------
    # Laporan aktual WAJIB memakai data H-1 dari tanggal pengiriman.
    # `A` di sini = tanggal data aktual terakhir (book.cg_last), jadi kalau
    # cg_last tertinggal dari H-1, laporan sedang menampilkan data yang lebih
    # tua daripada seharusnya. Itu BUKAN pelanggaran A vs A (yang selalu
    # cocok), jadi harus dibandingkan ke tanggal KALENDER, bukan ke A.
    h1 = _h1_expected()
    cl = getattr(book, "cg_last", None)
    out["cg_last"] = cl
    out["h1"] = h1
    out["h1_ok"] = bool(cl and h1 and str(cl) >= h1)

    # ---- 1. data aktual terakhir harus mencakup A -------------------------
    cg_last = getattr(book, "cg_last", None)
    if not cg_last:
        out["alasan"] = "penanda data aktual terakhir (cg_last) tidak terbaca"
    elif str(cg_last) < A:
        # Bedakan dua sebab — jangan samakan, pesannya beda arti:
        #   (a) datanya memang belum ada
        #   (b) CG harian sudah ada di OPTA, hanya penanda sync sheet tertinggal
        n, tot = _cg_proof_opta(book, A)
        if n:
            out["opta_cg_terbukti"] = {"n": n, "total": tot}
        if n and n >= tot and OPTA_COUNTS:
            # Semua site terbukti OPTA -> data CG H-1 tersedia, sheet saja telat.
            out["catatan_opta"] = (
                f"cg_last {cg_last} < {A}, tapi CG {n}/{tot} site terbukti OPTA "
                f"(p3) — MTD/YTD bisa masih s.d. {cg_last}")
        else:
            out["alasan"] = (
                f"data aktual terakhir {cg_last}, belum mencakup {A}"
                + (f"; CG baru {n}/{tot} site terbukti OPTA" if n and n < tot else ""))

    # ---- 2. sync per (section, site) di tanggal A -------------------------
    # Sumber kebenaran: OPTA_sync_log. Sel tanpa entri sync di A masih berisi
    # plan -> tidak boleh dipakai sebagai actual.
    try:
        last = R._last_sync_map(book, A) if hasattr(R, "_last_sync_map") else None
    except Exception:
        last = None
    if last is not None:
        # Pasangan yang sync terakhirnya < A TIDAK otomatis dianggap masalah:
        # sel tersebut bisa sudah ditutup oleh koreksi OPTA (audit bawah), jadi
        # nilainya terbukti walaupun sync log tidak mencatat A. Tapi penutupnya
        # harus EKSPLISIT — dicatat di `ditutup_koreksi`, bukan diam-diam
        # dibuang, supaya bisa diaudit orang lain.
        # CPP/stock bukan input aktual harian: laporan memakainya sebagai
        # PROYEKSI (CPP pada hari akhir barging) dan deteksi tren, jadi sync
        # yang lebih tua tidak membuat angka aktual menjadi plan. Tetap dicatat
        # terpisah sebagai `proyeksi_basis_lama` supaya terlihat, bukan disembunyikan.
        SEKUNDER = ("CPP Stock", "CPP (2)")
        for (sec, site), iso in last.items():
            if iso == A:
                continue
            if sec in SEKUNDER:
                out.setdefault("proyeksi_basis_lama", []).append(
                    f"{sec}/{site} sync {iso} (dipakai sebagai proyeksi, bukan aktual)")
                continue
            if _tertutup_koreksi(sec, site, iso, A, book):
                out.setdefault("ditutup_koreksi", []).append(
                    f"{sec}/{site} sync {iso} -> nilai {A} terbukti dari OPTA")
            else:
                out["site_tertinggal"].append(f"{sec}/{site} sync terakhir {iso}")
    else:
        # tidak bisa membuktikan -> jangan diam-diam lolos
        out["audit_gagal"] = "peta sync per (section,site) tidak tersedia"

    # ---- 3. audit sel: aktual vs plan vs belum terbukti -------------------
    try:
        import scm_audit_fix as F
        y, m = int(A[:4]), int(A[5:7])
        for c in F.audit_barging(book, y, m, A, R.BARG_DAY):
            if c.get("baru") is None:
                out["hari_tidak_terverifikasi"].append(
                    f"barging {c['site']} {c['day']}: {c.get('alasan')}")
        for c in F.audit_cg(book, y, m, A, {"BMO3": 67}):
            if c.get("baru") is None:
                out["hari_tidak_terverifikasi"].append(
                    f"CG {c['site']} {c['day']}: {c.get('alasan')}")
    except Exception as e:
        out["audit_gagal"] = f"{type(e).__name__}: {e}"

    # ---- 3b. H-1 berisi angka tapi sync log tidak mencatatnya -------------
    # Kasus nyata 1 Des: sel CG 30 Nov berisi angka (RTC+PTC, desimal berulang
    # = plan prorata) sementara OPTA_sync_log 30 Nov nol entri PTR/RTC/PTC.
    # cg_last yang hanya membaca sync log jadi mentok di 29 Nov dan angkanya
    # tetap tampil di kumulatif. Sel yang berisi tapi tidak pernah disync =
    # tidak boleh dipercaya, harus dilaporkan terpisah.
    try:
        out["h1_sel_tanpa_sync"] = _h1_sel_tanpa_sync(book, R, out["h1"])
    except Exception as e:
        out["h1_sel_tanpa_sync"] = [f"cek H-1 sel gagal: {e}"]

    # ---- 4. placeholder: sel == angka plan (bukti plan menyamar) ----------
    try:
        out["placeholder"] += _deteksi_placeholder(book, R, A)
    except Exception as e:
        out["placeholder"].append(f"deteksi placeholder gagal: {e}")

    # ---- 5. CPP historis statis (bukan formula) ---------------------------
    try:
        out["cpP_statis"] = _cpp_statis(R, A)
    except Exception as e:
        out["cpP_statis"].append(f"cek CPP gagal: {e}")

    # ---- 6. ClickUp -------------------------------------------------------
    # Baris _err BUKAN task: dihitung terpisah supaya gate bisa membedakan
    # "gagal membaca" dari "tidak ada kegiatan".
    _rows = clickup_rows or []
    out["clickup"]["n_err"] = sum(1 for r in _rows
                                  if isinstance(r, dict) and "_err" in r)
    out["clickup"]["count"] = len([r for r in _rows
                                   if not (isinstance(r, dict) and "_err" in r)])
    if clickup_err:
        out["clickup"]["err"] = str(clickup_err)

    out["tersedia"] = out["alasan"] is None
    # Dibawa supaya cek 9 bisa memeriksa apakah CG terbukti dari OPTA walau
    # PTR/RTC/PTC belum masuk (keterlambatan site bukan kesalahan sistem).
    out["_book"] = book
    out["hash"] = _hash({k: v for k, v in out.items() if k not in ("hash", "_book")})
    return out


def _tertutup_koreksi(sec, site, iso_sync, A, book):
    """True bila nilai site di A terbukti dari OPTA walau sync log tak mencatat A.

    Hanya untuk pasangan yang selisihnya <= 2 hari dari A dan punya bukti audit
    (barging/CG) yang menutupnya. Selain itu -> tetap dianggap tertinggal.
    """
    try:
        gap = (datetime.date.fromisoformat(A)
               - datetime.date.fromisoformat(iso_sync)).days
    except Exception:
        return False
    if gap > 2:
        return False
    site_label = {"BMO": "BMO 1&2"}.get(site, site)
    try:
        import scm_audit_fix as F
        y, m = int(A[:4]), int(A[5:7])
        import scm_supply_chain_report as R
        # BMO3: CG/Barging harian site ini sudah dikoreksi dari OPTA
        if site_label == "BMO3":
            corr = F.audit_cg(book, y, m, A, {"BMO3": 67})
            return any(c["day"] == A and c["baru"] is not None for c in corr)
        # BMO (CPP/stock): stock tidak dipakai sebagai aktual harian di laporan,
        # jadi cukup pastikan barging BMO 1&2 di A terbukti.
        if site_label == "BMO 1&2":
            corr = F.audit_barging(book, y, m, A, R.BARG_DAY)
            return not any(c["site"] == "BMO 1&2" and c["baru"] is None
                           for c in corr)
    except Exception:
        return False
    return False


def _h1_sel_tanpa_sync(book, R, h1):
    """Sel CG di H-1 yang berisi angka padahal section itu tidak disync H-1.

    Mengembalikan daftar temuan; kosong = tidak ada sel mencurigakan.
    """
    if not h1:
        return []
    # section mana yang punya entri sync di H-1?
    ada = set()
    for sr in (book.sync_rows or []):
        try:
            d = (XL_BASE_DT + datetime.timedelta(days=int(float(sr[4])))).date()
            if d.isoformat() == h1:
                ada.add(str(sr[2]).strip())
        except Exception:
            continue
    if not ada:
        # tidak ada satu pun entri di H-1: seluruh sel H-1 tidak terpercaya
        return [f"tidak ada entri OPTA_sync_log sama sekali untuk {h1}"]
    out = []
    for sec in ("PTR", "RTC", "PTC"):
        if sec not in ada:
            out.append(f"section {sec} tidak disync di {h1}")
    return out


def _deteksi_placeholder(book, R, A):
    """Sel harian yang angkanya identik dengan plan = plan menyamar."""
    out = []
    try:
        import scm_audit_fix as F
        y, m = int(A[:4]), int(A[5:7])
        # barging: bandingkan dengan audit (yang sudah tahu plan vs actual)
        for c in F.audit_barging(book, y, m, A, R.BARG_DAY):
            if c.get("baru") is None and c.get("opta_raw") is not None:
                out.append(f"barging {c['site']} {c['day']} = placeholder")
    except Exception as e:
        out.append(f"deteksi barging gagal: {e}")

    # GMO 30 Nov: kasus khusus yang diminta user (§5C). Bila hari itu masih
    # berisi angka plan sementara tidak ada sync, laporkan sebagai belum ada.
    try:
        day30 = _hari_berikut(A)
        if day30 and book.dc.get(day30):
            v30 = book.at(R.BARG_DAY["GMO"], day30)
            plan30 = _plan_harian(book, R, "GMO", day30)
            if v30 is not None and plan30 is not None and abs(v30 - plan30) <= 0.01:
                out.append(f"GMO {day30}: nilai = plan ({v30:,.3f}) -> belum actual")
    except Exception as e:
        out.append(f"cek GMO {A} gagal: {e}")
    return out


def _h1_expected():
    """Tanggal H-1 (kemarin) menurut WITA — acuan laporan aktual.

    Sesi laporan berjalan pagi WITA, jadi "kemarin" harus dihitung di WITA,
    bukan zona server. Memakai `date.today()` polos bisa meleset sehari kalau
    host berzona lain.
    """
    try:
        wita = datetime.timezone(datetime.timedelta(hours=8))
        return (datetime.datetime.now(wita).date()
                - datetime.timedelta(days=1)).isoformat()
    except Exception:
        return None


def _hari_berikut(A):
    try:
        d = datetime.date.fromisoformat(A) + datetime.timedelta(days=1)
        return d.isoformat()
    except Exception:
        return None


def _plan_harian(book, R, site, day):
    """Plan barging harian site untuk bulan `day` (untuk deteksi placeholder)."""
    try:
        import scm_opta_plan as O
        plan = O.load_plan(2026)
        if not plan:
            return None
        bln = int(day[5:7])
        ton = plan.month(site, bln)
        if not ton:
            return None
        import calendar
        hari = calendar.monthrange(2026, bln)[1]
        return ton / hari
    except Exception:
        return None


def _cpp_statis(R, A):
    """Daftar sel CPP historis yang BUKAN formula (batasan yang harus dilaporkan).

    User §5B: CPP 25-29 Nov statis, hanya 30 Nov berformula. Perubahan CG/Barging
    tidak otomatis membuat stock ikut berubah. Kita TIDAK mengubah angka historis;
    kita laporkan supaya tidak diklaim terekonsiliasi otomatis.
    """
    out = []
    try:
        import gcreds
        svc = gcreds.get_service("sheets", "v4")
        rows = {"LMO": 41, "BMO 1&2": 42, "SMO": 43, "GMO": 44, "BMO3": 45}
        # kolom BH..BM = 25..30 Nov
        for site, row in rows.items():
            rng = f"'Skenario 0'!BH{row}:BM{row}"
            res = svc.spreadsheets().values().get(
                spreadsheetId=R.SHEET_ID, range=rng,
                valueRenderOption="FORMULA").execute().get("values", [[]])
            vals = res[0] if res else []
            statis = sum(1 for v in vals
                         if not (isinstance(v, str) and v.startswith("=")))
            if statis:
                out.append(f"CPP {site}: {statis} dari {len(vals)} sel 25–30 Nov "
                           f"statis (bukan formula)")
    except Exception as e:
        out.append(f"cek formula CPP gagal: {e}")
    return out

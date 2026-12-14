#!/usr/bin/env python3
"""Audit + koreksi seri harian Barging & CG terhadap OPTA.

Prinsip: sheet tetap sumber utama, tapi sel TIDAK dipercaya begitu saja.
Setiap hari dalam bulan berjalan dibandingkan dengan OPTA. Kalau sheet
memuat plan/copy-down, nilainya diganti dengan nilai OPTA yang terbukti —
atau ditandai belum tersedia kalau OPTA pun tidak punya bukti.

Tidak menulis apa pun ke sheet. Hasilnya dipakai laporan saat dibaca.
"""
import calendar
import datetime
import sys

sys.path.insert(0, "/root/.hermes/scripts")
import scm_opta_plan as O

SITES = ["LMO", "BMO 1&2", "BMO3", "SMO", "GMO"]

# label laporan -> nama site OPTA
OPTA_SITE = {"LMO": "LMO", "BMO 1&2": "BMO 1 & 2", "BMO3": "BMO 3",
             "SMO": "SMO", "GMO": "GMO"}

# parameter yang membentuk angka CG di sheet (terbukti: p5+p6 = CG sheet)
CG_PARAMS = (5, 6)


def _client():
    creds, err = O._creds()
    if not creds:
        raise RuntimeError(err or "kredensial Metabase tidak ada")
    mb = O.Metabase(creds)
    mb._db_id = O.DB_OLAP_OPTA
    return mb


def fetch_opta_series(year, month, params, sites=None):
    """{(site, param, 'YYYY-MM-DD'): ton, 'n': jumlah_detail} dari OPTA actual.

    Tanpa dedupe per transaction: satu site bisa punya BEBERAPA kontraktor
    (LMO 3 transaksi). Semua nilai dijumlahkan — dedupe hanya membuang baris
    duplikat pada detail_id yang sama.
    """
    mb = _client()
    first = datetime.date(year, month, 1).isoformat()
    last = datetime.date(year, month, calendar.monthrange(year, month)[1]).isoformat()
    plist = ",".join(str(p) for p in params)
    sql = f"""
WITH dedup AS (
  SELECT t.site_id, t.periode, s.name AS site, d.parameter_id, d.nilai,
         d.send_count, d.detail_id,
         ROW_NUMBER() OVER (PARTITION BY d.detail_id
           ORDER BY d.send_count DESC, d.updated_at DESC) rn
  FROM optadb_live.transaction_detail_data_actual d
  JOIN optadb_live.transaction_data_actual t ON t.transaction_id = d.transaction_id
  JOIN optadb_live.opta_m_sites s ON s.id = t.site_id
  WHERE t.periode BETWEEN '{first}' AND '{last}'
    AND d.parameter_id IN ({plist})
    AND s.name <> 'All Site'
)
SELECT site, parameter_id AS par, periode, SUM(COALESCE(nilai,0)) AS ton,
       SUM(CASE WHEN nilai IS NULL THEN 1 ELSE 0 END) AS n_null, COUNT(*) AS n_row
FROM dedup WHERE rn = 1
GROUP BY 1,2,3
ORDER BY 1,2,3
"""
    out = {}
    for r in mb.dataset(sql):
        day = str(r["periode"])[:10]
        name = str(r["site"]).strip()
        mapped = O.OPTA_SITE_MAP.get(name, name)
        if sites and mapped not in sites:
            continue
        key = (mapped, int(r["par"]), day)
        prev = out.get(key)
        # PENTING: beberapa nama site OPTA memetakan ke SATU label laporan
        # ("BMO 1", "BMO 2", "BMO 1 & 2" -> "BMO 1&2"). JANGAN ditimpa —
        # assignment biasa membuat "BMO 2" (Kosong/0) menghapus nilai asli
        # "BMO 1 & 2" (46.307,621) sehingga hari itu tampak 0.
        # Jumlahkan, buang baris NULL (belum dikirim).
        if prev is None:
            out[key] = {"ton": float(r["ton"] or 0.0),
                        "n_null": int(r["n_null"] or 0),
                        "n_row": int(r["n_row"] or 0)}
        else:
            prev["ton"] += float(r["ton"] or 0.0)
            prev["n_null"] += int(r["n_null"] or 0)
            prev["n_row"] += int(r["n_row"] or 0)
    return out


def fetch_opta_series_raw(year, month, params, sites=None):
    """Sama seperti fetch_opta_series, TAPI tanpa penggabungan label site.

    Kenapa perlu: `OPTA_SITE_MAP` melebur "BMO 1" dan "BMO 2" menjadi satu
    label "BMO 1&2". Untuk Barging (p9) itu benar — OPTA sudah punya baris
    gabungan "BMO 1 & 2". Tapi untuk Coal Getting (p5/p6) OPTA melaporkan
    TERPISAH per site, dan meleburnya membuat angka per-site tidak bisa
    dibandingkan dengan sheet yang juga per-site.

    Di sini kunci memakai nama site OPTA apa adanya.
    """
    mb = _client()
    first = datetime.date(year, month, 1).isoformat()
    last = datetime.date(year, month, calendar.monthrange(year, month)[1]).isoformat()
    plist = ",".join(str(p) for p in params)
    sql = f"""
WITH dedup AS (
  SELECT t.site_id, t.periode, s.name AS site, d.parameter_id, d.nilai,
         d.send_count, d.detail_id,
         ROW_NUMBER() OVER (PARTITION BY d.detail_id
           ORDER BY d.send_count DESC, d.updated_at DESC) rn
  FROM optadb_live.transaction_detail_data_actual d
  JOIN optadb_live.transaction_data_actual t ON t.transaction_id = d.transaction_id
  JOIN optadb_live.opta_m_sites s ON s.id = t.site_id
  WHERE t.periode BETWEEN '{first}' AND '{last}'
    AND d.parameter_id IN ({plist})
    AND s.name <> 'All Site'
)
SELECT site, parameter_id AS par, periode, SUM(COALESCE(nilai,0)) AS ton,
       SUM(CASE WHEN nilai IS NULL THEN 1 ELSE 0 END) AS n_null, COUNT(*) AS n_row
FROM dedup WHERE rn = 1
GROUP BY 1,2,3
ORDER BY 1,2,3
"""
    out = {}
    for r in mb.dataset(sql):
        day = str(r["periode"])[:10]
        name = str(r["site"]).strip()
        if sites and name not in sites:
            continue
        key = (name, int(r["par"]), day)
        prev = out.get(key)
        if prev is None:
            out[key] = {"ton": float(r["ton"] or 0.0),
                        "n_null": int(r["n_null"] or 0),
                        "n_row": int(r["n_row"] or 0)}
        else:
            prev["ton"] += float(r["ton"] or 0.0)
            prev["n_null"] += int(r["n_null"] or 0)
            prev["n_row"] += int(r["n_row"] or 0)
    return out


def _has_data(rec):
    """True hanya kalau `rec` berisi MINIMAL satu baris bernilai (bukan NULL).

    Kenapa perlu: `fetch_opta_series*` memakai SUM(COALESCE(nilai,0)), jadi
    baris NULL (status 'Kosong'/draft) menghasilkan ton=0.0 padahal site BELUM
    mengirim apa pun. Tanpa pembeda ini, "belum kirim" tampil sebagai nol
    produksi — persis yang dilarang. Nol yang SAH (site benar-benar kirim 0)
    punya n_row > 0 dan n_null == 0, jadi tetap lolos.
    """
    if rec is None:
        return False
    return int(rec.get("n_row", 0)) > int(rec.get("n_null", 0))


def cg_bmo_actual(raw, day):
    """CG BMO 1&2 = BMO 1 + BMO 2, per komponen p5+p6, fallback p3.

    Kenapa harus dijumlah manual: OPTA melaporkan Coal Getting TERPISAH per
    site untuk BMO 1 dan BMO 2 (parameter 5 = PTR/RTC, 6 = PTC). Baris
    gabungan "BMO 1 & 2" hanya ada untuk barging (p9). Report lama memakai
    label gabungan untuk CG, sehingga yang terbaca hanya BMO 1 dan BMO 2
    hilang — laporan 2 Des 2026 mencetak 1,7 kton padahal seharusnya 43,5.

    p5+p6 dipakai lebih dulu karena itu yang membentuk sel CG di sheet
    (terbukti dari 30 hari data). p3 hanya fallback bila p5/p6 tidak ada.

    Return (nilai | None, keterangan komponen).
    """
    total, ada, komp = 0.0, False, []
    for site in ("BMO 1", "BMO 2"):
        p5 = raw.get((site, 5, day))
        p6 = raw.get((site, 6, day))
        # Hanya hitung parameter yang benar-benar berisi nilai. Baris NULL
        # ('Kosong'/draft) menghasilkan ton=0.0 dari COALESCE — kalau ikut
        # dihitung, site yang BELUM kirim tampil sebagai produksi nol.
        if _has_data(p5) or _has_data(p6):
            v = ((p5 or {}).get("ton", 0.0) or 0.0) + ((p6 or {}).get("ton", 0.0) or 0.0)
            komp.append(f"{site} p5+p6 {_id(v,3)}")
            total += v
            ada = True
            continue
        p3 = raw.get((site, 3, day))
        if _has_data(p3):
            komp.append(f"{site} p3 {_id(p3['ton'],3)}")
            total += p3["ton"]
            ada = True
    if not ada:
        return None, "OPTA tidak punya baris BMO 1 maupun BMO 2"
    return total, " + ".join(komp)


def audit_cg_bmo(book, year, month, day_a, row_sheet):
    """Koreksi CG harian BMO 1&2: sheet harus = BMO 1 + BMO 2 dari OPTA.

    Bug yang diperbaiki: dulu koreksi CG hanya memeriksa BMO3 (`ptc_rows`),
    sehingga BMO 1&2 dibiarkan memakai sel sheet apa adanya. Pada 1 Des 2026
    sel sheet hanya berisi BMO 1 (1.655,52) sementara BMO 2 (41.890,70)
    belum disync — laporan mencetak 1,7 kton untuk site yang produksinya
    43,5 kton. Tidak ada satu pun pemeriksaan yang menangkapnya.
    """
    raw = fetch_opta_series_raw(year, month, (3,) + CG_PARAMS, {"BMO 1", "BMO 2"})
    corr = []
    # Jumlah hari yang diaudit: kalau day_a ada di bulan yang sama, sampai
    # tanggal itu; kalau bukan (mis. audit penuh November saat A = 1 Des),
    # sampai akhir bulan. Tanpa ini audit historis hanya memeriksa hari ke-1
    # dan sisa bulan yang salah tidak pernah terkoreksi ke YTD.
    _last = calendar.monthrange(year, month)[1]
    if day_a[:7] == f"{year}-{month:02d}":
        _last = min(_last, int(day_a[8:10]))
    for d in range(1, _last + 1):
        day = f"{year}-{month:02d}-{d:02d}"
        sv = _cell(book, row_sheet, day)
        akt, ket = cg_bmo_actual(raw, day)
        if akt is None:
            # OPTA belum punya baris sama sekali. Kalau sheet berisi angka,
            # itu plan/copy-down -> tidak boleh dipakai sebagai aktual.
            if sv is not None and sv > 0:
                corr.append({"site": "BMO 1&2", "day": day, "jenis": "CG",
                             "sheet": sv, "opta_raw": None, "baru": None,
                             "status": "UNVERIFIED",
                             "kode_na": "a",
                             "alasan": "belum dikirim site ke OPTA"})
            continue
        if sv is None:
            # Sheet tidak punya sel untuk hari ini (mis. bulan yang belum
            # diisi di workbook). Itu BUKAN kesalahan sheet dan bukan alasan
            # menambah ton. Jangan membuat koreksi "sheet kosong" — dulu itu
            # menghasilkan 279 temuan palsu dan menggelembungkan YTD ~9,2 Mt.
            continue
        if abs(sv - akt) <= 1.0:
            continue
        corr.append({"site": "BMO 1&2", "day": day, "jenis": "CG",
                     "sheet": sv, "opta_raw": akt, "baru": akt,
                     "status": "FIXED",
                     "alasan": f"sheet {_id(sv,3)} != OPTA {_id(akt,3)} ({ket})"})
    return corr


def _id(n, desimal=0):
    """Format angka Indonesia: titik ribuan, koma desimal.

    f"{_id(n,0)}" menghasilkan "1,881" (koma ribuan) — salah untuk pembaca
    Indonesia dan membuat alasan audit terbaca seperti satu angka dengan
    desimal. Semua angka yang masuk ke pesan WA wajib lewat sini.
    """
    try:
        if desimal:
            _t = f"{float(n):,.{desimal}f}"
        else:
            _t = f"{float(n):,.0f}"
    except Exception:
        return str(n)
    return _t.replace(",", "\x00").replace(".", ",").replace("\x00", ".")


def _col_letters(n):
    """1 -> 'A', 27 -> 'AA'. Untuk menulis alamat sel yang bisa dibuka manusia."""
    out = ""
    while n > 0:
        n, r = divmod(n - 1, 26)
        out = chr(65 + r) + out
    return out


def _alamat(book, row, day):
    """Alamat sel A1 untuk (baris, tanggal), mis. 'BL67'.

    User 8 Des 2026: selisih Sheet vs OPTA harus ditulis lengkap alamat selnya
    supaya bisa diperiksa langsung di Sheet, bukan sekadar "ada beda".
    """
    try:
        col = book.dc.get(day)
        if col is None:
            return None
        return f"{_col_letters(int(col) + 1)}{int(row)}"
    except Exception:
        return None


def _cell(book, row, day):
    try:
        return book.at(int(row), day)
    except Exception:
        return None


def audit_barging(book, year, month, day_a, rows_map):
    """Koreksi Barging harian. rows_map: {site: row_sheet}."""
    series = fetch_opta_series(year, month, (9,), set(SITES))
    corr = []
    for site in SITES:
        # NB: series sudah dipetakan ke LABEL LAPORAN lewat OPTA_SITE_MAP,
        # jadi lookup pakai `site` (label), bukan nama site OPTA.
        for d in range(1, int(day_a[8:10]) + 1):
            day = f"{year}-{month:02d}-{d:02d}"
            sv = _cell(book, rows_map[site], day)
            rec = series.get((site, 9, day))
            ov = None if rec is None else rec["ton"]
            if sv is None and ov is None:
                continue
            # OPTA melaporkan > 1 juta ton/hari untuk satu site: mustahil.
            # JANGAN dibagi 1000 diam-diam dan dipakai sebagai aktual — angka
            # hasil bagi itu tidak terverifikasi. Tandai DITOLAK supaya laporan
            # menampilkan n/a dengan alasan "nilai OPTA tidak wajar", dan
            # pembaca bisa mengecek OPTA-nya.
            if ov is not None and ov > 1_000_000:
                corr.append({"site": site, "day": day, "jenis": "BARGING",
                             "sheet": sv, "opta_raw": ov, "baru": None,
                             "status": "DITOLAK", "kode_na": "c",
                             "alasan": f"nilai OPTA tidak wajar ({_id(ov,0)})"})
                continue
            if sv is None:
                continue
            # 0 yang VALID: sheet dan OPTA sama-sama 0 -> cocok, bukan temuan.
            if ov is not None and abs(sv - ov) <= 1.0:
                continue
            if ov is None:
                corr.append({"site": site, "day": day, "jenis": "BARGING",
                             "sheet": sv, "opta_raw": None, "baru": None,
                             "status": "UNVERIFIED",
                             "kode_na": "a",
                             "alasan": "belum dikirim site ke OPTA"})
            elif ov == 0.0:
                # OPTA 0 status "Terkirim" = AKTUAL YANG SAH (site benar-benar
                # barging 0), bukan "belum kirim". Kalau Sheet berisi angka lain,
                # sel itu bukan hasil sync. Tidak boleh disimpulkan sendiri mana
                # yang benar, dan TIDAK boleh dipakai sebagai aktual.
                # Alamat sel ditulis supaya bisa dibuka & dicek langsung.
                _sel = _alamat(book, rows_map[site], day)
                corr.append({"site": site, "day": day, "jenis": "BARGING",
                             "sheet": sv, "opta_raw": 0.0, "baru": None,
                             "status": "UNVERIFIED",
                             "kode_na": "b", "sel": _sel,
                             "alasan": (f"OPTA 0 (Terkirim) tapi sheet "
                                        f"{_id(sv,0)}"
                                        + (f" (sel {_sel})" if _sel else "")
                                        + "; sel tidak berasal dari OPTA")})
            else:
                corr.append({"site": site, "day": day, "jenis": "BARGING",
                             "sheet": sv, "opta_raw": ov, "baru": ov,
                             "status": "FIXED",
                             "sel": _alamat(book, rows_map[site], day),
                             "alasan": f"sheet {_id(sv,3)} != OPTA {_id(ov,3)} "
                                       "(sheet memuat plan / copy-down)"})
    return corr


def audit_cg(book, year, month, day_a, ptc_rows):
    """Koreksi CG harian site yang hanya punya PTC (BMO3).

    CG sheet = RTC + PTC. Untuk site tanpa RTC, CG = PTC. Kalau OPTA
    parameter 3 = 0 (terkirim) sementara sheet = nilai plan PTC, sheet salah.
    """
    series = fetch_opta_series(year, month, (3,) + CG_PARAMS, {"BMO3"})
    corr = []
    for site, row in ptc_rows.items():
        for d in range(1, int(day_a[8:10]) + 1):
            day = f"{year}-{month:02d}-{d:02d}"
            sv = _cell(book, row, day)
            if sv is None:
                continue
            p3 = series.get((site, 3, day))
            p56 = [series.get((site, p, day)) for p in CG_PARAMS]
            p56_ton = sum((x or {}).get("ton", 0.0) for x in p56)
            p56_has = any(_has_data(x) for x in p56)
            p3_has = _has_data(p3)
            if p56_has and abs(sv - p56_ton) <= 1.0:
                continue
            if p3_has and abs(sv - p3["ton"]) <= 1.0:
                continue
            if p3_has and p3["ton"] == 0 and sv > 0:
                # Nol yang SAH: site benar-benar mengirim 0 (ada baris bernilai).
                corr.append({"site": site, "day": day, "jenis": "CG",
                             "sheet": sv, "opta_raw": 0.0, "baru": 0.0,
                             "alasan": "OPTA parameter 3 = 0 (status Terkirim); "
                                       "sel sheet berisi angka plan PTC"})
            elif p3_has:
                corr.append({"site": site, "day": day, "jenis": "CG",
                             "sheet": sv, "opta_raw": p3["ton"], "baru": p3["ton"],
                             "alasan": f"sheet {_id(sv,3)} != OPTA {_id(p3['ton'],3)}"})
            else:
                corr.append({"site": site, "day": day, "jenis": "CG",
                             "sheet": sv, "opta_raw": None, "baru": None,
                             "kode_na": "a",
                             "alasan": "belum dikirim site ke OPTA"})
    return corr


def summarize(corr):
    """Ringkas per (jenis, site).

    delta    = perubahan pasti (nilai pengganti diketahui)
    unverif  = jumlah sel yang tidak terbukti (harus jadi n/a, MTD tidak valid)
    """
    out = {}
    for c in corr:
        k = (c["jenis"], c["site"])
        d = out.setdefault(k, {"delta": 0.0, "unverif": 0, "fixed": 0})
        if c["baru"] is None:
            d["unverif"] += 1
        else:
            d["fixed"] += 1
            d["delta"] += c["baru"] - (c["sheet"] or 0.0)
    return out


# ---------------------------------------------------------------- CG p3 (Coal Getting)
def fetch_opta_status(year, month, day, params, sites=None):
    """Status & nilai mentah OPTA per (site, parameter) TANPA filter status.

    Kenapa perlu: `fetch_cg_p3` dkk hanya mengembalikan baris 'Terkirim'. Untuk
    menjelaskan ALASAN n/a, laporan harus bisa membedakan tiga keadaan yang
    tampak sama kalau hanya melihat angka:
      (a) site belum kirim  -> status 'Kosong' / nilai NULL / tidak ada baris
      (b) sudah Terkirim tapi belum masuk Sheet -> status 'Terkirim'
      (c) nilai ditolak karena tidak wajar    -> nilai > 1.000.000
    Tanpa jalur ini, (a) dan (b) sama-sama tampil "tidak ada data".

    Aturan dedupe SAMA seperti query angka (versi terakhir per transaksi, lalu
    per detail) supaya status yang dibaca adalah status kiriman terakhir.

    Return {(site_opta, parameter_id): {"status", "ton", "n_row", "n_null"}}.
    """
    mb = _client()
    plist = ",".join(str(p) for p in params)
    sql = f"""
WITH t_last AS (
  SELECT DISTINCT ON (t.transaction_id)
         t.transaction_id, t.site_id, t.status
  FROM optadb_live.transaction_data_actual t
  WHERE t.type_id = 1
    AND t.periode = '{day}'
  ORDER BY t.transaction_id, t.send_count DESC, t.updated_at DESC
), d_last AS (
  SELECT DISTINCT ON (d.detail_id)
         d.detail_id, d.transaction_id, d.parameter_id, d.nilai
  FROM optadb_live.transaction_detail_data_actual d
  WHERE d.parameter_id IN ({plist})
  ORDER BY d.detail_id, d.updated_at DESC, d.send_count DESC
)
SELECT s.name AS site, d.parameter_id AS par, t.status AS status,
       SUM(COALESCE(d.nilai,0)) AS ton,
       COUNT(*) AS n_row,
       SUM(CASE WHEN d.nilai IS NULL THEN 1 ELSE 0 END) AS n_null
FROM d_last d
JOIN t_last t ON t.transaction_id = d.transaction_id
JOIN optadb_live.opta_m_sites s ON s.id = t.site_id
WHERE s.name <> 'All Site'
GROUP BY 1,2,3
ORDER BY 1,2
"""
    out = {}
    for r in mb.dataset_full(sql):
        name = str(r["site"]).strip()
        if sites and name not in sites:
            continue
        out[(name, int(r["par"]))] = {
            "status": str(r["status"] or ""),
            "ton": float(r["ton"] or 0.0),
            "n_row": int(r["n_row"] or 0),
            "n_null": int(r["n_null"] or 0),
        }
    return out


# ---------------------------------------------------------------- CG p3 (Coal Getting)
def fetch_cg_p3(year, month, day, sites=None):
    """CG harian dari OPTA parameter 3 untuk satu tanggal (fallback sheet).

    Kenapa perlu jalur ini: gate `_synced` di laporan hanya meloloskan sel
    sheet kalau PTR/RTC/PTC sudah punya entri sync di tanggal itu. Parameter
    4/5/6 baru dikirim site lewat tengah malam, sedangkan Coal Getting (p3)
    sudah masuk malam yang sama. Akibatnya setiap pagi CG H-1 untuk
    LMO/SMO/GMO sudah ada di OPTA tapi sheet belum punya aktualnya.

    ATURAN QUERY (jangan dilonggarkan — tanpa ini angkanya 2-4x lipat):
      * Replika menyimpan SETIAP versi kiriman. Ambil versi terakhir per
        transaksi: DISTINCT ON (transaction_id) ORDER BY send_count DESC,
        updated_at DESC.
      * Lalu versi terakhir per detail: DISTINCT ON (detail_id) ORDER BY
        updated_at DESC, send_count DESC.
      * type_id = 1, status = 'Terkirim', nilai IS NOT NULL. Status 'Kosong'
        adalah draft dan tidak boleh dipakai.
      * Jumlahkan per site (LMO punya 3 baris/transaksi per hari).

    Return {(site_opta, 'YYYY-MM-DD'): ton}. Site tanpa baris 'Terkirim'
    TIDAK muncul di hasil — pemanggil harus memperlakukan itu sebagai None,
    bukan 0. NULL bukan nol produksi.
    """
    mb = _client()
    sql = f"""
WITH t_last AS (
  SELECT DISTINCT ON (t.transaction_id)
         t.transaction_id, t.site_id, t.periode, t.status, t.send_count
  FROM optadb_live.transaction_data_actual t
  WHERE t.type_id = 1
    AND t.periode = '{day}'
  ORDER BY t.transaction_id, t.send_count DESC, t.updated_at DESC
), d_last AS (
  SELECT DISTINCT ON (d.detail_id)
         d.detail_id, d.transaction_id, d.nilai
  FROM optadb_live.transaction_detail_data_actual d
  WHERE d.parameter_id = 3
  ORDER BY d.detail_id, d.updated_at DESC, d.send_count DESC
)
SELECT s.name AS site, SUM(COALESCE(d.nilai,0)) AS ton, COUNT(*) AS n_row
FROM d_last d
JOIN t_last t ON t.transaction_id = d.transaction_id
JOIN optadb_live.opta_m_sites s ON s.id = t.site_id
WHERE t.status = 'Terkirim'
  AND d.nilai IS NOT NULL
  AND s.name <> 'All Site'
GROUP BY 1
ORDER BY 1
"""
    out = {}
    for r in mb.dataset_full(sql):
        name = str(r["site"]).strip()
        if sites and name not in sites:
            continue
        # Kunci = nama site saja (fungsi ini hanya untuk SATU tanggal).
        out[name] = float(r["ton"] or 0.0)
    return out
#!/usr/bin/env python3
"""Pemeriksaan KELENGKAPAN DATA untuk sesi CG & CS (kontrak v2, 30 Nov 2026).

Manusia TIDAK lagi menjadi gerbang. Gerbangnya adalah `asses()` di bawah:
laporan hanya boleh diteruskan ke Mining Operations Kemilau bila
`complete == True`.

Delapan syarat (instruksi user §3), masing-masing satu pemeriksaan bernomor:

  1. tidak ada n/a / NULL / data wajib kosong
  2. tidak ada data OPTA terlewat / gagal sinkronisasi
  3. tidak ada Plan / placeholder dipakai sebagai actual
  4. angka & periode sesuai sumber
  5. perhitungan + rekonsiliasi antarbagian lolos
  6. ClickUp Critical Activity berhasil diperiksa
  7. tidak ada nilai kosong yang diam-diam jadi nol
  8. seluruh blok tersedia & terverifikasi

Prinsip yang dipegang: `0` yang dikonfirmasi sumber = nilai sah; n/a/NULL/
tidak-terverifikasi BUKAN nol. Ragu = TIDAK lengkap (fail closed).
"""
import re
import datetime
import os

# Harus sama dengan scm_snapshot.OPTA_COUNTS: satu flag untuk satu kebijakan.
OPTA_COUNTS = os.environ.get("SCM_CG_OPTA_COUNTS", "0") == "1"

# ---------------------------------------------------------------- konteks sumber
SITES = ["LMO", "BMO 1&2", "BMO3", "SMO", "GMO"]
CG_BLOCKS = ["1. Coal Getting Daily", "2. Coal Getting MTD", "3. Coal Getting YTD",
             "4. Coal Hauling Daily", "5. Coal Hauling BinSua MTD",
             "6. Coal Barging Daily", "7. Coal Barging MTD"]
CS_BLOCKS = ["BAGIAN 1 · OUTLOOK COAL GETTING", "BAGIAN 2 · OUTLOOK BARGING/SHIPMENT",
             "BAGIAN 3 · OUTLOOK STOCK", "BAGIAN 4 · ISSUE",
             "BAGIAN 5 · CRITICAL ACTIVITY"]


def _f(v):
    return f"{v:,.3f}"


class Hasil:
    """Hasil satu pemeriksaan bernomor."""

    def __init__(self, no, nama):
        self.no, self.nama = no, nama
        self.lolos = True
        self.temuan = []

    def gagal(self, pesan):
        self.lolos = False
        self.temuan.append(pesan)

    def as_dict(self):
        return {"no": self.no, "nama": self.nama, "lolos": self.lolos,
                "temuan": self.temuan}


def cek_1_na(text, finds, n_a_finds=None):
    """1. Tidak ada n/a / NULL / data wajib kosong.

    PENTING: tidak semua n/a adalah kegagalan. Kontrak 4 Des 2026 memisahkan
    tiga keadaan:
      (a) site belum kirim ke OPTA      -> n/a SAH, menunggu site
      (b) ada di OPTA, menunggu sync    -> n/a SAH, menunggu sync
      (c) nilai OPTA tidak wajar        -> HARUS gagal, minta cek OPTA
    Hanya (c) yang diperlakukan sebagai kegagalan. Kalau (a) juga dihitung
    gagal, sesi 07:45 selalu INCOMPLETE hanya karena site belum kirim — dan
    alarm yang selalu menyala berhenti dipakai sebagai alarm.

    `n_a_finds` = daftar temuan n/a terstruktur (dari generator). Kalau tidak
    diberikan, perilaku lama (teks 'n/a' = gagal) tetap dipakai supaya
    pemanggil lain tidak berubah diam-diam.
    """
    h = Hasil(1, "Tidak ada n/a / NULL / data wajib kosong")
    low = text.lower()
    if n_a_finds is None:
        if "n/a" in low:
            h.gagal(f"teks memuat 'n/a' ({low.count('n/a')}x)")
        for kata in ("null", "none", "nan"):
            if re.search(rf"\b{kata}\b", low):
                h.gagal(f"teks memuat '{kata}'")
        for f in finds or []:
            h.gagal(f"{f.get('blok')} · {f.get('site')} · {f.get('field')}: "
                    f"{f.get('alasan')}")
        return h

    # Jalur terstruktur: klasifikasikan per kode.
    _wajar = sum(1 for f in n_a_finds if f.get("kode") in ("a", "b"))
    _tak_wajar = [f for f in n_a_finds if f.get("kode") == "c"]
    _lain = [f for f in n_a_finds if f.get("kode") not in ("a", "b", "c")]
    if _wajar:
        h.temuan.append(
            f"{_wajar} sel n/a wajar (site belum kirim / menunggu sync Sheet)")
    for f in _tak_wajar:
        h.gagal(f"{f.get('blok')} · {f.get('site')}: {f.get('alasan')}")
    for f in _lain:
        h.gagal(f"{f.get('blok')} · {f.get('site')} · {f.get('field')}: "
                f"{f.get('alasan')}")
    # NULL/nan di luar konteks n/a tetap tidak boleh lolos.
    for kata in ("null", "nan"):
        if re.search(rf"\b{kata}\b", low):
            h.gagal(f"teks memuat '{kata}'")
    return h


MON = {1: "Jan", 2: "Feb", 3: "Mar", 4: "Apr", 5: "Mei", 6: "Jun",
       7: "Jul", 8: "Agu", 9: "Sep", 10: "Okt", 11: "Nov", 12: "Des"}


def hd(iso, with_year=False):
    """'2026-12-03' -> '3 Des' (atau '3 Des 2026')."""
    if not iso:
        return "-"
    y, m, d = int(iso[:4]), int(iso[5:7]), int(iso[8:10])
    return f"{d} {MON[m]} {y}" if with_year else f"{d} {MON[m]}"


def _cg_opta_sites(book, A):
    """Set site yang CG hariannya tertutup OPTA (p3) untuk tanggal A.

    Dipakai cek 2: site yang PTR/RTC/PTC-nya belum masuk tapi CG-nya sudah
    tertutup p3 hanya PERINGATAN — angkanya tetap bisa dilaporkan (ditandai
    "(OPTA)"). Menjadikannya kegagalan berarti setiap sesi pagi selalu merah
    padahal laporannya benar.
    """
    if not book or not A:
        return set()
    try:
        import scm_audit_fix as F
        import scm_supply_chain_report as R
        y, m = int(A[:4]), int(A[5:7])
        p3 = F.fetch_cg_p3(y, m, A)
        _map = {"BMO 1&2": ("BMO 1", "BMO 2", "BMO 1 & 2"), "BMO3": ("BMO 3",)}
        out = set()
        for s in R.SITES:
            names = _map.get(s, (s,))
            if any(p3.get(x) is not None for x in names):
                out.add(s)
        return out
    except Exception:
        return set()


def cek_2_sync(snapshot):
    """2. Tidak ada data OPTA terlewat / gagal sinkronisasi.

    Tiga keadaan dibedakan (kontrak 4 Des 2026):
      (i)   PTR/RTC/PTC H-1 belum masuk TAPI CG tertutup OPTA (p3, "(OPTA)")
            -> PERINGATAN saja. Site telat kirim, laporan tetap benar.
      (ii)  site tidak punya CG sama sekali (Sheet kosong DAN p3 tidak ada)
            -> GAGAL.
      (iii) stock/Pit ROM dengan sync terakhir > 2 hari -> GAGAL (data basi).
    """
    h = Hasil(2, "Tidak ada data OPTA terlewat / gagal sync")
    sn = snapshot or {}
    if not sn.get("tersedia"):
        h.gagal(f"snapshot data tidak tersedia: {sn.get('alasan') or 'tidak ada'}")
        return h
    if sn.get("audit_gagal"):
        h.gagal(f"verifikasi OPTA gagal: {sn['audit_gagal']}")
    _tertutup = _cg_opta_sites(sn.get("_book"), sn.get("tanggal"))
    # Satu site bisa muncul beberapa kali (PTR, RTC, PTC) — pesan peringatan
    # digabung per site supaya tidak diulang tiga kali untuk hal yang sama.
    _warn = {}
    for x in sn.get("site_tertinggal") or []:
        # Format: "PTR/GMO sync terakhir 2026-12-02" (section/site)
        _sec = _site = None
        try:
            _kepala = x.split(" sync terakhir")[0]
            _sec, _site = _kepala.split("/", 1)
        except Exception:
            pass
        _lbl = {"BMO": "BMO 1&2", "BMO 3": "BMO3"}.get(_site or "", _site or "")
        if _sec in ("PTR", "RTC", "PTC"):
            if _lbl in _tertutup:
                _warn.setdefault(
                    _lbl, f"{_lbl}: PTR/RTC/PTC {hd(sn.get('tanggal'))} belum "
                          f"dikirim site; CG memakai OPTA")
                continue
            h.gagal(x)
            continue
        # Selain PTR/RTC/PTC (Barging, PIT ROM, CPP/stock): yang menentukan
        # adalah UMUR data. Tertinggal 1–2 hari masih bisa dilaporkan apa
        # adanya (n/a jujur di blok terkait), tapi lebih dari 2 hari berarti
        # data basi sungguhan dan gate HARUS gagal.
        _gap = None
        try:
            _m = re.search(r"sync terakhir (\d{4}-\d{2}-\d{2})", x)
            if _m:
                _gap = (datetime.date.fromisoformat(sn.get("tanggal"))
                        - datetime.date.fromisoformat(_m.group(1))).days
        except Exception:
            _gap = None
        if _gap is not None and _gap > 2:
            h.gagal(f"{x} (basi {_gap} hari)")
        else:
            h.temuan.append(f"{x} (tertinggal {_gap} hari, masih wajar)"
                            if _gap is not None else x)
    for _w in _warn.values():
        h.temuan.append(_w)
    for x in sn.get("hari_tidak_terverifikasi") or []:
        h.gagal(x)
    return h


def cek_3_plan(book, A):
    """3. Tidak ada Plan/placeholder dipakai sebagai ACTUAL.

    Pemeriksaan langsung ke sel: kalau sel harian sebuah site identik (sampai
    4 desimal) dengan angka plan harian DAN tidak ada bukti sync, itu plan yang
    menyamar. Kasus nyata: GMO 27 Nov = Plan!L85, BK67/BL67 = plan PTC.
    """
    h = Hasil(3, "Tidak ada Plan/placeholder sebagai actual")
    if book is None:
        h.gagal("book tidak tersedia")
        return h
    try:
        import scm_audit_fix as F
        y, m = int(A[:4]), int(A[5:7])
        for c in F.audit_barging(book, y, m, A, _barg_day()):
            if c.get("baru") is None:
                h.gagal(f"barging {c['site']} {c['day']}: {c['alasan']}")
        for c in F.audit_cg(book, y, m, A, {"BMO3": 67}):
            if c.get("baru") is None:
                h.gagal(f"CG {c['site']} {c['day']}: {c['alasan']}")
    except Exception as e:
        h.gagal(f"audit sel gagal: {type(e).__name__}: {e}")
    return h


def _barg_day():
    import scm_supply_chain_report as R
    return R.BARG_DAY


def cek_4_periode(text, A):
    """4. Angka & periode sesuai sumber."""
    h = Hasil(4, "Angka & periode sesuai sumber")
    if f"Aktual s.d." not in text:
        h.gagal("baris 'Aktual s.d.' tidak ada")
    m = re.search(r"Aktual s\.d\. (\d+) (\w+)", text)
    if not m:
        h.gagal("tanggal 'Aktual s.d.' tidak terbaca")
    else:
        bulan = {"Jan": 1, "Feb": 2, "Mar": 3, "Apr": 4, "Mei": 5, "Jun": 6,
                 "Jul": 7, "Agu": 8, "Sep": 9, "Okt": 10, "Nov": 11, "Des": 12}
        got = f"2026-{bulan.get(m.group(2), 0):02d}-{int(m.group(1)):02d}"
        if got != A:
            h.gagal(f"periode laporan {got} != tanggal sesi {A}")
    if "R3MMP" not in text:
        h.gagal("penanda sumber plan R3MMP tidak ada")
    if "📁 _Sumber:" not in text:
        h.gagal("baris Sumber tidak ada")
    return h


def cek_5_hitung(text, part):
    """5. Perhitungan & rekonsiliasi antarbagian lolos."""
    h = Hasil(5, "Perhitungan & rekonsiliasi lolos")
    try:
        import scm_pipeline as P
        ok, errs = (P.validate_cg if part == "CG" else P.validate_cs)(text)
        if not ok:
            for e in errs[:8]:
                h.gagal(e)
    except Exception as e:
        h.gagal(f"validator gagal: {type(e).__name__}: {e}")
    return h


def cek_6_clickup(part, clickup_count, clickup_err, snapshot=None):
    """6. ClickUp Critical Activity berhasil diperiksa.

    Tiga keadaan harus dibedakan — dulu dua di antaranya tampak sama:
      (i)   gagal diambil (timeout/HTTP/rate limit)  -> GAGAL, sebut alasannya
      (ii)  terambil tapi 0 task                     -> GAGAL untuk CS (mencurigai
            parsing rusak / filter terlalu sempit)
      (iii) terambil dengan task                     -> LOLOS
    Baris `_err` TIDAK boleh dihitung sebagai task: dulu 11 baris _err membuat
    cek ini lolos padahal tidak ada satu pun task yang benar-benar terbaca.
    """
    h = Hasil(6, "ClickUp Critical Activity berhasil diperiksa")
    sn = snapshot or {}
    n_err = sn.get("clickup", {}).get("n_err", 0)
    if clickup_err:
        h.gagal(f"ClickUp gagal diambil: {clickup_err}")
        return h
    if n_err:
        h.gagal(f"ClickUp: {n_err} task gagal dibaca (baris _err), "
                f"bukan berarti tidak ada kegiatan")
        return h
    if part == "CS":
        if not clickup_count:
            h.gagal("ClickUp tidak mengembalikan task (0 baris)")
        elif clickup_count < 5:
            h.gagal(f"ClickUp hanya {clickup_count} task (dicurigai parsing rusak)")
    return h


def cek_7_nol(book, A):
    """7. Tidak ada nilai kosong yang diam-diam jadi nol.

    Sel kosong -> harus tampil n/a (sudah ditangkap cek 1). Pemeriksaan ini
    memastikan sel yang benar-benar kosong TIDAK dibaca sebagai 0.0.
    """
    h = Hasil(7, "Tidak ada nilai kosong berubah jadi nol")
    if book is None:
        h.gagal("book tidak tersedia")
        return h
    import scm_supply_chain_report as R
    for s in SITES:
        for nama, tabel in (("CG harian", R.CG_CUM_D), ("Barging harian", R.BARG_DAY)):
            row = tabel[s]
            raw = None
            try:
                raw = book.g[row - 1][book.dc.get(A) - 1] if book.dc.get(A) else None
            except Exception:
                raw = None
            if raw is None or (isinstance(raw, str) and not raw.strip()):
                h.gagal(f"{nama} {s} {A}: sel kosong terbaca sebagai nilai")
    return h


def cek_8_blok(text, part):
    """8. Seluruh blok tersedia & terverifikasi."""
    h = Hasil(8, "Seluruh blok tersedia & terverifikasi")
    blok = CG_BLOCKS if part == "CG" else CS_BLOCKS
    n = 0 if part == "CG" else 1
    for b in blok:
        key = b if n == 0 else b
        if key not in text:
            h.gagal(f"blok hilang: {b}")
    if part == "CG":
        for i in range(1, 8):
            if f"*{i}." not in text:
                h.gagal(f"blok nomor {i} tidak ada")
    if "🔗 Dashboard:" not in text:
        h.gagal("baris Dashboard tidak ada")
    return h


def _cg_terbukti_opta(book, A):
    """True bila CG harian site di A terbukti dari OPTA walau Sheet belum sync.

    Dipakai cek 9: keterlambatan kiriman PTR/RTC/PTC ke OPTA BUKAN kesalahan
    sistem. Kalau Coal Getting (p3) sudah masuk, angka CG tetap bisa dilaporkan
    (ditandai "(OPTA)" di laporan), jadi keberadaan sel sheet yang belum disync
    tidak boleh membuat sesi dianggap gagal.

    Return (jumlah_site_terbukti, jumlah_site_total).
    """
    if not book or not A:
        return 0, 0
    try:
        import scm_audit_fix as F
        import scm_supply_chain_report as R
        y, m = int(A[:4]), int(A[5:7])
        p3 = F.fetch_cg_p3(y, m, A)
        _map = {"BMO 1&2": ("BMO 1", "BMO 2", "BMO 1 & 2"), "BMO3": ("BMO 3",)}
        n = 0
        for s in R.SITES:
            names = _map.get(s, (s,))
            if any(p3.get(x) is not None for x in names):
                n += 1
        return n, len(R.SITES)
    except Exception:
        return 0, 0


def cek_9_h1(snapshot, A, today=None):
    """9. Aktual sudah mencakup H-1 (kontrak tanggal laporan).

    Ini pemeriksaan yang TIDAK ada di versi pertama, dan ketiadaannya membuat
    laporan 1 Des lolos dengan data 29 Nov. Semua cek lain lulus karena
    masing-masing membandingkan data dengan dirinya sendiri; tidak ada yang
    membandingkan tanggal aktual dengan tanggal KALENDER.

    Aturan: `cg_last >= H-1`. Kalau data terakhir masih lebih tua, laporan
    menampilkan angka yang bukan milik periode yang diminta user -> TIDAK
    lengkap, walau seluruh angka lain konsisten.
    """
    h = Hasil(9, "Aktual sudah mencakup H-1 dari tanggal pengiriman")
    sn = snapshot or {}
    h1 = sn.get("h1")
    cl = sn.get("cg_last")
    if not h1:
        h.gagal("tanggal H-1 tidak bisa ditentukan")
        return h
    if not cl:
        h.gagal("tanggal data aktual terakhir (cg_last) tidak terbaca")
        return h

    # `today` = titik waktu pengiriman. WAJIB dipakai supaya pemeriksaan ini
    # bisa diuji dengan time-travel (mis. simulasi 4 Des 07:45). Tanpa ini,
    # H-1 selalu dihitung dari jam dinding sekarang dan simulasi masa lalu
    # akan selalu dinilai "tertinggal" padahal saat itu datanya wajar.
    if today is not None:
        try:
            _h1_now = ((today.date() if hasattr(today, "date") else today)
                       - datetime.timedelta(days=1)).isoformat()
            if _h1_now != str(h1):
                h1 = _h1_now
        except Exception:
            pass

    # Dua sebab BERBEDA, jangan dicampur:
    #
    #  (i) Sheet tertinggal — data aktual terakhir < H-1, laporan memuat
    #      periode yang salah. Ini pelanggaran sungguhan.
    #  (ii) Sheet sudah mencakup H-1, tapi kiriman PTR/RTC/PTC site belum
    #      masuk OPTA untuk hari itu. BUKAN kesalahan sistem: CG tetap bisa
    #      dilaporkan lewat p3 dan ditandai "(OPTA)". Kalau p3 sudah menutup,
    #      sesi tidak boleh dianggap gagal.
    if str(cl) < h1:
        # Sheet tertinggal. TAPI jangan langsung gagal: kalau CG harian H-1
        # terbukti lengkap dari OPTA, datanya ADA — yang tertinggal hanya
        # penanda sheet. Dulu pemeriksaan OPTA ada di bawah `return` ini
        # sehingga tidak pernah tercapai (alarm palsu tiap sesi 1-2).
        _n, _tot = _cg_terbukti_opta(sn.get("_book"), A)
        if _n and _n >= _tot:
            h.temuan.append(
                f"cg_last {cl} < {h1}, tapi CG {_n}/{_tot} site terbukti OPTA (p3); "
                f"MTD/YTD bisa masih s.d. {cl}")
            if not OPTA_COUNTS:
                # Flag mati: tetap gagal (perilaku lama), tapi pesannya jujur.
                h.gagal(f"data aktual terakhir {cl}, seharusnya minimal {h1} "
                        f"(CG {_n}/{_tot} site sudah dari OPTA)")
                return h
            return h
        try:
            import datetime as _dt
            gap = (_dt.date.fromisoformat(h1)
                   - _dt.date.fromisoformat(str(cl))).days
        except Exception:
            gap = None
        h.gagal(f"data aktual terakhir {cl}, seharusnya minimal {h1}"
                + (f" (tertinggal {gap} hari)" if gap else ""))
        return h

    # Sheet sudah mencakup H-1 -> sisa temuan hanya soal sync per section.
    _sel = [x for x in (sn.get("h1_sel_tanpa_sync") or [])]
    if _sel:
        _n, _tot = _cg_terbukti_opta(sn.get("_book"), A)
        if _n:
            # Dibuktikan OPTA: catat sebagai temuan informatif, bukan gagal.
            h.temuan.append(
                f"PTR/RTC/PTC {h1} belum masuk OPTA; CG {_n}/{_tot} site "
                f"memakai OPTA (p3) dan ditandai (OPTA)")
        else:
            # Tidak ada penutup sama sekali -> sel memang tidak terpercaya.
            # Pesan TIDAK mengulang tanggal (dulu: "2026-12-03: section PTR
            # tidak disync di 2026-12-03") supaya tidak bikin bingung.
            for x in _sel:
                h.gagal(x)
    return h


def asses(part, text, finds, snapshot, book, A, clickup_count, clickup_err=None,
          today=None):
    """Jalankan 9 pemeriksaan. complete=True hanya bila SEMUA lolos.

    `today` = titik waktu pengiriman. Diteruskan ke cek 9 supaya H-1 dihitung
    dari saat laporan disusun, bukan dari jam dinding. Tanpa ini, simulasi
    masa lalu (time-travel di tes) selalu dinilai "tertinggal" padahal pada
    saat itu datanya wajar — dan sebaliknya, job yang jalan lewat tengah
    malam bisa menilai H-1 dengan tanggal yang sudah berganti.
    """
    # `finds` = temuan n/a terstruktur (berkode a/b/c). Diteruskan ke cek 1 agar
    # n/a yang wajar (site belum kirim / menunggu sync) tidak dihitung gagal.
    checks = [
        cek_1_na(text, finds, n_a_finds=finds),
        cek_2_sync(snapshot),
        cek_3_plan(book, A),
        cek_4_periode(text, A),
        cek_5_hitung(text, part),
        cek_6_clickup(part, clickup_count, clickup_err, snapshot),
        cek_7_nol(book, A),
        cek_8_blok(text, part),
        cek_9_h1(snapshot, A, today=today),
    ]
    gagal = [c for c in checks if not c.lolos]
    return {
        "complete": not gagal,
        "checks": [c.as_dict() for c in checks],
        "n_gagal": len(gagal),
        # n_lolos/n_total dipakai teks notifikasi supaya angka yang dicetak
        # selalu cocok dengan jumlah cek sebenarnya — jangan hardcode "8"
        # kalau daftar ceknya sembilan.
        "n_lolos": len(checks) - len(gagal),
        "n_total": len(checks),
        "ringkas": [f"{c.no}. {c.nama}: {c.temuan[0]}" for c in gagal],
    }

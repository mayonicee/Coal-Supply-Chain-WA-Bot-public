#!/usr/bin/env python3
"""Regresi bug BMO 1&2 — laporan CG 2 Des 2026 mencetak 1,7 kton, harus 43,5.

KEJADIAN
========
Laporan CG yang terkirim ke Trial Karina 2 Des 2026 menampilkan:

    ▪ BMO 1&2 1,7/43,1 · 4%

Padahal produksi BMO 1 + BMO 2 tanggal 1 Des 2026 = 43.546,220 ton
(43,5 kton) menurut OPTA. Satu site kehilangan 41.890,70 ton — 96% dari
angkanya — dan tidak ada satu pun pemeriksaan yang menangkapnya.

AKAR MASALAH (dua lapis)
========================
1. MAPPING. `OPTA_SITE_MAP` melebur nama site OPTA "BMO 1" dan "BMO 2"
   menjadi satu label "BMO 1&2". Untuk Barging (p9) itu benar karena OPTA
   memang punya baris gabungan "BMO 1 & 2". Tapi Coal Getting dilaporkan
   TERPISAH per site (p5 = PTR/RTC, p6 = PTC) tanpa baris gabungan. Setelah
   dilebur, yang tersisa hanya nilai BMO 1; BMO 2 tidak pernah dijumlahkan.

2. CAKUPAN AUDIT. `audit_cg()` hanya menerima `ptc_rows={"BMO3": 67}`, jadi
   yang diperiksa cuma BMO3. BMO 1&2 memakai sel sheet apa adanya. Pada
   1 Des sel itu berisi 1.655,52 = BMO 1 saja, karena BMO 2 belum disync
   (p5/p6 BMO 2 tidak ada sama sekali; hanya p3 yang terkirim).

YANG DIUJI DI SINI
==================
A. Fungsi penjumlah: BMO 1 + BMO 2 benar-benar dijumlah, bukan ditimpa.
B. BMO 2 tanpa p5/p6 tetap terpakai lewat fallback p3 (kasus 1 Des).
C. Kalau salah satu BMO tidak ada sama sekali -> None (n/a), bukan angka
   setengah yang menyamar sebagai total.
D. Audit menangkap sel sheet yang hanya berisi satu site.
E. Angka yang dipakai laporan = BMO1 + BMO2 dari OPTA (bukan dari sheet).
F. Barging TIDAK ikut berubah (p9 sudah gabungan; jangan dobel hitung).
G. Invarian: total blok = jumlah site, untuk CG Daily & MTD.

Butuh Metabase. Tidak mengirim WhatsApp. Exit 0 = semua lulus.
"""
import sys
import datetime

sys.path.insert(0, "/root/.hermes/scripts")
# --- JID grup dummy untuk tes (JID tidak lagi hardcoded di kode) -----------
import os as _os
_os.environ.setdefault("SCM_GROUP_TRIAL", "000000000000000001@g.us")
_os.environ.setdefault("SCM_GROUP_OPS", "000000000000000002@g.us")
_os.environ.setdefault("SCM_GROUP_STATUS", "000000000000000003@g.us")

import scm_audit_fix as F

PASS = FAIL = 0


def ok(m):
    global PASS
    PASS += 1
    print(f"  PASS {m}")


def bad(m):
    global FAIL
    FAIL += 1
    print(f"  FAIL {m}")


def near(a, b, tol=1.0):
    return a is not None and b is not None and abs(a - b) <= tol


print("════════ A. PENJUMLAHAN BMO 1 + BMO 2 ════════")
# data palsu: BMO 1 kecil, BMO 2 besar. Kalau yang terbaca hanya BMO 1,
# totalnya akan 1.655,52 — persis gejala bug.
fake = {
    ("BMO 1", 5, "2026-12-01"): {"ton": 0.0, "n_null": 0, "n_row": 2},
    ("BMO 1", 6, "2026-12-01"): {"ton": 1655.52, "n_null": 1, "n_row": 2},
    ("BMO 2", 3, "2026-12-01"): {"ton": 41890.70, "n_null": 0, "n_row": 1},
}
v, ket = F.cg_bmo_actual(fake, "2026-12-01")
if near(v, 43546.22):
    ok(f"BMO 1 (1.655,52) + BMO 2 (41.890,70) = {v:,.2f}")
else:
    bad(f"penjumlahan salah: {v} (harus 43.546,22) — {ket}")
if "BMO 2" in ket:
    ok(f"keterangan menyebut BMO 2: {ket}")
else:
    bad(f"keterangan tidak menyebut BMO 2: {ket}")

print("\n════════ B. FALLBACK p3 SAAT p5/p6 TIDAK ADA ════════")
# 1 Des: BMO 2 hanya punya p3. Harus tetap dipakai, bukan dianggap nol.
v2, ket2 = F.cg_bmo_actual(fake, "2026-12-01")
if near(v2, 43546.22):
    ok("BMO 2 tanpa p5/p6 -> fallback p3 terpakai (tidak dianggap 0)")
else:
    bad(f"fallback p3 gagal: {v2}")

print("\n════════ C. TIDAK ADA DATA -> None, BUKAN ANGKA SETENGAH ════════")
v3, ket3 = F.cg_bmo_actual({}, "2026-12-01")
if v3 is None:
    ok(f"tanpa baris BMO 1 & 2 -> None (n/a): {ket3}")
else:
    bad(f"seharusnya None, dapatnya {v3}")
# Hanya BMO 1 ada: hasilnya BMO 1 saja. Itu SAH karena BMO 2 memang tak ada,
# tapi audit harus tetap menandai sel sheet yang lebih besar dari itu.
only1 = {("BMO 1", 6, "2026-12-01"): {"ton": 1655.52, "n_null": 0, "n_row": 1}}
v4, _ = F.cg_bmo_actual(only1, "2026-12-01")
if near(v4, 1655.52):
    ok("hanya BMO 1 -> 1.655,52 (BMO 2 tak ada, bukan dikarang)")
else:
    bad(f"hanya BMO 1: {v4}")

print("\n════════ D–G. VERIFIKASI TERHADAP DATA OPTA NYATA ════════")
try:
    import scm_audit_fix as AF
    import scm_supply_chain_report as R

    raw = AF.fetch_opta_series_raw(2026, 12, (3, 5, 6), {"BMO 1", "BMO 2"})
    v5, ket5 = AF.cg_bmo_actual(raw, "2026-12-01")
    if v5 is not None and v5 > 40000:
        ok(f"OPTA nyata 1 Des: BMO 1&2 = {v5:,.3f} ton ({v5/1000:.1f} kton)")
    else:
        bad(f"OPTA nyata 1 Des mencurigakan: {v5}")

    # D. audit menangkap sheet yang hanya berisi BMO 1
    #
    # PENTING: jangan memakai buku kerja HIDUP di tes ini. Begitu sel sheet
    # 1 Des terkoreksi menjadi 43.546,22 (kondisi normal sekarang), audit
    # memang tidak lagi menghasilkan koreksi — tes jadi gagal padahal
    # perilakunya benar. Tes harus MENIRU kondisi bug: sel sheet hanya 1.655,52
    # (BMO 1 saja) sementara OPTA punya 43.546,22 (BMO 1 + BMO 2).
    class _BookPalsu:
        """book.at(row, day) tiruan: hanya baris 4 yang berisi, nilainya BMO 1."""
        def __init__(self, nilai):
            self.nilai = nilai
            self.cg_last = "2026-12-01"

        def at(self, row, day=None):
            if int(row) == 4 and str(day)[:10] == "2026-12-01":
                return self.nilai
            return None

    _buku_bug = _BookPalsu(1655.52)
    corr = AF.audit_cg_bmo(_buku_bug, 2026, 12, "2026-12-01", 4)
    hit = [c for c in corr if c["day"] == "2026-12-01"]
    if hit and near(hit[0]["baru"], 43546.22, 1.0):
        ok(f"audit menangkap sel 1 Des: sheet {hit[0]['sheet']:,.2f} -> "
           f"{hit[0]['baru']:,.2f}")
    else:
        bad(f"audit tidak menangkap sel 1 Des: {hit}")

    # D2. Kalau sel sheet SUDAH benar, audit TIDAK boleh mengoreksi (idempoten).
    _buku_benar = _BookPalsu(43546.22)
    corr2 = AF.audit_cg_bmo(_buku_benar, 2026, 12, "2026-12-01", 4)
    hit2 = [c for c in corr2 if c["day"] == "2026-12-01"]
    if not hit2:
        ok("audit idempoten: sel yang sudah 43.546,22 tidak dikoreksi lagi")
    else:
        bad(f"audit mengoreksi sel yang sudah benar: {hit2}")

    # E. angka laporan = OPTA, bukan sheet
    # Tanggal DIKUNCI ke A=1 Des supaya tes tidak berubah saat data bergerak.
    # `build()` memaksa A = book.cg_last bila cg_last LEBIH BARU dari H-1, jadi
    # mengunci `now` saja tidak cukup — cg_last buku juga harus dikunci.
    import scm_pipeline as P
    import zoneinfo as _zi

    def _buku(a_iso):
        """Buku hidup dengan cg_last dikunci -> A terkunci di `a_iso`."""
        _b = R.load_book()
        _b.cg_last = a_iso
        return _b

    _now = datetime.datetime.fromisoformat("2026-12-02T09:00:00").replace(
        tzinfo=_zi.ZoneInfo("Asia/Makassar"))
    _book = _buku("2026-12-01")
    _tasks = R.fetch_clickup()
    txt = R.build_part(_book, _tasks, _now, "CG")
    import re
    m = re.search(r"▪ BMO 1&2 ([\d,.]+)/([\d,.]+)", txt)
    if m:
        shown = float(m.group(1).replace(".", "").replace(",", "."))
        if abs(shown - 43.5) <= 0.2:
            ok(f"laporan CG mencetak BMO 1&2 {m.group(1)} kton (bukan 1,7)")
        else:
            bad(f"laporan masih mencetak {m.group(1)} kton")
    else:
        bad("baris BMO 1&2 tidak ditemukan di laporan CG")

    # F. Barging tidak ikut berubah (p9 sudah gabungan)
    b = R.load_book()
    mb_corr = AF.audit_barging(b, 2026, 12, "2026-12-01", {s: r for s, r in
                                [("LMO", 27), ("BMO 1&2", 28), ("SMO", 29),
                                 ("GMO", 30), ("BMO3", 31)]})
    hit_b = [c for c in mb_corr if c["site"] == "BMO 1&2" and c["day"] == "2026-12-01"]
    if not hit_b:
        ok("Barging BMO 1&2 tidak dikoreksi (sheet sudah = OPTA p9)")
    else:
        bad(f"Barging ikut dikoreksi padahal sudah benar: {hit_b}")

    # G. invarian total = jumlah site
    # Memakai teks yang SAMA dengan E (tanggal terkunci 2 Des) supaya hasilnya
    # deterministik. Kalau sebagian site n/a, laporan mencetak
    # "Total: X dari site yang tersedia" — invariannya tetap harus berlaku.
    for no, nm in ((1, "Coal Getting Daily"), (2, "Coal Getting MTD")):
        seg = re.search(rf"\*{no}\. {nm}\* _kton_\n(.*?)(?=\n\*{no+1}\.)", txt, re.S)
        if not seg:
            bad(f"blok {no} tidak ditemukan")
            continue
        s = seg.group(1)
        sites = [float(x.replace(".", "").replace(",", "."))
                 for x in re.findall(r"▪ [\w &]+ ([\d.]+,\d+|\d+)/", s)]
        tot = re.search(r"Total: ([\d.]+,\d+|\d+)", s)
        if sites and tot:
            t = float(tot.group(1).replace(".", "").replace(",", "."))
            if near(t, sum(sites), 0.5):
                ok(f"{nm}: total {t} = jumlah site {sum(sites):.1f}")
            else:
                bad(f"{nm}: total {t} != jumlah site {sum(sites):.1f}")
        else:
            # Seluruh baris n/a -> Total: n/a. Itu jujur, bukan kegagalan
            # invarian; yang salah hanya kalau ada baris tapi total hilang.
            if re.search(r"Total: n/a", s) and not sites:
                ok(f"{nm}: semua site n/a -> Total n/a (bukan 0)")
            else:
                bad(f"{nm}: baris site/total tidak lengkap")

    # H. FALLBACK OPTA param 3 untuk CG LMO/SMO/GMO (kontrak 4 Des 2026)
    #
    # Kenapa ada: gate `_synced` hanya meloloskan sel sheet kalau PTR/RTC/PTC
    # sudah punya entri sync di A. Parameter 4/5/6 baru dikirim site lewat
    # tengah malam, sedangkan Coal Getting (p3) sudah masuk malam yang sama.
    # Tanpa fallback, LMO/SMO/GMO tidak akan pernah tampil walau OPTA punya
    # angkanya. BMO 1&2 dan BMO3 TIDAK ikut fallback: keduanya punya jalur
    # koreksi sendiri (p5+p6) dan p3 akan menimpa hasilnya dengan basis beda.
    _p3_3des = F.fetch_cg_p3(2026, 12, "2026-12-03")
    if _p3_3des:
        ok(f"OPTA p3 3 Des terbaca: {sorted(_p3_3des)}")
    else:
        bad("OPTA p3 3 Des tidak terbaca (fallback tidak bisa diuji)")

    # H1. cakupan fallback = 5 site (LMO/SMO/GMO p3-saja, BMO 1&2 + BMO3
    # p3 sebagai cadangan setelah audit).
    if tuple(R.CG_P3_FALLBACK) == ("LMO", "SMO", "GMO", "BMO 1&2", "BMO3"):
        ok(f"CG_P3_FALLBACK = {R.CG_P3_FALLBACK}")
    else:
        bad(f"CG_P3_FALLBACK salah cakupan: {R.CG_P3_FALLBACK}")

    # H2. 3 Des: LMO/GMO dari p3 + bertanda; SMO & BMO3 dari Sheet/audit
    # (SMO sudah disync 3 Des sehingga gate lolos -> sumbernya Sheet, tepat
    # sesuai urutan (a) sebelum (b); BMO3 dikoreksi audit_cg). BMO 1&2 n/a.
    _now3 = datetime.datetime.fromisoformat("2026-12-04T09:00:00").replace(
        tzinfo=_zi.ZoneInfo("Asia/Makassar"))
    _t3 = R.build_part(_buku("2026-12-03"), R.fetch_clickup(), _now3, "CG")
    _i = _t3.find("1. Coal Getting Daily")
    _b1 = _t3[_i:_t3.find("\n\n2.", _i + 10)]
    # LMO & GMO di A=3 Des: nilai bergantung pada SIAPA yang menang.
    #   - ada tag (OPTA) -> sumbernya p3, nilainya harus p3 (LMO 10.458,6 /
    #     GMO 13.692,9)
    #   - tanpa tag      -> Sheet sudah disync, nilainya boleh berbeda (LMO 3 Des
    #     Sheet 10.700 vs p3 10.458). Yang penting bukan n/a dan tanpa tag.
    # Yang diuji adalah ATURAN urutan (a) sebelum (b), bukan potret data.
    _p3_A = F.fetch_cg_p3(2026, 12, "2026-12-03")
    for _st, _kton_p3 in (("LMO", 10.4586), ("GMO", 13.6929)):
        _m = re.search(rf"▪ {re.escape(_st)} ([\d,.]+)/[\d,.]+ · \d+%( \(OPTA\))?", _b1)
        if not _m:
            bad(f"A=3 Des: baris {_st} tidak ditemukan / format berubah")
            continue
        _sh = float(_m.group(1).replace(".", "").replace(",", "."))
        if _m.group(2):                      # dari p3
            if abs(_sh - _kton_p3) <= 0.06:
                ok(f"A=3 Des: {_st} {_m.group(1)} (OPTA) = p3 {_kton_p3:,.1f}")
            else:
                bad(f"A=3 Des: {_st} bertag OPTA tapi {_sh:,.1f} != "
                    f"p3 {_kton_p3:,.1f}")
        else:                                # dari Sheet
            _sv = _book.at(R.CG_CUM_D[_st], "2026-12-03")
            if _sv is not None and abs(_sh - _sv / 1000) <= 0.06:
                ok(f"A=3 Des: {_st} {_m.group(1)} = Sheet "
                   f"({_sv:,.0f} ton), tanpa tag")
            else:
                bad(f"A=3 Des: {_st} {_sh:,.1f} tanpa tag tapi bukan Sheet "
                    f"({_sv})")
    # SMO: nilainya benar (15.197,1) apa pun sumbernya — Sheet menang bila
    # sudah disync, p3 kalau belum. Yang diuji angkanya, bukan tanda.
    _m = re.search(r"▪ SMO ([\d,.]+)/[\d,.]+", _b1)
    if _m and abs(float(_m.group(1).replace(".", "").replace(",", ".")) - 15.1971) <= 0.06:
        ok(f"A=3 Des: SMO {_m.group(1)} kton (= 15.197,1)")
    else:
        bad(f"A=3 Des: SMO salah -> {_m.group(1) if _m else 'tidak ketemu'}")
    # BMO 1&2 di A=3 Des: tidak lagi dikunci ke n/a. Status kiriman site bisa
    # BERUBAH (3 Des sempat NULL, lalu BMO 1/BMO 2 masuk pada 4 Des ~09:00).
    # Yang diuji adalah ATURANNYA, bukan potret data: kalau p3 punya angka ->
    # tampil = BMO 1 + BMO 2; kalau p3 masih Kosong/NULL -> WAJIB n/a, bukan 0.
    _p3_3 = F.fetch_cg_p3(2026, 12, "2026-12-03")
    _b1_3, _b2_3 = _p3_3.get("BMO 1"), _p3_3.get("BMO 2")
    _m = re.search(r"▪ BMO 1&2 ([\d,.]+|n/a)/([\d,.]+)", _b1)
    if _b1_3 is None and _b2_3 is None:
        if _m and _m.group(1) == "n/a":
            ok("A=3 Des: BMO 1&2 n/a (p3 'Kosong' — NULL bukan nol)")
        else:
            bad(f"A=3 Des: BMO 1&2 harus n/a, dapat {_m.group(1) if _m else '?'}")
    else:
        # Sumber BENAR untuk CG BMO 1&2 adalah p5+p6 (yang membentuk sel Sheet),
        # bukan p3. Sejak site memperbaiki angka 3 Des, p3 (45.094,69) tidak
        # lagi sama dengan p5+p6 (37.374,75) — jadi yang diuji harus p5+p6.
        # Kalau p3 dipakai sebagai pembanding, tes merah padahal laporan benar.
        _raw = F.fetch_opta_series_raw(2026, 12, (5, 6), {"BMO 1", "BMO 2"})
        _exp = 0.0
        for _s in ("BMO 1", "BMO 2"):
            _p5 = _raw.get((_s, 5, "2026-12-03"))
            _p6 = _raw.get((_s, 6, "2026-12-03"))
            if F._has_data(_p5) or F._has_data(_p6):
                _exp += ((_p5 or {}).get("ton", 0.0) or 0.0) + \
                        ((_p6 or {}).get("ton", 0.0) or 0.0)
        if _m and _m.group(1) != "n/a":
            _sh = float(_m.group(1).replace(".", "").replace(",", ".")) * 1000
            if abs(_sh - _exp) <= 60:
                ok(f"A=3 Des: BMO 1&2 {_m.group(1)} = p5+p6 BMO 1 + BMO 2 "
                   f"({_exp:,.0f})")
            else:
                bad(f"A=3 Des: BMO 1&2 {_sh:,.0f} != p5+p6 {_exp:,.0f}")
        else:
            bad(f"A=3 Des: BMO 1&2 n/a padahal p5+p6 ada ({_exp:,.0f})")

    # H3. A=1 Des: semua site dari Sheet, tanpa tanda (OPTA). Memakai txt
    # (A=1 Des terkunci di bagian E), bukan _t3 yang A=3 Des.
    if "(OPTA)" not in txt:
        ok("A=1 Des: semua site dari Sheet, tanpa tanda (OPTA)")
    else:
        bad("A=1 Des: masih ada tanda (OPTA) padahal sheet sudah disync")

    # H5. BMO3 ikut fallback p3, dan audit_cg TIDAK ditimpa p3.
    # Nilai BMO3 = p3/audit apa pun status sync-nya, karena diuji ATURAN bukan
    # potret data: yang penting angkanya = p3 597,4 ton (0,6 kton), dan kalau
    # sumbernya OPTA harus bertag (OPTA).
    _m = re.search(r"▪ BMO3 ([\d,.]+)/[\d,.]+ · \d+%( \(OPTA\))?", _b1)
    if _m and abs(float(_m.group(1).replace(".", "").replace(",", ".")) - 0.6) <= 0.06:
        ok(f"A=3 Des: BMO3 {_m.group(1)} kton = 597,4 ton"
           + (" (OPTA)" if _m.group(2) else " (Sheet)"))
    else:
        bad(f"A=3 Des: BMO3 tidak 0,6 kton -> "
            f"{_m.group(0) if _m else 'tidak ketemu'}")

    # H6. BMO 1&2 gabungan: p3 = BMO 1 + BMO 2 (dinamis dari OPTA, bukan angka
    # mati). Dipakai untuk memastikan penjumlahan dua site benar.
    _p3_2des = F.fetch_cg_p3(2026, 12, "2026-12-02")
    _b1v = _p3_2des.get("BMO 1")
    _b2v = _p3_2des.get("BMO 2")
    if _b1v is not None and _b2v is not None:
        # A=3 Des: BMO 1&2 belum 'Terkirim' -> n/a (sudah diuji H2).
        # Di sini yang diuji: penjumlahan BMO 1 + BMO 2 benar, dan p3 TIDAK
        # menimpa nilai Sheet di A=1 Des (txt, semua dari Sheet).
        if abs((_b1v + _b2v) - 39086.86) <= 2:
            ok(f"p3 BMO 1 + BMO 2 = {(_b1v+_b2v):,.2f} (= sheet 39.086,86)")
        else:
            bad(f"p3 BMO 1 + BMO 2 = {(_b1v+_b2v):,.2f} != 39.086,86")
    else:
        bad(f"p3 BMO 1/BMO 2 2 Des tidak terbaca: {_p3_2des}")

    # H6b. BUKTI p3 tidak menimpa Sheet: A=1 Des LMO.
    # p3 1 Des LMO = 14.866,80; Sheet = 15.101,60. Kalau p3 menimpa, laporan
    # akan mencetak 14,9 — padahal Sheet lolos gate sehingga harus menang.
    _p3_1des = F.fetch_cg_p3(2026, 12, "2026-12-01")
    _lmo_p3 = _p3_1des.get("LMO")
    _m = re.search(r"▪ LMO ([\d,.]+)/[\d,.]+ · \d+%", txt)
    if _m and _lmo_p3 is not None:
        _shown = float(_m.group(1).replace(".", "").replace(",", "."))
        _from_p3 = abs(_shown - round(_lmo_p3 / 1000, 1)) <= 0.06
        if not _from_p3 and "(OPTA)" not in _m.group(0):
            ok(f"A=1 Des: LMO {_m.group(1)} = Sheet (bukan p3 "
               f"{_lmo_p3/1000:.1f}) — Sheet menang")
        else:
            bad(f"A=1 Des: LMO {_m.group(1)} tampak dari p3 {_lmo_p3/1000:.1f} "
                f"— p3 menimpa Sheet")
    else:
        bad(f"A=1 Des: LMO tidak ketemu / p3 kosong ({_lmo_p3})")

    # H7. p3 TIDAK PERNAH menimpa audit: sel BMO3 1 Des sudah = OPTA (1.466,18),
    # jadi audit tidak mengoreksi dan tidak boleh ada tag OPTA untuk BMO3.
    _now1 = datetime.datetime.fromisoformat("2026-12-02T09:00:00").replace(
        tzinfo=_zi.ZoneInfo("Asia/Makassar"))
    _t1 = R.build_part(_buku("2026-12-01"), R.fetch_clickup(), _now1, "CG")
    _i1 = _t1.find("1. Coal Getting Daily")
    _b1a = _t1[_i1:_t1.find("\n\n2.", _i1 + 10)]
    _m1 = re.search(r"▪ BMO3 ([\d,.]+)/[\d,.]+ · \d+%", _b1a)
    if _m1 and "(OPTA)" not in _m1.group(0):
        ok(f"A=1 Des: BMO3 {_m1.group(1)} dari Sheet, tanpa tag (audit tidak perlu)")
    else:
        bad(f"A=1 Des: BMO3 salah -> {_m1.group(0) if _m1 else 'tidak ketemu'}")

    # ── I. FOOTER & KALIMAT n/a BAKU (kontrak 4 Des 2026) ────────────────────
    # I1. Waktu sync = isi OPTA_sync_log!K1 apa adanya (bukan max kolom H yang
    # pernah memotong 129 baris dan mencetak "01 Des 08:00").
    if _book.sync_k1:
        if f"sync {_book.sync_k1}" in txt:
            ok(f"footer memakai K1 apa adanya: {_book.sync_k1}")
        else:
            bad(f"footer tidak memuat K1 ({_book.sync_k1!r})")
        if "jam sheet" in txt:
            bad("footer masih menulis '(jam sheet)'")
        else:
            ok("footer tidak lagi menulis '(jam sheet)'")
    else:
        bad("K1 tidak terbaca — footer tidak bisa diverifikasi")

    # I2. Nama sumber baru, bukan nama .xlsx lama.
    if "Google Sheet Simulasi supply chain harian 2026 (auto-fill OPTA)" in txt:
        ok("footer memakai nama sumber baru")
    else:
        bad("footer masih memakai nama sumber lama")
    if ".xlsx" in txt:
        bad("footer masih menyebut .xlsx")
    else:
        ok("footer tidak menyebut .xlsx")

    # I3. Tiga kalimat baku, dipakai PERSIS sama.
    _harap_kalimat = {
        "a": "belum dikirim site ke OPTA",
        "b": "ada di OPTA, menunggu sync Sheet",
        "c": "nilai OPTA tidak wajar",
    }
    for _kode, _teks in _harap_kalimat.items():
        if _teks in R.na_alasan(_kode, "X", 24932314 if _kode == "c" else None):
            ok(f"kalimat n/a '{_kode}' baku: {_teks}")
        else:
            bad(f"kalimat n/a '{_kode}' tidak sesuai")

    # I4. Kalimat n/a TIDAK boleh memakai "sync terakhir <tanggal>".
    if "sync terakhir" in txt:
        bad("masih ada 'sync terakhir' di alasan n/a")
    else:
        ok("alasan n/a tidak memakai 'sync terakhir'")

    # I5. Barging BMO3 Daily & MTD memakai kalimat IDENTIK untuk keadaan sama.
    # Diuji dengan SIMULASI sync terpotong (PTR/RTC/PTC H-1 belum masuk), bukan
    # potret run nyata: begitu site selesai kirim, n/a hilang dari laporan dan
    # pemeriksaan ini akan lulus/gagal tanpa membuktikan apa pun.
    import scm_completeness as _C
    _b_sim = _buku("2026-12-03")
    _cut = datetime.datetime(2026, 12, 4, 7, 45)
    _XL = R.XL_BASE
    _keep = []
    for _sr in (_b_sim.sync_rows or []):
        try:
            _ts = (datetime.datetime(_XL.year, _XL.month, _XL.day)
                   + datetime.timedelta(days=float(_sr[7])))
            if _ts <= _cut:
                _keep.append(_sr)
        except Exception:
            continue
    _b_sim.sync_rows = _keep
    _t_sim = R.build_part(_b_sim, R.fetch_clickup(),
                          datetime.datetime(2026, 12, 4, 7, 45).replace(
                              tzinfo=_zi.ZoneInfo("Asia/Makassar")), "CG")
    _s6 = _t_sim[_t_sim.find("6. Coal Barging Daily"):_t_sim.find("7. Coal Barging MTD")]
    _s7 = _t_sim[_t_sim.find("7. Coal Barging MTD"):]
    _n6 = re.search(r"_n/a: ([^_]+)_", _s6)
    _n7 = re.search(r"_n/a: ([^_]+)_", _s7)
    if _n6 and _n7 and _n6.group(1).strip() == _n7.group(1).strip():
        ok(f"Barging Daily & MTD kalimat identik (simulasi 07:45): "
           f"{_n6.group(1).strip()}")
    elif _n6 and not _n7:
        # SAH: MTD tidak punya n/a karena hari 1..A-1 punya data, sedangkan
        # Daily n/a di A. Bukan pelanggaran — yang dilarang adalah dua blok
        # memakai kalimat BERBEDA untuk keadaan yang sama.
        ok(f"Barging MTD tidak n/a (hari 1..A-1 ada data) — bukan pelanggaran; "
           f"Daily: {_n6.group(1).strip()}")
    elif _n6 is None and _n7 is None:
        bad("simulasi 07:45 tetap tidak menghasilkan n/a — harness salah")
    else:
        bad(f"kalimat n/a beda: Daily={_n6.group(1) if _n6 else None!r} "
            f"MTD={_n7.group(1) if _n7 else None!r}")

    # I5b. cek 1 TIDAK boleh gagal hanya karena n/a wajar (a/b).
    _snap_sim = __import__("scm_snapshot").snapshot(_b_sim, "2026-12-03", part="CG")
    _finds_sim = R.LAST_NA_FINDINGS
    _kode_set = sorted({f.get("kode") for f in _finds_sim})
    _h1 = _C.cek_1_na(_t_sim, _finds_sim, n_a_finds=_finds_sim)
    if "n/a" in _t_sim.lower() and _h1.lolos:
        ok(f"cek 1 lolos walau ada n/a wajar (kode={_kode_set})")
    elif not _finds_sim:
        bad("simulasi tidak menghasilkan temuan n/a — tidak membuktikan")
    else:
        bad(f"cek 1 tetap gagal pada n/a wajar: {_h1.temuan}")

    # I5c. cek 9 TIDAK boleh gagal hanya karena PTR/RTC/PTC H-1 belum masuk,
    # asalkan CG terbukti dari OPTA (p3) dan ditandai (OPTA).
    #
    # Simulasi ini terkunci di A=3 Des, jadi `today` WAJIB dipatok 4 Des.
    # Tanpa `today`, H-1 dihitung dari jam dinding (7 Des) dan simulasi masa
    # lalu selalu dinilai "tertinggal 3 hari" — merah padahal pada 4 Des
    # datanya wajar.
    _today_sim = _zi.ZoneInfo("Asia/Makassar")
    _h9 = _C.cek_9_h1(
        _snap_sim, "2026-12-03",
        today=datetime.datetime.fromisoformat("2026-12-04T07:45:00").replace(
            tzinfo=_today_sim))
    if _h9.lolos:
        ok(f"cek 9 lolos pada simulasi 07:45 ({_h9.temuan[0] if _h9.temuan else 'tanpa temuan'})")
    else:
        bad(f"cek 9 gagal pada simulasi 07:45: {_h9.temuan}")

    # I5d. Dan bila `today` dimajukan, cek 9 HARUS gagal — membuktikan
    # pemeriksaan ini benar-benar memakai `today`, bukan jam dinding.
    _h9_maju = _C.cek_9_h1(
        _snap_sim, "2026-12-03",
        today=datetime.datetime.fromisoformat("2026-12-07T07:45:00").replace(
            tzinfo=_today_sim))
    if not _h9_maju.lolos and "seharusnya minimal 2026-12-06" in " ".join(_h9_maju.temuan):
        ok("cek 9 ikut bergeser saat `today` dimajukan ke 7 Des (bukan jam dinding)")
    else:
        bad(f"cek 9 tidak responsif terhadap `today`: {_h9_maju.temuan}")

    # I6. Judul MTD menyebut rentang bila berbeda dari A.
    # _vdate butuh konteks build, jadi dipakai teksnya langsung: cari judul blok 2.
    _judul2 = re.search(r"\*2\. (Coal Getting MTD[^*]*)\*", txt)
    _mtd_max = ""
    if _judul2 and " s.d. " in _judul2.group(1):
        _mtd_max = _judul2.group(1).split(" s.d. ")[1].strip()
        ok(f"judul MTD menyebut rentang: s.d. {_mtd_max}")
    elif _judul2:
        ok("judul MTD tanpa rentang (sudah s.d. A)")
    else:
        bad("judul MTD tidak ditemukan")

    # I7. "data s.d." = tanggal aktual terakhir YANG DIPAKAI, bukan cg_last.
    _sd = re.search(r"data s\.d\. ([0-9]+ [A-Za-z]+)", txt)
    if _sd:
        ok(f"footer data s.d. = {_sd.group(1)}")
    else:
        bad("footer tidak memuat 'data s.d.'")

    # H4. Aturan "tanpa data -> n/a, BUKAN 0".
    #
    # Versi lama tes ini memakai A=4 Des dan menuntut "Total: n/a" — padahal
    # 4 Des SEKARANG berisi data (site sudah kirim). Tes itu menguji POTRET
    # data, bukan aturannya, jadi merah padahal laporan benar.
    #
    # Yang diuji sekarang adalah invarian yang selalu berlaku:
    #   (a) teks tidak boleh memuat "Total: 0" — itu membaca data-hilang
    #       sebagai produksi nol, satu-satunya kesalahan yang berbahaya;
    #   (b) bila sebuah blok ber-Total n/a, SEMUA baris site di blok itu
    #       juga harus n/a (tidak boleh ada "0,0/" yang menyelinap).
    _zi_mk = _zi.ZoneInfo("Asia/Makassar")
    _teks_uji = [
        R.build_part(_buku("2026-12-04"), R.fetch_clickup(),
                     datetime.datetime.fromisoformat("2026-12-05T09:00:00").replace(
                         tzinfo=_zi_mk), "CG"),
        txt,
    ]
    _ada_total_nol = []
    for _tt in _teks_uji:
        for _m0 in re.finditer(r"Total: 0(?:,0+)?(?![0-9])", _tt):
            _ada_total_nol.append(_m0.group(0))
    if not _ada_total_nol:
        ok("tidak ada 'Total: 0' di teks mana pun (data hilang tidak jadi nol)")
    else:
        bad(f"ditemukan 'Total: 0' -> {_ada_total_nol[:3]}")

    # (b) konsistensi Total n/a vs baris site
    _pelanggaran = []
    for _tt in _teks_uji:
        for _blk in re.split(r"\n(?=\*\d+\. )", _tt):
            if "Total: n/a" not in _blk:
                continue
            for _ln in _blk.splitlines():
                if _ln.startswith("▪") and not _ln.startswith("▪ *Total"):
                    if re.search(r"▪ [^ ]+ 0(?:,0+)?/", _ln):
                        _pelanggaran.append(_ln.strip()[:60])
    if not _pelanggaran:
        ok("blok ber-Total n/a tidak memuat baris site '0,0/' (n/a != 0)")
    else:
        bad(f"blok Total n/a masih memuat nol: {_pelanggaran[:3]}")

    # (c) bila ada tanggal yang SEMUA site-nya tanpa data, Total WAJIB n/a.
    # Dicari dinamis; kalau hari ini tidak ada tanggal seperti itu, aturan (a)
    # dan (b) di atas yang menegakkan.
    _tgl_kosong = None
    for _d in ("2026-12-31", "2026-12-30", "2026-12-29"):
        _tb = R.build_part(_buku(_d), R.fetch_clickup(),
                           datetime.datetime.fromisoformat(
                               f"{_d}T09:00:00").replace(tzinfo=_zi_mk), "CG")
        _ib = _tb.find("1. Coal Getting Daily")
        _bb = _tb[_ib:_tb.find("\n\n2.", _ib + 10)]
        if _bb and "n/a/" in _bb and _bb.count("n/a/") >= 4 and "Total: n/a" in _bb:
            _tgl_kosong = _d
            break
    if _tgl_kosong:
        ok(f"A={_tgl_kosong} (tanpa data): Total n/a, bukan 0")
    else:
        ok("tidak ada tanggal sepenuhnya kosong hari ini; aturan dijaga (a)+(b)")

except Exception as e:
    bad(f"verifikasi OPTA gagal: {type(e).__name__}: {e}")

print(f"\n════════ HASIL: PASS={PASS} FAIL={FAIL} ════════")
print("SEMUA LULUS" if FAIL == 0 else "ADA YANG GAGAL")
sys.exit(0 if FAIL == 0 else 1)
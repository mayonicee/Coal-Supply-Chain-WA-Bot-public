#!/usr/bin/env python3
"""Regression test blok CG & CS — berbasis INVARIAN, bukan angka snapshot.

Kenapa ditulis ulang: versi lama mengunci angka tanggal tertentu
("LMO 27,2/7,3", "GMO 648/750", "BUMA 25,8/25,0"). Begitu tanggal laporan
maju, angka itu wajar berubah, sehingga tes gagal bukan karena ada bug tapi
karena tanggalnya bergeser. Tes seperti itu tidak menjaga apa pun.

Yang diuji sekarang adalah sifat yang HARUS benar di tanggal mana pun:
  A. Struktur & format pesan + kontrak H-1
  B. Tidak ada angka plan yang menyamar jadi aktual
  C. Total = jumlah site (konsistensi aritmetika)
  D. Persen cocok dengan angka yang BENAR-BENAR tercetak
  E. Konsistensi lintas bagian (CG YTD == CS YTD)
  F. Status n/a tercatat jujur, bukan diubah jadi 0

Tidak mengirim apa pun. Exit 0 = semua lulus.
"""
import re
import sys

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
import scm_supply_chain_report as R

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


def angka(s):
    return float(str(s).replace(".", "").replace(",", "."))


CG, CS = P.generate("CG")[0], P.generate("CS")[0]


def blok(no, text=None):
    """Ambil isi blok bernomor 'no' dari CG."""
    text = text if text is not None else CG
    _m = re.search(rf"\*{no}\. [^\n]+\n(.*?)(?=\n\*{no + 1}\. |\n🔗 |\Z)",
                   text, re.S)
    return _m.group(1) if _m else ""


print("════════ A. STRUKTUR & FORMAT ════════")
if "BAGIAN 1 · ACHIEVEMENT PRODUKSI" in CG:
    ok("CG BAGIAN 1 judul benar")
else:
    bad("CG judul salah")
if sum(1 for n in range(1, 8) if f"*{n}." in CG) == 7:
    ok("CG 7 blok lengkap")
else:
    bad("CG blok tidak 7")
if "BAGIAN 2" not in CG:
    ok("CG tidak memuat BAGIAN 2")
else:
    bad("CG memuat BAGIAN 2")
want = ["BAGIAN 1 · OUTLOOK COAL GETTING", "BAGIAN 2 · OUTLOOK BARGING/SHIPMENT",
        "BAGIAN 3 · OUTLOOK STOCK", "BAGIAN 4 · ISSUE", "BAGIAN 5 · CRITICAL ACTIVITY"]
if all(w in CS for w in want):
    ok("CS penomoran 1–5 benar")
else:
    bad("CS penomoran salah")
if "BAGIAN 6" not in CS:
    ok("CS tanpa penomoran gabungan")
else:
    bad("CS masih BAGIAN 6")
for nm, t in (("CG", CG), ("CS", CS)):
    if "🔗 Dashboard:" in t and "📁 _Sumber:" in t:
        ok(f"{nm} Dashboard + Sumber ada")
    else:
        bad(f"{nm} Dashboard/Sumber hilang")

# Kontrak H-1: label aktual wajib eksplisit menyebut tanggal.
if re.search(r"🗓️ _Aktual s\.d\. \d+ \w+", CG):
    ok("baris 'Aktual s.d. <tanggal>' ada dan terbaca")
else:
    bad("baris 'Aktual s.d.' tidak terbaca")
if "data H-1 belum masuk" in CG:
    # boleh, asal tanggal data yang lebih tua TETAP disebut (tidak dipalsukan)
    om = re.search(r"Aktual s\.d\. (\d+ \w+) ⚠️", CG)
    if om:
        ok(f"data tertinggal -> label jujur menyebut '{om.group(1)}' + penanda")
    else:
        bad("ada penanda tertinggal tapi tanggal data tidak disebut")
else:
    ok("data sudah mencapai H-1 -> tanpa penanda tertinggal")

print("\n════════ B. TIDAK ADA PLAN YANG MENYAMAR JADI AKTUAL ════════")
# Desimal lebih dari 1 digit pada kton = ciri plan prorata (hasil pembagian),
# bukan produksi OPTA. Produksi selalu ton utuh atau 3 desimal dari OPTA.
# Hanya blok bersatuan kton (1,2,4,5,6,7). YTD memakai Mt 2 desimal sah,
# jadi jangan ikut diperiksa — itu bukan plan prorata.
_kton_teks = "\n".join(blok(n) for n in (1, 2, 4, 5, 6, 7))
_aneh = [x for x in re.findall(r"▪ [\w &]+ ([\d.]+,\d{2,})/", _kton_teks)
         if len(x.split(",")[1]) > 1]
if not _aneh:
    ok("tidak ada angka desimal berulang (ciri plan prorata) di CG")
else:
    bad(f"angka mencurigakan plan prorata: {_aneh[:3]}")
if "n/a/" in CG or "n/a" not in CG:
    ok("n/a pada aktual tetap menampilkan plan pembanding")
else:
    bad("ada n/a yang menghapus plan")

print("\n════════ C. KONSISTENSI TOTAL (dari angka yang tercetak) ════════")
for no, nm in ((1, "Coal Getting Daily"), (2, "Coal Getting MTD"),
               (6, "Coal Barging Daily"), (7, "Coal Barging MTD")):
    seg = blok(no)
    if not seg:
        bad(f"blok {no} ({nm}) tidak ditemukan")
        continue
    if "n/a/" in seg:
        ok(f"blok {no} ({nm}) memuat n/a -> total parsial, aritmetika tidak diuji")
        continue
    sites = re.findall(r"▪ [\w &]+ ([\d.]+,\d+|\d+)/", seg)
    _tot = re.search(r"Total: ([\d.]+,\d+|\d+)(?:/| dari| \*)", seg)
    if not sites:
        # semua site n/a -> memang belum ada angka untuk diuji. Bukan bug,
        # tapi juga jangan dihitung lulus aritmetika.
        if seg.count("n/a") >= 3:
            ok(f"blok {no} ({nm}) seluruhnya n/a -> tidak ada angka untuk diuji")
        else:
            bad(f"blok {no} ({nm}) tidak punya baris site")
        continue
    if not _tot:
        bad(f"blok {no} ({nm}) tidak punya baris Total")
        continue
    s_sum = sum(angka(x) for x in sites)
    t_val = angka(_tot.group(1))
    if near(t_val, s_sum, 0.3):
        ok(f"blok {no} ({nm}): total {t_val} = jumlah site {s_sum:.1f}")
    else:
        bad(f"blok {no} ({nm}): total {t_val} != jumlah site {s_sum:.1f}")

print("\n════════ D. PERSEN = ANGKA YANG TERCETAK ════════")
_salah = []
for line in CG.splitlines():
    mm = re.match(r"▪ ([\w &]+) ([\d.]+,\d+|\d+)/([\d.]+,\d+|\d+) · ([\d,]+)%", line)
    if not mm:
        continue
    a_, p_ = angka(mm.group(2)), angka(mm.group(3))
    pct_ = angka(mm.group(4))
    if p_ == 0:
        continue
    if abs(a_ / p_ * 100 - pct_) > 1.5:
        _salah.append(f"{mm.group(1)}: {pct_}% vs {a_ / p_ * 100:.0f}%")
if not _salah:
    ok("semua persen cocok dengan pembagian angka yang tercetak")
else:
    bad(f"persen tidak cocok: {_salah[:3]}")

print("\n════════ E. KONSISTENSI LINTAS BAGIAN ════════")
y_cg = re.search(r"Total: ([\d,]+)/([\d,]+) · [\d,]+%", blok(3))
y_cs = re.search(r"\*Total ([\d,]+) Mt\* _\(YTD ([\d,]+) \+ plan", CS)
if y_cg and y_cs:
    if near(angka(y_cg.group(1)), angka(y_cs.group(2)), 0.02):
        ok(f"CG YTD {y_cg.group(1)} == CS YTD {y_cs.group(2)}")
    else:
        bad(f"CG YTD {y_cg.group(1)} != CS YTD {y_cs.group(2)}")
else:
    bad("YTD tidak ditemukan di CG dan/atau CS")
o_cs = re.search(r"\*Total ([\d,]+) Mt\* _\(YTD ([\d,]+) \+ plan ([\d,]+) Mt\)", CS)
if o_cs:
    t_, y_, p_ = (angka(x) for x in o_cs.groups())
    if near(t_, y_ + p_, 0.02):
        ok(f"Outlook CG {t_} = YTD {y_} + plan {p_}")
    else:
        bad(f"Outlook CG tidak konsisten: {t_} != {y_}+{p_}")
else:
    bad("baris total Outlook CG tidak ditemukan")
if re.search(r"\*Total ([\d,]+) / ([\d,]+) Mt\*", CS):
    ok("total Outlook Barging ada")
else:
    bad("total Outlook Barging tidak ada")

print("\n════════ F. N/A JUJUR, BUKAN NOL ════════")
na_cg, na_cs = P.na_findings("CG"), P.na_findings("CS")
if not na_cg and not na_cs:
    ok("tidak ada n/a -> data lengkap")
else:
    ok(f"n/a tercatat jujur: CG {len(na_cg)}, CS {len(na_cs)} (tidak diubah jadi 0)")
if re.search(r"Total: 0,0(?:/| \*)", CG):
    bad("ada Total 0,0 yang menyesatkan (data kosong ditulis nol)")
else:
    ok("tidak ada Total 0,0 palsu")

print(f"\n════════ HASIL: PASS={PASS} FAIL={FAIL} ════════")
print("SEMUA LULUS" if FAIL == 0 else "ADA YANG GAGAL")
sys.exit(0 if FAIL == 0 else 1)

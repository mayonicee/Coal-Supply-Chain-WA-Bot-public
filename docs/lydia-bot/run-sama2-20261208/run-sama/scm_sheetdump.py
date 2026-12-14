"""Tangkap 5 pembacaan Sheet yang dilakukan load_book(), apa adanya.

Cara kerja: bungkus `gcreds.get_service` supaya objek `spreadsheets().values()`
yang dipakai load_book mencatat respons mentah tiap `get()`. Tidak ada satu baris
pun kode produksi yang diubah, dan pembungkusan terjadi di lapisan transport —
jadi yang tercatat benar-benar yang diterima dari Google.

Kenapa harus mencegat, bukan memanggil ulang values().get sendiri:
memanggil ulang menghasilkan respons KEDUA yang bisa berbeda (sheet hidup, proses
sync jalan tiap beberapa menit). Yang dibutuhkan adalah "angka yang benar-benar
dipakai laporan ini", dan itu hanya bisa didapat dari pembacaan aslinya.

Dua bentuk disimpan per rentang:
  range[rng]        -> values APA ADANYA dari Google. Baris pendek dibiarkan
                       pendek: Google memangkas sel kosong di ujung, dan kalau
                       dirapikan di sini kita menyembunyikan fakta itu.
  range_padat[rng]  -> kisi penuh (baris x kolom sesuai batas rentang), sel yang
                       tidak dikirim Google diisi "". Ini yang dipakai kalau
                       ingin meng-index kolom tanpa menghitung offset sendiri.
"""
import json
import re

_RNG = re.compile(r"^(?:'[^']+'|[A-Za-z0-9_]+)!([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$")
_SEL = re.compile(r"^(?:'[^']+'|[A-Za-z0-9_]+)!")


def _col2num(s):
    n = 0
    for ch in s:
        n = n * 26 + (ord(ch) - 64)
    return n


def _num2col(n):
    s = ""
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def _batas(rng):
    """'OPTA_sync_log'!H2:H2000 -> (8, 2, 8, 2000). None kalau tak terbaca."""
    m = _RNG.match(str(rng).strip())
    if not m:
        return None
    c1, r1, c2, r2 = m.groups()
    c1, r1 = _col2num(c1), int(r1)
    c2, r2 = (_col2num(c2), int(r2)) if c2 else (c1, r1)
    return (min(c1, c2), min(r1, r2), max(c1, c2), max(r1, r2))


class _Exec:
    def __init__(self, req, rec, rng, opts):
        self._req = req
        self._rec = rec
        self._range = rng
        self._opts = opts

    def execute(self):
        resp = self._req.execute()
        vals = resp.get("values", [])
        self._rec[self._range] = vals
        # catat opsi render yang BENAR-BENAR dipakai (UNFORMATTED vs default)
        b = _batas(self._range)
        if b:
            ncol = b[2] - b[0] + 1
            nrow = b[3] - b[1] + 1
            padat = [list(r) + [""] * (ncol - len(r)) for r in vals]
            while len(padat) < nrow:
                padat.append([""] * ncol)
            self._rec.setdefault("__padat__", {})[self._range] = {
                "mulai": f"{_num2col(b[0])}{b[1]}",
                "baris": nrow, "kolom": ncol,
                "nilai": padat,
            }
        self._rec.setdefault("__opsi__", {})[self._range] = dict(self._opts)
        return resp


class _Values:
    def __init__(self, real, rec):
        self._real = real
        self._rec = rec

    def get(self, *a, **kw):
        rng = kw.get("range") or (a[1] if len(a) > 1 else "?")
        opts = {k: v for k, v in kw.items() if k not in ("spreadsheetId", "range")}
        return _Exec(self._real.get(*a, **kw), self._rec, rng, opts)


class _Sheets:
    def __init__(self, real, rec):
        self._real = real
        self._rec = rec

    def values(self):
        return _Values(self._real.values(), self._rec)


class _Svc:
    def __init__(self, real, rec):
        self._real = real
        self._rec = rec

    def spreadsheets(self):
        return _Sheets(self._real.spreadsheets(), self._rec)


def pasang(gcreds_mod):
    """Bungkus gcreds.get_service. Return dict penampung."""
    rec = {}
    asli = gcreds_mod.get_service
    if getattr(asli, "_tercatat", False):
        return rec  # sudah dibungkus; hindari rekursi
    _cache = {}

    def bungkus(*a, **kw):
        kunci = (a, tuple(sorted(kw.items())))
        if kunci not in _cache:
            _cache[kunci] = _Svc(asli(*a, **kw), rec)
        return _cache[kunci]

    bungkus._tercatat = True
    bungkus._asli = asli
    gcreds_mod.get_service = bungkus
    return rec


def simpan(path, rec, meta=None, tambahan=None):
    asli = {k: v for k, v in rec.items() if not k.startswith("__")}
    padat = rec.get("__padat__", {})
    opsi = rec.get("__opsi__", {})
    isi = {
        "meta": meta or {},
        "diminta": [
            "'Skenario 0'!A1:CT140",
            "'Plan'!A1:R110",
            "'OPTA_sync_log'!K1",
            "'OPTA_sync_log'!H2:H2000",
            "'OPTA_sync_log'!A2:H2000",
        ],
        "range": asli,
        "range_padat": padat,
        "opsi_render": opsi,
        "ringkas": {r: {"baris_dikembalikan": len(v),
                        "kolom_maks": max((len(x) for x in v), default=0),
                        "baris_diminta": (padat.get(r) or {}).get("baris"),
                        "kolom_diminta": (padat.get(r) or {}).get("kolom"),
                        "mulai": (padat.get(r) or {}).get("mulai")}
                    for r, v in asli.items()},
    }
    if tambahan:
        isi.update(tambahan)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(isi, f, ensure_ascii=False)
    return path

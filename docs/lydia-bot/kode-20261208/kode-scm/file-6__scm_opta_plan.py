#!/usr/bin/env python3
"""scm_opta_plan.py — Ambil PLAN R3MMP bulanan dari database OPTA via Metabase.

Kontrak (permintaan Andre 28 Nov 2026, revisi Bagian 1):
  * Plan YTD HARUS dari OPTA/R3MMP lewat https://metabase.beraucoal.co.id
  * Data R3MMP berbasis BULANAN  →  prorata harian = plan_bulanan / jumlah_hari
  * Plan MTD = plan_harian × hari_aktual ; Plan YTD = Σ plan bulanan + MTD
  * JANGAN pakai aktual sebagai pengganti plan. Kalau data tidak ada →
    kembalikan None + alasan, dan pemanggil WAJIB menampilkan itu apa adanya.

Kredensial (jangan hardcode, jangan tanya lewat chat):
  1. env: METABASE_URL, lalu salah satu:
       - METABASE_API_KEY                      (header X-API-KEY)  ← disarankan
       - METABASE_USER + METABASE_PASS         (POST /api/session)
  2. file /root/.hermes/state/metabase_creds.json  (mode 0600), isi:
       {"url": "...", "api_key": "..."}  atau  {"url": "...", "username": "...", "password": "..."}

Sumber angka (dicari otomatis, tidak ditebak):
  1. Kalau ada env/file METABASE_R3MMP_CARD_ID → query kartu itu (hasil JSON-nya
     dipetakan ke kolom site/bulan/nilai).
  2. Kalau tidak → cari database + tabel yang namanya memuat R3MMP, lalu baca
     kolom yang bisa dipetakan ke (site, bulan, plan).
  Semua hasil ditulis ke cache harian /root/.hermes/state/opta_r3mmp_<tahun>.json
  supaya laporan 07:45 & 08:00 tidak menembak Metabase dua kali.

Pemakaian:
    from scm_opta_plan import load_plan
    p = load_plan(2026)          # -> PlanR3MMP | None
    if p is None:                # p.reason menjelaskan kenapa
        ...
    p.daily('LMO', 11)           # plan harian bulan Nov (ton)
    p.mtd('LMO', 11, 27)         # plan MTD s.d. tgl 27 (ton)
    p.ytd('LMO', 11, 27)         # plan YTD (ton)
"""
from __future__ import annotations

import calendar
import datetime
import json
import os
import re
import urllib.error
import urllib.request

STATE_DIR = "/root/.hermes/state"
CREDS_FILE = os.path.join(STATE_DIR, "metabase_creds.json")
CACHE_TTL_H = 12

SITES = ["LMO", "BMO 1&2", "BMO3", "SMO", "GMO"]
# varian penulisan nama site di database OPTA (dinormalisasi ke SITES)
SITE_ALIAS = {
    "lmo": "LMO",
    "bmo": "BMO 1&2", "bmo1": "BMO 1&2", "bmo2": "BMO 1&2",
    "bmo 1": "BMO 1&2", "bmo 2": "BMO 1&2", "bmo1&2": "BMO 1&2",
    "bmo 1&2": "BMO 1&2", "bmo12": "BMO 1&2",
    "bmo3": "BMO3",
    "smo": "SMO",
    "gmo": "GMO",
}


def _norm_site(v) -> str | None:
    if v is None:
        return None
    k = re.sub(r"\s+", " ", str(v).strip().lower())
    k = k.replace("_", " ").replace("-", " ").replace("  ", " ")
    if k in SITE_ALIAS:
        return SITE_ALIAS[k]
    k2 = k.replace(" ", "")
    return SITE_ALIAS.get(k2)


def _creds() -> tuple[dict | None, str]:
    """Kembalikan (creds, alasan_gagal)."""
    url = os.environ.get("METABASE_URL", "").strip()
    api_key = os.environ.get("METABASE_API_KEY", "").strip()
    user = os.environ.get("METABASE_USER", "").strip()
    pw = os.environ.get("METABASE_PASS", "").strip()
    if api_key or (user and pw):
        return ({"url": url or "https://metabase.beraucoal.co.id",
                 "api_key": api_key, "username": user, "password": pw}, "")

    if os.path.isfile(CREDS_FILE):
        try:
            with open(CREDS_FILE, encoding="utf-8") as f:
                d = json.load(f)
            d.setdefault("url", "https://metabase.beraucoal.co.id")
            if d.get("api_key") or (d.get("username") and d.get("password")):
                return d, ""
            return None, f"{CREDS_FILE} ada tapi tidak memuat api_key/username+password"
        except Exception as e:
            return None, f"{CREDS_FILE} tidak terbaca: {e}"

    return None, (
        "kredensial Metabase belum ada (env METABASE_API_KEY / METABASE_USER+PASS, "
        f"atau {CREDS_FILE})")


class Metabase:
    def __init__(self, creds: dict):
        self.url = creds["url"].rstrip("/")
        self._api_key = creds.get("api_key") or ""
        self._user = creds.get("username") or ""
        self._pass = creds.get("password") or ""
        self._session = None

    def _headers(self) -> dict:
        h = {"Content-Type": "application/json"}
        if self._api_key:
            h["X-API-KEY"] = self._api_key
        elif self._session:
            h["X-Metabase-Session"] = self._session
        return h

    def _req(self, path: str, method="GET", payload=None, timeout=45):
        data = json.dumps(payload).encode() if payload is not None else None
        req = urllib.request.Request(self.url + path, data=data,
                                     headers=self._headers(), method=method)
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read().decode("utf-8", "replace")
        return json.loads(body) if body.strip() else None

    def login(self):
        if self._api_key:
            return
        d = self._req("/api/session", "POST",
                      {"username": self._user, "password": self._pass})
        if not d or "id" not in d:
            raise RuntimeError("login Metabase tidak mengembalikan session id")
        self._session = d["id"]

    def dataset(self, sql: str):
        """Native SQL → list of dict per baris."""
        d = self._req("/api/dataset", "POST", {
            "database": self._db_id, "type": "native",
            "native": {"query": sql, "template-tags": {}},
        }, timeout=90)
        if not d:
            return []
        if d.get("status") == "failed":
            raise RuntimeError(f"query gagal: {d.get('error')}")
        cols = [c.get("name") for c in (d.get("data", {}).get("cols") or [])]
        return [dict(zip(cols, row)) for row in (d.get("data", {}).get("rows") or [])]

    def dataset_full(self, sql: str):
        """/api/dataset/json — TANPA batas 2.000 baris.

        `/api/dataset` memotong hasil di 2.000 baris DAN tidak melaporkan
        pemotongan itu sebagai error, sehingga agregat bisa tampak "benar"
        padahal kurang baris. Untuk query yang jumlah barisnya tidak bisa
        dipastikan kecil, pakai jalur ini.
        """
        d = self._req("/api/dataset/json", "POST", {
            "database": self._db_id,
            "query": {"database": self._db_id, "type": "native",
                      "native": {"query": sql, "template-tags": {}}},
        }, timeout=180)
        return d or []


def _cache_path(year: int, kind: str = "cg") -> str:
    suffix = "" if kind == "cg" else f"_{kind}"
    return os.path.join(STATE_DIR, f"opta_r3mmp_{year}{suffix}.json")


def _read_cache(year: int, kind: str = "cg"):
    p = _cache_path(year, kind)
    if not os.path.isfile(p):
        return None
    try:
        age = (datetime.datetime.now().timestamp() - os.path.getmtime(p)) / 3600.0
        if age > CACHE_TTL_H:
            return None
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        data = d.get("data") or {}
        # JSON menyimpan kunci dict sebagai STRING; kembalikan bulan ke int,
        # kalau tidak `month(s, 11)` tidak pernah ketemu (kuncinya "11").
        m2 = {}
        for site, months in (data.get("monthly") or {}).items():
            m2[site] = {}
            for k, v in months.items():
                try:
                    m2[site][int(k)] = v
                except (TypeError, ValueError):
                    continue
        data["monthly"] = m2
        return data
    except Exception:
        return None


def _write_cache(year: int, data: dict, kind: str = "cg"):
    try:
        os.makedirs(STATE_DIR, exist_ok=True)
        with open(_cache_path(year, kind), "w", encoding="utf-8") as f:
            json.dump({"fetched": datetime.datetime.now().isoformat(timespec="seconds"),
                       "year": year, "data": data}, f, indent=1)
        os.chmod(_cache_path(year, kind), 0o600)
    except Exception:
        pass


class PlanR3MMP:
    """Plan bulanan R3MMP + turunannya (harian prorata, MTD, YTD)."""

    def __init__(self, monthly: dict, source: str):
        # monthly: {site: {bulan(1..12): ton}}
        self.monthly = monthly
        self.source = source

    def month(self, site: str, m: int) -> float | None:
        v = self.monthly.get(site, {}).get(m)
        return float(v) if v is not None else None

    def daily(self, site: str, m: int, year: int = 2026) -> float | None:
        v = self.month(site, m)
        if v is None:
            return None
        return v / calendar.monthrange(year, m)[1]

    def mtd(self, site: str, m: int, day: int, year: int = 2026) -> float | None:
        d = self.daily(site, m, year)
        return None if d is None else d * day

    def ytd(self, site: str, m: int, day: int, year: int = 2026) -> float | None:
        """Σ plan bulanan Jan..(m-1) + plan MTD bulan m. None kalau ada bulan
        yang kosong — JANGAN menambal dengan nol/aktual."""
        total = 0.0
        for mm in range(1, m):
            v = self.month(site, mm)
            if v is None:
                return None
            total += v
        mt = self.mtd(site, m, day, year)
        if mt is None:
            return None
        return total + mt

    def missing(self, m_from: int = 1, m_to: int = 12) -> list:
        out = []
        for s in SITES:
            gap = [mm for mm in range(m_from, m_to + 1) if self.month(s, mm) is None]
            if gap:
                out.append((s, gap))
        return out


# --------------------------------------------------------------- discovery
def _find_r3mmp(mb: Metabase, year: int) -> tuple[dict, str] | None:
    """Cari database + tabel yang memuat R3MMP, lalu baca plan bulanannya."""
    dbs = mb._req("/api/database") or {}
    cands = dbs.get("data") or dbs.get("databases") or []
    for db in cands:
        dbid = db.get("id")
        if dbid is None:
            continue
        if db.get("is_sample"):
            continue
        try:
            meta = mb._req(f"/api/database/{dbid}/metadata") or {}
        except Exception:
            continue
        for t in (meta.get("tables") or []):
            tname = (t.get("name") or "") + " " + (t.get("display_name") or "")
            if not re.search(r"r3mmp|r3_mmp|rencana", tname, re.I):
                continue
            # pilih kolom yang bisa dipetakan
            cols = [c.get("name") for c in (t.get("fields") or [])]
            low = {c.lower(): c for c in cols if c}
            c_site = next((low[k] for k in low if re.search(r"\bsite\b|site_?name|lokasi|pit", k)), None)
            c_mon = next((low[k] for k in low if re.search(r"\bmonth\b|bulan|\bperiode|period", k)), None)
            c_val = next((low[k] for k in low if re.search(r"plan|target|r3mmp|ton|qty|volume|value", k)), None)
            c_year = next((low[k] for k in low if re.search(r"\byear\b|tahun", k)), None)
            if not (c_site and c_mon and c_val):
                continue
            mb._db_id = dbid
            sch = t.get("schema") or ""
            full = f'{sch}."{t["name"]}"' if sch else f'"{t["name"]}"'
            where = [f"{c_mon} IS NOT NULL"]
            if c_year:
                where.append(f"{c_year} = {year}")
            sql = (f'SELECT {c_site} AS site, {c_mon} AS mon, SUM({c_val}) AS plan '
                   f'FROM {full} WHERE {" AND ".join(where)} '
                   f'GROUP BY 1,2 ORDER BY 1,2')
            rows = mb.dataset(sql)
            monthly: dict = {}
            for r in rows:
                s = _norm_site(r.get("site"))
                if not s:
                    continue
                raw = r.get("mon")
                m = None
                if isinstance(raw, (int, float)):
                    m = int(raw)
                else:
                    txt = str(raw)
                    mo = re.match(r"^\s*(\d{4})-(\d{1,2})", txt)
                    if mo:
                        m = int(mo.group(2))
                    else:
                        for i, nm in enumerate(MONTH_EN, start=1):
                            if nm.lower() in txt.lower():
                                m = i
                                break
                if not m or not (1 <= m <= 12):
                    continue
                try:
                    monthly.setdefault(s, {})[m] = float(r.get("plan") or 0)
                except Exception:
                    continue
            if monthly:
                return monthly, f"metabase: {db.get('name')}.{t['name']}"
    return None


MONTH_EN = ["jan", "feb", "mar", "apr", "may", "jun",
            "jul", "aug", "sep", "oct", "nov", "dec"]

# Bulan di OPTA disimpan sebagai NAMA Indonesia, bukan nomor.
MONTH_ID = ["Januari", "Februari", "Maret", "April", "Mei", "Juni",
            "Juli", "Agustus", "September", "Oktober", "November", "Desember"]

DB_OLAP_OPTA = 15   # database Metabase "OLAP OPTA"

# --------------------------------------------------- R3MMP plan produksi
# KEPUTUSAN USER 29 Nov 2026 (Opsi C): plan YTD Coal Getting memakai
# R3MMP parameter 5 + 6 (Volume Pit to CPP + Volume ROM to CPP).
#
# Kenapa bukan view `view_plan_coal_2026_new`:
#   * Ia SUM(p5+p6) MENTAH tanpa dedupe. Tabel detail menyimpan banyak versi
#     per baris (send_count 0/1/2, updated_at berbeda) DAN tabel transaksi
#     juga punya banyak versi baris untuk transaction_id yang sama. SUM mentah
#     membengkak ~1,5–2x.
#   * Ia menyaring `status <> 'Draft'` tapi tetap menjumlah semua versi.
#
# Aturan dedupe yang BENAR (diuji 29 Nov 2026):
#   1. PARTITION BY (transaction_id, parameter_id, periode_bulan)
#      → ambil send_count terbesar, lalu updated_at terbaru, lalu detail_id
#        terbesar. Ini memilih satu baris final per transaksi per bulan.
#      JANGAN partition lintas transaksi: tiap kontraktor punya transaksi
#      sendiri (BUMA/FAD/MTN/KDC/PAMA/BAR) dan semuanya baris SAH.
#   2. SUM antar transaksi dalam satu site — itu memang penjumlahan kontraktor.
#   3. KECUALIKAN site_id = 1 (All Site): itu total korporat, kalau ikut
#      dijumlah hasilnya dobel.
#   4. Parameter 3 (Volume Coal Getting) TIDAK dipakai: untuk R3MMP isinya nol
#      seluruhnya. Hanya Budget/Commitment/Improvement/RKAB yang berisi.
#
# Verifikasi silang: total 2026 hasil aturan ini = 32,42 Mt, sementara outlook
# Coal Getting di sheet "Simulasi supply chain harian 2026" = 32,39 Mt
# (selisih 0,08%). Watchlist: kalau selisihnya melebar >2%, curigai kontraktor
# baru yang pit-nya subset kontraktor lain (mis. MTN_PIT di LMO).
R3MMP_SQL = """
WITH ranked AS (
  SELECT t.transaction_id, t.site_id, s.name AS site,
         d.parameter_id, d.periode_bulan, d.nilai,
         ROW_NUMBER() OVER (
           PARTITION BY t.transaction_id, d.parameter_id, d.periode_bulan
           ORDER BY d.send_count DESC, d.updated_at DESC, d.detail_id DESC) rn
  FROM optadb_live.transaction_detail_data_planning d
  JOIN optadb_live.transaction_data_planning t
         ON t.transaction_id = d.transaction_id
  JOIN optadb_live.opta_m_sites s ON s.id = t.site_id
  WHERE t.type_id = 7                       -- R3MMP
    AND d.periode_tahun = {year}
    AND d.parameter_id IN (5, 6)            -- Pit to CPP + ROM to CPP
    AND t.site_id <> 1                      -- All Site = total, jangan dijumlah
)
SELECT site, periode_bulan AS bln, SUM(nilai) AS ton
FROM ranked WHERE rn = 1
GROUP BY 1, 2
"""

# Plan R3MMP Coal Barging (parameter 9). Struktur & dedupe sama dengan CG;
# bedanya hanya parameter. Barging di OPTA hanya diisi kontraktor BC, dan site
# "BMO 1 & 2" sudah berupa satu site (bukan BMO 1 + BMO 2 terpisah) — makanya
# OPTA_SITE_MAP tetap dipakai, ia sudah memetakan "BMO 1 & 2" -> "BMO 1&2"
# lewat normalisasi di bawah.
R3MMP_BARG_SQL = """
WITH ranked AS (
  SELECT t.transaction_id, t.site_id, s.name AS site,
         d.parameter_id, d.periode_bulan, d.nilai,
         ROW_NUMBER() OVER (
           PARTITION BY t.transaction_id, d.parameter_id, d.periode_bulan
           ORDER BY d.send_count DESC, d.updated_at DESC, d.detail_id DESC) rn
  FROM optadb_live.transaction_detail_data_planning d
  JOIN optadb_live.transaction_data_planning t
         ON t.transaction_id = d.transaction_id
  JOIN optadb_live.opta_m_sites s ON s.id = t.site_id
  WHERE t.type_id = 7                       -- R3MMP
    AND d.periode_tahun = {year}
    AND d.parameter_id = 9                  -- Coal Barging
    AND t.site_id <> 1                      -- All Site = total
)
SELECT site, periode_bulan AS bln, SUM(nilai) AS ton
FROM ranked WHERE rn = 1
GROUP BY 1, 2
"""

# site OPTA -> label laporan (BMO 1 & BMO 2 digabung jadi "BMO 1&2")
OPTA_SITE_MAP = {
    "LMO": "LMO",
    "BMO 1": "BMO 1&2",
    "BMO 2": "BMO 1&2",
    "BMO 1 & 2": "BMO 1&2",   # barging memakai site gabungan ini
    "BMO 3": "BMO3",
    "SMO": "SMO",
    "GMO": "GMO",
}


def _pivot_metabase(rows, src: str) -> tuple[dict, str]:
    """Baris (site, bln, ton) → {site: {bulan: ton}}; bulan bolong = None."""
    monthly: dict = {}
    seen_months: dict = {}
    for r in rows:
        site_raw = (r.get("site") or "").strip()
        site = OPTA_SITE_MAP.get(site_raw)
        if not site:
            continue          # "All Site" / site lain yang tidak dilaporkan
        bln = str(r.get("bln") or "").strip()
        try:
            m = MONTH_ID.index(bln) + 1
        except ValueError:
            continue
        val = r.get("ton")
        if val is None:
            continue
        monthly.setdefault(site, {})[m] = monthly.get(site, {}).get(m, 0.0) + float(val)
        seen_months.setdefault(site, set()).add(m)

    if not monthly:
        return {}, ""

    # bulan yang bolong sama sekali dianggap TIDAK ADA (jangan ditambal 0)
    for s in SITES:
        got = seen_months.get(s, set())
        for m in range(1, 13):
            if m not in got:
                monthly.setdefault(s, {})[m] = None
    return monthly, src


def _plan_from_opta(mb: Metabase, year: int) -> tuple[dict, str]:
    """Plan R3MMP Coal Getting (p5+p6) bulanan per site dari OLAP OPTA."""
    mb._db_id = DB_OLAP_OPTA
    return _pivot_metabase(
        mb.dataset(R3MMP_SQL.format(year=year)),
        "OPTA R3MMP parameter 5+6 (Pit to CPP + ROM to CPP), "
        "dedupe per transaksi/bulan, tanpa All Site")


def _plan_barging_from_opta(mb: Metabase, year: int) -> tuple[dict, str]:
    """Plan R3MMP Coal Barging (parameter 9) bulanan per site dari OLAP OPTA."""
    mb._db_id = DB_OLAP_OPTA
    return _pivot_metabase(
        mb.dataset(R3MMP_BARG_SQL.format(year=year)),
        "OPTA R3MMP parameter 9 (Coal Barging), "
        "dedupe per transaksi/bulan, tanpa All Site")


def load_plan(year: int = 2026, use_cache: bool = True) -> tuple[PlanR3MMP | None, str]:
    """Kembalikan (PlanR3MMP | None, alasan). None = data tidak tersedia."""
    if use_cache:
        cached = _read_cache(year)
        if cached:
            return PlanR3MMP(cached["monthly"], cached.get("source", "cache")), ""

    creds, why = _creds()
    if not creds:
        return None, why

    try:
        mb = Metabase(creds)
        mb.login()
    except urllib.error.HTTPError as e:
        return None, f"login Metabase ditolak (HTTP {e.code})"
    except Exception as e:
        return None, f"tidak bisa terhubung ke Metabase: {e}"

    card_id = os.environ.get("METABASE_R3MMP_CARD_ID", "").strip()
    try:
        # Jalur utama: query langsung OLAP OPTA (p5+p6, dedupe transaksi).
        monthly, src = _plan_from_opta(mb, year)
        if monthly:
            _write_cache(year, {"monthly": monthly, "source": src})
            return PlanR3MMP(monthly, src), ""
        if card_id:
            mb._db_id = None
            res = mb._req(f"/api/card/{card_id}/query", "POST", {})
            cols = [c.get("name") for c in (res.get("data", {}).get("cols") or [])]
            rows = [dict(zip(cols, r)) for r in (res.get("data", {}).get("rows") or [])]
            monthly, src = _rows_to_monthly(rows), f"metabase card {card_id}"
        else:
            found = _find_r3mmp(mb, year)
            if not found:
                return None, ("terhubung ke Metabase, tapi tabel/kolom R3MMP tidak "
                              "ditemukan otomatis — set METABASE_R3MMP_CARD_ID")
            monthly, src = found
    except Exception as e:
        return None, f"query R3MMP gagal: {e}"

    if not monthly:
        return None, "query jalan tapi tidak ada angka plan R3MMP"

    _write_cache(year, {"monthly": monthly, "source": src})
    return PlanR3MMP(monthly, src), ""


def _rows_to_monthly(rows) -> dict:
    """Petakan hasil kartu Metabase (site, bulan, plan) → {site: {bulan: ton}}."""
    monthly: dict = {}
    for r in rows:
        s = _norm_site(r.get("site") or r.get("SITE") or r.get("Site"))
        raw = r.get("mon") or r.get("bulan") or r.get("month") or r.get("MONTH")
        val = r.get("plan") or r.get("PLAN") or r.get("Plan")
        if not s or val is None:
            continue
        m = None
        if isinstance(raw, (int, float)):
            m = int(raw)
        else:
            mo = re.match(r"^\s*(\d{4})-(\d{1,2})", str(raw))
            if mo:
                m = int(mo.group(2))
            else:
                for i, nm in enumerate(MONTH_EN, start=1):
                    if nm in str(raw).lower():
                        m = i
                        break
        if m and 1 <= m <= 12:
            try:
                monthly.setdefault(s, {})[m] = float(val)
            except Exception:
                pass
    return monthly


def load_barging_plan(year: int = 2026,
                      use_cache: bool = True) -> tuple[PlanR3MMP | None, str]:
    """Plan R3MMP Coal Barging bulanan per site (parameter 9).

    Dipakai blok 6 Bagian 1: plan harian = plan bulanan / jumlah hari bulan.
    """
    if use_cache:
        cached = _read_cache(year, "barg")
        if cached:
            return PlanR3MMP(cached["monthly"], cached.get("source", "cache")), ""

    creds, why = _creds()
    if not creds:
        return None, why
    try:
        mb = Metabase(creds)
        mb.login()
    except urllib.error.HTTPError as e:
        return None, f"login Metabase ditolak (HTTP {e.code})"
    except Exception as e:
        return None, f"tidak bisa terhubung ke Metabase: {e}"

    try:
        monthly, src = _plan_barging_from_opta(mb, year)
    except Exception as e:
        return None, f"query barging R3MMP gagal: {e}"

    if not monthly:
        return None, "query jalan tapi tidak ada angka plan Coal Barging R3MMP"

    _write_cache(year, {"monthly": monthly, "source": src}, "barg")
    return PlanR3MMP(monthly, src), ""


if __name__ == "__main__":
    p, why = load_plan(2026, use_cache=False)
    if p is None:
        print("TIDAK TERSEDIA:", why)
        raise SystemExit(2)
    print("sumber:", p.source)
    for s in SITES:
        print(f"{s:9}", {m: round(p.month(s, m) or 0) for m in range(1, 13)})

#!/usr/bin/env python3
"""
Monitoring Coal Supply Chain 2026 — generator pesan harian.

SUMBER (tidak ada angka karangan):
  Bagian 1,2,3 : Google Sheets "Simulasi supply chain harian 2026"
                 tab "Skenario 0" (harian) + tab "Plan" (RTC/PTC bulanan)
  Bagian 4     : ClickUp — 25 task PINNED (11 contoh Andre + 14 urgent, keputusan 27 Nov 2026)

Kalau sel sumber kosong -> baris tidak ditampilkan (tidak diisi 0).
"""
import sys, os, json, calendar, datetime, zoneinfo

sys.path.insert(0, '/root/.hermes/scripts')
import gcreds
import scm_env
from scm_opta_plan import load_plan, load_barging_plan

SHEET_ID = "1FcbzjAWYETLT72RGZY4OZfhnRVrt-NWdAoL852jDUJQ"
TAB = "Skenario 0"
XL_BASE = datetime.date(1899, 12, 30)

CLICKUP_KEY = None


def _clickup_key():
    """Key ClickUp dari environment/.env, wajib ada.

    Dulu ada nilai cadangan tertanam di sini. Itu berbahaya: kalau key dicabut
    atau diganti, laporan tetap "jalan" dengan key mati dan gagal secara tidak
    jelas. Sekarang kosong -> RuntimeError dengan pesan yang menyebut nama
    variabel (tanpa nilainya).
    """
    global CLICKUP_KEY
    if CLICKUP_KEY:
        return CLICKUP_KEY
    try:
        import scm_env
    except Exception:
        scm_env = None
    if scm_env is not None:
        CLICKUP_KEY = scm_env.require("CLICKUP_API")
        return CLICKUP_KEY
    _v = (os.environ.get("CLICKUP_API") or "").strip()
    if not _v:
        raise RuntimeError(
            "CLICKUP_API tidak diset. Isi di /root/.hermes/.env "
            "(format: CLICKUP_API=<nilai>) atau ekspor sebagai environment "
            "variable.")
    CLICKUP_KEY = _v
    return CLICKUP_KEY

# Mode Bagian 4: 'pinned' (11 task persis contoh) atau 'parent' (default) —
# 'parent' = 11 pinned + parent/top-level dari task urgent lain, TANPA subtask.
CLICKUP_MODE = os.environ.get("SCM_CLICKUP_MODE", "parent")

# --- task critical PINNED (ID eksplisit, bukan auto-filter) ------------------
# 11 task = persis contoh Andre. Bagian 4 mengambil PINNED + parent dari task
# urgent lain lewat clickup_source.load(); daftar ini juga menjadi fallback
# bila clickup_source tidak bisa dipakai.
PINNED = [
    "86ewcv870",  # PPN: Land Acquisition (1.2 Mio Ton 2026)
    "86exk96p4",  # PPKH 10.3 Area PNPS
    "86exrvkkk",  # Release PPKH 8.5
    "86exmk3cj",  # Approval AMDAL GMO
    "86ewa9e3c",  # Finishing Pit S2 mining (finish 2026)
    "86exd1868",  # [AMDAL] add GMO
    "86expnupz",  # Finishing Pit C2HU (B06-B17)
    "z9dbb3jdqr", # Kebutuhan Manpower MTL (Double Trailer)
    "86exd0maq",  # [DELH] Road Divers GMO
    "86ex1utdz",  # Road to 12.5 Mio Ton Coal Hauling Bin 8
    "86exmk5nm",  # Road DIversion Permit
]

# 11 task asli (persis contoh Andre) — dipakai untuk menandai mana tambahan
PINNED_BASE = set(PINNED[:11])

# konstanta dashboard resmi (Stock on Barge End Sep 2026) — bukan dari sheet
FLOATING_STOCK = {'LMO': 27930, 'BMO 1&2': 124721, 'SMO': 26576, 'GMO': 73861, 'BMO3': 30982}

# urutan tampil mengikuti contoh
SITES = ['LMO', 'BMO 1&2', 'BMO3', 'SMO', 'GMO']

# label laporan -> nama site di OPTA (dipakai fallback CG parameter 3).
# Beda dengan O.OPTA_SITE_MAP yang melebur "BMO 1"+"BMO 2" jadi satu label:
# di sini nama OPTA dipakai APA ADANYA supaya BMO 1 dan BMO 2 tidak tertukar.
# "BMO 1&2" sengaja TIDAK dipetakan ke satu nama: nilainya = BMO 1 + BMO 2
# (+ 'BMO 1 & 2' bila ada), dijumlah di _cg_p3_site().
OPTA_SITE = {"LMO": "LMO", "BMO3": "BMO 3", "SMO": "SMO", "GMO": "GMO"}

# Komposisi site OPTA untuk label gabungan "BMO 1&2". Site 'BMO 1 & 2' memang
# ada di opta_m_sites dan punya nilai historis (s.d. 2024), tapi tidak pernah
# muncul bersamaan dengan BMO 1/BMO 2 di 2025-2026. Dijumlah kondisional:
# hanya site yang nilainya ada yang dihitung, jadi tidak mungkin dobel.
OPTA_BMO12 = ('BMO 1', 'BMO 2', 'BMO 1 & 2')

# Site yang aktual hariannya boleh diambil dari OPTA parameter 3 bila tidak ada
# angka dari jalur (a). p3 TIDAK PERNAH menimpa audit_cg / audit_cg_bmo — kedua
# audit itu jalan lebih dulu dan hasilnya dipakai apa adanya.
#   LMO/SMO/GMO : tidak punya audit CG, jadi p3 satu-satunya jalur OPTA.
#   BMO 1&2     : p3 = p5+p6 persis (24 Nov-2 Des), dipakai hanya bila audit
#                 tidak menghasilkan angka.
#   BMO3        : idem; audit_cg (p5+p6) tetap prioritas.
CG_P3_FALLBACK = ('LMO', 'SMO', 'GMO', 'BMO 1&2', 'BMO3')

# --- baris "Skenario 0" (dibaca per LABEL, bukan offset buta) ---------------
CG_CUM   = {'LMO': 15, 'BMO 1&2': 16, 'SMO': 17, 'GMO': 18, 'BMO3': 19}
CG_CUM_D = {'LMO': 3,  'BMO 1&2': 4,  'SMO': 5,  'GMO': 6,  'BMO3': 7}   # CG HARIAN
BARG_CUM = {'LMO': 34, 'BMO 1&2': 35, 'SMO': 36, 'GMO': 37, 'BMO3': 38}
BARG_DAY = {'LMO': 27, 'BMO 1&2': 28, 'SMO': 29, 'GMO': 30, 'BMO3': 31}
CPP      = {'LMO': 41, 'BMO 1&2': 42, 'SMO': 43, 'GMO': 44, 'BMO3': 45}
SUARAN   = 46
CPP_TOT  = 40
PITROM     = {'LMO': 77, 'BMO 1&2': 78, 'SMO': 79, 'GMO': 80, 'BMO3': 81}
PITROM_TOT = 76
CAP_PITROM = {'LMO': 85, 'BMO 1&2': 86, 'SMO': 87, 'GMO': 88, 'BMO3': 89}

# Ambang peringatan dini kapasitas ("mendekati penuh"), dalam persen.
# Satu konstanta supaya mudah diubah: naikkan bila peringatan terlalu sering,
# turunkan bila ingin peringatan lebih awal. Peringatan muncul pada
# `AMBANG_PENUH <= % < 100`; di atas 100% sudah ditangani blok
# "Stock perlu diturunkan" sehingga tidak diulang.
AMBANG_PENUH = 90.0
# Batas "stock tipis" untuk blok "Stock perlu dinaikkan": CPP dianggap kurang
# bila hanya menopang kurang dari N hari barging plan. 5 hari dipilih agar
# masih ada waktu menaikkan produksi sebelum barging berikutnya.
AMBANG_STOK_HARI = 5.0
CAP_CPP    = {'LMO': 93, 'BMO 1&2': 94, 'SMO': 95, 'GMO': 96, 'BMO3': 97}
CAP_SUARAN = 98
# plan bulanan = RTC + PTC (baris di tab Plan)
PLAN_RTC = {'LMO': 35, 'BMO 1&2': 36, 'SMO': 37, 'GMO': 38, 'BMO3': 39}
PLAN_PTC = {'LMO': 58, 'BMO 1&2': 59, 'SMO': 60, 'GMO': 61, 'BMO3': 62}
# baris REALISASI bulanan (Jan-Agu) di tab Plan — dipakai baseline plan YTD
PLAN_ACT = {'LMO': 3, 'BMO 1&2': 4, 'SMO': 5, 'GMO': 6, 'BMO3': 7}

MON = {1: 'Jan', 2: 'Feb', 3: 'Mar', 4: 'Apr', 5: 'Mei', 6: 'Jun',
       7: 'Jul', 8: 'Agu', 9: 'Sep', 10: 'Okt', 11: 'Nov', 12: 'Des'}


# ---------------------------------------------------------------- formatting
def num(x):
    try:
        v = float(x)
        return v
    except Exception:
        return None


def d2(v):
    """2 desimal, buang nol ekor, koma desimal. 44.90 -> '44,9'; 1.38 -> '1,38'."""
    s = f"{v:.2f}".rstrip('0').rstrip('.')
    return s.replace('.', ',')


def mt(v):
    """Mt 2 desimal tetap. 6.284 -> '6,28'."""
    return f"{v/1e6:.2f}".replace('.', ',')


def rnd(v):
    """bulat setengah menjauhi nol."""
    return int(v + 0.5) if v >= 0 else -int(-v + 0.5)


def k(v):
    """INPUT dalam ton, OUTPUT kton bulat (gaya contoh: '310', '662', '−13')."""
    if v is None:
        return None
    n = rnd(v / 1000.0)
    s = f"{abs(n):,}".replace(',', '.')
    return ('−' + s) if n < 0 else s


def k_signed(v):
    """INPUT ton -> '−21' / '+16,4' (bulat bila >= 10 kton, 1 desimal bila kecil)."""
    if v is None:
        return None
    n = v / 1000.0
    if abs(n) >= 10:
        s = f"{abs(n):.0f}"
    else:
        s = f"{abs(n):.1f}".rstrip('0').rstrip('.')
    s = s.replace('.', ',')
    return ('−' + s) if n < 0 else '+' + s


def k1s(v):
    """INPUT ton -> SELALU 1 desimal bertanda: '−6,5' / '+0,2'.

    Dipakai di BAGIAN 3 outlook barging. `k()` membulatkan ke kton bulat
    sementara total memakai `k_signed()` (1 desimal untuk nilai kecil), jadi
    satu baris bisa menulis '(−6 kton)' dan baris totalnya '(−6,5 kton)' —
    pembaca menyimpulkan salah hitung padahal sumbernya sama.
    """
    if v is None:
        return None
    s = f"{abs(v) / 1000.0:.1f}".replace('.', ',')
    return ('−' + s) if v < 0 else '+' + s


def hd(iso, with_year=False):
    y, m, d = int(iso[:4]), int(iso[5:7]), int(iso[8:10])
    return f"{d} {MON[m]} {y}" if with_year else f"{d} {MON[m]}"


# Alasan n/a yang BAKU. Satu kalimat per keadaan, dipakai sama persis di semua
# blok (Daily maupun MTD) supaya pembaca tidak menebak-nebak arti tiap kalimat.
NA_BELUM_KIRIM = "belum dikirim site ke OPTA"
NA_MENUNGGU_SYNC = "ada di OPTA, menunggu sync Sheet"
NA_TIDAK_WAJAR = "nilai OPTA tidak wajar"

BATAS_WAJAR = 1_000_000     # > ini mustahil untuk tonase harian satu site


def na_alasan(kode, site, nilai=None):
    """Kalimat baku alasan n/a. `kode`: 'a', 'b', atau 'c'.

    a = site belum kirim (tidak ada laporan, status 'Kosong', nilai kosong)
    b = sudah 'Terkirim' di OPTA tapi belum masuk Sheet, tanpa fallback
    c = nilai OPTA ditolak karena tidak wajar (> BATAS_WAJAR)
    """
    if kode == "a":
        return f"{site}: {NA_BELUM_KIRIM}"
    if kode == "b":
        return f"{site}: {NA_MENUNGGU_SYNC}"
    if kode == "c":
        return f"{site}: {NA_TIDAK_WAJAR} ({nilai:,.0f}), cek OPTA"
    raise ValueError(f"kode n/a tidak dikenal: {kode!r}")


# ---------------------------------------------------------------- data access
class Book:
    def __init__(self, grid, datecol, plan, sync, cg_last=None, sync_rows=None,
                 sync_ts=None, sheet_tz=None, sync_k1=None):
        self.g, self.dc, self.plan, self.sync = grid, datecol, plan, sync
        self.cg_last = cg_last          # date: data CG aktual terakhir di sheet
        self.sync_rows = sync_rows or []  # OPTA_sync_log mentah (deteksi plan palsu)
        self.sync_ts = sync_ts or sync   # waktu sync SEBENARNYA (dengan jam)
        self.sheet_tz = sheet_tz          # zona waktu spreadsheet (asal serial)
        self.sync_k1 = sync_k1            # isi OPTA_sync_log!K1 (teks siap cetak)
        self.dates = sorted(datecol)

    def at(self, row, date):
        i = self.dc.get(date)
        if i is None:
            return None
        return num(self.g[row - 1][i])

    def last_barging(self, site):
        last = None
        for d in self.dates:
            x = self.at(BARG_DAY[site], d)
            if x and x > 1:
                last = d
        return last

    def plan_month(self, site, month):
        idx = month  # kolom B=Jan(1) ... L=Nov(11), M=Des(12)
        rtc = num(self.plan[PLAN_RTC[site] - 1][idx]) or 0.0
        ptc = num(self.plan[PLAN_PTC[site] - 1][idx]) or 0.0
        return rtc + ptc


_BOOK_CACHE = {"t": 0.0, "book": None}
_BOOK_TTL = 120.0        # detik


def load_book(force=False):
    """Baca Sheet 'Skenario 0' sekali, lalu simpan di cache selama _BOOK_TTL.

    Kenapa perlu cache: kuota Google Sheets hanya 60 read/menit per user per
    proyek. Satu siklus laporan (generate + snapshot + gate) memanggil fungsi
    ini beberapa kali, dan saat tes beruntun kuota itu jebol (HTTP 429) —
    akibatnya gate fail-closed dan laporan yang sebenarnya lengkap ikut
    ditahan. Cache ini menyatukan pembacaan dalam satu siklus.

    Isi Sheet berubah paling cepat tiap beberapa menit (diisi Apps Script),
    jadi TTL 120 detik tidak menimbulkan risiko data basi berarti: stempel
    waktu "sync" di laporan tetap berasal dari sumbernya.

    `force=True` untuk memaksa baca ulang (mis. setelah perbaikan manual).
    """
    import time as _time
    now = _time.time()
    if (not force and _BOOK_CACHE["book"] is not None
            and now - _BOOK_CACHE["t"] < _BOOK_TTL):
        return _BOOK_CACHE["book"]
    svc = gcreds.get_service('sheets', 'v4')
    res = svc.spreadsheets().values().get(
        spreadsheetId=SHEET_ID, range=f"'{TAB}'!A1:CT140",
        valueRenderOption="UNFORMATTED_VALUE").execute()
    g = [list(r) + [''] * (98 - len(r)) for r in res.get('values', [])]
    while len(g) < 140:
        g.append([''] * 98)
    dc = {}
    for i, vv in enumerate(g[1]):
        n = num(vv)
        if n and 40000 < n < 60000:
            dc[(XL_BASE + datetime.timedelta(days=int(n))).isoformat()] = i

    res2 = svc.spreadsheets().values().get(
        spreadsheetId=SHEET_ID, range="'Plan'!A1:R110",
        valueRenderOption="UNFORMATTED_VALUE").execute()
    plan = [list(r) + [''] * (18 - len(r)) for r in res2.get('values', [])]
    while len(plan) < 110:
        plan.append([''] * 18)

    sync = None
    sync_ts = None          # waktu sync SEBENARNYA (tanggal + jam), bukan 00:00
    sync_k1 = None          # isi OPTA_sync_log!K1 apa adanya (teks siap cetak)
    sheet_tz = None
    # SUMBER UTAMA waktu sync = sel K1, ditulis proses sync setiap kali jalan
    # dengan format "2026-12-04 08:51:28 WITA". Sebelumnya footer memakai max
    # kolom H dari range H2:H400 — range itu memotong 129 baris terakhir
    # (528 baris total), sehingga footer mencetak sync 1 Des padahal log sudah
    # 4 Des. K1 tidak terpengaruh pemotongan itu dan jamnya sudah berlabel zona.
    try:
        res_k1 = svc.spreadsheets().values().get(
            spreadsheetId=SHEET_ID, range="'OPTA_sync_log'!K1",
            valueRenderOption="UNFORMATTED_VALUE").execute().get('values', [])
        if res_k1 and res_k1[0] and str(res_k1[0][0]).strip():
            sync_k1 = str(res_k1[0][0]).strip()
    except Exception:
        pass
    try:
        # Range penuh (bukan H2:H400) — dipakai sebagai cadangan bila K1 kosong.
        res3 = svc.spreadsheets().values().get(
            spreadsheetId=SHEET_ID, range="'OPTA_sync_log'!H2:H2000",
            valueRenderOption="UNFORMATTED_VALUE").execute()
        vals = [num(r[0]) for r in res3.get('values', []) if r and num(r[0])]
        if vals:
            # Serial tanggal jam Google Sheets: bagian bulat = tanggal,
            # pecahan = jam. Membuang pecahannya (seperti sebelumnya)
            # menghasilkan "00:00" yang BUKAN jam sync — itu cuma tanggal
            # tanpa jam, dan menyesatkan pembaca laporan.
            mx = max(vals)
            # Simpan sebagai DATETIME supaya pecahan jam tidak hilang.
            # XL_BASE adalah datetime.date; menambahkan timedelta pecahan
            # menghasilkan date (jam terpotong) -> itulah asal "00:00".
            base = datetime.datetime(XL_BASE.year, XL_BASE.month, XL_BASE.day)
            sync = (base + datetime.timedelta(days=mx)).date()
            sync_ts = base + datetime.timedelta(days=mx)
    except Exception:
        pass
    try:
        meta = svc.spreadsheets().get(
            spreadsheetId=SHEET_ID, fields="properties(timeZone)").execute()
        sheet_tz = meta.get("properties", {}).get("timeZone")
    except Exception:
        pass

    # --- tanggal terakhir CG punya data AKTUAL (bukan proyeksi formula) -------
    # CG cumulative = formula running-sum dari CG harian (RTC+PTC), dan CG harian
    # di masa depan juga terisi formula plan. Jadi "nilai terakhir" bukan penanda.
    # Penanda yang benar: tanggal terakhir yang ditulis ke dalam OPTA_sync_log
    # (hanya hari yang datanya benar-benar masuk yang dicatat di sana).
    cg_last = None
    sync_rows = []
    try:
        res4 = svc.spreadsheets().values().get(
            spreadsheetId=SHEET_ID, range="'OPTA_sync_log'!A2:H2000",
            valueRenderOption="UNFORMATTED_VALUE").execute().get('values', [])
        sync_rows = res4
        for r in res4:
            if len(r) < 5:
                continue
            sec = str(r[2]).strip() if len(r) > 2 else ''
            d = num(r[4]) if len(r) > 4 else None
            if sec in ('PTR', 'RTC', 'PTC') and d and 40000 < d < 60000:
                dd = (XL_BASE + datetime.timedelta(days=int(d))).isoformat()
                if cg_last is None or dd > cg_last:
                    cg_last = dd
    except Exception:
        pass
    _BOOK_CACHE["book"] = Book(g, dc, plan, sync, cg_last, sync_rows,
                               sync_ts, sheet_tz, sync_k1)
    _BOOK_CACHE["t"] = _time.time()
    return _BOOK_CACHE["book"]


# ---------------------------------------------------------------- ClickUp
def fetch_clickup():
    """Bagian 4 — delegasi ke clickup_source (satu sumber, mode bisa dipilih).

    SCM_CLICKUP_MODE=pinned        -> hanya 11 task persis contoh
    SCM_CLICKUP_MODE=pinned+urgent -> 11 pinned + task urgent lain (default)
    """
    try:
        sys.path.insert(0, '/root/.hermes/scripts')
        import clickup_source
        rows = clickup_source.load(CLICKUP_MODE)
        if rows:
            return rows
    except Exception as e:
        print(f"# clickup_source gagal ({e}); fallback ke fetch per-ID", file=sys.stderr)

    import urllib.request
    out = []
    for tid in PINNED:
        try:
            req = urllib.request.Request(
                f"https://api.clickup.com/api/v2/task/{tid}",
                headers={"Authorization": _clickup_key()})
            t = json.load(urllib.request.urlopen(req, timeout=45))
        except Exception as e:
            out.append({'_err': f"{tid}: {e}"})
            continue

        def field(name):
            for cf in t.get('custom_fields', []):
                if cf.get('name') != name:
                    continue
                v = cf.get('value')
                # PENTING: 0 itu nilai VALID (opsi pertama dropdown).
                if v is None or v == '' or v == []:
                    return None
                opts = cf.get('type_config', {}).get('options') or []
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    for o in opts:
                        try:
                            if int(o.get('orderindex')) == int(v):
                                return o.get('name')
                        except Exception:
                            pass
                    return v
                return v
            return None

        site = field('Site Operation')
        if site in ('BMO1', 'BMO2'):
            site = 'BMO 1&2'
        tail = str(site) if site else None
        if tail == 'All':
            tail = None
        out.append({
            'id': tid,
            'name': t['name'],
            'status': t['status']['status'],
            'due': (datetime.datetime.fromtimestamp(
                int(t['due_date']) / 1000,
                zoneinfo.ZoneInfo("Asia/Makassar")).date()
                if t.get('due_date') else None),
            'site': tail,
            'dic': field('DIC'),
        })
    return out


def clickup_lines(tasks, today):
    """Baris Bagian 4 — satu daftar rata, format sama seperti 11 poin contoh.

    Semua task diurutkan dengan aturan yang sama (overdue dulu, lalu in progress,
    lalu sisanya; di dalam kelompok urut due terdekat). Tidak ada sub-penanda
    'urgent lain' — bentuknya harus konsisten dengan contoh awal.
    """
    rows = []
    for t in tasks:
        if '_err' in t:
            continue
        due = t.get('due')
        if (due and due < today) or t['status'] == 'late':
            icon, rank = '⛔', 0
        elif t['status'] in ('on progress', 'in progress'):
            icon, rank = '⏳', 1
        else:
            icon, rank = '🗓️', 2
        parts = [t['name']]
        site, dic = t.get('site'), t.get('dic')
        if site:
            parts.append(str(site))
        # site & DIC identik (mis. "GMO · GMO") cukup ditulis sekali
        if dic and str(dic) != str(site or ''):
            parts.append(str(dic))
        parts.append(f"due {hd(due.isoformat())}" if due else "tanpa due")
        rows.append(((rank, due.toordinal() if due else 99999999),
                     f"{icon} " + ' · '.join(parts)))
    rows.sort(key=lambda r: r[0])
    return [l for _, l in rows]


# ---------------------------------------------------------------- message
LAST_NA_FINDINGS = []
# Jam sync terakhir yang benar-benar dibaca dari OPTA_sync_log!K1. Diekspos
# supaya penangkap hasil mentah (scm_rawlog) bisa menyimpannya bersama payload
# Metabase/ClickUp TANPA membangun ulang Book (baca Sheet lagi = kuota terbakar).
_LAST_K1 = None


# ---------------------------------------------------------------- OPTA aktual
# Verifikasi silang aktual harian ke OPTA (Metabase). Ini BUKAN sumber utama
# laporan (sumber tetap sheet) — hanya pembanding untuk membuktikan bahwa sel
# sheet benar-benar hasil sync, bukan plan atau copy-down.
VERIFY_OPTA = os.environ.get("SCM_VERIFY_OPTA", "1") != "0"
_OPTA_CACHE = {}


def load_opta_actual_barging(year, day):
    """{site: ton} Barging (parameter 9) untuk tanggal `day`, dari OPTA."""
    key = (year, day)
    if key in _OPTA_CACHE:
        return _OPTA_CACHE[key]
    out = {}
    try:
        import scm_opta_plan as O
        creds, err = O._creds()
        if not creds:
            raise RuntimeError(err or "kredensial tidak ada")
        mb = O.Metabase(creds)
        mb._db_id = O.DB_OLAP_OPTA
        sql = f"""
WITH ranked AS (
  SELECT t.site_id, t.periode, s.name AS site, d.nilai,
         ROW_NUMBER() OVER (PARTITION BY t.site_id, t.periode
           ORDER BY d.send_count DESC, d.updated_at DESC, d.detail_id DESC) rn
  FROM optadb_live.transaction_detail_data_actual d
  JOIN optadb_live.transaction_data_actual t ON t.transaction_id = d.transaction_id
  JOIN optadb_live.opta_m_sites s ON s.id = t.site_id
  WHERE t.periode = '{day}' AND d.parameter_id = 9 AND s.name <> 'All Site'
)
SELECT site, nilai FROM ranked WHERE rn = 1"""
        for r in mb.dataset(sql):
            v = r.get("nilai")
            if v is None:
                continue
            name = str(r.get("site") or "").strip()
            mapped = O.OPTA_SITE_MAP.get(name, name)
            out[mapped] = out.get(mapped, 0.0) + float(v)
    except Exception as e:
        # Gagal verifikasi JANGAN dianggap terverifikasi: kembalikan kosong
        # supaya sel jadi n/a, bukan lolos sebagai aktual.
        out = {}
        _OPTA_CACHE[key] = out
        _OPTA_CACHE[key + ("err",)] = str(e)
        return out
    _OPTA_CACHE[key] = out
    return out


def _last_sync_map(book, A):
    """{(section, site): tanggal_sync_terakhir <= A} dari OPTA_sync_log.

    Diekspos sebagai fungsi modul supaya pemeriksa kelengkapan (scm_snapshot)
    memakai peta yang SAMA dengan generator. Kalau keduanya punya logika
    sendiri-sendiri, gerbang bisa meloloskan sel yang oleh generator dianggap
    belum disync — persis jenis ketidakkonsistenan yang harus dicegah.

    PENTING: jangan menelan exception lalu mengembalikan {} — itu membuat
    "tidak ada yang tertinggal" palsu. Kegagalan parsing dilempar ke pemanggil.
    """
    out = {}
    rows = book.sync_rows or []
    if not rows:
        raise RuntimeError("OPTA_sync_log tidak terbaca (0 baris)")
    gagal = 0
    for sr in rows:
        try:
            key = (str(sr[2]).strip(), str(sr[3]).strip())
            d = XL_BASE + datetime.timedelta(days=int(float(sr[4])))
            iso = d.isoformat()
            if iso <= A and iso > out.get(key, ""):
                out[key] = iso
        except Exception:
            gagal += 1
            continue
    if not out:
        raise RuntimeError(f"peta sync kosong (0 pasangan terbaca, {gagal} gagal)")
    return out


def resolve_A(book, now=None):
    """Tanggal data aktual (A) — SATU-SATUNYA definisi, dipakai generator & gate.

    Kenapa harus satu fungsi: dulu generator memakai `A = max(H-1, cg_last)`
    sedangkan gate (`scm_pipeline._snapshot_for`) memakai `A = cg_last`. Saat
    sheet berhenti di 2 Des dan hari ini 4 Des, generator mencetak "s.d. 3 Des"
    sementara gate membandingkannya dengan "2 Des" -> cek 4 SELALU gagal
    padahal laporannya benar. Alarm palsu seperti itu membuat alarm yang benar
    ikut diabaikan.

    Aturan (kontrak user): A = H-1 WITA. `cg_last` hanya dipakai sebagai
    pengaman bila LEBIH BARU dari H-1 (kasus jam sheet beda zona) — jangan
    memotong data yang sudah ada.

    Return datetime.date.
    """
    now = now or datetime.datetime.now(
        __import__("zoneinfo").ZoneInfo("Asia/Makassar"))
    today = now.date()
    h1_dt = today - datetime.timedelta(days=1)
    act_thru = h1_dt
    if book is not None and getattr(book, "cg_last", None):
        try:
            _cl = datetime.date.fromisoformat(book.cg_last)
            if _cl > h1_dt:
                act_thru = _cl
        except Exception:
            act_thru = h1_dt
    # Jangan pakai tanggal yang tidak ada kolomnya di sheet.
    dc = getattr(book, "dc", None) or {}
    _guard = 0
    while act_thru.isoformat() not in dc and _guard < 30:
        act_thru -= datetime.timedelta(days=1)
        _guard += 1
    return act_thru


def build(book, tasks, now, clickup_err=None):
    today = now.date()
    as_of = today

    # A = H-1 (kemarin WITA) dengan pengaman cg_last — definisinya SATU, di
    # resolve_A(), supaya gate tidak menghitung A dengan rumus berbeda dan
    # memberi alarm palsu. Lihat docstring resolve_A untuk riwayat bug-nya.
    act_thru = resolve_A(book, now)
    A = act_thru.isoformat()

    y, m = act_thru.year, act_thru.month
    dim = calendar.monthrange(y, m)[1]
    act_day = act_thru.day
    sisa = dim - act_day

    L = []
    L.append(f"📊 *Monitoring Coal Supply Chain 2026 – All Site (As of {hd(as_of.isoformat(), True)})*")
    nxt = (act_thru + datetime.timedelta(days=1))
    end_y, end_m = nxt.year, nxt.month
    end_d = calendar.monthrange(end_y, end_m)[1]
    last = f"{end_d} {MON[end_m]}"
    if end_y != y:
        last = f"{end_d} {MON[end_m]} {end_y}"
    # KONTRAK H-1: laporan aktual harus s.d. kemarin (WITA). Kalau data sheet
    # belum sampai kemarin, JANGAN diam — pembaca harus tahu ini bukan data
    # periode yang diminta. Label tetap menyebut tanggal data sebenarnya
    # (tidak dipalsukan), ditambah penanda tertinggal berapa hari.
    _h1 = (as_of - datetime.timedelta(days=1)).isoformat()
    _tgl_akt = f"Aktual s.d. {hd(A)}"
    if A < _h1:
        try:
            _gap = (datetime.date.fromisoformat(_h1)
                    - datetime.date.fromisoformat(A)).days
        except Exception:
            _gap = None
        _tgl_akt = (f"Aktual s.d. {hd(A)} ⚠️ data H-1 belum masuk"
                    + (f" ({_gap} hari)" if _gap else ""))
    L.append(f"🗓️ _{_tgl_akt} · Plan R3MMP {hd(nxt.isoformat())}–{last}_")
    L.append("")
    L.append("📌 *BAGIAN 1 · ACHIEVEMENT PRODUKSI*")

    # ======================= SUMBER ANGKA (tidak ada karangan) ================
    # Sesuai kontrak revisi 29 Nov 2026:
    #   1. Coal Getting Daily & MTD  : Actual + Plan  -> Google Sheets
    #   2. Coal Hauling  Daily & MTD : Actual + Plan  -> Google Sheets
    #   3. Coal Barging  Daily & MTD : Actual + Plan  -> Google Sheets
    #   4. Coal Getting YTD          : Actual -> Google Sheets (CG kumulatif)
    #                                  Plan   -> Metabase, OPTA – R3MMP
    # Peta sel (semua terverifikasi, lihat references/bagian1-achievement.md):
    #   CG harian        Skenario 0!r3-7      CG kumulatif  Skenario 0!r15-19
    #   Hauling harian   Skenario 0!r11(11) BUMA r12 MTL
    #   Hauling kum      Skenario 0!r23 BUMA r24 MTL
    #   Barging harian   Skenario 0!r27-31    Barging kum   Skenario 0!r34-38
    #   Plan CG harian   Plan!RTC(r35-39)+PTC(r58-62), dibagi jumlah hari
    #   Plan Hauling     Plan!r50 BUMA, r51 MTL, dibagi jumlah hari
    #   Plan Barging     Plan!r74-78, dibagi jumlah hari
    # Plan YTD CG       Metabase R3MMP (scm_opta_plan) — TIDAK pernah diisi aktual
    def _pct(act, plan):
        return f"{act / plan * 100:.0f}%" if (plan and act is not None) else "n/a"

    def _shown(v, fmt):
        """Nilai balik dari angka yang BENAR-BENAR tercetak di pesan.

        Dipakai untuk menghitung persen supaya pembaca yang membagi angka
        cetak mendapat hasil yang sama. Mengembalikan None kalau tak terbaca.
        """
        if v is None:
            return None
        try:
            return float(str(fmt(v)).replace(".", "").replace(",", "."))
        except Exception:
            return v

    dim = calendar.monthrange(y, m)[1]
    prev_end = (datetime.date(y, m, 1) - datetime.timedelta(days=1)).isoformat()

    def _n1(v):
        """kton 1 desimal — nilai daily kecil (BMO3 0,7 kton) jangan dibulatkan
        jadi 1 dan menghapus informasinya."""
        return f"{v/1000:.1f}".replace('.', ',')

    # Plan Coal Barging: SUMBER BARU = R3MMP parameter 9 dari OPTA, prorata
    # harian. Tab `Plan` sheet tetap dipakai sebagai pembanding saja.
    barg_plan, barg_why = load_barging_plan(y)

    def _plan_barg_daily(s, mm):
        """Plan barging harian = plan bulanan R3MMP ÷ jumlah hari bulan itu."""
        if barg_plan is None:
            return None
        v = barg_plan.month(s, mm)
        if v is None:
            return None
        return v / calendar.monthrange(y, mm)[1]

    def _plan_daily_row(row, mm):
        """Plan harian = plan BULANAN baris `row` di tab Plan ÷ jumlah hari."""
        try:
            v = float(book.plan[row - 1][mm])
        except Exception:
            return None
        return v / calendar.monthrange(y, mm)[1]

    def _plan_cg_daily(s, mm):
        """Plan CG harian = (RTC + PTC) bulanan ÷ jumlah hari."""
        pm = book.plan_month(s, mm)
        return (pm / calendar.monthrange(y, mm)[1]) if pm else None

    HAUL_DAY = {"BUMA": 11, "MTL": 12}     # Skenario 0 — hauling BinSua harian
    HAUL_CUM = {"BUMA": 23, "MTL": 24}     # Skenario 0 — hauling kumulatif
    PLAN_HAUL = {"BUMA": 50, "MTL": 51}    # Plan — hauling bulanan
    # PENTING: urutan baris Barging di tab Plan adalah LMO, BMO, SMO, GMO, BMO3
    # (BUKAN urutan SITES). Jangan pakai 74+index — itu menukar GMO dengan BMO3
    # dan menghasilkan achievement 1469% (plan GMO terbaca plan BMO3).
    PLAN_BARG = {"LMO": 74, "BMO 1&2": 75, "SMO": 76, "GMO": 77, "BMO3": 78}

    # Setiap n/a yang benar-benar dicetak dicatat di sini supaya pipeline bisa
    # menolak pengiriman (aturan: n/a -> INCOMPLETE DATA). Jangan pernah
    # mengubah n/a jadi 0 atau menghapusnya agar laporan terlihat lengkap.
    NA_FINDINGS = []

    def _blok(no, judul, satuan, rows, fmt, catatan=None, tanda=None,
              kode=None, alasan_na=None):
        """rows = [(label, actual, plan)]; plan None -> tampil 'n/a'.
        actual None -> 'n/a' dan TIDAK dihitung sebagai 0 (sel belum disync).
        Kalau plan tidak tersedia, baris diringkas jadi aktual saja.

        `tanda` = {label: penanda} untuk menandai asal angka yang bukan dari
        sumber utama (mis. {"LMO": "(OPTA)"}). Ditulis setelah angka aktual
        supaya pembaca tahu angka itu belum dari Sheet.

        Redaksi rapat (tanpa titik dua, rasio tanpa spasi) karena batas 1 pesan
        WhatsApp = 4.096 unit UTF-16; laporan 6 bagian mepet ke batas itu."""
        tanda = tanda or {}
        kode = kode or {}
        alasan_na = alasan_na or {}
        L.append("")
        L.append(f"*{no}. {judul}* _{satuan}_")
        ta = 0.0
        tp = 0.0
        lengkap = True
        n_none = 0
        for lab, act, plan in rows:
            ta += act or 0.0
            if act is None:
                n_none += 1
            if plan is None or act is None:
                lengkap = False
            else:
                tp += plan
            a_txt = fmt(act) if act is not None else "n/a"
            _tag = f" {tanda[lab]}" if (act is not None and lab in tanda) else ""
            if act is None:
                # Catat dengan KODE ('a'/'b'/'c') supaya gate bisa membedakan
                # n/a yang wajar (site belum kirim / menunggu sync) dari yang
                # benar-benar salah (nilai OPTA tidak wajar). Tanpa kode, gate
                # menganggap semua n/a = gagal dan sesi 07:45 selalu merah.
                NA_FINDINGS.append({"blok": f"{no}. {judul}", "site": lab,
                                    "field": "actual",
                                    "kode": kode.get(lab, "b"),
                                    "alasan": (alasan_na.get(lab)
                                               or f"{lab}: {NA_MENUNGGU_SYNC}"),
                                    "sumber": "Google Sheets / OPTA"})
            if plan is None:
                NA_FINDINGS.append({"blok": f"{no}. {judul}", "site": lab,
                                    "field": "plan", "alasan": "plan belum tersedia",
                                    "sumber": "OPTA R3MMP (Metabase)"})
                L.append(f"▪ {lab} {a_txt}{_tag}")
                continue
            p_txt = fmt(plan)
            # Persen HARUS dihitung dari angka yang benar-benar tercetak,
            # bukan dari nilai asli di belakangnya. Contoh nyata: act 7,15 &
            # plan 3,49 tercetak "7,2/3,5 · 205%" (benar dari aslinya), tapi
            # pembaca yang membagi angka cetak mendapat 175% dan menyimpulkan
            # laporan salah hitung. Samakan sumber: hitung dari hasil fmt().
            L.append(f"▪ {lab} {a_txt}/{p_txt} · "
                     f"{_pct(_shown(act, fmt), _shown(plan, fmt))}{_tag}")
        # Total: jangan tampilkan 0 kalau SEMUA baris n/a. "0,0" terbaca
        # sebagai "tidak ada produksi", padahal artinya "data belum masuk".
        # PENTING: total dijumlah dari angka yang TERCETAK per site, bukan
        # dari nilai aslinya. Kalau tidak, pembulatan tiap site menumpuk dan
        # Total bisa berbeda dari jumlah angka yang dibaca orang — mis. MTD
        # CG tercetak 97/86 padahal 5 angka plan di atasnya berjumlah 85,5.
        # `_shown` sudah dalam satuan tampilan (kton/Mt), jadi dipakai
        # langsung sebagai angka, bukan dilewatkan fmt() lagi.
        _ta_shown = sum(_shown(a, fmt) for _, a, _ in rows if a is not None)
        _tp_shown = sum(_shown(p, fmt) for _, a, p in rows
                        if a is not None and p is not None)

        def _num2txt(v):
            """Angka satuan tampilan -> teks gaya fmt() (koma desimal)."""
            if satuan == "Mt":
                return f"{v:.2f}".replace(".", ",")
            return f"{v:.1f}".replace(".", ",")

        if n_none == len(rows):
            L.append("▪ *Total: n/a*")
        elif lengkap:
            L.append(f"▪ *Total: {_num2txt(_ta_shown)}/{_num2txt(_tp_shown)} · "
                     f"{_pct(_ta_shown, _tp_shown)}*")
        elif n_none:
            L.append(f"▪ *Total: {_num2txt(_ta_shown)} dari site yang tersedia*")
        else:
            L.append(f"▪ *Total: {_num2txt(_ta_shown)}*")
        if catatan:
            L.append(catatan)

    # --- deteksi sel yang BELUM disync OPTA --------------------------------
    # Jebakan nyata (29 Nov 2026): Barging SMO & GMO 27 Nov belum masuk
    # OPTA_sync_log, sel-nya masih berisi ANGKA PLAN. Kalau dibaca sebagai
    # actual, hasilnya persis 100% (plan vs plan) — terlihat bagus, padahal
    # palsu. Aturan: kalau actual == plan harian persis DAN sel tidak ada di
    # sync log tanggal itu, anggap BELUM ADA DATA (None), bukan 100%.
    # Tanggal sync TERAKHIR per (section, site) yang <= A. Dipakai untuk
    # memastikan sel harian di A benar-benar berisi AKTUAL.
    #
    # JANGAN mendeteksi "belum disync" dengan membandingkan nilai sel ke plan
    # harian. Cara itu rapuh: 29 Nov 2026 sumber plan barging pindah ke R3MMP,
    # sel SMO/GMO yang masih berisi plan sheet (18.180 / 25.522) tidak lagi
    # sama dengan plan R3MMP baru (17.709 / 25.863), jadi lolos sebagai
    # "aktual" dan muncul sebagai angka palsu. Sync log adalah satu-satunya
    # sumber kebenaran soal apakah sel sudah ditimpa.
    last_sync = {}
    for sr in (book.sync_rows or []):
        try:
            # NB: jangan pakai nama `k` di sini — ia membayangi fungsi k().
            key = (str(sr[2]).strip(), str(sr[3]).strip())
            d = XL_BASE + datetime.timedelta(days=int(float(sr[4])))
            iso = d.isoformat()
            if iso <= A and iso > last_sync.get(key, ""):
                last_sync[key] = iso
        except Exception:
            continue

    def _act(row, section, site, plan_daily):
        v = book.at(row, A)
        if v is None:
            return None
        # sel di A dianggap AKTUAL hanya kalau site itu punya sync log di A.
        # Kalau sync terakhirnya sebelum A, sel masih berisi plan/angka lama.
        if last_sync.get((section, site)) != A:
            return None
        return v

    def _mtd(cum_row, day_row, section, site, fmt_cum):
        """MTD aktual = cum(A) − cum(akhir bulan lalu).
        Kalau hari A belum disync untuk site ini, potong di hari sebelumnya:
        jangan-jangan hari itu masih plan, dan menjumlahkannya = mengarang.
        Kembalikan (act, hari_efektif)."""
        cut = A
        day = act_day
        # Section berbasis hari (Barging/Hauling): kalau site ini tidak punya
        # sync log di A, angka kumulatif di A masih memuat sel plan. Potong di
        # hari terakhir yang benar-benar disync untuk site itu.
        if section in ("Barging", "Hauling"):
            ls = last_sync.get((section, site))
            if ls != A:
                cut = ls or prev_end
                try:
                    day = (datetime.date.fromisoformat(cut)
                           - datetime.date.fromisoformat(prev_end)).days
                except Exception:
                    day = act_day
                if day <= 0:
                    cut, day = A, act_day
        c1 = book.at(cum_row, cut)
        c0 = book.at(cum_row, prev_end)
        if c1 is None or c0 is None:
            return None, day
        return c1 - c0, day

    # --- verifikasi silang ke OPTA ----------------------------------------
    # Sel sheet TIDAK otomatis dipercaya. Nilai dianggap AKTUAL hanya bila
    # terbukti cocok (toleransi 1 ton) dengan OPTA parameter 9 untuk site +
    # tanggal itu. Kalau tidak terbukti -> None (n/a), TIDAK dipakai angkanya.
    #
    # Alasan (audit 30 Nov 2026):
    #  * GMO 27 Nov: OPTA 24.932.314 (salah satuan, 1000x) -> sheet berisi
    #    25.521,9384 = Plan!L85 persis. Plan dipakai sebagai aktual.
    #  * BMO3 28 & 29 Nov: OPTA 0 (terkirim) tapi sheet 1.570,7 -> copy-down.
    #  * BMO3 28-29 Nov: p5/p6 NULL (belum dikirim) -> sheet tetap 1.570,7.
    # Audit penuh sebulan: bandingkan SETIAP hari dengan OPTA, bukan hanya A.
    # Tanpa ini, sel plan/copy-down di tengah bulan lolos dan merusak MTD.
    barg_corr, cg_corr = {}, {}
    audit_err = None
    if VERIFY_OPTA:
        try:
            import scm_audit_fix as _AF
            barg_corr = _AF.audit_barging(book, y, m, A, BARG_DAY)
            cg_corr = _AF.audit_cg(book, y, m, A, {"BMO3": 67})
            # BMO 1&2 untuk Coal Getting: OPTA melaporkan BMO 1 dan BMO 2
            # TERPISAH; dulu hanya BMO 1 yang terbaca sehingga 1 Des 2026
            # mencetak 1.655,52 (seharusnya 43.546,22 = BMO1+BMO2).
            # audit_cg() di atas hanya memeriksa BMO3, jadi BMO 1&2 lolos.
            cg_corr = list(cg_corr) + _AF.audit_cg_bmo(book, y, m, A, CG_CUM_D["BMO 1&2"])
        except Exception as e:
            audit_err = str(e)
            barg_corr, cg_corr = [], []

    # index koreksi per (jenis, site, hari)
    _fix_idx = {}
    for c in list(barg_corr) + list(cg_corr):
        _fix_idx[(c["jenis"], c["site"], c["day"])] = c

    # Tanggal aktual yang BENAR-BENAR dipakai di laporan ini. Footer memakai
    # nilai terakhirnya sebagai "data s.d.". Diisi setiap kali sebuah angka
    # aktual lolos ke blok — bukan dari cg_last, karena Hauling/Barging bisa
    # lebih maju daripada CG.
    _tgl_dipakai = set()

    # Cache status OPTA (tanpa filter status) per tanggal. Dipakai HANYA untuk
    # menjelaskan alasan n/a — angka yang ditampilkan tetap dari jalur (a)/(b).
    _st_cache = {}

    def _opta_status(day):
        """{(site_opta, par): {status, ton, n_row, n_null}} untuk alasan n/a."""
        if not VERIFY_OPTA:
            return {}
        if day in _st_cache:
            return _st_cache[day]
        try:
            import scm_audit_fix as _AF
            _st_cache[day] = _AF.fetch_opta_status(
                y, m, day, tuple(dict.fromkeys((3,) + tuple(_AF.CG_PARAMS) + (9,))))
        except Exception:
            _st_cache[day] = {}
        return _st_cache[day]

    def _kode_na(s, day, par):
        """Kode alasan n/a ('a'/'b'/'c') untuk site laporan `s`, parameter `par`.

        Return (kode, nilai_tidak_wajar | None). Teks kalimatnya dibuat
        pemanggil lewat na_alasan() — fungsi ini sengaja TIDAK mengembalikan
        teks, supaya nama site tidak tertulis dua kali.

        'a' belum dikirim site — status 'Kosong', nilai NULL, atau tak ada baris.
        'b' sudah 'Terkirim' di OPTA tapi angkanya belum bisa dipakai (belum
        masuk Sheet dan tidak ada fallback).
        'c' nilai ditolak karena tidak wajar (> BATAS_WAJAR).
        """
        import scm_audit_fix as _AFs
        _st = _opta_status(day)
        _names = OPTA_BMO12 if s == "BMO 1&2" else (OPTA_SITE.get(s),)
        _pars = (par,) if par else (3,) + tuple(_AFs.CG_PARAMS)
        _ada_terkirim = False
        for _n in _names:
            if not _n:
                continue
            for _par in _pars:
                _r = _st.get((_n, _par))
                if _r is None:
                    continue
                if _r["ton"] > BATAS_WAJAR:
                    return "c", _r["ton"]
                if _r["status"] == "Terkirim" and _r["n_row"] > _r["n_null"]:
                    _ada_terkirim = True
        return ("b" if _ada_terkirim else "a"), None

    # Kode alasan n/a per site untuk blok Barging (dipakai _blok).
    _kode_barg = {}

    def _act_barg(s, day=None):
        """(aktual | None, alasan) barging site s, setelah koreksi OPTA."""
        _d = day or A
        v = book.at(BARG_DAY[s], _d) if VERIFY_OPTA else _act(
            BARG_DAY[s], "Barging", s.replace(" 1&2", ""), None)
        if VERIFY_OPTA:
            fx = _fix_idx.get(("BARGING", s, _d))
            if fx:
                if fx["baru"] is None:
                    _k = fx.get("kode_na") or _kode_na(s, _d, 9)[0]
                    _kode_barg[s] = _k
                    return None, na_alasan(_k, s, fx.get("opta_raw"))
                _tgl_dipakai.add(_d)
                return fx["baru"], None
            # sel hanya aktual kalau site itu punya entri sync di tanggal itu
            if last_sync.get(("Barging", s.replace(" 1&2", ""))) != _d:
                _k, _val = _kode_na(s, _d, 9)
                _kode_barg[s] = _k
                return None, na_alasan(_k, s, _val)
            _tgl_dipakai.add(_d)
            return v, None
        if v is None:
            _kode_barg[s] = "b"
            return None, na_alasan("b", s)
        return v, None

    # Site yang aktual CG hariannya diambil dari OPTA p3 (bukan Sheet) pada
    # build ini. Dipakai untuk menandai "(OPTA)" di blok 1 supaya pembaca tahu
    # angka itu belum dari Sheet dan bisa sedikit berbeda dari RTC+PTC.
    _opta_src = set()

    # Cache hasil OPTA p3 per tanggal: satu kali query untuk 5 site, bukan
    # satu query per site. Kegagalan query TIDAK boleh menjatuhkan laporan —
    # kembalikan {} supaya semua site jatuh ke n/a (fail closed).
    _p3_cache = {}

    def _cg_p3(day):
        """CG harian per site dari OPTA parameter 3 untuk `day`.

        Return {nama_site_opta: ton}. Tanggal tanpa baris 'Terkirim'
        menghasilkan {} — pemanggil memperlakukannya sebagai n/a, bukan 0.
        """
        if not VERIFY_OPTA:
            return {}
        if day in _p3_cache:
            return _p3_cache[day]
        try:
            import scm_audit_fix as _AF
            _p3_cache[day] = _AF.fetch_cg_p3(y, m, day)
        except Exception:
            _p3_cache[day] = {}
        return _p3_cache[day]

    def _cg_p3_site(s, day):
        """Nilai p3 untuk satu LABEL laporan (s), sudah digabung bila perlu.

        "BMO 1&2" = BMO 1 + BMO 2 (+ 'BMO 1 & 2' bila ada). Yang dijumlah hanya
        site yang benar-benar punya nilai: kalau hanya BMO 2 yang terkirim,
        hasilnya BMO 2 saja — bukan 0, dan bukan n/a. Return None kalau TIDAK
        ADA satu pun komponen yang punya nilai (NULL/'Kosong' -> n/a).
        """
        _p3 = _cg_p3(day)
        if s == "BMO 1&2":
            _vals = [_p3[k] for k in OPTA_BMO12 if _p3.get(k) is not None]
            return sum(_vals) if _vals else None
        _site = OPTA_SITE.get(s)
        return _p3.get(_site) if _site else None

    def _mtd_barg(s, fmt):
        """MTD barging = jumlah harian 1..A setelah koreksi; None bila ada hari
        yang tidak terverifikasi (tidak boleh menjumlahkan angka yang diragukan).

        Alasan n/a memakai kalimat BAKU yang sama dengan blok Daily, supaya
        pembaca melihat kalimat identik di kedua blok untuk keadaan yang sama.
        """
        if not VERIFY_OPTA:
            return _mtd(BARG_CUM[s], BARG_DAY[s], "Barging", s, fmt)[0], None
        total = 0.0
        _terakhir = None          # tanggal terakhir yang benar-benar dipakai
        for dd in range(1, int(A[8:10]) + 1):
            day = f"{y}-{m:02d}-{dd:02d}"
            fx = _fix_idx.get(("BARGING", s, day))
            sv = book.at(BARG_DAY[s], day)
            if fx:
                if fx["baru"] is None:
                    _k = fx.get("kode_na") or _kode_na(s, day, 9)[0]
                    return None, na_alasan(_k, s, fx.get("opta_raw"))
                total += fx["baru"]
                _terakhir = day
            elif sv is None:
                continue
            else:
                total += sv
                _terakhir = day
        if _terakhir is None:
            _k, _val = _kode_na(s, A, 9)
            return None, na_alasan(_k, s, _val)
        return total, None

    # Kode alasan n/a terakhir per site dari _act_cg — dipakai _blok supaya
    # temuan n/a di gate bisa dibedakan wajar (a/b) vs tidak wajar (c).
    _kode_na_cache = {}

    def _act_cg(s, row):
        """CG harian site s — urutan prioritas (a) -> (b) -> (c).

        (a) Sheet / audit_cg / audit_cg_bmo  -> sumber utama
        (b) OPTA parameter 3 (Coal Getting)  -> hanya bila (a) tidak menghasilkan
        (c) n/a                              -> tidak ada angka sama sekali

        p3 TIDAK PERNAH menimpa audit. Kedua audit (audit_cg untuk BMO3,
        audit_cg_bmo untuk BMO 1&2) dijalankan lebih dulu di _fix_idx dan
        hasilnya dipakai apa adanya. Kalau audit sudah mengoreksi sel, di sini
        langsung return — p3 tidak dievaluasi.

        Gate `_synced` TIDAK dibuka. Alasannya: sel di A hanya aktual kalau site
        itu punya entri sync log PTR/RTC/PTC di A. Tanpa gate, sel yang masih
        berisi plan prorata (desimal berulang) lolos sebagai aktual — 3 Des
        2026 selnya persis sama dengan 4 Des (copy-down).

        Kenapa perlu (b): parameter 4/5/6 baru dikirim site lewat tengah malam,
        sedangkan Coal Getting (p3) sudah masuk malam yang sama. Jadi setiap
        pagi CG H-1 sudah ada di OPTA tapi sheet belum punya aktualnya.

        Angka p3 ditandai "(OPTA)" karena bisa berbeda dari RTC+PTC di sheet.
        Untuk LMO selisihnya 0-14% (26 Nov: p3 4.525 vs sheet 5.248), bukan
        ±1%. Untuk BMO 1&2 dan BMO3 justru identik (p3 = p5+p6).
        """
        if not VERIFY_OPTA:
            v = book.at(row, A)
            return (v, None) if v is not None else (None, "sel kosong")

        # (a) audit_cg / audit_cg_bmo — SELALU didahulukan, tidak bisa ditimpa.
        # Kalau audit menghasilkan pengganti, angkanya berasal dari OPTA (bukan
        # dari sel Sheet), jadi ditandai "(OPTA)" — sama seperti jalur (b).
        fx = _fix_idx.get(("CG", s, A))
        if fx:
            if fx["baru"] is None:
                _k = fx.get("kode_na") or _kode_na(s, A, None)[0]
                _kode_na_cache[s] = _k
                return None, na_alasan(_k, s, fx.get("opta_raw"))
            _opta_src.add(s)
            _tgl_dipakai.add(A)
            return fx["baru"], None

        v = book.at(row, A)
        if v is not None:
            _sk = s.replace(" 1&2", "")
            if any(last_sync.get((sec, _sk)) == A
                   for sec in ("PTR", "RTC", "PTC")):
                _tgl_dipakai.add(A)
                return v, None          # sel lolos gate = aktual sheet

        # (b) fallback OPTA p3 — hanya bila OPTA benar-benar punya angka
        # 'Terkirim' bernilai. Bila OPTA belum kirim/tidak ada angka, p3 tidak
        # menolong dan laporan tetap n/a dengan alasan yang tepat. Syarat
        # `_opta is not None` sudah cukup: _cg_p3_site mengembalikan None kalau
        # tidak ada satu pun komponen bernilai.
        if s in CG_P3_FALLBACK and VERIFY_OPTA:
            _opta = _cg_p3_site(s, A)
            if _opta is not None and _opta <= BATAS_WAJAR:
                _opta_src.add(s)
                _tgl_dipakai.add(A)
                return _opta, None

        # (c) n/a — kalimat baku, tidak lagi "sync terakhir <tanggal>".
        _k, _val = _kode_na(s, A, None)
        _kode_na_cache[s] = _k
        return None, na_alasan(_k, s, _val)

    # --- 1. Coal Getting Daily ----------------------------------------------
    def _site_key(s):
        """Nama site di SITES -> nama site di OPTA_sync_log.

        Sync log menulis 'BMO' (tanpa ' 1&2'), sedangkan laporan memakai
        'BMO 1&2'. Tanpa pemetaan ini, BMO selalu dianggap belum disync.
        """
        return s.replace(" 1&2", "")

    # Sel di A hanya AKTUAL kalau site itu benar-benar punya sync log di A.
    # Kalau belum, sel masih berisi plan prorata (1 Des: LMO 5.868,416 dll,
    # desimal berulang = hasil bagi plan bulanan) -> tampil n/a, bukan angka.
    def _vdate(s):
        """Tanggal aktual terakhir yang benar-benar terverifikasi untuk site s.

        Ambil max tanggal sync log PTR/RTC/PTC yang <= A. Dipakai supaya MTD
        dan YTD memakai hari terakhir yang nyata, bukan sel plan di A.
        """
        cands = []
        for sec in ("PTR", "RTC", "PTC"):
            d = last_sync.get((sec, _site_key(s)))
            if d and d <= A:
                cands.append(d)
        return max(cands) if cands else None

    rows = []
    cg_alasan = {}
    cg_kode = {}
    for s in SITES:
        act, why = _act_cg(s, CG_CUM_D[s])
        if act is None:
            if why:
                cg_alasan[s] = why
            cg_kode[s] = _kode_na_cache.get(s, "b")
            rows.append((s, None, _plan_cg_daily(s, m)))
            continue
        rows.append((s, act, _plan_cg_daily(s, m)))
    _blok("1", "Coal Getting Daily", "kton", rows, _n1,
          ("_n/a: " + " · ".join(cg_alasan.values()) + "_")
          if cg_alasan else None,
          tanda={s: "(OPTA)" for s in _opta_src},
          kode=cg_kode, alasan_na=cg_alasan)

    # --- 2. Coal Getting MTD ------------------------------------------------
    # MTD HANYA memakai hari yang sudah terverifikasi di SHEET. p3 (fallback
    # Daily) TIDAK dimasukkan ke MTD: p3 bisa berbeda dari RTC+PTC yang
    # membentuk kumulatif sheet, sehingga mencampurnya membuat MTD tidak lagi
    # sama dengan penjumlahan harian sheet.
    #
    # Tanggal terverifikasi dihitung dari sync log Sheet (_vdate), bukan dari
    # ketersediaan p3. Kalau rentangnya tidak sampai A, judul blok menyebut
    # rentangnya supaya MTD tidak disalahartikan sebagai "s.d. hari ini".
    rows = []
    _mtd_alasan = {}
    _mtd_dates = []
    for s in SITES:
        vd = _vdate(s)
        if vd is None or vd[5:7] != f"{m:02d}":
            # Belum ada satu hari pun di bulan berjalan yang terverifikasi di
            # sheet. JANGAN tulis 0 — itu terbaca "produksi nol".
            _mtd_alasan[s] = na_alasan("b", s)
            rows.append((s, None, None))
            continue
        _mtd_dates.append(vd)
        cum_v = book.at(CG_CUM[s], vd)
        if cum_v is None:
            _mtd_alasan[s] = na_alasan("b", s)
            rows.append((s, None, None))
            continue
        act = cum_v - (book.at(CG_CUM[s], prev_end) or 0.0)
        for (jn, st, dy), fx in _fix_idx.items():
            if jn == "CG" and st == s and dy[5:7] == f"{m:02d}" and dy <= vd:
                act += (fx["baru"] or 0.0) - (fx["sheet"] or 0.0)
        pday = _plan_cg_daily(s, m)
        _days = (datetime.date.fromisoformat(vd)
                 - datetime.date(y, m, 1)).days + 1
        rows.append((s, act, pday * _days if pday is not None else None))
    # Rentang MTD = tanggal terverifikasi TERAKHIR di antara semua site.
    # Kalau < A, sebutkan di judul (mis. "Coal Getting MTD s.d. 2 Des").
    _mtd_max = max(_mtd_dates) if _mtd_dates else None
    _judul_mtd = "Coal Getting MTD"
    if _mtd_max and _mtd_max != A:
        _judul_mtd = f"Coal Getting MTD s.d. {hd(_mtd_max)}"
    # Catatan kaki: kalau tanggal terverifikasi BERBEDA antar site, sebutkan.
    # Tanpa ini judul "s.d. 3 Des" menyesatkan untuk site yang berhenti di 2 Des.
    _beda = sorted({v for v in _mtd_dates})
    _cat_mtd = None
    if _mtd_alasan:
        _cat_mtd = "_n/a: " + " · ".join(_mtd_alasan.values()) + "_"
    if len(_beda) > 1:
        _per = " · ".join(f"{s} {hd(_vdate(s))}" for s in SITES if _vdate(s))
        _teks = f"_Hari terverifikasi per site: {_per}_"
        _cat_mtd = f"{_cat_mtd}\n{_teks}" if _cat_mtd else _teks
    _blok("2", _judul_mtd, "kton", rows, lambda v: k(v),
          _cat_mtd,
          kode={s: "b" for s in _mtd_alasan}, alasan_na=_mtd_alasan)

    # --- 3. Coal Getting YTD (plan dari OPTA – R3MMP) -----------------------
    # YTD = kumulatif s.d. hari aktual TERVERIFIKASI per site (_vdate).
    # Memakai A mentah akan menyedot sel plan di hari yang belum disync.
    # PENTING: kumulatif sheet membawa error harian dari bulan-bulan
    # sebelumnya (Sep–Nov BMO 1&2: 8 temuan, +14,7 rb ton). Koreksi hanya
    # dihitung untuk bulan berjalan, jadi YTD harus ikut dikoreksi dengan
    # audit BMO 1&2 setahun — kalau tidak, YTD dan Daily memakai dasar beda.
    plan_r3, plan_why = load_plan(y)
    _ytd_fix = {}          # SEMUA koreksi BMO 1&2 setahun (untuk blok 3)
    _ytd_fix_prev = {}     # hanya bulan SEBELUM bulan berjalan (untuk CS)
    if VERIFY_OPTA:
        try:
            import scm_audit_fix as _AF
            import calendar as _cal
            for _mo in range(1, 13):
                _l = 1 if _mo == 12 else _cal.monthrange(y, _mo)[1]
                for _c in _AF.audit_cg_bmo(book, y, _mo,
                                           f"{y}-{_mo:02d}-{_l:02d}",
                                           CG_CUM_D["BMO 1&2"]):
                    if _c["baru"] is None:
                        continue
                    _v = _c["baru"] - (_c["sheet"] or 0.0)
                    _ytd_fix[_c["day"]] = _v
                    if _mo < m:
                        _ytd_fix_prev[_c["day"]] = _v
        except Exception:
            _ytd_fix, _ytd_fix_prev = {}, {}
    rows = []
    _shown_cg_ytd = {}
    for s in SITES:
        vd = _vdate(s)
        if vd is None:
            rows.append((s, None, None))
            continue
        act = book.at(CG_CUM[s], vd)
        if act is not None and s == "BMO 1&2":
            act += sum(v for d, v in _ytd_fix.items() if d <= vd)
        _d = datetime.date.fromisoformat(vd)
        plan = plan_r3.ytd(s, _d.month, _d.day, _d.year) if plan_r3 is not None else None
        rows.append((s, act, plan))
        if act is not None:
            # Nilai Mt yang benar-benar tercetak (2 desimal), dipakai ulang
            # oleh BAGIAN 2 supaya CG dan CS tidak berbeda 0,01 Mt.
            _shown_cg_ytd[s] = float(f"{act/1e6:.2f}")
    cat = None
    if plan_r3 is not None:
        cat = (f"_Aktual & plan s.d. hari terverifikasi per site (maks {hd(A)}). "
               f"Plan YTD = OPTA R3MMP Pit to CPP + ROM to CPP, prorata bulanan._")
    else:
        cat = ("⚠️ _Plan YTD R3MMP n/a (kredensial Metabase kosong) — "
               "% tidak dihitung._")
    _blok("3", "Coal Getting YTD", "Mt", rows, lambda v: mt(v), cat)

    # --- 4. Coal Hauling Daily (mitra: MTL & BUMA) --------------------------
    # Sama seperti CG: sel di A hanya aktual kalau section Hauling BinSua
    # benar-benar disync di A untuk mitra itu. Kalau tidak -> n/a.
    MITRA = ["BUMA", "MTL"]
    rows = []
    for s in MITRA:
        act = None
        if last_sync.get(("Hauling BinSua", s)) == A:
            act = book.at(HAUL_DAY[s], A)
            if act is not None:
                _tgl_dipakai.add(A)
        rows.append((s, act, _plan_daily_row(PLAN_HAUL[s], m)))
    _blok("4", "Coal Hauling Daily", "kton", rows, _n1)

    # --- 5. Coal Hauling BinSua MTD -----------------------------------------
    # Kalau hari A belum disync, jangan pakai kumulatif A (masih memuat plan).
    # Jumlahkan harian yang terverifikasi saja.
    rows = []
    for s in MITRA:
        cum_a = book.at(HAUL_CUM[s], A)
        if cum_a is None:
            continue
        if last_sync.get(("Hauling BinSua", _site_key(s))) == A:
            act = cum_a - (book.at(HAUL_CUM[s], prev_end) or 0.0)
            _eff_day = act_day
        else:
            act = 0.0
            _eff_day = 0
            for d in range(1, act_day + 1):
                iso = f"{y}-{m:02d}-{d:02d}"
                v = book.at(HAUL_DAY[s], iso)
                if v is not None:
                    act += v
                    _eff_day = d
        pday = _plan_daily_row(PLAN_HAUL[s], m)
        rows.append((s, act, pday * _eff_day if pday is not None else None))
    _blok("5", "Coal Hauling BinSua MTD", "kton", rows, lambda v: k(v))


    # --- 6. Actual Coal Barging Daily ---------------------------------------
    rows = []
    barg_alasan = {}
    barg_kode = {}
    for s in SITES:
        pday = _plan_barg_daily(s, m)
        act, why = _act_barg(s)
        if why:
            barg_alasan[s] = why
            barg_kode[s] = _kode_barg.get(s, "b")
        rows.append((s, act, pday))
    if audit_err:
        catatan = f"_Verifikasi OPTA gagal: {audit_err}_"
    elif barg_alasan:
        catatan = "_n/a: " + " · ".join(barg_alasan.values()) + "_"
    else:
        catatan = "_Terverifikasi OPTA (parameter 9)._"
    _blok("6", "Coal Barging Daily", "kton", rows, _n1, catatan,
          kode=barg_kode, alasan_na=barg_alasan)

    # --- 7. Actual Coal Barging MTD -----------------------------------------
    rows = []
    mtd_alasan = {}
    mtd_kode = {}
    day_eff = int(A[8:10])
    for s in SITES:
        pday = _plan_barg_daily(s, m)
        act, why = _mtd_barg(s, k)
        if why:
            mtd_alasan[s] = why
            mtd_kode[s] = _kode_barg.get(s, "b")
        rows.append((s, act, (pday * day_eff) if pday is not None else None))
    _blok("7", "Coal Barging MTD", "kton", rows, lambda v: k(v),
          ("_n/a: " + " · ".join(mtd_alasan.values()) + "_")
          if mtd_alasan else "_Dijumlah dari harian 1–" + str(day_eff) +
          f" {MON[m]}, terverifikasi OPTA._",
          kode=mtd_kode, alasan_na=mtd_alasan)

    # --- BAGIAN 2 · OUTLOOK COAL GETTING --------------------------------
    # Plafon tahunan: CGcum(site, 31 Des) — angka proyeksi formula sheet, tetap
    # dipakai sebagai outlook (bukan achievement). YTD = CGcum(A).
    L.append("")
    L.append("⛏️ *BAGIAN 2 · OUTLOOK COAL GETTING 2026*")
    tot_cg = 0.0
    # Total koreksi yang masuk ke outlook + hari-harinya. Dipakai untuk
    # menyatakan ALASAN saat outlook berbeda dari Sheet/dashboard — laporan
    # tidak boleh diam-diam berbeda (kontrak user).
    _kor_outlook = 0.0
    _kor_hari = set()
    for s in SITES:
        x = book.at(CG_CUM[s], '2026-12-31')
        if x is None:
            continue
        # Proyeksi 31 Des dibangun dari kumulatif yang memuat nilai plan
        # (BMO3 28-29 Nov = 1.570,7 x2). Koreksi harus ikut, jika tidak
        # Outlook CG membawa angka yang sudah dinyatakan bukan aktual.
        for _c in cg_corr:
            if _c["site"] == s and _c["baru"] is not None:
                _dv = _c["baru"] - (_c["sheet"] or 0.0)
                x += _dv
                _kor_outlook += _dv
                _kor_hari.add(_c["day"])
        # Koreksi historis BMO 1&2 dari bulan SEBELUMNYA juga harus masuk.
        # Bulan berjalan sudah ditangani cg_corr di atas — kalau dipakai
        # _ytd_fix penuh, koreksi 1 Des terhitung dua kali (29,89 vs 29,85).
        #
        # Koreksi ini TERBUKTI sah, bukan sisa bug: pada 31 Okt, 14/20/21 Nov
        # sel CG harian BMO 1&2 hanya berisi BMO 2 (mis. 31 Okt 36.490,00 =
        # BMO 2 36.489,72) sementara BMO 1 (6.437,18) tidak ikut. Sheet-nya
        # yang kurang, jadi outlook wajib memuat koreksi; dashboard yang
        # membaca sheet apa adanya akan tampil 15,0 kton lebih rendah.
        if s == "BMO 1&2" and _ytd_fix_prev:
            _pv = sum(_ytd_fix_prev.values())
            x += _pv
            _kor_outlook += _pv
            _kor_hari |= set(_ytd_fix_prev)
        tot_cg += x
        L.append(f"▪ {s} {mt(x)} Mt")
    ytd_cg = 0.0
    _ytd_raw = 0.0
    for s in SITES:
        # HARUS identik dengan rumus blok 3 di CG, kalau tidak dua YTD
        # berbeda untuk periode yang sama (pembaca menyimpulkan salah hitung).
        # Blok 3: act = kumulatif + SEMUA koreksi _ytd_fix s.d. _vdate,
        # lalu dicetak 2 desimal. Di sini diulang persis, tanpa menambah
        # cg_corr/_ytd_fix_prev lagi (keduanya sudah ada di _ytd_fix).
        _vd = _vdate(s)
        if _vd is None:
            continue
        _v = (book.at(CG_CUM[s], _vd) or 0.0)
        if s == "BMO 1&2":
            _v += sum(v for d, v in _ytd_fix.items() if d <= _vd)
        _ytd_raw += _v
        ytd_cg += round(_v / 1e6, 2) * 1e6
    if tot_cg:
        # Plan dari nilai BELUM dibulatkan. Memakai ytd_cg (yang sudah
        # dibulatkan 2 desimal per site) membuat plan bergeser sampai
        # 0,01 Mt hanya karena pembulatan tampilan.
        L.append(f"*Total {mt(tot_cg)} Mt* _(YTD {mt(ytd_cg)} + plan "
                 f"{mt(tot_cg - _ytd_raw)} Mt)_")
        if abs(_kor_outlook) >= 500:
            _sheet_tot = sum((book.at(CG_CUM[s], '2026-12-31') or 0.0)
                             for s in SITES)
            L.append(f"_Koreksi OPTA {k1s(_kor_outlook)} kton pada "
                     f"{len(_kor_hari)} hari (Sheet kurang BMO 1); "
                     f"Sheet/dashboard {mt(_sheet_tot)} Mt._")

    # --- BAGIAN 3 · OUTLOOK BARGING / SHIPMENT ---------------------------
    L.append("")
    L.append("🚢 *BAGIAN 3 · OUTLOOK BARGING/SHIPMENT 2026*")
    tb = tsh = 0.0
    neg_sum = 0.0
    rows = []
    for s in SITES:
        b = book.at(BARG_CUM[s], '2026-12-31')
        if b is None:
            continue
        # Kumulatif 31 Des memuat nilai harian yang sudah dikoreksi (mis. GMO
        # 27 Nov yang di sheet masih berisi PLAN 25.521,938). Tanpa penyesuaian
        # ini, Outlook Barging tetap membawa 589,624 ton angka plan.
        for _c in barg_corr:
            if _c["site"] == s and _c["baru"] is not None:
                b += _c["baru"] - (_c["sheet"] or 0.0)
        lb = book.last_barging(s)
        cpp_close = book.at(CPP[s], lb) if lb else None
        pen = cpp_close if (cpp_close is not None and cpp_close < 0) else 0.0
        adj = b + pen
        fl = FLOATING_STOCK.get(s, 0)
        tb += adj
        tsh += adj + fl
        neg_sum += pen
        rows.append((s, adj, fl, pen))
    for s, adj, fl, pen in rows:
        # 1 desimal di baris site DAN baris total. Sebelumnya site memakai
        # k() (bulat) sedangkan total memakai k_signed() -> "(−6 kton)" vs
        # "(−6,5 kton)" untuk angka yang sama.
        tail = f" _({k1s(pen)} kton)_" if pen else ""
        L.append(f"▪ {s} {mt(adj)} / {mt(adj + fl)} Mt{tail}")
    if tb:
        tail = f" _({k1s(neg_sum)} kton)_" if neg_sum else ""
        L.append(f"*Total {mt(tb)} / {mt(tsh)} Mt*{tail}")
        L.append(f"_+ floating stock {mt(sum(FLOATING_STOCK.values()))} Mt "
                 f"(shipment)_")

    # --- BAGIAN 4 · OUTLOOK STOCK
    L.append("")
    L.append("📦 *BAGIAN 4 · OUTLOOK STOCK*")
    L.append("🏭 *1. Stockpile CPP (akhir barging)*")
    closing = 0.0
    cap_tot = sum(book.at(CAP_CPP[s], '2026-12-31') or 0 for s in SITES) + \
        (book.at(CAP_SUARAN, '2026-12-31') or 0)
    for s in SITES:
        lb = book.last_barging(s)
        if not lb:
            continue
        v = book.at(CPP[s], lb)
        if v is None:
            continue
        cap = book.at(CAP_CPP[s], '2026-12-31')
        if s == 'BMO 1&2':
            su = book.at(SUARAN, lb) or 0
            closing += v + su
            capg = (cap or 0) + (book.at(CAP_SUARAN, '2026-12-31') or 0)
            L.append(f"▪ BMO 1&2 {k(v + su)} kton · {(v + su) / capg * 100:.0f}% kap. ({hd(lb)})")
            capb = cap or 1
            L.append(f"   ↳ CPP BMO {k(v)} kton · {v / capb * 100:.0f}%"
                     f"{' 🔺' if v > capb else ''} · Suaran {k(su)} kton · "
                     f"{su / (book.at(CAP_SUARAN, '2026-12-31') or 1) * 100:.0f}%")
            continue
        closing += v
        if v < 0:
            L.append(f"▪ {s} *{k(v)} kton* 🔻 ({hd(lb)})")
        else:
            pct = f"{(v / cap * 100):.0f}% kap." if cap else ""
            L.append(f"▪ {s} {k(v)} kton · {pct} ({hd(lb)})")
    opening = book.at(CPP_TOT, A)
    if opening is not None and closing:
        L.append(f"*Total: opening {k(opening)} kton ({hd(A)}) → "
                 f"closing {k(closing)} kton* · {closing / cap_tot * 100:.0f}% kap.")

    # --- PIT ROM
    L.append("")
    L.append("⛰️ *2. Pit ROM (akhir barging)*")
    rom_close = 0.0
    for s in SITES:
        lb = book.last_barging(s)
        if not lb:
            continue
        cap = book.at(CAP_PITROM[s], '2026-12-31')
        if not cap:
            L.append(f"▪ {s} tanpa Pit ROM")
            continue
        v = book.at(PITROM[s], lb)
        if v is None:
            continue
        rom_close += v
        series = {book.at(PITROM[s], d) for d in book.dates if d >= A}
        flat = len(series) == 1
        tail = " (tetap)" if flat else f" ({hd(lb)})"
        if v < 0:
            # Sama seperti CPP negatif: tanpa persen kapasitas. Persentase
            # negatif ("-1% kap.") tidak bermakna dan membuat baris ini
            # terlihat seperti salah hitung, bukan peringatan.
            L.append(f"▪ {s} *{k(v)} kton* 🔻{tail}")
        else:
            L.append(f"▪ {s} {k(v)} kton · {v / cap * 100:.0f}% kap.{tail}")
    op_rom = book.at(PITROM_TOT, A)
    cap_rom = sum(book.at(CAP_PITROM[s], '2026-12-31') or 0 for s in SITES)
    if op_rom is not None and rom_close:
        L.append(f"*Total: opening {k(op_rom)} kton ({hd(A)}) → "
                 f"closing {k(rom_close)} kton* · {rom_close / cap_rom * 100:.0f}% kap.")

    # --- BAGIAN 5
    L.append("")
    L.append("⚠️ *BAGIAN 5 · ISSUE*")
    if sisa > 0:
        L.append(f"📈 *CG harian untuk kejar plan {MON[m]}* (sisa {sisa} hari)")
        prev = (act_thru.replace(day=1) - datetime.timedelta(days=1)).isoformat()
        tb = tr = 0.0
        on_track = []
        for s in SITES:
            pm = book.plan_month(s, m)
            if not pm:
                continue
            base = pm / dim
            act = (book.at(CG_CUM[s], A) or 0) - (book.at(CG_CUM[s], prev) or 0)
            lag = base * act_day - act
            req = (pm - act) / sisa
            tb += base
            tr += req
            if lag < 0:
                on_track.append((s, -lag))
                continue
            # Tanda WAJIB dihitung, bukan dipaksa "+": kalau `req < base`
            # (kebutuhan harian turun) selisihnya negatif dan dulu tercetak
            # "+-0,59". Sekarang memakai minus tipografis (U+2212).
            _sl = (req - base) / 1000
            L.append(f"▪ {s} {d2(base/1000)} → *{d2(req/1000)} kton/hari* "
                     f"({'−' if _sl < 0 else '+'}{d2(abs(_sl))}) · "
                     f"kurang {k(lag)} kton")
        for s, surplus in on_track:
            L.append(f"▪ {s} on track (+{k(surplus)} kton)")
        if tb:
            _st = (tr - tb) / 1000
            L.append(f"*Total: {d2(tb/1000)} → {d2(tr/1000)} kton/hari "
                     f"({'−' if _st < 0 else '+'}{d2(abs(_st))})*")
    else:
        L.append(f"📈 *CG harian* — bulan {MON[m]} sudah tutup buku, tidak ada sisa hari plan.")

    # stock negatif
    # Format 1 desimal (minus tipografis) dipakai DUA blok di bawah: CPP
    # negatif dan Pit ROM negatif. Dulu fungsi ini didefinisikan di dalam
    # `if neg:`, sehingga hari yang punya Pit ROM negatif TANPA CPP negatif
    # melempar NameError dan seluruh laporan CS gagal terkirim.
    def _satu_desimal(v):
        return f"{v/1000:.1f}".replace('.', ',').replace('-', '−')

    neg = []
    for s in SITES:
        for d in book.dates:
            if d < A:
                continue
            x = book.at(CPP[s], d)
            if x is not None and x < 0:
                lb = book.last_barging(s)
                neg.append((s, d, book.at(CPP[s], lb) if lb else x))
                break
    if neg:
        L.append("🔻 *Stock negatif*")
        # Nilai stock WAJIB tampil per site (gaya lama: "(−13,3 kton)").
        # Pakai 1 desimal supaya penjumlahannya benar-benar sama dengan total
        # (bulat 0 desimal: −13 + −7 = −20 ≠ −21).
        parts = [f"CPP {s} mulai *{hd(d)}* ({_satu_desimal(v)} kton)"
                 for s, d, v in neg]
        corr = sum(v for _, _, v in neg)
        # Label bulan HARUS ikut bulan terjadinya CPP negatif, bukan bulan data
        # aktual (A). Kasus 27 Nov: negatif mulai 15 & 26 Des → "Des", bukan "Nov".
        bln = sorted({int(d[5:7]) for _, d, _ in neg})
        if len(bln) == 1:
            bln_txt = MON[bln[0]]
        else:
            bln_txt = MON[bln[0]] + '–' + MON[bln[-1]]
        L.append("▪ " + " & ".join(parts) +
                 f" → barging {bln_txt} {k_signed(corr)} kton")

    # Pit ROM negatif: peringatan terpisah. Dulu blok ini hanya memeriksa CPP,
    # sehingga Pit ROM LMO yang minus sejak 14 Des (−6.240 t pada 24 Des)
    # tidak pernah muncul padahal dashboard menandainya kritis.
    # Nilai diambil dari hari akhir barging (sama dengan BAGIAN 4), dan TIDAK
    # ikut dijumlahkan ke "→ barging ... kton" karena itu angka CPP.
    _rom_neg = []
    for s in SITES:
        _cap = book.at(CAP_PITROM[s], '2026-12-31')
        if not _cap:
            continue
        for d in book.dates:
            if d <= A:
                continue
            x = book.at(PITROM[s], d)
            if x is not None and x < 0:
                _lb = book.last_barging(s)
                _akhir = book.at(PITROM[s], _lb) if _lb else x
                _rom_neg.append((s, d, _akhir if _akhir is not None else x))
                break
    if _rom_neg:
        if not neg:
            L.append("🔻 *Stock negatif*")
        for s, d, v in _rom_neg:
            L.append(f"▪ Pit ROM {s} mulai *{hd(d)}* ({_satu_desimal(v)} kton)")

    # stock perlu diturunkan / dinaikkan
    over = []
    for s in SITES:
        cap = book.at(CAP_CPP[s], '2026-12-31')
        if not cap:
            continue
        for d in book.dates:
            if d < A:
                continue
            x = book.at(CPP[s], d)
            if x is not None and x > cap:
                # laju naik CPP 7 hari terakhir sebelum/seusai titik lewat
                idx = book.dates.index(d)
                w = [book.at(CPP[s], dd) for dd in book.dates[max(0, idx - 7):idx + 1]]
                w = [z for z in w if z is not None]
                growth = ((w[-1] - w[0]) / (len(w) - 1)) if len(w) > 1 else 0.0
                over.append((s, d, x, cap, growth))
                break
    # 1 desimal untuk nilai stock & kapasitas: 94 vs 90 terlalu kasar
    # (selisihnya cuma 4,4 kton, jadi 0 desimal menyembunyikan besarnya).
    # Didefinisikan di sini (bukan di dalam `if over`) karena blok "mendekati
    # penuh" di bawah juga memakainya.
    def _kd(v):
        return f"{v/1000:.1f}".replace('.', ',')

    if over:
        L.append("⬇️ *Stock perlu diturunkan*")
        # acuan hauling BinSua BMO: rata-rata aktual bulan berjalan s.d. tanggal aktual
        nov_days = [d for d in book.dates if d[:7] == A[:7] and d <= A]
        hv = [book.at(102, d) for d in nov_days]
        hv = [x for x in hv if x]
        h_now = sum(hv) / len(hv) if hv else None

        # 1 desimal untuk nilai stock & kapasitas: 94 vs 90 terlalu kasar
        # (selisihnya cuma 4,4 kton, jadi 0 desimal menyembunyikan besarnya).
        # Label WAJIB menyebut CPP mana yang dimaksud. `CPP["BMO 1&2"]` adalah
        # CPP BMO SAJA (tanpa Suaran), dan CAP_CPP["BMO 1&2"] = kapasitas CPP
        # BMO (90 kton) — bukan kapasitas gabungan 1&2. Menulis "CPP BMO 1&2"
        # membuat pembaca membandingkan 91 kton dengan kapasitas gabungan dan
        # menyangka salah hitung. Samakan dengan label di Bagian 3 ("CPP BMO").
        for s, d, x, cap, growth in over:
            # nilai stock vs kapasitas WAJIB tampil, biar kelihatan seberapa lewat
            _lbl = "CPP BMO" if s == "BMO 1&2" else f"CPP {s}"
            # PERINGATAN DINI untuk site yang sudah >100%: sebut sejak kapan
            # proyeksi menyentuh ≥90%. Tanpa ini, site seperti CPP BMO
            # melompat dari "aman" ke "kelebihan" tanpa peringatan apa pun,
            # karena aturan ">100% tidak diulang di blok ≥90%" membuatnya
            # absen dari blok peringatan dini.
            # Tanggal = hari PERTAMA proyeksi >= AMBANG_PENUH (bukan nilai
            # akhir barging), supaya menunjukkan kapan risiko mulai muncul.
            _awal90, _pc90 = None, None
            for _d in book.dates:
                if _d < A:
                    continue
                _v = book.at(CPP[s], _d)
                if _v is not None and _v / cap * 100 >= AMBANG_PENUH:
                    _awal90, _pc90 = _d, _v / cap * 100
                    break
            _sisip = ""
            if _awal90 and _awal90 < d:
                _p90 = f"{_pc90:.1f}".replace('.', ',')
                _sisip = (f" _(sudah ≥{AMBANG_PENUH:.0f}% sejak "
                          f"{hd(_awal90)}, {_p90}% kap.)_")
            if h_now:
                L.append(f"▪ {_lbl} {_kd(x)} > kapasitas {_kd(cap)} kton mulai *{hd(d)}*"
                         f"{_sisip} → naikkan hauling BinSua {d2(h_now/1000)} → "
                         f"≥ {d2((h_now+growth)/1000)} kton/hari")
            else:
                L.append(f"▪ {_lbl} {_kd(x)} > kapasitas {_kd(cap)} kton mulai *{hd(d)}*"
                         f"{_sisip} → perlu tambahan {d2(growth/1000)} kton/hari keluar")
    # --- 2. Stock perlu dinaikkan (SELALU dicetak, aturan sama dgn dashboard)
    # Sebelumnya blok ini hanya ada di cabang `else` dari `if over`, dan
    # isinya selalu "Tidak ada" karena pemeriksaan stock rendah belum pernah
    # dibuat. Sekarang diperiksa dua hal:
    #   a. CPP rendah  : CPP di akhir barging > 0 dan < AMBANG_STOK_HARI hari
    #      barging plan. Rata-rata plan dihitung HANYA dari hari yang punya
    #      rencana barging > 0 (hari tanpa barging bukan kapasitas serap).
    #   b. Pit ROM tipis: nilai terendah periode < plan CG harian (prorata).
    #      Site dengan Pit ROM negatif dilewati — sudah masuk "Stock negatif".
    L.append("")
    L.append("⬆️ *Stock perlu dinaikkan*")

    def _rb(v):
        """ton bulat dengan pemisah ribuan titik: 21762 -> '21.762'."""
        return f"{rnd(v):,}".replace(',', '.')

    _naik_cpp, _naik_rom = [], []
    for s in SITES:
        _lb = book.last_barging(s)
        if not _lb:
            continue
        _v = book.at(CPP[s], _lb)
        if _v is None:
            continue
        if s == "BMO 1&2":
            # CPP gabungan = CPP BMO + Suaran. Yang dinilai di sini adalah
            # kemampuan stock menopang barging site itu, bukan kapasitas
            # satu pile saja (label tetap "CPP BMO 1&2" = gabungan).
            _v = _v + (book.at(SUARAN, _lb) or 0)
        if _v <= 0:
            continue
        _tot_b = barg_plan.month(s, m) if barg_plan else None
        if not _tot_b:
            continue
        _hari_b = [d for d in book.dates if d[:7] == A[:7]
                   and (book.at(BARG_DAY[s], d) or 0) > 0]
        _n_hari = len(_hari_b) or calendar.monthrange(y, m)[1]
        _per_hari = _tot_b / _n_hari
        if not _per_hari:
            continue
        _rasio = _v / _per_hari
        if _rasio < AMBANG_STOK_HARI:
            _naik_cpp.append((_rasio,
                              f"▪ CPP {s} {_rb(_v)} t "
                              f"(±{max(1, rnd(_rasio))} hari barging)"))
    for s in SITES:
        _cap = book.at(CAP_PITROM[s], '2026-12-31')
        if not _cap:
            continue
        _ser = [(d, book.at(PITROM[s], d)) for d in book.dates if d >= A]
        _ser = [(d, v) for d, v in _ser if v is not None]
        if not _ser:
            continue
        _dmin, _vmin = min(_ser, key=lambda t: t[1])
        if _vmin < 0:
            continue            # sudah dilaporkan di blok "Stock negatif"
        _pl_h = plan_r3.daily(s, m) if plan_r3 else None
        if _pl_h and _vmin < _pl_h:
            _naik_rom.append((_vmin / _pl_h,
                              f"▪ Pit ROM {s} {_rb(_vmin)} t pada {hd(_dmin)}"))
    _naik = sorted(_naik_cpp) + sorted(_naik_rom)
    if _naik:
        for _r, _baris in _naik:
            L.append(_baris)
    else:
        L.append("▪ Tidak ada")

    # --- PERINGATAN DINI: mendekati penuh (CPP & Pit ROM) -------------------
    # Dulu hanya CPP yang pernah memicu ISSUE (saat >100%). Pit ROM tidak
    # pernah, padahal Pit ROM SMO sudah 98,7% — risiko penuh tanpa peringatan.
    # Blok ini menutup celah itu untuk KEDUA tabel, memakai satu ambang.
    # Site yang sudah >100% TIDAK diulang di sini (sudah di blok di atas).
    _hampir = []
    for _nm, _tbl, _caprow in (("CPP", CPP, CAP_CPP),
                               ("Pit ROM", PITROM, CAP_PITROM)):
        for s in SITES:
            # Label WAJIB konsisten dengan Bagian 3 & blok "perlu diturunkan":
            # CPP["BMO 1&2"] adalah CPP BMO SAJA (tanpa Suaran), jadi ditulis
            # "CPP BMO" — bukan "CPP BMO 1&2" yang menyiratkan gabungan.
            _lbl_site = ("BMO" if s == "BMO 1&2" else s)
            cap = book.at(_caprow[s], '2026-12-31')
            # Kapasitas 0 / kosong (mis. Pit ROM BMO3) -> lewati, jangan bagi nol.
            if not cap or cap <= 0:
                continue
            _pcts = []
            for d in book.dates:
                x = book.at(_tbl[s], d)
                if x is not None:
                    _pcts.append((d, x, x / cap * 100))
            if not _pcts:
                continue
            # Tanggal pertama MELEWATI ambang, dihitung hanya dari PROYEKSI
            # (d > A). Hari aktual (d <= A) bukan proyeksi: memasukkannya
            # membuat CPP SMO tampil "99% mulai 13 Des" padahal 99% itu angka
            # nyata hari ini, bukan risiko yang masih bisa dicegah.
            _awal = next((d for d, x, pc in _pcts if d > A and pc >= AMBANG_PENUH),
                         None)
            if _awal is None:
                continue
            # Nilai WAJIB dari tanggal yang sama dengan "mulai ...". Dulu
            # diambil dari akhir barging, sehingga satu baris memuat dua hari
            # berbeda: "255,2 kton · 65% kap. mulai 13 Des" (255 itu 27 Des).
            _v = book.at(_tbl[s], _awal)
            if _v is None:
                continue
            _pc = _v / cap * 100
            # >100% sudah dilaporkan blok "Stock perlu diturunkan" -> jangan ulang.
            if _pc > 100:
                continue
            # Site yang MASIH akan melewati kapasitas juga sudah punya baris
            # tegas di blok itu (lengkap dengan tanggal & laju kenaikan).
            # Mengulangnya di sini membuat CPP BMO muncul dua kali dengan dua
            # tanggal berbeda dan pembaca mengira itu dua masalah.
            #
            # HANYA untuk CPP: `over` diisi dari CPP saja. Tanpa syarat ini,
            # Pit ROM milik site yang CPP-nya kelebihan ikut hilang dari blok
            # ≥90% padahal Pit ROM-nya sendiri belum tentu bermasalah.
            if _nm == "CPP" and s in {o[0] for o in over}:
                continue
            _hampir.append((_pc, f"▪ {_nm} {_lbl_site} {_kd(_v)} kton · "
                                 f"{_pc:.0f}% kap. mulai {hd(_awal)}"))
    if _hampir:
        L.append(f"⚠️ *Mendekati penuh (≥{AMBANG_PENUH:.0f}% kapasitas)*")
        for _pc, _baris in sorted(_hampir, key=lambda t: -t[0]):
            L.append(_baris)

    # --- BAGIAN 6
    L.append("")
    L.append("📋 *BAGIAN 6 · CRITICAL ACTIVITY (CLICKUP)*")
    L.append("_⛔ overdue · ⏳ in progress · 🗓️ to do_")
    lines = clickup_lines(tasks, today)
    if clickup_err:
        # ClickUp GAGAL diambil (bukan "tidak ada task"). Wajib dinyatakan,
        # jangan biarkan pembaca menyimpulkan tidak ada kegiatan kritis.
        L.append(f"▪ _data ClickUp gagal diambil ({clickup_err})_")
    elif lines:
        L.extend(lines)
    else:
        L.append("▪ (tidak ada task ClickUp untuk periode ini)")

    L.append("")
    L.append("🔗 Dashboard: https://monitoring-coal-supply-chain-26.vercel.app")
    # Tiga waktu BERBEDA, jangan dicampur:
    #  1. sync       = isi OPTA_sync_log!K1, ditulis proses sync tiap kali jalan,
    #                  sudah berlabel zona ("2026-12-04 08:51:28 WITA"). Kalau K1
    #                  kosong, jatuh ke max kolom H (cadangan) dan zona TIDAK
    #                  dikarang — hanya tanggal yang dicetak.
    #  2. data s.d.  = tanggal aktual terakhir yang BENAR-BENAR dipakai laporan
    #                  (bukan cg_last saja: Hauling/Barging bisa lebih maju).
    #  3. dihitung   = kapan laporan ini dihitung (WITA).
    waktu_sync = book.sync_k1
    if not waktu_sync:
        stamp = book.sync_ts or book.sync or now
        frac = (stamp.hour * 3600 + stamp.minute * 60 + stamp.second)
        if book.sync is None or frac == 0:
            waktu_sync = f"{stamp.strftime('%d')} {MON[stamp.month]} {stamp.year}"
        else:
            waktu_sync = (f"{stamp.strftime('%d')} {MON[stamp.month]} "
                          f"{stamp.strftime('%H:%M')}")
    _sd = sorted(_tgl_dipakai)
    if _sd:
        _sd_max = _sd[-1]
        data_sd = hd(_sd_max)
        if _sd_max != A:
            # Rentang aktual tidak sampai H-1: sebutkan supaya tidak disangka
            # laporan sudah memuat data hari ini.
            data_sd = f"{hd(_sd_max)} (terakhir terverifikasi)"
    else:
        data_sd = "—"
    L.append(f"📁 _Sumber: Google Sheet Simulasi supply chain harian 2026 "
             f"(auto-fill OPTA) · "
             f"data s.d. {data_sd} · "
             f"sync {waktu_sync} · "
             f"dihitung {now.strftime('%d')} {MON[now.month]} "
             f"{now.strftime('%H:%M')} WITA_")
    # Simpan temuan n/a supaya pipeline bisa menilai kelengkapan data.
    # JANGAN mengubah n/a jadi 0: itu menyembunyikan data yang belum ada.
    global LAST_NA_FINDINGS
    LAST_NA_FINDINGS = list(NA_FINDINGS)
    global _LAST_K1
    _LAST_K1 = book.sync_k1
    return "\n".join(L)


# --------------------------------------------------------------- bagian (CG/CS)
# Laporan dipecah dua untuk alur validasi Trial Karina -> Mining Operations:
#   CG = BAGIAN 1 (7 blok Achievement) + Dashboard + Sumber
#   CS = BAGIAN 2..6 (Outlook CG / Barging / Stock / Issue / ClickUp) + Dashboard + Sumber
# Keduanya divalidasi TERPISAH dan tidak saling memengaruhi.
PART_CG = "CG"
PART_CS = "CS"


def split_parts(full):
    """Pecah teks laporan penuh jadi {CG: str, CS: str}.

    Dipisah dari teks jadi, bukan dari build(), supaya isi BAGIAN 2–6 tidak
    berubah sama sekali — hanya dipotong. Judul, baris tanggal, dan blok
    Dashboard/Sumber diduplikasi ke kedua bagian.
    """
    lines = full.split("\n")
    i2 = next((n for n, s in enumerate(lines)
               if s.startswith("⛏️ *BAGIAN 2")), None)
    if i2 is None:                       # struktur tak dikenal: jangan menebak
        return {PART_CG: full, PART_CS: full}
    head = [s for s in lines[:i2] if s.strip()]
    # baris "Sumber"/"Dashboard" ada di ekor penuh; ambil 3 baris terakhir non-kosong
    tail = [s for s in lines[i2:] if s.strip().startswith(("🔗 Dashboard", "📁 _Sumber"))]
    body_cs = lines[i2:]
    # buang Dashboard/Sumber dari body CS supaya tidak dobel saat ditempel ulang
    body_cs = [s for s in body_cs
               if not s.strip().startswith(("🔗 Dashboard", "📁 _Sumber"))]
    while body_cs and not body_cs[-1].strip():
        body_cs.pop()

    # Bagian 1 = head + (judul BAGIAN 1 sudah ada di head) + Dashboard/Sumber
    cg = list(head)
    # header laporan (judul+tanggal) juga harus ada di CS
    header = [s for s in lines[:i2] if s.startswith(("📊 *", "🗓️ _"))]
    cs = list(header) + [""] + body_cs + [""] + list(tail)
    cg = cg + [""] + list(tail)
    return {PART_CG: "\n".join(cg).strip() + "\n",
            PART_CS: "\n".join(cs).strip() + "\n"}


# CS dikirim sebagai laporan TERPISAH, jadi penomorannya mulai dari 1.
# Pemetaan hanya diterapkan pada pesan CS standalone; laporan gabungan tetap
# 1..6 sehingga isi/angka tidak berubah — yang berubah hanya nomor bagian.
CS_RENUMBER = [
    ("📋 *BAGIAN 6 · CRITICAL ACTIVITY (CLICKUP)*",
     "📋 *BAGIAN 5 · CRITICAL ACTIVITY (CLICKUP)*"),
    ("⚠️ *BAGIAN 5 · ISSUE*", "⚠️ *BAGIAN 4 · ISSUE*"),
    ("📦 *BAGIAN 4 · OUTLOOK STOCK*", "📦 *BAGIAN 3 · OUTLOOK STOCK*"),
    ("🚢 *BAGIAN 3 · OUTLOOK BARGING/SHIPMENT 2026*",
     "🚢 *BAGIAN 2 · OUTLOOK BARGING/SHIPMENT 2026*"),
    ("⛏️ *BAGIAN 2 · OUTLOOK COAL GETTING 2026*",
     "⛏️ *BAGIAN 1 · OUTLOOK COAL GETTING 2026*"),
]


def renumber_cs(text):
    """2..6 -> 1..5 untuk pesan CS standalone. Urutan menurun supaya tidak
    bertabrakan (6->5 lebih dulu, baru 5->4, dst)."""
    for old, new in CS_RENUMBER:
        text = text.replace(old, new)
    return text


def build_part(book, tasks, now, part, clickup_err=None):
    txt = split_parts(build(book, tasks, now, clickup_err=clickup_err))[part.upper()]
    return renumber_cs(txt) if part.upper() == PART_CS else txt


def main():
    import zoneinfo
    now = datetime.datetime.now(zoneinfo.ZoneInfo("Asia/Makassar"))
    try:
        book = load_book()
    except Exception as e:
        print(f"⚠️ Monitoring Supply Chain: gagal baca Google Sheet — {e}")
        return 1
    tasks = fetch_clickup()
    print(build(book, tasks, now))
    return 0


if __name__ == '__main__':
    sys.exit(main())
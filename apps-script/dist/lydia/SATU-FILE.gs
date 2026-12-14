// Laporan WA CG & CS — port Lydia Bot — tempel SELURUH isi file ini ke Code.gs di editor Apps Script.
// Wajib: aktifkan layanan lanjutan "Google Sheets API" (Services → + → Google Sheets API, v4, ID: Sheets).

// ##### 01_Py.js #####
/**
 * ============================================================================
 *  PERILAKU PYTHON DI JAVASCRIPT — supaya angka & teks persis sama dengan Lydia Bot
 * ============================================================================
 *  Lydia Bot ditulis dalam Python. Beberapa perilaku dasar Python berbeda dari JS:
 *   - f"{x:.1f}" membulatkan nilai biner PERSIS; seri (…,x5 tepat) → ke angka GENAP.
 *     JS toFixed membulatkan seri ke ATAS. Contoh: 0.125 → Python '0.12', JS '0.13'.
 *   - float('abc') melempar error; num() Lydia mengubahnya jadi None.
 *   - Pembagian dengan nol melempar ZeroDivisionError (JS memberi Infinity).
 *  Semua fungsi di sini dipakai port Lydia; jangan ganti dengan toFixed/Number biasa.
 * ============================================================================
 */
var Py = (function () {
  /** Exception bergaya Python: e.name = nama tipe, e.message = str(e). */
  function err(name, msg) {
    var e = new Error(msg);
    e.name = name;
    return e;
  }
  /** f"{type(e).__name__}: {e}" */
  function excStr(e) {
    if (e && e.message !== undefined) return (e.name || 'Exception') + ': ' + e.message;
    return 'Exception: ' + String(e);
  }
  /** str(e) */
  function excMsg(e) {
    return e && e.message !== undefined ? e.message : String(e);
  }

  /** Tambah 1 pada string digit desimal ("0999" → "1000"). */
  function incDigits(s) {
    var a = s.split('');
    var i = a.length - 1;
    while (i >= 0) {
      if (a[i] === '9') {
        a[i] = '0';
        i--;
      } else {
        a[i] = String(Number(a[i]) + 1);
        return a.join('');
      }
    }
    return '1' + a.join('');
  }

  /** f"{x:.{d}f}" Python (pembulatan half-even pada nilai biner persis). */
  function fixed(x, d) {
    if (x === Infinity) return 'inf';
    if (x === -Infinity) return '-inf';
    if (x !== x) return 'nan';
    var neg = x < 0 || (x === 0 && 1 / x < 0);
    var ax = Math.abs(x);
    var out;
    if (ax >= 1e21) out = ax.toFixed(d);
    else {
      var exact = ax.toFixed(100); // ekspansi desimal persis nilai biner (≤100 digit)
      var p = exact.split('.');
      var ip = p[0],
        fr = p[1] || '';
      var keep = fr.slice(0, d),
        rest = fr.slice(d);
      var up = false;
      var c = rest.charAt(0);
      if (c > '5') up = true;
      else if (c === '5') {
        if (/[1-9]/.test(rest.slice(1))) up = true;
        else {
          var last = d > 0 ? keep.charAt(d - 1) : ip.charAt(ip.length - 1);
          up = Number(last) % 2 === 1;
        }
      }
      var digits = ip + keep;
      if (up) digits = incDigits(digits);
      var nInt = digits.length - d;
      out = d > 0 ? digits.slice(0, nInt) + '.' + digits.slice(nInt) : digits;
      out = out.replace(/^0+(?=\d)/, '');
    }
    return (neg ? '-' : '') + out;
  }

  /** Pemisah ribuan gaya Python f"{x:,}" untuk string angka "1234567.89". */
  function commas(s) {
    var neg = s.charAt(0) === '-';
    if (neg) s = s.slice(1);
    var p = s.split('.');
    p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + p.join('.');
  }

  /** round(x, d) Python → Number. */
  function round(x, d) {
    return Number(fixed(x, d));
  }

  /** float(x) Python: melempar bila tidak bisa. */
  function float(x) {
    if (typeof x === 'number') return x;
    if (typeof x === 'boolean') return x ? 1 : 0;
    if (x === null || x === undefined) throw err('TypeError', "float() argument must be a string or a real number, not 'NoneType'");
    var s = String(x).trim();
    var low = s.toLowerCase();
    if (/^[+-]?(nan)$/.test(low)) return NaN;
    if (/^[+-]?(inf|infinity)$/.test(low)) return low.charAt(0) === '-' ? -Infinity : Infinity;
    if (!/^[+-]?((\d(_?\d)*)(\.(\d(_?\d)*)?)?|\.\d(_?\d)*)([eE][+-]?\d(_?\d)*)?$/.test(s)) throw err('ValueError', "could not convert string to float: '" + s + "'");
    return Number(s.replace(/_/g, ''));
  }

  /** num() Lydia: float atau null. */
  function num(x) {
    try {
      return float(x);
    } catch (e) {
      return null;
    }
  }

  /** int(x) Python untuk angka (potong ke arah nol). */
  function int(x) {
    var v = float(x);
    if (!isFinite(v)) throw err(v !== v ? 'ValueError' : 'OverflowError', v !== v ? 'cannot convert float NaN to integer' : 'cannot convert float infinity to integer');
    return Math.trunc(v);
  }

  /** Pembagian yang melempar ZeroDivisionError seperti Python. */
  function div(a, b) {
    if (b === 0) throw err('ZeroDivisionError', 'float division by zero');
    return a / b;
  }

  /** Truthiness Python untuk nilai angka/null/string. */
  function truthy(v) {
    if (v === null || v === undefined) return false;
    if (typeof v === 'number') return v !== 0; // NaN truthy di Python, 0/0.0 falsy
    if (typeof v === 'string') return v.length > 0;
    if (Array.isArray(v)) return v.length > 0;
    var tag = Object.prototype.toString.call(v);
    if (tag === '[object Map]' || tag === '[object Set]') return v.size > 0;
    if (tag === '[object Object]') return Object.keys(v).length > 0; // dict kosong {} falsy seperti Python
    return !!v;
  }

  /** str(x) Python untuk nilai sel. */
  function str(x) {
    if (x === null || x === undefined) return 'None';
    if (x === true) return 'True';
    if (x === false) return 'False';
    return String(x);
  }

  // ---------------------------------------------------------------- tanggal (ISO 'YYYY-MM-DD', UTC murni)
  function isoFromUtc(ms) {
    return new Date(ms).toISOString().slice(0, 10);
  }
  function isoToUtc(iso) {
    return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  }
  function addDays(iso, n) {
    return isoFromUtc(isoToUtc(iso) + n * 864e5);
  }
  function daysBetween(a, b) {
    return Math.round((isoToUtc(a) - isoToUtc(b)) / 864e5);
  }
  /** calendar.monthrange(y, m)[1] */
  function monthDays(y, m) {
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
  /** XL_BASE + timedelta(days=int(n)) */
  function serialToIso(n) {
    return isoFromUtc(Date.UTC(1899, 11, 30) + int(n) * 864e5);
  }
  /** date.fromisoformat yang ketat (melempar bila salah). */
  function checkIso(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw err('ValueError', "Invalid isoformat string: '" + s + "'");
    var t = isoToUtc(s);
    if (isoFromUtc(t) !== s) throw err('ValueError', 'day is out of range for month');
    return s;
  }
  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  /** Waktu "sekarang" WITA (UTC+8) dari epoch ms → field seperti datetime Python. */
  function witaNow(ms) {
    var d = new Date(ms + 8 * 3600e3);
    return {
      ms: ms,
      y: d.getUTCFullYear(),
      m: d.getUTCMonth() + 1,
      d: d.getUTCDate(),
      H: d.getUTCHours(),
      M: d.getUTCMinutes(),
      S: d.getUTCSeconds(),
      date: d.toISOString().slice(0, 10),
    };
  }

  return {
    err: err,
    excStr: excStr,
    excMsg: excMsg,
    fixed: fixed,
    commas: commas,
    round: round,
    float: float,
    num: num,
    int: int,
    div: div,
    truthy: truthy,
    str: str,
    isoFromUtc: isoFromUtc,
    isoToUtc: isoToUtc,
    addDays: addDays,
    daysBetween: daysBetween,
    monthDays: monthDays,
    serialToIso: serialToIso,
    checkIso: checkIso,
    pad2: pad2,
    witaNow: witaNow,
  };
})();


// ##### 10_Laporan.js #####
/**
 * ============================================================================
 *  LAPORAN CG & CS — terjemahan langsung kode Lydia Bot (Hermes)
 * ============================================================================
 *  Sumber: docs/lydia-bot/kode-20261207/
 *    file-1 scm_supply_chain_report.py (load_book, resolve_A, build, split_parts)
 *    file-5 scm_audit_fix.py            (audit Barging/CG terhadap OPTA)
 *    file-6 scm_opta_plan.py            (plan R3MMP)
 *  Struktur & urutan sengaja mengikuti Python baris demi baris; tes diferensial
 *  (lydia/test) menjalankan kode Python asli dengan input sama → teks harus identik.
 *  JANGAN "merapikan" perilaku yang tampak aneh tanpa mengubah Python acuannya juga.
 *
 *  io = {
 *    sheetsGet(range)  → {values:[[...]]} seperti Sheets API values.get UNFORMATTED_VALUE
 *    metabase          → {dataset(sql), dataset_full(sql)} atau null bila kredensial tak ada
 *    metabaseWhy       → alasan bila metabase null
 *    verifyOpta        → true (default Lydia)
 *  }
 * ============================================================================
 */
var LydiaLaporan = (function () {
  var SHEET_ID = '1FcbzjAWYETLT72RGZY4OZfhnRVrt-NWdAoL852jDUJQ';
  var TAB = 'Skenario 0';

  var PINNED = ['86ewcv870', '86exk96p4', '86exrvkkk', '86exmk3cj', '86ewa9e3c', '86exd1868', '86expnupz', 'z9dbb3jdqr', '86exd0maq', '86ex1utdz', '86exmk5nm'];
  var FLOATING_STOCK = { LMO: 27930, 'BMO 1&2': 124721, SMO: 26576, GMO: 73861, BMO3: 30982 };
  var SITES = ['LMO', 'BMO 1&2', 'BMO3', 'SMO', 'GMO'];
  var OPTA_SITE = { LMO: 'LMO', BMO3: 'BMO 3', SMO: 'SMO', GMO: 'GMO' };
  var OPTA_BMO12 = ['BMO 1', 'BMO 2', 'BMO 1 & 2'];
  var CG_P3_FALLBACK = ['LMO', 'SMO', 'GMO', 'BMO 1&2', 'BMO3'];

  var CG_CUM = { LMO: 15, 'BMO 1&2': 16, SMO: 17, GMO: 18, BMO3: 19 };
  var CG_CUM_D = { LMO: 3, 'BMO 1&2': 4, SMO: 5, GMO: 6, BMO3: 7 };
  var BARG_CUM = { LMO: 34, 'BMO 1&2': 35, SMO: 36, GMO: 37, BMO3: 38 };
  var BARG_DAY = { LMO: 27, 'BMO 1&2': 28, SMO: 29, GMO: 30, BMO3: 31 };
  var CPP = { LMO: 41, 'BMO 1&2': 42, SMO: 43, GMO: 44, BMO3: 45 };
  var SUARAN = 46;
  var CPP_TOT = 40;
  var PITROM = { LMO: 77, 'BMO 1&2': 78, SMO: 79, GMO: 80, BMO3: 81 };
  var PITROM_TOT = 76;
  var CAP_PITROM = { LMO: 85, 'BMO 1&2': 86, SMO: 87, GMO: 88, BMO3: 89 };
  var AMBANG_PENUH = 90.0;
  // Blok "Stock perlu dinaikkan": CPP < N hari barging plan (Lydia 14 Des).
  var AMBANG_STOK_HARI = 5.0;
  var CAP_CPP = { LMO: 93, 'BMO 1&2': 94, SMO: 95, GMO: 96, BMO3: 97 };
  var CAP_SUARAN = 98;
  var PLAN_RTC = { LMO: 35, 'BMO 1&2': 36, SMO: 37, GMO: 38, BMO3: 39 };
  var PLAN_PTC = { LMO: 58, 'BMO 1&2': 59, SMO: 60, GMO: 61, BMO3: 62 };

  var MON = { 1: 'Jan', 2: 'Feb', 3: 'Mar', 4: 'Apr', 5: 'Mei', 6: 'Jun', 7: 'Jul', 8: 'Agu', 9: 'Sep', 10: 'Okt', 11: 'Nov', 12: 'Des' };
  var MONTH_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  var OPTA_SITE_MAP = { LMO: 'LMO', 'BMO 1': 'BMO 1&2', 'BMO 2': 'BMO 1&2', 'BMO 1 & 2': 'BMO 1&2', 'BMO 3': 'BMO3', SMO: 'SMO', GMO: 'GMO' };
  var CG_PARAMS = [5, 6];
  var DB_OLAP_OPTA = 15;

  var NA_BELUM_KIRIM = 'belum dikirim site ke OPTA';
  var NA_MENUNGGU_SYNC = 'ada di OPTA, menunggu sync Sheet';
  var NA_TIDAK_WAJAR = 'nilai OPTA tidak wajar';
  var BATAS_WAJAR = 1000000;

  var num = Py.num;
  var errStr = Py.excMsg;
  function has(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }
  /** sr[i] dengan IndexError seperti Python. */
  function idx(arr, i) {
    if (!arr || i >= arr.length) throw Py.err('IndexError', 'list index out of range');
    return arr[i];
  }

  // ---------------------------------------------------------------- format (file-1)
  function d2(v) {
    var s = Py.fixed(v, 2).replace(/0+$/, '').replace(/\.$/, '');
    return s.replace('.', ',');
  }
  function mt(v) {
    return Py.fixed(v / 1e6, 2).replace('.', ',');
  }
  function rnd(v) {
    return v >= 0 ? Math.trunc(v + 0.5) : -Math.trunc(-v + 0.5);
  }
  function k(v) {
    if (v === null || v === undefined) return null;
    var n = rnd(v / 1000.0);
    var s = Py.commas(String(Math.abs(n))).replace(/,/g, '.');
    return n < 0 ? '−' + s : s;
  }
  function kSigned(v) {
    if (v === null || v === undefined) return null;
    var n = v / 1000.0;
    var s;
    if (Math.abs(n) >= 10) s = Py.fixed(Math.abs(n), 0);
    else s = Py.fixed(Math.abs(n), 1).replace(/0+$/, '').replace(/\.$/, '');
    s = s.replace('.', ',');
    return n < 0 ? '−' + s : '+' + s;
  }
  /** k1s() Lydia 14 Des: ton → kton SELALU 1 desimal bertanda ('−6,5' / '+0,2'). */
  function k1s(v) {
    if (v === null || v === undefined) return null;
    var s = Py.fixed(Math.abs(v) / 1000.0, 1).replace('.', ',');
    return v < 0 ? '−' + s : '+' + s;
  }
  function hd(iso, withYear) {
    var y = Number(iso.slice(0, 4)),
      m = Number(iso.slice(5, 7)),
      d = Number(iso.slice(8, 10));
    return withYear ? d + ' ' + MON[m] + ' ' + y : d + ' ' + MON[m];
  }
  function naAlasan(kode, site, nilai) {
    if (kode === 'a') return site + ': ' + NA_BELUM_KIRIM;
    if (kode === 'b') return site + ': ' + NA_MENUNGGU_SYNC;
    if (kode === 'c') return site + ': ' + NA_TIDAK_WAJAR + ' (' + Py.commas(Py.fixed(nilai, 0)) + '), cek OPTA';
    throw Py.err('ValueError', "kode n/a tidak dikenal: '" + kode + "'");
  }

  // ---------------------------------------------------------------- Book (file-1)
  function Book(grid, dc, plan, sync, cgLast, syncRows, syncTs, sheetTz, syncK1) {
    this.g = grid;
    this.dc = dc; // Map iso → indeks kolom
    this.plan = plan;
    this.sync = sync; // iso | null
    this.cg_last = cgLast;
    this.sync_rows = syncRows || [];
    this.sync_ts = syncTs || null; // {iso, H, M, S} | null
    this.sheet_tz = sheetTz;
    this.sync_k1 = syncK1;
    this.dates = Array.from(dc.keys()).sort();
  }
  Book.prototype.at = function (row, date) {
    if (!this.dc.has(date)) return null;
    var i = this.dc.get(date);
    var r = this.g[row - 1];
    return num(r === undefined ? undefined : r[i]);
  };
  Book.prototype.last_barging = function (site) {
    var last = null;
    for (var j = 0; j < this.dates.length; j++) {
      var x = this.at(BARG_DAY[site], this.dates[j]);
      if (Py.truthy(x) && x > 1) last = this.dates[j];
    }
    return last;
  };
  Book.prototype.plan_month = function (site, month) {
    var rtc = num(this.plan[PLAN_RTC[site] - 1][month]);
    var ptc = num(this.plan[PLAN_PTC[site] - 1][month]);
    return (Py.truthy(rtc) ? rtc : 0.0) + (Py.truthy(ptc) ? ptc : 0.0);
  };

  function getVals(io, range) {
    var res = io.sheetsGet(range) || {};
    return res.values || [];
  }

  /** load_book(): baca 'Skenario 0', 'Plan', OPTA_sync_log (K1, H, A:H). */
  function loadBook(io) {
    var vals = getVals(io, "'" + TAB + "'!A1:CT140");
    var g = vals.map(function (r) {
      var row = r.slice();
      while (row.length < 98) row.push('');
      return row;
    });
    while (g.length < 140) g.push(new Array(98).fill(''));
    var dc = new Map();
    (g[1] || []).forEach(function (vv, i) {
      var n = num(vv);
      if (Py.truthy(n) && n > 40000 && n < 60000) dc.set(Py.serialToIso(n), i);
    });

    var vals2 = getVals(io, "'Plan'!A1:R110");
    var plan = vals2.map(function (r) {
      var row = r.slice();
      while (row.length < 18) row.push('');
      return row;
    });
    while (plan.length < 110) plan.push(new Array(18).fill(''));

    var sync = null,
      syncTs = null,
      syncK1 = null,
      sheetTz = null;
    try {
      var k1 = getVals(io, "'OPTA_sync_log'!K1");
      if (k1.length && k1[0] && k1[0].length && Py.str(k1[0][0]).trim()) syncK1 = Py.str(k1[0][0]).trim();
    } catch (e) {}
    try {
      var hv = getVals(io, "'OPTA_sync_log'!H2:H2000");
      var hs = [];
      hv.forEach(function (r) {
        if (r && r.length && Py.truthy(num(r[0]))) hs.push(num(r[0]));
      });
      if (hs.length) {
        var mx = Math.max.apply(null, hs);
        var ms = Date.UTC(1899, 11, 30) + Math.round(mx * 864e8) / 1e3;
        var dt = new Date(ms);
        sync = dt.toISOString().slice(0, 10);
        syncTs = { iso: sync, H: dt.getUTCHours(), M: dt.getUTCMinutes(), S: dt.getUTCSeconds() };
      }
    } catch (e) {}
    sheetTz = 'Asia/Makassar';

    var cgLast = null,
      syncRows = [];
    try {
      var rows4 = getVals(io, "'OPTA_sync_log'!A2:H2000");
      syncRows = rows4;
      rows4.forEach(function (r) {
        if (r.length < 5) return;
        var sec = r.length > 2 ? Py.str(r[2]).trim() : '';
        var d = r.length > 4 ? num(r[4]) : null;
        if ((sec === 'PTR' || sec === 'RTC' || sec === 'PTC') && Py.truthy(d) && d > 40000 && d < 60000) {
          var dd = Py.serialToIso(d);
          if (cgLast === null || dd > cgLast) cgLast = dd;
        }
      });
    } catch (e) {}
    return new Book(g, dc, plan, sync, cgLast, syncRows, syncTs, sheetTz, syncK1);
  }

  // ---------------------------------------------------------------- OPTA / Metabase (file-5, file-6)
  function client(io) {
    if (!io.metabase) throw Py.err('RuntimeError', io.metabaseWhy || 'kredensial Metabase tidak ada');
    return io.metabase;
  }

  function seriesSql(first, last, plist) {
    return (
      '\nWITH dedup AS (\n' +
      '  SELECT t.site_id, t.periode, s.name AS site, d.parameter_id, d.nilai,\n' +
      '         d.send_count, d.detail_id,\n' +
      '         ROW_NUMBER() OVER (PARTITION BY d.detail_id\n' +
      '           ORDER BY d.send_count DESC, d.updated_at DESC) rn\n' +
      '  FROM optadb_live.transaction_detail_data_actual d\n' +
      '  JOIN optadb_live.transaction_data_actual t ON t.transaction_id = d.transaction_id\n' +
      '  JOIN optadb_live.opta_m_sites s ON s.id = t.site_id\n' +
      "  WHERE t.periode BETWEEN '" + first + "' AND '" + last + "'\n" +
      '    AND d.parameter_id IN (' + plist + ')\n' +
      "    AND s.name <> 'All Site'\n" +
      ')\n' +
      'SELECT site, parameter_id AS par, periode, SUM(COALESCE(nilai,0)) AS ton,\n' +
      '       SUM(CASE WHEN nilai IS NULL THEN 1 ELSE 0 END) AS n_null, COUNT(*) AS n_row\n' +
      'FROM dedup WHERE rn = 1\n' +
      'GROUP BY 1,2,3\n' +
      'ORDER BY 1,2,3\n'
    );
  }

  /** fetch_opta_series (mapSite=true) / fetch_opta_series_raw (mapSite=false). Kunci 'site|par|day'. */
  function fetchOptaSeries(io, year, month, params, sites, mapSite) {
    var mb = client(io);
    var first = year + '-' + Py.pad2(month) + '-01';
    var last = year + '-' + Py.pad2(month) + '-' + Py.pad2(Py.monthDays(year, month));
    var out = new Map();
    mb.dataset(seriesSql(first, last, params.join(','))).forEach(function (r) {
      var day = Py.str(r.periode).slice(0, 10);
      var name = Py.str(r.site).trim();
      var mapped = mapSite ? (has(OPTA_SITE_MAP, name) ? OPTA_SITE_MAP[name] : name) : name;
      if (sites && sites.indexOf(mapped) < 0) return;
      var key = mapped + '|' + Py.int(r.par) + '|' + day;
      var ton = Py.float(Py.truthy(r.ton) ? r.ton : 0.0);
      var nn = Py.int(Py.truthy(r.n_null) ? r.n_null : 0);
      var nr = Py.int(Py.truthy(r.n_row) ? r.n_row : 0);
      var prev = out.get(key);
      if (!prev) out.set(key, { ton: ton, n_null: nn, n_row: nr });
      else {
        prev.ton += ton;
        prev.n_null += nn;
        prev.n_row += nr;
      }
    });
    return out;
  }

  function hasData(rec) {
    if (!rec) return false;
    return Py.int(has(rec, 'n_row') ? rec.n_row : 0) > Py.int(has(rec, 'n_null') ? rec.n_null : 0);
  }

  /** _id: format Indonesia (titik ribuan, koma desimal). */
  function fmtId(n, desimal) {
    var t;
    try {
      t = Py.commas(Py.fixed(Py.float(n), desimal || 0));
    } catch (e) {
      return Py.str(n);
    }
    return t.replace(/,/g, '\u0000').replace(/\./g, ',').replace(/\u0000/g, '.');
  }

  function colLetters(n) {
    var out = '';
    while (n > 0) {
      var r = (n - 1) % 26;
      n = Math.floor((n - 1) / 26);
      out = String.fromCharCode(65 + r) + out;
    }
    return out;
  }

  function alamat(book, row, day) {
    if (!book.dc.has(day)) return null;
    return colLetters(Py.int(book.dc.get(day)) + 1) + Py.int(row);
  }

  function cell(book, row, day) {
    try {
      return book.at(Py.int(row), day);
    } catch (e) {
      return null;
    }
  }

  function cgBmoActual(raw, day) {
    var total = 0.0,
      ada = false,
      komp = [];
    ['BMO 1', 'BMO 2'].forEach(function (site) {
      var p5 = raw.get(site + '|5|' + day),
        p6 = raw.get(site + '|6|' + day);
      if (hasData(p5) || hasData(p6)) {
        var a = p5 && Py.truthy(p5.ton) ? p5.ton : 0.0;
        var b = p6 && Py.truthy(p6.ton) ? p6.ton : 0.0;
        var v = a + b;
        komp.push(site + ' p5+p6 ' + fmtId(v, 3));
        total += v;
        ada = true;
        return;
      }
      var p3 = raw.get(site + '|3|' + day);
      if (hasData(p3)) {
        komp.push(site + ' p3 ' + fmtId(p3.ton, 3));
        total += p3.ton;
        ada = true;
      }
    });
    if (!ada) return [null, 'OPTA tidak punya baris BMO 1 maupun BMO 2'];
    return [total, komp.join(' + ')];
  }

  function auditCgBmo(io, book, year, month, dayA, rowSheet) {
    var raw = fetchOptaSeries(io, year, month, [3].concat(CG_PARAMS), ['BMO 1', 'BMO 2'], false);
    var corr = [];
    var last = Py.monthDays(year, month);
    if (dayA.slice(0, 7) === year + '-' + Py.pad2(month)) last = Math.min(last, Py.int(dayA.slice(8, 10)));
    for (var d = 1; d <= last; d++) {
      var day = year + '-' + Py.pad2(month) + '-' + Py.pad2(d);
      var sv = cell(book, rowSheet, day);
      var r = cgBmoActual(raw, day),
        akt = r[0],
        ket = r[1];
      if (akt === null) {
        if (sv !== null && sv > 0)
          corr.push({ site: 'BMO 1&2', day: day, jenis: 'CG', sheet: sv, opta_raw: null, baru: null, status: 'UNVERIFIED', kode_na: 'a', alasan: 'belum dikirim site ke OPTA' });
        continue;
      }
      if (sv === null) continue;
      if (Math.abs(sv - akt) <= 1.0) continue;
      corr.push({ site: 'BMO 1&2', day: day, jenis: 'CG', sheet: sv, opta_raw: akt, baru: akt, status: 'FIXED', alasan: 'sheet ' + fmtId(sv, 3) + ' != OPTA ' + fmtId(akt, 3) + ' (' + ket + ')' });
    }
    return corr;
  }

  function auditBarging(io, book, year, month, dayA, rowsMap) {
    var series = fetchOptaSeries(io, year, month, [9], SITES, true);
    var corr = [];
    SITES.forEach(function (site) {
      for (var d = 1; d <= Py.int(dayA.slice(8, 10)); d++) {
        var day = year + '-' + Py.pad2(month) + '-' + Py.pad2(d);
        var sv = cell(book, rowsMap[site], day);
        var rec = series.get(site + '|9|' + day);
        var ov = rec ? rec.ton : null;
        if (sv === null && ov === null) continue;
        if (ov !== null && ov > 1000000) {
          corr.push({ site: site, day: day, jenis: 'BARGING', sheet: sv, opta_raw: ov, baru: null, status: 'DITOLAK', kode_na: 'c', alasan: 'nilai OPTA tidak wajar (' + fmtId(ov, 0) + ')' });
          continue;
        }
        if (sv === null) continue;
        if (ov !== null && Math.abs(sv - ov) <= 1.0) continue;
        if (ov === null) {
          corr.push({ site: site, day: day, jenis: 'BARGING', sheet: sv, opta_raw: null, baru: null, status: 'UNVERIFIED', kode_na: 'a', alasan: 'belum dikirim site ke OPTA' });
        } else if (ov === 0.0) {
          var sel = alamat(book, rowsMap[site], day);
          corr.push({
            site: site, day: day, jenis: 'BARGING', sheet: sv, opta_raw: 0.0, baru: null, status: 'UNVERIFIED', kode_na: 'b', sel: sel,
            alasan: 'OPTA 0 (Terkirim) tapi sheet ' + fmtId(sv, 0) + (sel ? ' (sel ' + sel + ')' : '') + '; sel tidak berasal dari OPTA',
          });
        } else {
          corr.push({
            site: site, day: day, jenis: 'BARGING', sheet: sv, opta_raw: ov, baru: ov, status: 'FIXED', sel: alamat(book, rowsMap[site], day),
            alasan: 'sheet ' + fmtId(sv, 3) + ' != OPTA ' + fmtId(ov, 3) + ' (sheet memuat plan / copy-down)',
          });
        }
      }
    });
    return corr;
  }

  function auditCg(io, book, year, month, dayA, ptcRows) {
    var series = fetchOptaSeries(io, year, month, [3].concat(CG_PARAMS), ['BMO3'], true);
    var corr = [];
    Object.keys(ptcRows).forEach(function (site) {
      var row = ptcRows[site];
      for (var d = 1; d <= Py.int(dayA.slice(8, 10)); d++) {
        var day = year + '-' + Py.pad2(month) + '-' + Py.pad2(d);
        var sv = cell(book, row, day);
        if (sv === null) continue;
        var p3 = series.get(site + '|3|' + day);
        var p56 = CG_PARAMS.map(function (p) {
          return series.get(site + '|' + p + '|' + day);
        });
        var p56ton = p56.reduce(function (s, x) {
          return s + (x && has(x, 'ton') ? x.ton : 0.0);
        }, 0);
        var p56has = p56.some(hasData);
        var p3has = hasData(p3);
        if (p56has && Math.abs(sv - p56ton) <= 1.0) continue;
        if (p3has && Math.abs(sv - p3.ton) <= 1.0) continue;
        if (p3has && p3.ton === 0 && sv > 0)
          corr.push({ site: site, day: day, jenis: 'CG', sheet: sv, opta_raw: 0.0, baru: 0.0, alasan: 'OPTA parameter 3 = 0 (status Terkirim); sel sheet berisi angka plan PTC' });
        else if (p3has) corr.push({ site: site, day: day, jenis: 'CG', sheet: sv, opta_raw: p3.ton, baru: p3.ton, alasan: 'sheet ' + fmtId(sv, 3) + ' != OPTA ' + fmtId(p3.ton, 3) });
        else corr.push({ site: site, day: day, jenis: 'CG', sheet: sv, opta_raw: null, baru: null, kode_na: 'a', alasan: 'belum dikirim site ke OPTA' });
      }
    });
    return corr;
  }

  function fetchOptaStatus(io, year, month, day, params) {
    var mb = client(io);
    var sql =
      '\nWITH t_last AS (\n' +
      '  SELECT DISTINCT ON (t.transaction_id)\n' +
      '         t.transaction_id, t.site_id, t.status\n' +
      '  FROM optadb_live.transaction_data_actual t\n' +
      '  WHERE t.type_id = 1\n' +
      "    AND t.periode = '" + day + "'\n" +
      '  ORDER BY t.transaction_id, t.send_count DESC, t.updated_at DESC\n' +
      '), d_last AS (\n' +
      '  SELECT DISTINCT ON (d.detail_id)\n' +
      '         d.detail_id, d.transaction_id, d.parameter_id, d.nilai\n' +
      '  FROM optadb_live.transaction_detail_data_actual d\n' +
      '  WHERE d.parameter_id IN (' + params.join(',') + ')\n' +
      '  ORDER BY d.detail_id, d.updated_at DESC, d.send_count DESC\n' +
      ')\n' +
      'SELECT s.name AS site, d.parameter_id AS par, t.status AS status,\n' +
      '       SUM(COALESCE(d.nilai,0)) AS ton,\n' +
      '       COUNT(*) AS n_row,\n' +
      '       SUM(CASE WHEN d.nilai IS NULL THEN 1 ELSE 0 END) AS n_null\n' +
      'FROM d_last d\n' +
      'JOIN t_last t ON t.transaction_id = d.transaction_id\n' +
      'JOIN optadb_live.opta_m_sites s ON s.id = t.site_id\n' +
      "WHERE s.name <> 'All Site'\n" +
      'GROUP BY 1,2,3\n' +
      'ORDER BY 1,2\n';
    var out = new Map();
    mb.dataset_full(sql).forEach(function (r) {
      var name = Py.str(r.site).trim();
      out.set(name + '|' + Py.int(r.par), {
        status: Py.truthy(r.status) ? Py.str(r.status) : '',
        ton: Py.float(Py.truthy(r.ton) ? r.ton : 0.0),
        n_row: Py.int(Py.truthy(r.n_row) ? r.n_row : 0),
        n_null: Py.int(Py.truthy(r.n_null) ? r.n_null : 0),
      });
    });
    return out;
  }

  function fetchCgP3(io, year, month, day) {
    var mb = client(io);
    var sql =
      '\nWITH t_last AS (\n' +
      '  SELECT DISTINCT ON (t.transaction_id)\n' +
      '         t.transaction_id, t.site_id, t.periode, t.status, t.send_count\n' +
      '  FROM optadb_live.transaction_data_actual t\n' +
      '  WHERE t.type_id = 1\n' +
      "    AND t.periode = '" + day + "'\n" +
      '  ORDER BY t.transaction_id, t.send_count DESC, t.updated_at DESC\n' +
      '), d_last AS (\n' +
      '  SELECT DISTINCT ON (d.detail_id)\n' +
      '         d.detail_id, d.transaction_id, d.nilai\n' +
      '  FROM optadb_live.transaction_detail_data_actual d\n' +
      '  WHERE d.parameter_id = 3\n' +
      '  ORDER BY d.detail_id, d.updated_at DESC, d.send_count DESC\n' +
      ')\n' +
      'SELECT s.name AS site, SUM(COALESCE(d.nilai,0)) AS ton, COUNT(*) AS n_row\n' +
      'FROM d_last d\n' +
      'JOIN t_last t ON t.transaction_id = d.transaction_id\n' +
      'JOIN optadb_live.opta_m_sites s ON s.id = t.site_id\n' +
      "WHERE t.status = 'Terkirim'\n" +
      '  AND d.nilai IS NOT NULL\n' +
      "  AND s.name <> 'All Site'\n" +
      'GROUP BY 1\n' +
      'ORDER BY 1\n';
    var out = {};
    mb.dataset_full(sql).forEach(function (r) {
      out[Py.str(r.site).trim()] = Py.float(Py.truthy(r.ton) ? r.ton : 0.0);
    });
    return out;
  }

  function r3mmpSql(year, paramClause) {
    return (
      '\nWITH ranked AS (\n' +
      '  SELECT t.transaction_id, t.site_id, s.name AS site,\n' +
      '         d.parameter_id, d.periode_bulan, d.nilai,\n' +
      '         ROW_NUMBER() OVER (\n' +
      '           PARTITION BY t.transaction_id, d.parameter_id, d.periode_bulan\n' +
      '           ORDER BY d.send_count DESC, d.updated_at DESC, d.detail_id DESC) rn\n' +
      '  FROM optadb_live.transaction_detail_data_planning d\n' +
      '  JOIN optadb_live.transaction_data_planning t\n' +
      '         ON t.transaction_id = d.transaction_id\n' +
      '  JOIN optadb_live.opta_m_sites s ON s.id = t.site_id\n' +
      '  WHERE t.type_id = 7                       -- R3MMP\n' +
      '    AND d.periode_tahun = ' + year + '\n' +
      paramClause +
      '    AND t.site_id <> 1                      -- All Site' + (paramClause.indexOf('= 9') >= 0 ? ' = total\n' : ' = total, jangan dijumlah\n') +
      ')\n' +
      'SELECT site, periode_bulan AS bln, SUM(nilai) AS ton\n' +
      'FROM ranked WHERE rn = 1\n' +
      'GROUP BY 1, 2\n'
    );
  }
  var R3MMP_CG_CLAUSE = '    AND d.parameter_id IN (5, 6)            -- Pit to CPP + ROM to CPP\n';
  var R3MMP_CG_SRC = 'OPTA R3MMP parameter 5+6 (Pit to CPP + ROM to CPP), dedupe per transaksi/bulan, tanpa All Site';
  var R3MMP_BARG_SRC = 'OPTA R3MMP parameter 9 (Coal Barging), dedupe per transaksi/bulan, tanpa All Site';
  var R3MMP_BARG_CLAUSE = '    AND d.parameter_id = 9                  -- Coal Barging\n';

  function pivotMetabase(rows) {
    var monthly = {},
      seen = {};
    rows.forEach(function (r) {
      var siteRaw = (Py.truthy(r.site) ? String(r.site) : '').trim();
      var site = OPTA_SITE_MAP[siteRaw];
      if (!site) return;
      var bln = (Py.truthy(r.bln) ? Py.str(r.bln) : '').trim();
      var m = MONTH_ID.indexOf(bln) + 1;
      if (!m) return;
      var val = r.ton;
      if (val === null || val === undefined) return;
      monthly[site] = monthly[site] || {};
      monthly[site][m] = (has(monthly[site], m) && monthly[site][m] !== undefined ? monthly[site][m] : 0.0) + Py.float(val);
      seen[site] = seen[site] || {};
      seen[site][m] = true;
    });
    if (!Object.keys(monthly).length) return {};
    SITES.forEach(function (s) {
      for (var m = 1; m <= 12; m++)
        if (!(seen[s] && seen[s][m])) {
          monthly[s] = monthly[s] || {};
          monthly[s][m] = null;
        }
    });
    return monthly;
  }

  function PlanR3MMP(monthly) {
    this.monthly = monthly;
  }
  PlanR3MMP.prototype.month = function (site, m) {
    var v = this.monthly[site] ? this.monthly[site][m] : undefined;
    return v === null || v === undefined ? null : Py.float(v);
  };
  PlanR3MMP.prototype.daily = function (site, m, year) {
    var v = this.month(site, m);
    return v === null ? null : v / Py.monthDays(year, m);
  };
  PlanR3MMP.prototype.ytd = function (site, m, day, year) {
    var total = 0.0;
    for (var mm = 1; mm < m; mm++) {
      var v = this.month(site, mm);
      if (v === null) return null;
      total += v;
    }
    var d = this.daily(site, m, year);
    if (d === null) return null;
    return total + d * day;
  };

  /**
   * _read_cache: io.readCache(kind) → isi berkas cache {fetched, year, data:{monthly}} yang masih segar
   * (≤ 12 jam; pengecekan umur di sisi io) atau null. Kunci bulan JSON "8" → 8; kunci non-integer dibuang.
   */
  function readCache(io, kind) {
    if (!io.readCache) return null;
    try {
      var d = io.readCache(kind);
      if (!d) return null;
      var data = d.data || {};
      var m2 = {};
      var monthly = data.monthly || {};
      Object.keys(monthly).forEach(function (site) {
        m2[site] = {};
        Object.keys(monthly[site]).forEach(function (k) {
          if (/^\s*[+-]?\d+\s*$/.test(k)) m2[site][parseInt(k, 10)] = monthly[site][k];
        });
      });
      data.monthly = m2;
      return data;
    } catch (e) {
      return null;
    }
  }
  /** _write_cache: io.writeCache(kind, {fetched, year, data}) bila tersedia. */
  function writeCache(io, kind, year, data) {
    if (!io.writeCache) return;
    try {
      io.writeCache(kind, { year: year, data: data });
    } catch (e) {}
  }

  /** load_plan(year) → [PlanR3MMP|null, alasan]. */
  function loadPlan(io, year) {
    var cached = readCache(io, 'cg');
    if (cached && Object.keys(cached).length) return [new PlanR3MMP(cached.monthly), ''];
    if (!io.metabase) return [null, io.metabaseWhy];
    try {
      var monthly = pivotMetabase(io.metabase.dataset(r3mmpSql(year, R3MMP_CG_CLAUSE)));
      if (Object.keys(monthly).length) {
        writeCache(io, 'cg', year, { monthly: monthly, source: R3MMP_CG_SRC });
        return [new PlanR3MMP(monthly), ''];
      }
      return [null, 'terhubung ke Metabase, tapi tabel/kolom R3MMP tidak ditemukan otomatis — set METABASE_R3MMP_CARD_ID'];
    } catch (e) {
      return [null, 'query R3MMP gagal: ' + errStr(e)];
    }
  }
  function loadBargingPlan(io, year) {
    var cached = readCache(io, 'barg');
    if (cached && Object.keys(cached).length) return [new PlanR3MMP(cached.monthly), ''];
    if (!io.metabase) return [null, io.metabaseWhy];
    var monthly;
    try {
      monthly = pivotMetabase(io.metabase.dataset(r3mmpSql(year, R3MMP_BARG_CLAUSE)));
    } catch (e) {
      return [null, 'query barging R3MMP gagal: ' + errStr(e)];
    }
    if (!Object.keys(monthly).length) return [null, 'query jalan tapi tidak ada angka plan Coal Barging R3MMP'];
    writeCache(io, 'barg', year, { monthly: monthly, source: R3MMP_BARG_SRC });
    return [new PlanR3MMP(monthly), ''];
  }

  // ---------------------------------------------------------------- ClickUp (file-1 clickup_lines)
  function clickupLines(tasks, today) {
    var rows = [];
    tasks.forEach(function (t) {
      if (has(t, '_err')) return;
      var due = t.due || null;
      var icon, rank;
      if ((due && due < today) || t.status === 'late') {
        icon = '⛔';
        rank = 0;
      } else if (t.status === 'on progress' || t.status === 'in progress') {
        icon = '⏳';
        rank = 1;
      } else {
        icon = '🗓️';
        rank = 2;
      }
      var parts = [t.name];
      var site = t.site,
        dic = t.dic;
      if (Py.truthy(site)) parts.push(Py.str(site));
      if (Py.truthy(dic) && Py.str(dic) !== Py.str(Py.truthy(site) ? site : '')) parts.push(Py.str(dic));
      parts.push(due ? 'due ' + hd(due) : 'tanpa due');
      rows.push({ rank: rank, ord: due ? Py.isoToUtc(due) / 864e5 : 99999999 * 1e9, line: icon + ' ' + parts.join(' · ') });
    });
    rows.sort(function (a, b) {
      return a.rank - b.rank || a.ord - b.ord;
    });
    return rows.map(function (r) {
      return r.line;
    });
  }

  // ---------------------------------------------------------------- tanggal sesi (file-1)
  /** resolve_A(book, now) → iso. now = Py.witaNow(ms). */
  function resolveA(book, now) {
    var h1 = Py.addDays(now.date, -1);
    var act = h1;
    if (book && book.cg_last) {
      try {
        var cl = Py.checkIso(book.cg_last);
        if (cl > h1) act = cl;
      } catch (e) {
        act = h1;
      }
    }
    var dc = (book && book.dc) || new Map();
    var guard = 0;
    while (!dc.has(act) && guard < 30) {
      act = Py.addDays(act, -1);
      guard++;
    }
    return act;
  }

  /** _last_sync_map (dipakai snapshot/gate). Map 'sectionsite' → iso, urutan sisip = Python. */
  function lastSyncMap(book, A) {
    var out = new Map();
    var rows = book.sync_rows || [];
    if (!rows.length) throw Py.err('RuntimeError', 'OPTA_sync_log tidak terbaca (0 baris)');
    var gagal = 0;
    rows.forEach(function (sr) {
      try {
        var key = Py.str(idx(sr, 2)).trim() + '' + Py.str(idx(sr, 3)).trim();
        var iso = Py.serialToIso(Py.int(Py.float(idx(sr, 4))));
        if (iso <= A && iso > (out.get(key) || '')) out.set(key, iso);
      } catch (e) {
        gagal++;
      }
    });
    if (!out.size) throw Py.err('RuntimeError', 'peta sync kosong (0 pasangan terbaca, ' + gagal + ' gagal)');
    return out;
  }

  // ---------------------------------------------------------------- build (file-1)
  var state = { lastNaFindings: [], lastK1: null };

  function build(io, book, tasks, now, clickupErr) {
    var VERIFY_OPTA = io.verifyOpta !== false;
    var today = now.date;
    var asOf = today;
    var A = resolveA(book, now);
    var y = Number(A.slice(0, 4)),
      m = Number(A.slice(5, 7));
    var dim = Py.monthDays(y, m);
    var actDay = Number(A.slice(8, 10));
    var sisa = dim - actDay;

    var L = [];
    L.push('📊 *Monitoring Coal Supply Chain 2026 – All Site (As of ' + hd(asOf, true) + ')*');
    var nxt = Py.addDays(A, 1);
    var endY = Number(nxt.slice(0, 4)),
      endM = Number(nxt.slice(5, 7));
    var endD = Py.monthDays(endY, endM);
    var last = endD + ' ' + MON[endM];
    if (endY !== y) last = endD + ' ' + MON[endM] + ' ' + endY;
    var h1s = Py.addDays(asOf, -1);
    var tglAkt = 'Aktual s.d. ' + hd(A);
    if (A < h1s) {
      var gap = Py.daysBetween(h1s, A);
      tglAkt = 'Aktual s.d. ' + hd(A) + ' ⚠️ data H-1 belum masuk' + (gap ? ' (' + gap + ' hari)' : '');
    }
    L.push('🗓️ _' + tglAkt + ' · Plan R3MMP ' + hd(nxt) + '–' + last + '_');
    L.push('');
    L.push('📌 *BAGIAN 1 · ACHIEVEMENT PRODUKSI*');

    function pct(act, plan) {
      return Py.truthy(plan) && act !== null && act !== undefined ? Py.fixed(Py.div(act, plan) * 100, 0) + '%' : 'n/a';
    }
    function shown(v, fmt) {
      if (v === null || v === undefined) return null;
      try {
        return Py.float(String(fmt(v)).replace(/\./g, '').replace(/,/g, '.'));
      } catch (e) {
        return v;
      }
    }
    var prevEnd = Py.addDays(y + '-' + Py.pad2(m) + '-01', -1);
    function n1(v) {
      return Py.fixed(v / 1000, 1).replace('.', ',');
    }

    var bp = loadBargingPlan(io, y);
    var bargPlan = bp[0];
    function planBargDaily(s, mm) {
      if (bargPlan === null) return null;
      var v = bargPlan.month(s, mm);
      if (v === null) return null;
      return v / Py.monthDays(y, mm);
    }
    function planDailyRow(row, mm) {
      var v;
      try {
        v = Py.float(book.plan[row - 1][mm]);
      } catch (e) {
        return null;
      }
      return v / Py.monthDays(y, mm);
    }
    function planCgDaily(s, mm) {
      var pm = book.plan_month(s, mm);
      return Py.truthy(pm) ? pm / Py.monthDays(y, mm) : null;
    }
    var HAUL_DAY = { BUMA: 11, MTL: 12 };
    var HAUL_CUM = { BUMA: 23, MTL: 24 };
    var PLAN_HAUL = { BUMA: 50, MTL: 51 };

    var NA_FINDINGS = [];

    function blok(no, judul, satuan, rows, fmt, catatan, tanda, kode, alasanNa) {
      tanda = tanda || {};
      kode = kode || {};
      alasanNa = alasanNa || {};
      L.push('');
      L.push('*' + no + '. ' + judul + '* _' + satuan + '_');
      var lengkap = true,
        nNone = 0;
      rows.forEach(function (r) {
        var lab = r[0],
          act = r[1],
          plan = r[2];
        if (act === null) nNone++;
        if (plan === null || act === null) lengkap = false;
        var aTxt = act !== null ? fmt(act) : 'n/a';
        var tag = act !== null && has(tanda, lab) ? ' ' + tanda[lab] : '';
        if (act === null)
          NA_FINDINGS.push({
            blok: no + '. ' + judul, site: lab, field: 'actual',
            kode: has(kode, lab) ? kode[lab] : 'b',
            alasan: (has(alasanNa, lab) && alasanNa[lab]) || lab + ': ' + NA_MENUNGGU_SYNC,
            sumber: 'Google Sheets / OPTA',
          });
        if (plan === null) {
          NA_FINDINGS.push({ blok: no + '. ' + judul, site: lab, field: 'plan', alasan: 'plan belum tersedia', sumber: 'OPTA R3MMP (Metabase)' });
          L.push('▪ ' + lab + ' ' + aTxt);
          return;
        }
        var pTxt = fmt(plan);
        L.push('▪ ' + lab + ' ' + aTxt + '/' + pTxt + ' · ' + pct(shown(act, fmt), shown(plan, fmt)) + tag);
      });
      var taShown = 0,
        tpShown = 0;
      rows.forEach(function (r) {
        if (r[1] !== null) taShown += shown(r[1], fmt);
      });
      rows.forEach(function (r) {
        if (r[1] !== null && r[2] !== null) tpShown += shown(r[2], fmt);
      });
      function num2txt(v) {
        if (satuan === 'Mt') return Py.fixed(v, 2).replace('.', ',');
        return Py.fixed(v, 1).replace('.', ',');
      }
      if (nNone === rows.length) L.push('▪ *Total: n/a*');
      else if (lengkap) L.push('▪ *Total: ' + num2txt(taShown) + '/' + num2txt(tpShown) + ' · ' + pct(taShown, tpShown) + '*');
      else if (nNone) L.push('▪ *Total: ' + num2txt(taShown) + ' dari site yang tersedia*');
      else L.push('▪ *Total: ' + num2txt(taShown) + '*');
      if (catatan) L.push(catatan);
    }

    // last_sync: (section|site) → iso terakhir ≤ A
    var lastSync = new Map();
    (book.sync_rows || []).forEach(function (sr) {
      try {
        var key = Py.str(idx(sr, 2)).trim() + '|' + Py.str(idx(sr, 3)).trim();
        var iso = Py.serialToIso(Py.int(Py.float(idx(sr, 4))));
        if (iso <= A && iso > (lastSync.get(key) || '')) lastSync.set(key, iso);
      } catch (e) {}
    });
    function ls(sec, site) {
      var v = lastSync.get(sec + '|' + site);
      return v === undefined ? null : v;
    }

    var bargCorr = [],
      cgCorr = [],
      auditErr = null;
    if (VERIFY_OPTA) {
      try {
        bargCorr = auditBarging(io, book, y, m, A, BARG_DAY);
        cgCorr = auditCg(io, book, y, m, A, { BMO3: 67 });
        cgCorr = cgCorr.concat(auditCgBmo(io, book, y, m, A, CG_CUM_D['BMO 1&2']));
      } catch (e) {
        auditErr = errStr(e);
        bargCorr = [];
        cgCorr = [];
      }
    }
    var fixIdx = new Map();
    bargCorr.concat(cgCorr).forEach(function (c) {
      fixIdx.set(c.jenis + '|' + c.site + '|' + c.day, c);
    });

    var tglDipakai = new Set();
    var stCache = new Map();
    function optaStatus(day) {
      if (!VERIFY_OPTA) return new Map();
      if (stCache.has(day)) return stCache.get(day);
      var v;
      try {
        v = fetchOptaStatus(io, y, m, day, [3, 5, 6, 9]);
      } catch (e) {
        v = new Map();
      }
      stCache.set(day, v);
      return v;
    }
    function kodeNa(s, day, par) {
      var st = optaStatus(day);
      var names = s === 'BMO 1&2' ? OPTA_BMO12 : [has(OPTA_SITE, s) ? OPTA_SITE[s] : null];
      var pars = par ? [par] : [3].concat(CG_PARAMS);
      var adaTerkirim = false;
      for (var i = 0; i < names.length; i++) {
        if (!names[i]) continue;
        for (var j = 0; j < pars.length; j++) {
          var r = st.get(names[i] + '|' + pars[j]);
          if (!r) continue;
          if (r.ton > BATAS_WAJAR) return ['c', r.ton];
          if (r.status === 'Terkirim' && r.n_row > r.n_null) adaTerkirim = true;
        }
      }
      return [adaTerkirim ? 'b' : 'a', null];
    }

    var kodeBarg = {};
    function actBarg(s, day) {
      var d = day || A;
      var v = VERIFY_OPTA ? book.at(BARG_DAY[s], d) : actSheet(BARG_DAY[s], 'Barging', s.replace(' 1&2', ''));
      if (VERIFY_OPTA) {
        var fx = fixIdx.get('BARGING|' + s + '|' + d);
        if (fx) {
          if (fx.baru === null) {
            var kk = fx.kode_na || kodeNa(s, d, 9)[0];
            kodeBarg[s] = kk;
            return [null, naAlasan(kk, s, fx.opta_raw)];
          }
          tglDipakai.add(d);
          return [fx.baru, null];
        }
        if (ls('Barging', s.replace(' 1&2', '')) !== d) {
          var r = kodeNa(s, d, 9);
          kodeBarg[s] = r[0];
          return [null, naAlasan(r[0], s, r[1])];
        }
        tglDipakai.add(d);
        return [v, null];
      }
      if (v === null) {
        kodeBarg[s] = 'b';
        return [null, naAlasan('b', s)];
      }
      return [v, null];
    }
    /** _act (dipakai hanya bila VERIFY_OPTA mati). */
    function actSheet(row, section, site) {
      var v = book.at(row, A);
      if (v === null) return null;
      if (ls(section, site) !== A) return null;
      return v;
    }

    var optaSrc = new Set();
    var p3Cache = new Map();
    function cgP3(day) {
      if (!VERIFY_OPTA) return {};
      if (p3Cache.has(day)) return p3Cache.get(day);
      var v;
      try {
        v = fetchCgP3(io, y, m, day);
      } catch (e) {
        v = {};
      }
      p3Cache.set(day, v);
      return v;
    }
    function cgP3Site(s, day) {
      var p3 = cgP3(day);
      if (s === 'BMO 1&2') {
        var vals = OPTA_BMO12.filter(function (x) {
          return has(p3, x) && p3[x] !== null;
        }).map(function (x) {
          return p3[x];
        });
        return vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) : null;
      }
      var site = OPTA_SITE[s];
      return site && has(p3, site) ? p3[site] : null;
    }

    /** _mtd (jalur VERIFY_OPTA mati). */
    function mtdSheet(cumRow, section, site) {
      var cut = A,
        day = actDay;
      if (section === 'Barging' || section === 'Hauling') {
        var lsv = ls(section, site);
        if (lsv !== A) {
          cut = lsv || prevEnd;
          day = Py.daysBetween(cut, prevEnd);
          if (day <= 0) {
            cut = A;
            day = actDay;
          }
        }
      }
      var c1 = book.at(cumRow, cut),
        c0 = book.at(cumRow, prevEnd);
      if (c1 === null || c0 === null) return [null, day];
      return [c1 - c0, day];
    }

    function mtdBarg(s) {
      if (!VERIFY_OPTA) return [mtdSheet(BARG_CUM[s], 'Barging', s)[0], null];
      var total = 0.0,
        terakhir = null;
      for (var dd = 1; dd <= Py.int(A.slice(8, 10)); dd++) {
        var day = y + '-' + Py.pad2(m) + '-' + Py.pad2(dd);
        var fx = fixIdx.get('BARGING|' + s + '|' + day);
        var sv = book.at(BARG_DAY[s], day);
        if (fx) {
          if (fx.baru === null) {
            var kk = fx.kode_na || kodeNa(s, day, 9)[0];
            return [null, naAlasan(kk, s, fx.opta_raw)];
          }
          total += fx.baru;
          terakhir = day;
        } else if (sv === null) continue;
        else {
          total += sv;
          terakhir = day;
        }
      }
      if (terakhir === null) {
        var r = kodeNa(s, A, 9);
        return [null, naAlasan(r[0], s, r[1])];
      }
      return [total, null];
    }

    var kodeNaCache = {};
    function actCg(s, row) {
      if (!VERIFY_OPTA) {
        var v0 = book.at(row, A);
        return v0 !== null ? [v0, null] : [null, 'sel kosong'];
      }
      var fx = fixIdx.get('CG|' + s + '|' + A);
      if (fx) {
        if (fx.baru === null) {
          var kk = fx.kode_na || kodeNa(s, A, null)[0];
          kodeNaCache[s] = kk;
          return [null, naAlasan(kk, s, fx.opta_raw)];
        }
        optaSrc.add(s);
        tglDipakai.add(A);
        return [fx.baru, null];
      }
      var v = book.at(row, A);
      if (v !== null) {
        var sk = s.replace(' 1&2', '');
        if (['PTR', 'RTC', 'PTC'].some(function (sec) { return ls(sec, sk) === A; })) {
          tglDipakai.add(A);
          return [v, null];
        }
      }
      if (CG_P3_FALLBACK.indexOf(s) >= 0 && VERIFY_OPTA) {
        var opta = cgP3Site(s, A);
        if (opta !== null && opta <= BATAS_WAJAR) {
          optaSrc.add(s);
          tglDipakai.add(A);
          return [opta, null];
        }
      }
      var r = kodeNa(s, A, null);
      kodeNaCache[s] = r[0];
      return [null, naAlasan(r[0], s, r[1])];
    }

    function siteKey(s) {
      return s.replace(' 1&2', '');
    }
    function vdate(s) {
      var cands = [];
      ['PTR', 'RTC', 'PTC'].forEach(function (sec) {
        var d = ls(sec, siteKey(s));
        if (d && d <= A) cands.push(d);
      });
      return cands.length ? cands.sort()[cands.length - 1] : null;
    }

    // --- 1. Coal Getting Daily
    var rows = [],
      cgAlasan = {},
      cgKode = {},
      cgAlasanOrder = [];
    SITES.forEach(function (s) {
      var r = actCg(s, CG_CUM_D[s]);
      if (r[0] === null) {
        if (r[1]) {
          if (!has(cgAlasan, s)) cgAlasanOrder.push(s);
          cgAlasan[s] = r[1];
        }
        cgKode[s] = has(kodeNaCache, s) ? kodeNaCache[s] : 'b';
        rows.push([s, null, planCgDaily(s, m)]);
        return;
      }
      rows.push([s, r[0], planCgDaily(s, m)]);
    });
    var tanda1 = {};
    optaSrc.forEach(function (s) {
      tanda1[s] = '(OPTA)';
    });
    blok('1', 'Coal Getting Daily', 'kton', rows, n1,
      cgAlasanOrder.length ? '_n/a: ' + cgAlasanOrder.map(function (s) { return cgAlasan[s]; }).join(' · ') + '_' : null,
      tanda1, cgKode, cgAlasan);

    // --- 2. Coal Getting MTD
    rows = [];
    var mtdAlasan = {},
      mtdAlasanOrder = [],
      mtdDates = [];
    SITES.forEach(function (s) {
      var vd = vdate(s);
      if (vd === null || vd.slice(5, 7) !== Py.pad2(m)) {
        mtdAlasan[s] = naAlasan('b', s);
        mtdAlasanOrder.push(s);
        rows.push([s, null, null]);
        return;
      }
      mtdDates.push(vd);
      var cumV = book.at(CG_CUM[s], vd);
      if (cumV === null) {
        mtdAlasan[s] = naAlasan('b', s);
        mtdAlasanOrder.push(s);
        rows.push([s, null, null]);
        return;
      }
      var prevC = book.at(CG_CUM[s], prevEnd);
      var act = cumV - (Py.truthy(prevC) ? prevC : 0.0);
      fixIdx.forEach(function (fx, key) {
        var p = key.split('|'),
          jn = p[0],
          st = p[1],
          dy = p[2];
        if (jn === 'CG' && st === s && dy.slice(5, 7) === Py.pad2(m) && dy <= vd)
          act += (Py.truthy(fx.baru) ? fx.baru : 0.0) - (Py.truthy(fx.sheet) ? fx.sheet : 0.0);
      });
      var pday = planCgDaily(s, m);
      var days = Py.daysBetween(vd, y + '-' + Py.pad2(m) + '-01') + 1;
      rows.push([s, act, pday !== null ? pday * days : null]);
    });
    var mtdMax = mtdDates.length ? mtdDates.slice().sort()[mtdDates.length - 1] : null;
    var judulMtd = 'Coal Getting MTD';
    if (mtdMax && mtdMax !== A) judulMtd = 'Coal Getting MTD s.d. ' + hd(mtdMax);
    var beda = Array.from(new Set(mtdDates)).sort();
    var catMtd = null;
    if (mtdAlasanOrder.length) catMtd = '_n/a: ' + mtdAlasanOrder.map(function (s) { return mtdAlasan[s]; }).join(' · ') + '_';
    if (beda.length > 1) {
      var per = SITES.filter(function (s) { return vdate(s); }).map(function (s) { return s + ' ' + hd(vdate(s)); }).join(' · ');
      var teks = '_Hari terverifikasi per site: ' + per + '_';
      catMtd = catMtd ? catMtd + '\n' + teks : teks;
    }
    var kodeMtd = {};
    mtdAlasanOrder.forEach(function (s) {
      kodeMtd[s] = 'b';
    });
    blok('2', judulMtd, 'kton', rows, k, catMtd, null, kodeMtd, mtdAlasan);

    // --- 3. Coal Getting YTD
    var planR3 = loadPlan(io, y)[0];
    var ytdFix = new Map(),
      ytdFixPrev = new Map();
    if (VERIFY_OPTA) {
      try {
        for (var mo = 1; mo <= 12; mo++) {
          var l = mo === 12 ? 1 : Py.monthDays(y, mo);
          auditCgBmo(io, book, y, mo, y + '-' + Py.pad2(mo) + '-' + Py.pad2(l), CG_CUM_D['BMO 1&2']).forEach(function (c) {
            if (c.baru === null) return;
            var v = c.baru - (Py.truthy(c.sheet) ? c.sheet : 0.0);
            ytdFix.set(c.day, v);
            if (mo < m) ytdFixPrev.set(c.day, v);
          });
        }
      } catch (e) {
        ytdFix = new Map();
        ytdFixPrev = new Map();
      }
    }
    function sumFixUpTo(vd) {
      var t = 0;
      ytdFix.forEach(function (v, d) {
        if (d <= vd) t += v;
      });
      return t;
    }
    rows = [];
    SITES.forEach(function (s) {
      var vd = vdate(s);
      if (vd === null) {
        rows.push([s, null, null]);
        return;
      }
      var act = book.at(CG_CUM[s], vd);
      if (act !== null && s === 'BMO 1&2') act += sumFixUpTo(vd);
      var plan = planR3 !== null ? planR3.ytd(s, Number(vd.slice(5, 7)), Number(vd.slice(8, 10)), Number(vd.slice(0, 4))) : null;
      rows.push([s, act, plan]);
    });
    var cat3 =
      planR3 !== null
        ? '_Aktual & plan s.d. hari terverifikasi per site (maks ' + hd(A) + '). Plan YTD = OPTA R3MMP Pit to CPP + ROM to CPP, prorata bulanan._'
        : '⚠️ _Plan YTD R3MMP n/a (kredensial Metabase kosong) — % tidak dihitung._';
    blok('3', 'Coal Getting YTD', 'Mt', rows, mt, cat3);

    // --- 4. Coal Hauling Daily
    var MITRA = ['BUMA', 'MTL'];
    rows = [];
    MITRA.forEach(function (s) {
      var act = null;
      if (ls('Hauling BinSua', s) === A) {
        act = book.at(HAUL_DAY[s], A);
        if (act !== null) tglDipakai.add(A);
      }
      rows.push([s, act, planDailyRow(PLAN_HAUL[s], m)]);
    });
    blok('4', 'Coal Hauling Daily', 'kton', rows, n1);

    // --- 5. Coal Hauling BinSua MTD
    rows = [];
    MITRA.forEach(function (s) {
      var cumA = book.at(HAUL_CUM[s], A);
      if (cumA === null) return;
      var act, eff;
      if (ls('Hauling BinSua', siteKey(s)) === A) {
        var pc = book.at(HAUL_CUM[s], prevEnd);
        act = cumA - (Py.truthy(pc) ? pc : 0.0);
        eff = actDay;
      } else {
        act = 0.0;
        eff = 0;
        for (var d = 1; d <= actDay; d++) {
          var v = book.at(HAUL_DAY[s], y + '-' + Py.pad2(m) + '-' + Py.pad2(d));
          if (v !== null) {
            act += v;
            eff = d;
          }
        }
      }
      var pday = planDailyRow(PLAN_HAUL[s], m);
      rows.push([s, act, pday !== null ? pday * eff : null]);
    });
    blok('5', 'Coal Hauling BinSua MTD', 'kton', rows, k);

    // --- 6. Coal Barging Daily
    rows = [];
    var bargAlasan = {},
      bargAlasanOrder = [],
      bargKode = {};
    SITES.forEach(function (s) {
      var pday = planBargDaily(s, m);
      var r = actBarg(s);
      if (r[1]) {
        if (!has(bargAlasan, s)) bargAlasanOrder.push(s);
        bargAlasan[s] = r[1];
        bargKode[s] = has(kodeBarg, s) ? kodeBarg[s] : 'b';
      }
      rows.push([s, r[0], pday]);
    });
    var catatan6;
    if (auditErr) catatan6 = '_Verifikasi OPTA gagal: ' + auditErr + '_';
    else if (bargAlasanOrder.length) catatan6 = '_n/a: ' + bargAlasanOrder.map(function (s) { return bargAlasan[s]; }).join(' · ') + '_';
    else catatan6 = '_Terverifikasi OPTA (parameter 9)._';
    blok('6', 'Coal Barging Daily', 'kton', rows, n1, catatan6, null, bargKode, bargAlasan);

    // --- 7. Coal Barging MTD
    rows = [];
    var mtdBAlasan = {},
      mtdBOrder = [],
      mtdBKode = {};
    var dayEff = Py.int(A.slice(8, 10));
    SITES.forEach(function (s) {
      var pday = planBargDaily(s, m);
      var r = mtdBarg(s);
      if (r[1]) {
        if (!has(mtdBAlasan, s)) mtdBOrder.push(s);
        mtdBAlasan[s] = r[1];
        mtdBKode[s] = has(kodeBarg, s) ? kodeBarg[s] : 'b';
      }
      rows.push([s, r[0], pday !== null ? pday * dayEff : null]);
    });
    blok('7', 'Coal Barging MTD', 'kton', rows, k,
      mtdBOrder.length ? '_n/a: ' + mtdBOrder.map(function (s) { return mtdBAlasan[s]; }).join(' · ') + '_' : '_Dijumlah dari harian 1–' + dayEff + ' ' + MON[m] + ', terverifikasi OPTA._',
      null, mtdBKode, mtdBAlasan);

    // --- BAGIAN 2 · OUTLOOK COAL GETTING
    L.push('');
    L.push('⛏️ *BAGIAN 2 · OUTLOOK COAL GETTING 2026*');
    var totCg = 0.0;
    // Lydia 14 Des: total koreksi yang masuk outlook + hari-harinya → baris "Koreksi OPTA …".
    var korOutlook = 0.0;
    var korHari = new Set();
    SITES.forEach(function (s) {
      var x = book.at(CG_CUM[s], '2026-12-31');
      if (x === null) return;
      cgCorr.forEach(function (c) {
        if (c.site === s && c.baru !== null) {
          var dv = c.baru - (Py.truthy(c.sheet) ? c.sheet : 0.0);
          x += dv;
          korOutlook += dv;
          korHari.add(c.day);
        }
      });
      if (s === 'BMO 1&2' && ytdFixPrev.size) {
        var t = 0;
        ytdFixPrev.forEach(function (v) {
          t += v;
        });
        x += t;
        korOutlook += t;
        ytdFixPrev.forEach(function (v, d) {
          korHari.add(d);
        });
      }
      totCg += x;
      L.push('▪ ' + s + ' ' + mt(x) + ' Mt');
    });
    var ytdCg = 0.0;
    var ytdRaw = 0.0;
    SITES.forEach(function (s) {
      var vd = vdate(s);
      if (vd === null) return;
      var c = book.at(CG_CUM[s], vd);
      var v = Py.truthy(c) ? c : 0.0;
      if (s === 'BMO 1&2') v += sumFixUpTo(vd);
      ytdRaw += v;
      ytdCg += Py.round(v / 1e6, 2) * 1e6;
    });
    if (Py.truthy(totCg)) {
      // Plan dari YTD BELUM dibulatkan (Lydia 14 Des).
      L.push('*Total ' + mt(totCg) + ' Mt* _(YTD ' + mt(ytdCg) + ' + plan ' + mt(totCg - ytdRaw) + ' Mt)_');
      if (Math.abs(korOutlook) >= 500) {
        var sheetTot = 0.0;
        SITES.forEach(function (s) {
          var sv = book.at(CG_CUM[s], '2026-12-31');
          sheetTot += Py.truthy(sv) ? sv : 0.0;
        });
        L.push('_Koreksi OPTA ' + k1s(korOutlook) + ' kton pada ' + korHari.size + ' hari (Sheet kurang BMO 1); Sheet/dashboard ' + mt(sheetTot) + ' Mt._');
      }
    }

    // --- BAGIAN 3 · OUTLOOK BARGING / SHIPMENT
    L.push('');
    L.push('🚢 *BAGIAN 3 · OUTLOOK BARGING/SHIPMENT 2026*');
    var tb = 0.0,
      tsh = 0.0,
      negSum = 0.0;
    var brows = [];
    SITES.forEach(function (s) {
      var b = book.at(BARG_CUM[s], '2026-12-31');
      if (b === null) return;
      bargCorr.forEach(function (c) {
        if (c.site === s && c.baru !== null) b += c.baru - (Py.truthy(c.sheet) ? c.sheet : 0.0);
      });
      var lb = book.last_barging(s);
      var cppClose = lb ? book.at(CPP[s], lb) : null;
      var pen = cppClose !== null && cppClose < 0 ? cppClose : 0.0;
      var adj = b + pen;
      var fl = has(FLOATING_STOCK, s) ? FLOATING_STOCK[s] : 0;
      tb += adj;
      tsh += adj + fl;
      negSum += pen;
      brows.push([s, adj, fl, pen]);
    });
    brows.forEach(function (r) {
      var tail = Py.truthy(r[3]) ? ' _(' + k1s(r[3]) + ' kton)_' : '';
      L.push('▪ ' + r[0] + ' ' + mt(r[1]) + ' / ' + mt(r[1] + r[2]) + ' Mt' + tail);
    });
    if (Py.truthy(tb)) {
      var tail = Py.truthy(negSum) ? ' _(' + k1s(negSum) + ' kton)_' : '';
      L.push('*Total ' + mt(tb) + ' / ' + mt(tsh) + ' Mt*' + tail);
      var fs = 0;
      Object.keys(FLOATING_STOCK).forEach(function (s) {
        fs += FLOATING_STOCK[s];
      });
      L.push('_+ floating stock ' + mt(fs) + ' Mt (shipment)_');
    }

    // --- BAGIAN 4 · OUTLOOK STOCK
    function or0(v) {
      return Py.truthy(v) ? v : 0;
    }
    L.push('');
    L.push('📦 *BAGIAN 4 · OUTLOOK STOCK*');
    L.push('🏭 *1. Stockpile CPP (akhir barging)*');
    var closing = 0.0;
    var capTot = 0;
    SITES.forEach(function (s) {
      capTot += or0(book.at(CAP_CPP[s], '2026-12-31'));
    });
    capTot += or0(book.at(CAP_SUARAN, '2026-12-31'));
    SITES.forEach(function (s) {
      var lb = book.last_barging(s);
      if (!lb) return;
      var v = book.at(CPP[s], lb);
      if (v === null) return;
      var cap = book.at(CAP_CPP[s], '2026-12-31');
      if (s === 'BMO 1&2') {
        var su = or0(book.at(SUARAN, lb));
        closing += v + su;
        var capSu = book.at(CAP_SUARAN, '2026-12-31');
        var capg = or0(cap) + or0(capSu);
        L.push('▪ BMO 1&2 ' + k(v + su) + ' kton · ' + Py.fixed(Py.div(v + su, capg) * 100, 0) + '% kap. (' + hd(lb) + ')');
        var capb = Py.truthy(cap) ? cap : 1;
        L.push('   ↳ CPP BMO ' + k(v) + ' kton · ' + Py.fixed(Py.div(v, capb) * 100, 0) + '%' + (v > capb ? ' 🔺' : '') + ' · Suaran ' + k(su) + ' kton · ' + Py.fixed(Py.div(su, Py.truthy(capSu) ? capSu : 1) * 100, 0) + '%');
        return;
      }
      closing += v;
      if (v < 0) L.push('▪ ' + s + ' *' + k(v) + ' kton* 🔻 (' + hd(lb) + ')');
      else {
        var pc = Py.truthy(cap) ? Py.fixed(Py.div(v, cap) * 100, 0) + '% kap.' : '';
        L.push('▪ ' + s + ' ' + k(v) + ' kton · ' + pc + ' (' + hd(lb) + ')');
      }
    });
    var opening = book.at(CPP_TOT, A);
    if (opening !== null && Py.truthy(closing))
      L.push('*Total: opening ' + k(opening) + ' kton (' + hd(A) + ') → closing ' + k(closing) + ' kton* · ' + Py.fixed(Py.div(closing, capTot) * 100, 0) + '% kap.');

    L.push('');
    L.push('⛰️ *2. Pit ROM (akhir barging)*');
    var romClose = 0.0;
    SITES.forEach(function (s) {
      var lb = book.last_barging(s);
      if (!lb) return;
      var cap = book.at(CAP_PITROM[s], '2026-12-31');
      if (!Py.truthy(cap)) {
        L.push('▪ ' + s + ' tanpa Pit ROM');
        return;
      }
      var v = book.at(PITROM[s], lb);
      if (v === null) return;
      romClose += v;
      var series = new Set();
      book.dates.forEach(function (d) {
        if (d >= A) series.add(book.at(PITROM[s], d));
      });
      var flat = series.size === 1;
      var tail = flat ? ' (tetap)' : ' (' + hd(lb) + ')';
      // Pit ROM negatif: tanpa persen kapasitas (Lydia 14 Des).
      if (v < 0) L.push('▪ ' + s + ' *' + k(v) + ' kton* 🔻' + tail);
      else L.push('▪ ' + s + ' ' + k(v) + ' kton · ' + Py.fixed(Py.div(v, cap) * 100, 0) + '% kap.' + tail);
    });
    var opRom = book.at(PITROM_TOT, A);
    var capRom = 0;
    SITES.forEach(function (s) {
      capRom += or0(book.at(CAP_PITROM[s], '2026-12-31'));
    });
    if (opRom !== null && Py.truthy(romClose))
      L.push('*Total: opening ' + k(opRom) + ' kton (' + hd(A) + ') → closing ' + k(romClose) + ' kton* · ' + Py.fixed(Py.div(romClose, capRom) * 100, 0) + '% kap.');

    // --- BAGIAN 5 · ISSUE
    L.push('');
    L.push('⚠️ *BAGIAN 5 · ISSUE*');
    if (sisa > 0) {
      L.push('📈 *CG harian untuk kejar plan ' + MON[m] + '* (sisa ' + sisa + ' hari)');
      var prev = Py.addDays(y + '-' + Py.pad2(m) + '-01', -1);
      var tb5 = 0.0,
        tr = 0.0;
      var onTrack = [];
      SITES.forEach(function (s) {
        var pm = book.plan_month(s, m);
        if (!Py.truthy(pm)) return;
        var base = pm / dim;
        var act = or0(book.at(CG_CUM[s], A)) - or0(book.at(CG_CUM[s], prev));
        var lag = base * actDay - act;
        var req = (pm - act) / sisa;
        tb5 += base;
        tr += req;
        if (lag < 0) {
          onTrack.push([s, -lag]);
          return;
        }
        var sl = (req - base) / 1000;
        L.push('▪ ' + s + ' ' + d2(base / 1000) + ' → *' + d2(req / 1000) + ' kton/hari* (' + (sl < 0 ? '−' : '+') + d2(Math.abs(sl)) + ') · kurang ' + k(lag) + ' kton');
      });
      onTrack.forEach(function (o) {
        L.push('▪ ' + o[0] + ' on track (+' + k(o[1]) + ' kton)');
      });
      if (Py.truthy(tb5)) {
        var st5 = (tr - tb5) / 1000;
        L.push('*Total: ' + d2(tb5 / 1000) + ' → ' + d2(tr / 1000) + ' kton/hari (' + (st5 < 0 ? '−' : '+') + d2(Math.abs(st5)) + ')*');
      }
    } else L.push('📈 *CG harian* — bulan ' + MON[m] + ' sudah tutup buku, tidak ada sisa hari plan.');

    // Dipakai blok CPP negatif DAN Pit ROM negatif. WAJIB di luar `if (neg.length)`:
    // di Python (Lydia 14 Des) definisi di dalam `if neg:` membuat NameError bila hanya
    // Pit ROM yang negatif; di JS `var` dalam blok ter-hoist sebagai undefined (bug sama).
    function satuDesimal(v) {
      if (v === null) throw Py.err('TypeError', "unsupported operand type(s) for /: 'NoneType' and 'int'");
      return Py.fixed(v / 1000, 1).replace('.', ',').replace(/-/g, '−');
    }
    var neg = [];
    SITES.forEach(function (s) {
      for (var j = 0; j < book.dates.length; j++) {
        var d = book.dates[j];
        if (d < A) continue;
        var x = book.at(CPP[s], d);
        if (x !== null && x < 0) {
          var lb = book.last_barging(s);
          neg.push([s, d, lb ? book.at(CPP[s], lb) : x]);
          break;
        }
      }
    });
    if (neg.length) {
      L.push('🔻 *Stock negatif*');
      var parts = neg.map(function (n) {
        return 'CPP ' + n[0] + ' mulai *' + hd(n[1]) + '* (' + satuDesimal(n[2]) + ' kton)';
      });
      var corr = 0;
      neg.forEach(function (n) {
        corr += n[2];
      });
      var bln = Array.from(new Set(neg.map(function (n) { return Number(n[1].slice(5, 7)); }))).sort(function (a, b) { return a - b; });
      var blnTxt = bln.length === 1 ? MON[bln[0]] : MON[bln[0]] + '–' + MON[bln[bln.length - 1]];
      L.push('▪ ' + parts.join(' & ') + ' → barging ' + blnTxt + ' ' + kSigned(corr) + ' kton');
    }

    // Pit ROM negatif (Lydia 14 Des): proyeksi d > A, nilai dari akhir barging; tidak ikut ke "→ barging".
    var romNeg = [];
    SITES.forEach(function (s) {
      var capR = book.at(CAP_PITROM[s], '2026-12-31');
      if (!Py.truthy(capR)) return;
      for (var j = 0; j < book.dates.length; j++) {
        var d = book.dates[j];
        if (d <= A) continue;
        var x = book.at(PITROM[s], d);
        if (x !== null && x < 0) {
          var lb = book.last_barging(s);
          var akhir = lb ? book.at(PITROM[s], lb) : x;
          romNeg.push([s, d, akhir !== null ? akhir : x]);
          break;
        }
      }
    });
    if (romNeg.length) {
      if (!neg.length) L.push('🔻 *Stock negatif*');
      romNeg.forEach(function (r) {
        L.push('▪ Pit ROM ' + r[0] + ' mulai *' + hd(r[1]) + '* (' + satuDesimal(r[2]) + ' kton)');
      });
    }

    var over = [];
    SITES.forEach(function (s) {
      var cap = book.at(CAP_CPP[s], '2026-12-31');
      if (!Py.truthy(cap)) return;
      for (var j = 0; j < book.dates.length; j++) {
        var d = book.dates[j];
        if (d < A) continue;
        var x = book.at(CPP[s], d);
        if (x !== null && x > cap) {
          var i0 = book.dates.indexOf(d);
          var w = book.dates.slice(Math.max(0, i0 - 7), i0 + 1).map(function (dd) { return book.at(CPP[s], dd); }).filter(function (z) { return z !== null; });
          var growth = w.length > 1 ? (w[w.length - 1] - w[0]) / (w.length - 1) : 0.0;
          over.push([s, d, x, cap, growth]);
          break;
        }
      }
    });
    function kd(v) {
      return Py.fixed(v / 1000, 1).replace('.', ',');
    }
    if (over.length) {
      L.push('⬇️ *Stock perlu diturunkan*');
      var hv = book.dates.filter(function (d) { return d.slice(0, 7) === A.slice(0, 7) && d <= A; }).map(function (d) { return book.at(102, d); }).filter(Py.truthy);
      var hNow = null;
      if (hv.length) {
        var hs = 0;
        hv.forEach(function (x) {
          hs += x;
        });
        hNow = hs / hv.length;
      }
      over.forEach(function (o) {
        var s = o[0],
          d = o[1],
          x = o[2],
          cap = o[3],
          growth = o[4];
        var lbl = s === 'BMO 1&2' ? 'CPP BMO' : 'CPP ' + s;
        var awal90 = null,
          pc90 = null;
        for (var j = 0; j < book.dates.length; j++) {
          var dd = book.dates[j];
          if (dd < A) continue;
          var v = book.at(CPP[s], dd);
          if (v !== null && (v / cap) * 100 >= AMBANG_PENUH) {
            awal90 = dd;
            pc90 = (v / cap) * 100;
            break;
          }
        }
        var sisip = '';
        if (awal90 && awal90 < d) sisip = ' _(sudah ≥' + Py.fixed(AMBANG_PENUH, 0) + '% sejak ' + hd(awal90) + ', ' + Py.fixed(pc90, 1).replace('.', ',') + '% kap.)_';
        if (Py.truthy(hNow))
          L.push('▪ ' + lbl + ' ' + kd(x) + ' > kapasitas ' + kd(cap) + ' kton mulai *' + hd(d) + '*' + sisip + ' → naikkan hauling BinSua ' + d2(hNow / 1000) + ' → ≥ ' + d2((hNow + growth) / 1000) + ' kton/hari');
        else L.push('▪ ' + lbl + ' ' + kd(x) + ' > kapasitas ' + kd(cap) + ' kton mulai *' + hd(d) + '*' + sisip + ' → perlu tambahan ' + d2(growth / 1000) + ' kton/hari keluar');
      });
    }
    // --- Stock perlu dinaikkan (Lydia 14 Des: SELALU dicetak)
    //   a. CPP di akhir barging > 0 dan < AMBANG_STOK_HARI hari barging plan
    //   b. Pit ROM terendah periode (d >= A, tidak negatif) < plan CG harian R3MMP
    L.push('');
    L.push('⬆️ *Stock perlu dinaikkan*');
    function rb(v) {
      return Py.commas(String(rnd(v))).replace(/,/g, '.');
    }
    /** sorted() tuple (rasio, baris) Python. */
    function urutTuple(a, b) {
      if (a[0] < b[0]) return -1;
      if (a[0] > b[0]) return 1;
      return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0;
    }
    var naikCpp = [],
      naikRom = [];
    SITES.forEach(function (s) {
      var lb = book.last_barging(s);
      if (!lb) return;
      var v = book.at(CPP[s], lb);
      if (v === null) return;
      if (s === 'BMO 1&2') v = v + or0(book.at(SUARAN, lb));
      if (v <= 0) return;
      var totB = bargPlan !== null ? bargPlan.month(s, m) : null;
      if (!Py.truthy(totB)) return;
      var nHari = book.dates.filter(function (d) {
        return d.slice(0, 7) === A.slice(0, 7) && or0(book.at(BARG_DAY[s], d)) > 0;
      }).length;
      if (!nHari) nHari = Py.monthDays(y, m);
      var perHari = totB / nHari;
      if (!Py.truthy(perHari)) return;
      var rasio = v / perHari;
      if (rasio < AMBANG_STOK_HARI)
        naikCpp.push([rasio, '▪ CPP ' + s + ' ' + rb(v) + ' t (±' + Math.max(1, rnd(rasio)) + ' hari barging)']);
    });
    SITES.forEach(function (s) {
      var capR = book.at(CAP_PITROM[s], '2026-12-31');
      if (!Py.truthy(capR)) return;
      var ser = [];
      book.dates.forEach(function (d) {
        if (d < A) return;
        var v = book.at(PITROM[s], d);
        if (v !== null) ser.push([d, v]);
      });
      if (!ser.length) return;
      var mn = ser[0];
      for (var j = 1; j < ser.length; j++) if (ser[j][1] < mn[1]) mn = ser[j];
      if (mn[1] < 0) return; // sudah di blok "Stock negatif"
      var plH = planR3 !== null ? planR3.daily(s, m, 2026) : null;
      if (Py.truthy(plH) && mn[1] < plH) naikRom.push([mn[1] / plH, '▪ Pit ROM ' + s + ' ' + rb(mn[1]) + ' t pada ' + hd(mn[0])]);
    });
    var naik = naikCpp.sort(urutTuple).concat(naikRom.sort(urutTuple));
    if (naik.length)
      naik.forEach(function (r) {
        L.push(r[1]);
      });
    else L.push('▪ Tidak ada');

    var hampir = [];
    [['CPP', CPP, CAP_CPP], ['Pit ROM', PITROM, CAP_PITROM]].forEach(function (t) {
      var nm = t[0],
        tbl = t[1],
        caprow = t[2];
      SITES.forEach(function (s) {
        var lblSite = s === 'BMO 1&2' ? 'BMO' : s;
        var cap = book.at(caprow[s], '2026-12-31');
        if (!Py.truthy(cap) || cap <= 0) return;
        var pcts = [];
        book.dates.forEach(function (d) {
          var x = book.at(tbl[s], d);
          if (x !== null) pcts.push([d, x, (x / cap) * 100]);
        });
        if (!pcts.length) return;
        // Lydia 14 Des: hanya PROYEKSI (d > A); nilai dari tanggal yang sama dengan "mulai".
        var awal = null;
        for (var j = 0; j < pcts.length; j++)
          if (pcts[j][0] > A && pcts[j][2] >= AMBANG_PENUH) {
            awal = pcts[j][0];
            break;
          }
        if (awal === null) return;
        var v = book.at(tbl[s], awal);
        if (v === null) return;
        var pcv = (v / cap) * 100;
        if (pcv > 100) return;
        // CPP yang sudah ada di blok "Stock perlu diturunkan" tidak diulang (Pit ROM tetap).
        if (nm === 'CPP' && over.some(function (o) { return o[0] === s; })) return;
        hampir.push([pcv, '▪ ' + nm + ' ' + lblSite + ' ' + kd(v) + ' kton · ' + Py.fixed(pcv, 0) + '% kap. mulai ' + hd(awal)]);
      });
    });
    if (hampir.length) {
      L.push('⚠️ *Mendekati penuh (≥' + Py.fixed(AMBANG_PENUH, 0) + '% kapasitas)*');
      hampir
        .map(function (h, i) { return [h, i]; })
        .sort(function (a, b) { return -a[0][0] - -b[0][0] || a[1] - b[1]; })
        .forEach(function (h) {
          L.push(h[0][1]);
        });
    }

    // --- BAGIAN 6 · CLICKUP
    L.push('');
    L.push('📋 *BAGIAN 6 · CRITICAL ACTIVITY (CLICKUP)*');
    L.push('_⛔ overdue · ⏳ in progress · 🗓️ to do_');
    var lines = clickupLines(tasks, today);
    if (clickupErr) L.push('▪ _data ClickUp gagal diambil (' + clickupErr + ')_');
    else if (lines.length) lines.forEach(function (x) { L.push(x); });
    else L.push('▪ (tidak ada task ClickUp untuk periode ini)');

    L.push('');
    L.push('🔗 Dashboard: https://monitoring-coal-supply-chain-26.vercel.app');
    var waktuSync = book.sync_k1;
    if (!waktuSync) {
      var stamp = book.sync_ts || (book.sync ? { iso: book.sync, H: 0, M: 0, S: 0 } : { iso: now.date, H: now.H, M: now.M, S: now.S });
      var frac = stamp.H * 3600 + stamp.M * 60 + stamp.S;
      var sm = Number(stamp.iso.slice(5, 7));
      if (book.sync === null || frac === 0) waktuSync = stamp.iso.slice(8, 10) + ' ' + MON[sm] + ' ' + stamp.iso.slice(0, 4);
      else waktuSync = stamp.iso.slice(8, 10) + ' ' + MON[sm] + ' ' + Py.pad2(stamp.H) + ':' + Py.pad2(stamp.M);
    }
    var sd = Array.from(tglDipakai).sort();
    var dataSd;
    if (sd.length) {
      var sdMax = sd[sd.length - 1];
      dataSd = hd(sdMax);
      if (sdMax !== A) dataSd = hd(sdMax) + ' (terakhir terverifikasi)';
    } else dataSd = '—';
    L.push('📁 _Sumber: Google Sheet Simulasi supply chain harian 2026 (auto-fill OPTA) · data s.d. ' + dataSd + ' · sync ' + waktuSync + ' · dihitung ' + Py.pad2(now.d) + ' ' + MON[now.m] + ' ' + Py.pad2(now.H) + ':' + Py.pad2(now.M) + ' WITA_');
    state.lastNaFindings = NA_FINDINGS.slice();
    state.lastK1 = book.sync_k1;
    return L.join('\n');
  }

  // ---------------------------------------------------------------- bagian CG/CS (file-1)
  function splitParts(full) {
    var lines = full.split('\n');
    var i2 = -1;
    for (var n = 0; n < lines.length; n++)
      if (lines[n].indexOf('⛏️ *BAGIAN 2') === 0) {
        i2 = n;
        break;
      }
    if (i2 < 0) return { CG: full, CS: full };
    var isTail = function (s) {
      var t = s.trim();
      return t.indexOf('🔗 Dashboard') === 0 || t.indexOf('📁 _Sumber') === 0;
    };
    var head = lines.slice(0, i2).filter(function (s) { return s.trim(); });
    var tail = lines.slice(i2).filter(isTail);
    var bodyCs = lines.slice(i2).filter(function (s) { return !isTail(s); });
    while (bodyCs.length && !bodyCs[bodyCs.length - 1].trim()) bodyCs.pop();
    var header = lines.slice(0, i2).filter(function (s) { return s.indexOf('📊 *') === 0 || s.indexOf('🗓️ _') === 0; });
    var cs = header.concat(['']).concat(bodyCs).concat(['']).concat(tail);
    var cg = head.concat(['']).concat(tail);
    return { CG: pyStrip(cg.join('\n')) + '\n', CS: pyStrip(cs.join('\n')) + '\n' };
  }
  /** str.strip() Python (spasi termasuk \n). */
  function pyStrip(s) {
    return s.replace(/^\s+|\s+$/g, '');
  }

  var CS_RENUMBER = [
    ['📋 *BAGIAN 6 · CRITICAL ACTIVITY (CLICKUP)*', '📋 *BAGIAN 5 · CRITICAL ACTIVITY (CLICKUP)*'],
    ['⚠️ *BAGIAN 5 · ISSUE*', '⚠️ *BAGIAN 4 · ISSUE*'],
    ['📦 *BAGIAN 4 · OUTLOOK STOCK*', '📦 *BAGIAN 3 · OUTLOOK STOCK*'],
    ['🚢 *BAGIAN 3 · OUTLOOK BARGING/SHIPMENT 2026*', '🚢 *BAGIAN 2 · OUTLOOK BARGING/SHIPMENT 2026*'],
    ['⛏️ *BAGIAN 2 · OUTLOOK COAL GETTING 2026*', '⛏️ *BAGIAN 1 · OUTLOOK COAL GETTING 2026*'],
  ];
  function renumberCs(text) {
    CS_RENUMBER.forEach(function (p) {
      text = text.split(p[0]).join(p[1]);
    });
    return text;
  }
  function buildPart(io, book, tasks, now, part, clickupErr) {
    var txt = splitParts(build(io, book, tasks, now, clickupErr))[part.toUpperCase()];
    return part.toUpperCase() === 'CS' ? renumberCs(txt) : txt;
  }

  return {
    SHEET_ID: SHEET_ID,
    PINNED: PINNED,
    SITES: SITES,
    CG_CUM_D: CG_CUM_D,
    loadPlan: loadPlan,
    BARG_DAY: BARG_DAY,
    MON: MON,
    hd: hd,
    loadBook: loadBook,
    resolveA: resolveA,
    lastSyncMap: lastSyncMap,
    build: build,
    buildPart: buildPart,
    splitParts: splitParts,
    renumberCs: renumberCs,
    clickupLines: clickupLines,
    auditBarging: auditBarging,
    auditCg: auditCg,
    fetchCgP3: fetchCgP3,
    fetchOptaSeries: fetchOptaSeries,
    hasData: hasData,
    fmtId: fmtId,
    state: state,
  };
})();


// ##### 20_Gerbang.js #####
/**
 * ============================================================================
 *  GERBANG KELENGKAPAN — snapshot + 9 pemeriksaan + validator + baris status
 * ============================================================================
 *  Terjemahan langsung kode Lydia Bot (docs/lydia-bot/kode-20261208/kode-scm/):
 *    file-9 scm_snapshot.py      → snapshot()
 *    file-2 scm_completeness.py  → asses() (9 cek)
 *    file-3 scm_pipeline.py      → validateCg/Cs, daftarKurang, catatanAwam, barisStatus, denganStatus
 *  Urutan & teks pesan sengaja sama persis; tes diferensial (lydia/test/sim-hari.mjs) membandingkan
 *  setiap pesan yang dikirim dengan kode Python asli. Perilaku yang tampak aneh (mis. cek 7 membaca
 *  kolom SEBELUM tanggal A, cek 4 memakai tahun 2026 tetap) DIPERTAHANKAN.
 *
 *  io tambahan (selain io laporan):
 *    io.sheetsGet(range, 'FORMULA')  → {values} render FORMULA (cek CPP statis)
 *    io.sha256Hex(teks)              → hex sha256 UTF-8
 *    io.today                        → Py.witaNow(...) saat ini (H-1 snapshot & cek 9)
 * ============================================================================
 */
var LydiaGerbang = (function () {
  var L = LydiaLaporan;
  var SITES = ['LMO', 'BMO 1&2', 'BMO3', 'SMO', 'GMO'];
  var CG_BLOCKS = ['1. Coal Getting Daily', '2. Coal Getting MTD', '3. Coal Getting YTD', '4. Coal Hauling Daily', '5. Coal Hauling BinSua MTD', '6. Coal Barging Daily', '7. Coal Barging MTD'];
  var CS_BLOCKS = ['BAGIAN 1 · OUTLOOK COAL GETTING', 'BAGIAN 2 · OUTLOOK BARGING/SHIPMENT', 'BAGIAN 3 · OUTLOOK STOCK', 'BAGIAN 4 · ISSUE', 'BAGIAN 5 · CRITICAL ACTIVITY'];
  var MAX_UNIT = 4096;
  var BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  function has(o, k) {
    return o !== null && o !== undefined && Object.prototype.hasOwnProperty.call(o, k);
  }
  function get(o, k, d) {
    return has(o, k) ? o[k] : d === undefined ? null : d;
  }
  /** Potong per code point seperti s[:n] Python. */
  function cp(s, n) {
    return Array.from(s).slice(0, n).join('');
  }
  function cpLen(s) {
    return Array.from(s).length;
  }
  /** Batas kata gaya Python 3 (\w Unicode = huruf/angka/_). */
  function kata(w, flags) {
    return new RegExp('(?<![\\p{L}\\p{N}_])' + w + '(?![\\p{L}\\p{N}_])', 'u' + (flags || ''));
  }
  /** json.dumps(d, sort_keys=True, ensure_ascii=False, default=str) untuk str/int/bool/None/list/dict. */
  function pyDumps(v) {
    if (v === null || v === undefined) return 'null';
    if (v === true) return 'true';
    if (v === false) return 'false';
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : JSON.stringify(v);
    if (typeof v === 'string') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(pyDumps).join(', ') + ']';
    return '{' + Object.keys(v).sort().map(function (k) {
      return JSON.stringify(k) + ': ' + pyDumps(v[k]);
    }).join(', ') + '}';
  }

  // ---------------------------------------------------------------- file-9 snapshot
  function h1Expected(io) {
    try {
      return Py.addDays(io.today.date, -1);
    } catch (e) {
      return null;
    }
  }

  function tertutupKoreksi(io, sec, site, isoSync, A, book) {
    var gap;
    try {
      gap = Py.daysBetween(Py.checkIso(A), Py.checkIso(isoSync));
    } catch (e) {
      return false;
    }
    if (gap > 2) return false;
    var siteLabel = site === 'BMO' ? 'BMO 1&2' : site;
    try {
      var y = Py.int(A.slice(0, 4)),
        m = Py.int(A.slice(5, 7));
      if (siteLabel === 'BMO3') {
        return L.auditCg(io, book, y, m, A, { BMO3: 67 }).some(function (c) {
          return c.day === A && c.baru !== null;
        });
      }
      if (siteLabel === 'BMO 1&2') {
        return !L.auditBarging(io, book, y, m, A, L.BARG_DAY).some(function (c) {
          return c.site === 'BMO 1&2' && c.baru === null;
        });
      }
    } catch (e) {
      return false;
    }
    return false;
  }

  function h1SelTanpaSync(book, h1) {
    if (!h1) return [];
    var ada = new Set();
    (book.sync_rows || []).forEach(function (sr) {
      try {
        if (sr.length <= 4) throw Py.err('IndexError', 'list index out of range');
        if (Py.serialToIso(Py.int(Py.float(sr[4]))) === h1) {
          if (sr.length <= 2) throw Py.err('IndexError', 'list index out of range');
          ada.add(Py.str(sr[2]).trim());
        }
      } catch (e) {}
    });
    if (!ada.size) return ['tidak ada entri OPTA_sync_log sama sekali untuk ' + h1];
    var out = [];
    ['PTR', 'RTC', 'PTC'].forEach(function (sec) {
      if (!ada.has(sec)) out.push('section ' + sec + ' tidak disync di ' + h1);
    });
    return out;
  }

  function deteksiPlaceholder(io, book, A) {
    var out = [];
    try {
      var y = Py.int(A.slice(0, 4)),
        m = Py.int(A.slice(5, 7));
      L.auditBarging(io, book, y, m, A, L.BARG_DAY).forEach(function (c) {
        if (c.baru === null && c.opta_raw !== null && c.opta_raw !== undefined) out.push('barging ' + c.site + ' ' + c.day + ' = placeholder');
      });
    } catch (e) {
      out.push('deteksi barging gagal: ' + Py.excMsg(e));
    }
    // Cek "GMO = plan" di Lydia tidak pernah aktif: _plan_harian memperlakukan tuple (plan, alasan) dari
    // load_plan sebagai plan → AttributeError → None → syarat tidak pernah terpenuhi. Sengaja tidak di-port.
    return out;
  }

  function cppStatis(io) {
    var out = [];
    try {
      var rows = [['LMO', 41], ['BMO 1&2', 42], ['SMO', 43], ['GMO', 44], ['BMO3', 45]];
      rows.forEach(function (r) {
        var res = (io.sheetsGet("'Skenario 0'!BH" + r[1] + ':BM' + r[1], 'FORMULA') || {}).values || [[]];
        var vals = res.length ? res[0] : [];
        var statis = vals.filter(function (v) {
          return !(typeof v === 'string' && v.indexOf('=') === 0);
        }).length;
        if (statis) out.push('CPP ' + r[0] + ': ' + statis + ' dari ' + vals.length + ' sel 25–30 Nov statis (bukan formula)');
      });
    } catch (e) {
      out.push('cek formula CPP gagal: ' + Py.excMsg(e));
    }
    return out;
  }

  /** snapshot(book, A, clickup_rows, clickup_err) — file-9. */
  function snapshot(io, book, A, clickupRows, clickupErr) {
    var out = {
      tanggal: A, tersedia: false, alasan: null, cg_last: null, h1: null, h1_ok: null, audit_gagal: null,
      site_tertinggal: [], hari_tidak_terverifikasi: [], placeholder: [], cpP_statis: [], ditutup_koreksi: [],
      proyeksi_basis_lama: [], h1_sel_tanpa_sync: [], opta_cg_terbukti: null, catatan_opta: null,
      clickup: { count: 0, err: null }, hash: null,
    };
    if (book === null || book === undefined) {
      out.alasan = 'book tidak terbaca';
      return out;
    }
    var h1 = h1Expected(io);
    var cl = book.cg_last;
    out.cg_last = cl;
    out.h1 = h1;
    out.h1_ok = !!(cl && h1 && Py.str(cl) >= h1);

    if (!cl) out.alasan = 'penanda data aktual terakhir (cg_last) tidak terbaca';
    else if (Py.str(cl) < A) {
      // Lydia 10 Des (scm_snapshot._cg_proof_opta): bedakan "data belum ada" dari
      // "CG sudah di OPTA (p3), hanya penanda sync Sheet tertinggal".
      var pr = cgProofOpta(io, A);
      var n = pr[0],
        tot = pr[1];
      if (n) out.opta_cg_terbukti = { n: n, total: tot };
      if (n && n >= tot && io.cgOptaCounts === true)
        out.catatan_opta = 'cg_last ' + cl + ' < ' + A + ', tapi CG ' + n + '/' + tot + ' site terbukti OPTA (p3) — MTD/YTD bisa masih s.d. ' + cl;
      else out.alasan = 'data aktual terakhir ' + cl + ', belum mencakup ' + A + (n && n < tot ? '; CG baru ' + n + '/' + tot + ' site terbukti OPTA' : '');
    }

    var last = null;
    try {
      last = L.lastSyncMap(book, A);
    } catch (e) {
      last = null;
    }
    if (last !== null) {
      var SEKUNDER = ['CPP Stock', 'CPP (2)'];
      last.forEach(function (iso, key) {
        var p = key.split('\u0001'),
          sec = p[0],
          site = p[1];
        if (iso === A) return;
        if (SEKUNDER.indexOf(sec) >= 0) {
          out.proyeksi_basis_lama.push(sec + '/' + site + ' sync ' + iso + ' (dipakai sebagai proyeksi, bukan aktual)');
          return;
        }
        if (tertutupKoreksi(io, sec, site, iso, A, book)) out.ditutup_koreksi.push(sec + '/' + site + ' sync ' + iso + ' -> nilai ' + A + ' terbukti dari OPTA');
        else out.site_tertinggal.push(sec + '/' + site + ' sync terakhir ' + iso);
      });
    } else out.audit_gagal = 'peta sync per (section,site) tidak tersedia';

    try {
      var y = Py.int(A.slice(0, 4)),
        m = Py.int(A.slice(5, 7));
      L.auditBarging(io, book, y, m, A, L.BARG_DAY).forEach(function (c) {
        if (c.baru === null) out.hari_tidak_terverifikasi.push('barging ' + c.site + ' ' + c.day + ': ' + Py.str(get(c, 'alasan')));
      });
      L.auditCg(io, book, y, m, A, { BMO3: 67 }).forEach(function (c) {
        if (c.baru === null) out.hari_tidak_terverifikasi.push('CG ' + c.site + ' ' + c.day + ': ' + Py.str(get(c, 'alasan')));
      });
    } catch (e) {
      out.audit_gagal = Py.excStr(e);
    }

    try {
      out.h1_sel_tanpa_sync = h1SelTanpaSync(book, out.h1);
    } catch (e) {
      out.h1_sel_tanpa_sync = ['cek H-1 sel gagal: ' + Py.excMsg(e)];
    }
    out.placeholder = out.placeholder.concat(deteksiPlaceholder(io, book, A));
    out.cpP_statis = cppStatis(io);

    var rows = clickupRows || [];
    out.clickup.n_err = rows.filter(function (r) {
      return r && typeof r === 'object' && has(r, '_err');
    }).length;
    out.clickup.count = rows.filter(function (r) {
      return !(r && typeof r === 'object' && has(r, '_err'));
    }).length;
    if (Py.truthy(clickupErr)) out.clickup.err = Py.str(clickupErr);

    out.tersedia = out.alasan === null;
    var forHash = {};
    Object.keys(out).forEach(function (k) {
      if (k !== 'hash') forHash[k] = out[k];
    });
    out.hash = io.sha256Hex(pyDumps(forHash)).slice(0, 16);
    out._book = book;
    return out;
  }

  // ---------------------------------------------------------------- file-2 completeness
  function Hasil(no, nama) {
    this.no = no;
    this.nama = nama;
    this.lolos = true;
    this.temuan = [];
  }
  Hasil.prototype.gagal = function (pesan) {
    this.lolos = false;
    this.temuan.push(pesan);
  };
  Hasil.prototype.asDict = function () {
    return { no: this.no, nama: this.nama, lolos: this.lolos, temuan: this.temuan.slice() };
  };

  function hdC(iso) {
    if (!iso) return '-';
    return L.hd(iso);
  }

  function cek1Na(text, nFinds) {
    var h = new Hasil(1, 'Tidak ada n/a / NULL / data wajib kosong');
    var low = text.toLowerCase();
    var wajar = nFinds.filter(function (f) {
      return get(f, 'kode') === 'a' || get(f, 'kode') === 'b';
    }).length;
    var takWajar = nFinds.filter(function (f) {
      return get(f, 'kode') === 'c';
    });
    var lain = nFinds.filter(function (f) {
      return ['a', 'b', 'c'].indexOf(get(f, 'kode')) < 0;
    });
    if (wajar) h.temuan.push(wajar + ' sel n/a wajar (site belum kirim / menunggu sync Sheet)');
    takWajar.forEach(function (f) {
      h.gagal(Py.str(get(f, 'blok')) + ' · ' + Py.str(get(f, 'site')) + ': ' + Py.str(get(f, 'alasan')));
    });
    lain.forEach(function (f) {
      h.gagal(Py.str(get(f, 'blok')) + ' · ' + Py.str(get(f, 'site')) + ' · ' + Py.str(get(f, 'field')) + ': ' + Py.str(get(f, 'alasan')));
    });
    ['null', 'nan'].forEach(function (k) {
      if (kata(k).test(low)) h.gagal("teks memuat '" + k + "'");
    });
    return h;
  }

  var P3_MAP = { 'BMO 1&2': ['BMO 1', 'BMO 2', 'BMO 1 & 2'], BMO3: ['BMO 3'] };
  function p3Sites(io, A) {
    var y = Py.int(A.slice(0, 4)),
      m = Py.int(A.slice(5, 7));
    var p3 = L.fetchCgP3(io, y, m, A);
    return L.SITES.filter(function (s) {
      return (has(P3_MAP, s) ? P3_MAP[s] : [s]).some(function (x) {
        return has(p3, x) && p3[x] !== null;
      });
    });
  }
  function cgOptaSites(io, book, A) {
    if (!book || !A) return [];
    try {
      return p3Sites(io, A);
    } catch (e) {
      return [];
    }
  }

  function cek2Sync(io, sn) {
    var h = new Hasil(2, 'Tidak ada data OPTA terlewat / gagal sync');
    sn = sn || {};
    if (!Py.truthy(get(sn, 'tersedia'))) {
      h.gagal('snapshot data tidak tersedia: ' + (get(sn, 'alasan') || 'tidak ada'));
      return h;
    }
    if (Py.truthy(get(sn, 'audit_gagal'))) h.gagal('verifikasi OPTA gagal: ' + sn.audit_gagal);
    var tertutup = cgOptaSites(io, get(sn, '_book'), get(sn, 'tanggal'));
    var warn = new Map();
    (get(sn, 'site_tertinggal') || []).forEach(function (x) {
      var sec = null,
        site = null;
      var kepala = x.split(' sync terakhir')[0];
      var i = kepala.indexOf('/');
      if (i >= 0) {
        sec = kepala.slice(0, i);
        site = kepala.slice(i + 1);
      }
      var key = site || '';
      var lbl = key === 'BMO' ? 'BMO 1&2' : key === 'BMO 3' ? 'BMO3' : key;
      if (sec === 'PTR' || sec === 'RTC' || sec === 'PTC') {
        if (tertutup.indexOf(lbl) >= 0) {
          if (!warn.has(lbl)) warn.set(lbl, lbl + ': PTR/RTC/PTC ' + hdC(get(sn, 'tanggal')) + ' belum dikirim site; CG memakai OPTA');
          return;
        }
        h.gagal(x);
        return;
      }
      var gap = null;
      try {
        var mm = /sync terakhir (\d{4}-\d{2}-\d{2})/.exec(x);
        if (mm) gap = Py.daysBetween(Py.checkIso(get(sn, 'tanggal')), Py.checkIso(mm[1]));
      } catch (e) {
        gap = null;
      }
      if (gap !== null && gap > 2) h.gagal(x + ' (basi ' + gap + ' hari)');
      else h.temuan.push(gap !== null ? x + ' (tertinggal ' + gap + ' hari, masih wajar)' : x);
    });
    warn.forEach(function (w) {
      h.temuan.push(w);
    });
    (get(sn, 'hari_tidak_terverifikasi') || []).forEach(function (x) {
      h.gagal(x);
    });
    return h;
  }

  function cek3Plan(io, book, A) {
    var h = new Hasil(3, 'Tidak ada Plan/placeholder sebagai actual');
    if (book === null || book === undefined) {
      h.gagal('book tidak tersedia');
      return h;
    }
    try {
      var y = Py.int(A.slice(0, 4)),
        m = Py.int(A.slice(5, 7));
      L.auditBarging(io, book, y, m, A, L.BARG_DAY).forEach(function (c) {
        if (c.baru === null) h.gagal('barging ' + c.site + ' ' + c.day + ': ' + c.alasan);
      });
      L.auditCg(io, book, y, m, A, { BMO3: 67 }).forEach(function (c) {
        if (c.baru === null) h.gagal('CG ' + c.site + ' ' + c.day + ': ' + c.alasan);
      });
    } catch (e) {
      h.gagal('audit sel gagal: ' + Py.excStr(e));
    }
    return h;
  }

  var BLN_NO = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, Mei: 5, Jun: 6, Jul: 7, Agu: 8, Sep: 9, Okt: 10, Nov: 11, Des: 12 };
  function cek4Periode(text, A) {
    var h = new Hasil(4, 'Angka & periode sesuai sumber');
    if (text.indexOf('Aktual s.d.') < 0) h.gagal("baris 'Aktual s.d.' tidak ada");
    var m = /Aktual s\.d\. (\d+) ([\p{L}\p{N}_]+)/u.exec(text);
    if (!m) h.gagal("tanggal 'Aktual s.d.' tidak terbaca");
    else {
      var got = '2026-' + Py.pad2(has(BLN_NO, m[2]) ? BLN_NO[m[2]] : 0) + '-' + Py.pad2(Py.int(m[1]));
      if (got !== A) h.gagal('periode laporan ' + got + ' != tanggal sesi ' + A);
    }
    if (text.indexOf('R3MMP') < 0) h.gagal('penanda sumber plan R3MMP tidak ada');
    if (text.indexOf('📁 _Sumber:') < 0) h.gagal('baris Sumber tidak ada');
    return h;
  }

  function cek5Hitung(text, part) {
    var h = new Hasil(5, 'Perhitungan & rekonsiliasi lolos');
    try {
      var r = (part === 'CG' ? validateCg : validateCs)(text);
      if (!r[0]) r[1].slice(0, 8).forEach(function (e) {
        h.gagal(e);
      });
    } catch (e) {
      h.gagal('validator gagal: ' + Py.excStr(e));
    }
    return h;
  }

  function cek6Clickup(part, count, err, sn) {
    var h = new Hasil(6, 'ClickUp Critical Activity berhasil diperiksa');
    sn = sn || {};
    var nErr = get(get(sn, 'clickup', {}), 'n_err', 0);
    if (Py.truthy(err)) {
      h.gagal('ClickUp gagal diambil: ' + err);
      return h;
    }
    if (Py.truthy(nErr)) {
      h.gagal('ClickUp: ' + nErr + ' task gagal dibaca (baris _err), bukan berarti tidak ada kegiatan');
      return h;
    }
    if (part === 'CS') {
      if (!Py.truthy(count)) h.gagal('ClickUp tidak mengembalikan task (0 baris)');
      else if (count < 5) h.gagal('ClickUp hanya ' + count + ' task (dicurigai parsing rusak)');
    }
    return h;
  }

  function cek7Nol(book, A) {
    var h = new Hasil(7, 'Tidak ada nilai kosong berubah jadi nol');
    if (book === null || book === undefined) {
      h.gagal('book tidak tersedia');
      return h;
    }
    SITES.forEach(function (s) {
      [['CG harian', L.CG_CUM_D], ['Barging harian', L.BARG_DAY]].forEach(function (t) {
        var row = t[1][s];
        var raw = null;
        try {
          var ci = book.dc.has(A) ? book.dc.get(A) : null;
          // Sama dengan Lydia: indeks kolom dikurangi 1 (kolom SEBELUM tanggal A); indeks 0 = falsy → None.
          if (Py.truthy(ci)) {
            var r = book.g[row - 1];
            var j = ci - 1;
            raw = j < 0 ? r[r.length + j] : r[j];
            if (raw === undefined) raw = null;
          } else raw = null;
        } catch (e) {
          raw = null;
        }
        if (raw === null || (typeof raw === 'string' && !raw.trim())) h.gagal(t[0] + ' ' + s + ' ' + A + ': sel kosong terbaca sebagai nilai');
      });
    });
    return h;
  }

  function cek8Blok(text, part) {
    var h = new Hasil(8, 'Seluruh blok tersedia & terverifikasi');
    (part === 'CG' ? CG_BLOCKS : CS_BLOCKS).forEach(function (b) {
      if (text.indexOf(b) < 0) h.gagal('blok hilang: ' + b);
    });
    if (part === 'CG') for (var i = 1; i < 8; i++) if (text.indexOf('*' + i + '.') < 0) h.gagal('blok nomor ' + i + ' tidak ada');
    if (text.indexOf('🔗 Dashboard:') < 0) h.gagal('baris Dashboard tidak ada');
    return h;
  }

  function cgTerbuktiOpta(io, book, A) {
    if (!book || !A) return [0, 0];
    try {
      return [p3Sites(io, A).length, L.SITES.length];
    } catch (e) {
      return [0, 0];
    }
  }

  /** scm_snapshot._cg_proof_opta (Lydia 10 Des): sama dengan cgTerbuktiOpta tapi tanpa cek book. */
  function cgProofOpta(io, A) {
    if (!A) return [0, 0];
    try {
      return [p3Sites(io, A).length, L.SITES.length];
    } catch (e) {
      return [0, 0];
    }
  }

  function cek9H1(io, sn, A, today) {
    var h = new Hasil(9, 'Aktual sudah mencakup H-1 dari tanggal pengiriman');
    sn = sn || {};
    var h1 = get(sn, 'h1');
    var cl = get(sn, 'cg_last');
    if (!h1) {
      h.gagal('tanggal H-1 tidak bisa ditentukan');
      return h;
    }
    if (!cl) {
      h.gagal('tanggal data aktual terakhir (cg_last) tidak terbaca');
      return h;
    }
    if (today) {
      var h1Now = Py.addDays(today.date, -1);
      if (h1Now !== Py.str(h1)) h1 = h1Now;
    }
    if (Py.str(cl) < h1) {
      // Lydia 10 Des: cek OPTA dulu; dulu cek ini ada di bawah `return` (tak pernah tercapai).
      var rr = cgTerbuktiOpta(io, get(sn, '_book'), A);
      if (rr[0] && rr[0] >= rr[1]) {
        h.temuan.push('cg_last ' + cl + ' < ' + h1 + ', tapi CG ' + rr[0] + '/' + rr[1] + ' site terbukti OPTA (p3); MTD/YTD bisa masih s.d. ' + cl);
        if (io.cgOptaCounts !== true) h.gagal('data aktual terakhir ' + cl + ', seharusnya minimal ' + h1 + ' (CG ' + rr[0] + '/' + rr[1] + ' site sudah dari OPTA)');
        return h;
      }
      var gap = null;
      try {
        gap = Py.daysBetween(Py.checkIso(h1), Py.checkIso(Py.str(cl)));
      } catch (e) {
        gap = null;
      }
      h.gagal('data aktual terakhir ' + cl + ', seharusnya minimal ' + h1 + (gap ? ' (tertinggal ' + gap + ' hari)' : ''));
      return h;
    }
    var sel = (get(sn, 'h1_sel_tanpa_sync') || []).slice();
    if (sel.length) {
      var r = cgTerbuktiOpta(io, get(sn, '_book'), A);
      if (r[0]) h.temuan.push('PTR/RTC/PTC ' + h1 + ' belum masuk OPTA; CG ' + r[0] + '/' + r[1] + ' site memakai OPTA (p3) dan ditandai (OPTA)');
      else sel.forEach(function (x) {
        h.gagal(x);
      });
    }
    return h;
  }

  /** asses() — 9 pemeriksaan; complete hanya bila semua lolos. */
  function asses(io, part, text, finds, sn, book, A, clickupCount, clickupErr, today) {
    var checks = [
      cek1Na(text, finds),
      cek2Sync(io, sn),
      cek3Plan(io, book, A),
      cek4Periode(text, A),
      cek5Hitung(text, part),
      cek6Clickup(part, clickupCount, clickupErr, sn),
      cek7Nol(book, A),
      cek8Blok(text, part),
      cek9H1(io, sn, A, today),
    ];
    var gagal = checks.filter(function (c) {
      return !c.lolos;
    });
    return {
      complete: !gagal.length,
      checks: checks.map(function (c) {
        return c.asDict();
      }),
      n_gagal: gagal.length,
      n_lolos: checks.length - gagal.length,
      n_total: checks.length,
      ringkas: gagal.map(function (c) {
        return c.no + '. ' + c.nama + ': ' + c.temuan[0];
      }),
    };
  }

  // ---------------------------------------------------------------- file-3 validator
  function units(s) {
    return s.length; // UTF-16 code unit = len(s.encode('utf-16-le')) // 2
  }
  function pyStripChars(s, chars) {
    var a = 0,
      b = s.length;
    while (a < b && chars.indexOf(s.charAt(a)) >= 0) a++;
    while (b > a && chars.indexOf(s.charAt(b - 1)) >= 0) b--;
    return s.slice(a, b);
  }
  function num(s) {
    s = s.trim().split('*').join('').split('−').join('-').split('+').join('');
    if (!s || s.toLowerCase() === 'n/a' || s.toLowerCase() === '-') return null;
    if (s.indexOf(',') >= 0) s = s.split('.').join('').split(',').join('.');
    else s = s.split('.').join('');
    return Py.num(s);
  }
  var ROW_RE = /^▪\s*(?<lab>[^:]+?):?\s*(?<act>[-\d.,]+|n\/a)\s*\/\s*(?<plan>[-\d.,]+|n\/a)(?:\s*·\s*(?<pct>[-\d.,]+%|n\/a))?/;
  var NA_NOTE = ['_n/a', 'belum disynk', 'n/a =', 'belum tersedia', 'tidak tersedia', 'tidak terbaca', 'tanpa pit rom'];

  function commonChecks(text, errors) {
    if (units(text) > MAX_UNIT) errors.push('panjang ' + units(text) + ' unit > ' + MAX_UNIT + ' (lebih dari 1 pesan)');
    if (text.indexOf('📊 *Monitoring Coal Supply Chain 2026') < 0) errors.push('judul laporan tidak ada');
    if (text.indexOf("🗓️ _Aktual s.d.") < 0) errors.push("baris tanggal 'Aktual s.d.' tidak ada");
    if (text.indexOf('🔗 Dashboard:') < 0) errors.push('baris Dashboard tidak ada');
    if (text.indexOf('📁 _Sumber:') < 0) errors.push('baris Sumber tidak ada');
    if (text.indexOf('R3MMP') < 0) errors.push('penanda sumber plan R3MMP tidak ada');
    var low = text.toLowerCase();
    if (low.indexOf('n/a') >= 0 && !NA_NOTE.some(function (k) {
      return low.indexOf(k) >= 0;
    })) errors.push('ada nilai n/a tanpa keterangan');
  }

  function checkRows(text, errors) {
    var bad = 0,
      rows = 0;
    pySplitlines(text).forEach(function (raw) {
      var line = raw.trim();
      if (line.indexOf('▪') !== 0) return;
      var m = ROW_RE.exec(line.split('*').join(''));
      if (!m) return;
      rows++;
      var actS = m.groups.act.trim(),
        planS = m.groups.plan.trim();
      var act = num(actS),
        plan = num(planS);
      var pctS = (m.groups.pct || '').trim();
      if (!pctS || pctS.toLowerCase() === 'n/a') return;
      var pct = num(pctS.split('%').join(''));
      if (act === null || plan === null || pct === null || plan === 0 || act === 0) return;
      var calc = (act / plan) * 100.0;
      var decA = actS.indexOf(',') >= 0 ? actS.split(',')[1].length : 0;
      var decP = planS.indexOf(',') >= 0 ? planS.split(',')[1].length : 0;
      var ha = 0.5 * Math.pow(10, -decA),
        hp = 0.5 * Math.pow(10, -decP);
      var tol = calc * (ha / Math.max(Math.abs(act), 1e-9) + hp / Math.max(Math.abs(plan), 1e-9));
      tol = Math.max(tol, 1.5);
      if (Math.abs(calc - pct) > tol) {
        bad++;
        if (bad <= 3) errors.push("achievement tidak cocok: '" + cp(line, 60) + "' tertulis " + Py.fixed(pct, 0) + '%, hitung ' + Py.fixed(calc, 0) + '% (toleransi ±' + Py.fixed(tol, 0) + '%)');
      }
      if (pct > 1000) errors.push('achievement tidak wajar ' + Py.fixed(pct, 0) + "%: '" + cp(line, 50) + "' (curiga plan salah baris)");
    });
    if (rows === 0) errors.push("tidak ada baris data '▪' sama sekali");
    return rows;
  }

  /** str.splitlines() Python. */
  function pySplitlines(t) {
    var parts = t.split(/\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/);
    if (parts.length && parts[parts.length - 1] === '') parts.pop();
    return parts;
  }
  function countSub(s, sub) {
    return s.split(sub).length - 1;
  }

  function validateCg(text) {
    var errors = [];
    if (!text || !text.trim()) return [false, ['output kosong']];
    commonChecks(text, errors);
    CG_BLOCKS.forEach(function (b) {
      if (text.indexOf(b) < 0) errors.push('blok hilang: ' + b);
    });
    var nTotal = countSub(text, '*Total');
    if (nTotal < CG_BLOCKS.length) errors.push('baris Total hanya ' + nTotal + ', harus ' + CG_BLOCKS.length);
    checkRows(text, errors);
    if (text.indexOf('3. Coal Getting YTD') >= 0) {
      var seg = text.split('3. Coal Getting YTD').slice(1).join('3. Coal Getting YTD').split('4. Coal Hauling')[0];
      if (seg.indexOf('R3MMP') < 0) errors.push('blok YTD tidak menyebut sumber plan R3MMP');
    }
    return [!errors.length, errors];
  }

  function validateCs(text) {
    var errors = [];
    if (!text || !text.trim()) return [false, ['output kosong']];
    commonChecks(text, errors);
    CS_BLOCKS.forEach(function (b) {
      if (text.indexOf(b) < 0) errors.push('bagian hilang: ' + b);
    });
    ['*Total', '▪'].forEach(function (need) {
      if (text.indexOf(need) < 0) errors.push("isi laporan tidak ada ('" + need + "')");
    });
    [['BAGIAN 1', 'BAGIAN 2'], ['BAGIAN 2', 'BAGIAN 3'], ['BAGIAN 3', 'BAGIAN 4']].forEach(function (p) {
      if (text.indexOf(p[0]) >= 0) {
        var seg = text.split(p[0]).slice(1).join(p[0]).split(p[1])[0];
        if (seg.indexOf('Total') < 0) errors.push(p[0] + ' tidak punya baris Total');
      }
    });
    if (text.indexOf('BAGIAN 6') >= 0) errors.push('CS masih memakai penomoran gabungan (BAGIAN 6)');
    checkRows(text, errors);
    return [!errors.length, errors];
  }

  // ---------------------------------------------------------------- file-3 baris status
  var SLOT_JAM = {
    'CG|trial': [[7, 45], [8, 45], [9, 45], [10, 45], [11, 45]],
    'CG|ops': [[8, 0], [9, 0], [10, 0], [11, 0], [12, 0]],
    'CS|trial': [[11, 15], [12, 15], [13, 15], [14, 15], [15, 15]],
    'CS|ops': [[11, 30], [12, 30], [13, 30], [14, 30], [15, 30]],
  };
  function jamSlot(part, role, session) {
    var arr = SLOT_JAM[part + '|' + role] || [];
    return session >= 1 && session <= arr.length ? arr[session - 1] : null;
  }
  function hhmm(hm) {
    return hm ? Py.pad2(hm[0]) + ':' + Py.pad2(hm[1]) : '—';
  }
  function bln(mm) {
    try {
      var i = Py.int(mm);
      return i >= 1 && i <= 12 ? BULAN[i - 1] : Py.str(mm);
    } catch (e) {
      return Py.str(mm);
    }
  }

  function daftarKurang(res, finds) {
    var out = [];
    (finds || []).forEach(function (f) {
      var site = get(f, 'site');
      var blok = Py.str(get(f, 'blok') || '').split('.')[0];
      var alasan = get(f, 'alasan') || '';
      if (get(f, 'field') === 'plan') return;
      var sel = get(f, 'sel');
      if (Py.truthy(sel) && alasan.indexOf(sel) < 0) {
        var hari = get(f, 'day');
        alasan = (alasan + '; sel ' + sel + (Py.truthy(hari) ? ' ' + hari : '')).replace(/\s+$/, '');
      }
      var t = Py.truthy(site) ? site + ' (' + alasan + ')' : alasan;
      if (blok) t = t + ' [blok ' + blok + ']';
      if (out.indexOf(t) < 0) out.push(t);
    });
    if (!out.length) (get(res || {}, 'ringkas') || []).forEach(function (x) {
      x = Py.str(x).trim();
      if (x && out.indexOf(x) < 0) out.push(x);
    });
    return out.slice(0, 6);
  }

  function catatanAwam(res, finds, rinci) {
    var potong = [];
    (finds || []).forEach(function (f) {
      if (get(f, 'field') === 'plan') return;
      var site = get(f, 'site');
      var alasan = (get(f, 'alasan') || '').trim();
      if (!Py.truthy(site) || !alasan) return;
      alasan = alasan.replace(/\s*\[blok[^\]]*\]/g, '');
      alasan = alasan.replace(/^cek\s*\d+[^:]*:\s*/i, '');
      var low = alasan.toLowerCase();
      var t;
      if (low.indexOf('opta 0') >= 0 && low.indexOf('sheet') >= 0) {
        var m = /sheet\s*([\d,\.]+)/.exec(alasan);
        var sel = get(f, 'sel');
        var angka = m ? m[1] : null;
        var hari = get(f, 'day');
        var ket = '';
        if (Py.truthy(hari)) {
          try {
            ket = ' ' + hari.slice(8, 10).replace(/^0+/, '') + ' ' + bln(hari.slice(5, 7));
          } catch (e) {
            ket = '';
          }
        }
        if (rinci) t = site + ket + ': sumber 0 != Sheet ' + Py.str(angka) + (Py.truthy(sel) ? ' (sel ' + sel + ')' : '');
        else t = site + ' (sedang diverifikasi)';
      } else if (low.indexOf('belum dikirim site') >= 0 || low.indexOf('belum dikirim ke opta') >= 0) {
        t = rinci ? site + ' (belum dikirim site)' : site + ' (data site belum masuk)';
      } else if (low.indexOf('sync terakhir') >= 0) {
        var m2 = /sync terakhir (\d{4})-(\d{2})-(\d{2})/.exec(alasan);
        t = m2 ? site + ' (terakhir ' + Py.int(m2[3]) + ' ' + bln(m2[2]) + ')' : site + ' (data belum diperbarui)';
      } else if (low.indexOf('tidak wajar') >= 0) {
        t = rinci ? site + ' (angka sumber tidak wajar, perlu cek manual)' : site + ' (sedang diverifikasi)';
      } else if (low.indexOf('menunggu sync') >= 0) {
        t = site + ' (menunggu data masuk)';
      } else if (rinci) {
        var sisa = pyStripChars(alasan.replace(/(?<![\p{L}\p{N}_])(blok|kode|cek)(?![\p{L}\p{N}_])\s*[0-9a-z]*/giu, '').trim(), ' ;,.:');
        t = site + ' (' + (sisa || 'data belum masuk') + ')';
      } else t = site + ' (data belum masuk)';
      if (potong.indexOf(t) < 0) potong.push(t);
    });
    if (!potong.length) {
      var n = get(res || {}, 'n_gagal'),
        tot = get(res || {}, 'n_total');
      if (Py.truthy(n) && rinci) return 'ℹ️ Sebagian data belum masuk: ' + n + ' dari ' + tot + ' pemeriksaan belum lolos, laporan dikirim apa adanya.';
      return 'ℹ️ Sebagian data belum masuk; laporan dikirim apa adanya.';
    }
    if (potong.length > 4) potong = potong.slice(0, 4).concat(['dan ' + (potong.length - 4) + ' lainnya']);
    return 'ℹ️ Sebagian data belum masuk: ' + potong.join(', ') + '.';
  }

  function barisStatus(part, role, session, complete, res, finds) {
    var jamOps = hhmm(jamSlot(part, 'ops', session));
    var kurang = daftarKurang(res, finds);
    if (role === 'ops') {
      if (complete) return null;
      return '⚠️ Slot Mining Operations ' + jamOps + ' dilewati, data belum lengkap. Kurang: ' + (kurang.length ? kurang.join('; ') : 'tidak dirinci');
    }
    if (complete) return '✅ Data lengkap: akan diteruskan ke Mining Operations pukul ' + jamOps;
    return '⚠️ Data belum lengkap: TIDAK diteruskan ke Mining Operations. Kurang: ' + (kurang.length ? kurang.join('; ') : 'tidak dirinci');
  }

  function denganStatus(text, baris) {
    if (!baris) return text;
    if (cpLen(text) + 2 + cpLen(baris) <= MAX_UNIT) return text + '\n\n' + baris;
    var sisa = MAX_UNIT - cpLen(baris) - 4;
    var a = Array.from(text);
    var potong = sisa >= 0 ? a.slice(0, sisa) : a.slice(0, Math.max(0, a.length + sisa));
    return potong.join('').replace(/\s+$/, '') + '\n\n' + baris;
  }

  return {
    MAX_UNIT: MAX_UNIT,
    SLOT_JAM: SLOT_JAM,
    jamSlot: jamSlot,
    hhmm: hhmm,
    snapshot: snapshot,
    asses: asses,
    validateCg: validateCg,
    validateCs: validateCs,
    daftarKurang: daftarKurang,
    catatanAwam: catatanAwam,
    barisStatus: barisStatus,
    denganStatus: denganStatus,
    pyDumps: pyDumps,
    cp: cp,
    cpLen: cpLen,
  };
})();


// ##### 30_Pipeline.js #####
/**
 * ============================================================================
 *  PIPELINE 5 SESI — Grup Uji (trial) → Grup Utama (ops) + ringkasan 16:00
 * ============================================================================
 *  Terjemahan langsung Lydia Bot:
 *    file-3  scm_pipeline.py        → runTrial, runOps, generate, fetchClickupRobust, snapshotFor
 *    file-10 scm_ringkasan_harian.py → ringkasan
 *  Aturan final (kontrak user 8 Des 2026, sama dengan Lydia):
 *    - Grup Utama maks 1 pesan CG + 1 pesan CS per hari; sesudah itu semua sesi bagian itu berhenti.
 *    - Sesi 1–4: trial SELALU ke Grup Uji + baris status; slot ops tarik ulang → lengkap = ke Utama,
 *      tidak lengkap = "slot dilewati" ke Grup Uji.
 *    - Sesi 5: slot ops mengirim ke Utama APA ADANYA (+1 baris catatan awam bila belum lengkap).
 *    - Job telat > 10 menit (sesi 1–4) / > 30 menit (sesi 5) tidak boleh ke Utama.
 *    - Semua status/kendala ke kanal STATUS.
 *
 *  ctx = buatKonteks(io) per eksekusi (satu eksekusi = satu proses Lydia):
 *    io.now()               → Py.witaNow(ms) jam sekarang
 *    io.send(tujuan, teks)  → [ok, info]; tujuan 'TRIAL' | 'OPS' | 'STATUS'
 *    io.clickupFetch()      → baris task (R.fetch_clickup); boleh melempar
 *    io.loadState(part) / io.saveState(part, obj)   (dipanggil di dalam kunci skrip)
 *    io.archive(part, sesi, jenis, teks, tanggal)   → id arsip (opsional)
 *    io.sleep(ms), io.log(teks), io.sha256Hex(teks) + semua io laporan/gerbang
 * ============================================================================
 */
var LydiaPipeline = (function () {
  var L = LydiaLaporan,
    G = LydiaGerbang;
  var ROLE_TRIAL = 'trial',
    ROLE_OPS = 'ops';
  var SESI_TERAKHIR = 5;
  var TERLAMBAT_SESI_1_4 = 10,
    TERLAMBAT_SESI_5 = 30;
  var STATUS_INCOMPLETE = 'INCOMPLETE DATA',
    STATUS_READY = 'READY TO SEND',
    STATUS_CLOSED = 'CLOSED',
    STATUS_FAILED = 'DELIVERY FAILED';
  var BOOK_TTL_MS = 120e3,
    CU_TTL_MS = 180e3;

  function hm(now) {
    return Py.pad2(now.H) + ':' + Py.pad2(now.M);
  }
  function ymdhms(now) {
    return now.date + ' ' + Py.pad2(now.H) + ':' + Py.pad2(now.M) + ':' + Py.pad2(now.S);
  }

  function buatKonteks(io) {
    return { io: io, book: null, bookT: 0, cu: { t: 0, tasks: null, err: null } };
  }

  // ---------------------------------------------------------------- state (load_state / save_state)
  function loadState(ctx, part) {
    var d = ctx.io.loadState(part) || {};
    var today = ctx.io.now().date;
    if (d.date !== today) d = { date: today, hist: [] };
    var def = {
      trial_sent: [], valid_session: null, valid_text: null, ops_sent_session: null, blocked_reported: false, closed: false,
      ready_session: null, ready_text: null, ready_hash: null, sessions: {}, sent_keys: {}, delivery_failed: null,
      final_incomplete_reported: false, final_blocked_reported: false, approved_by: null, approved_at: null,
    };
    Object.keys(def).forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(d, k)) d[k] = def[k];
    });
    return d;
  }
  function saveState(ctx, part, d) {
    ctx.io.saveState(part, d);
  }
  /** with locked_state(part) as st: fn(st) — state selalu disimpan saat keluar (juga saat return). */
  function withState(ctx, part, fn) {
    var st = loadState(ctx, part);
    try {
      return fn(st);
    } finally {
      saveState(ctx, part, st);
    }
  }

  function sudahTerkirimUtama(st) {
    return Py.truthy(st.ops_sent_session) || Py.truthy(st.closed);
  }
  function menitTerlambat(ctx, part, role, session) {
    var now = ctx.io.now();
    var jam = G.jamSlot(part, role, session);
    if (!jam) return 0;
    var jadwal = Date.UTC(now.y, now.m - 1, now.d, jam[0], jam[1]) - 8 * 3600e3;
    return Math.max(0, Math.floor((now.ms - jadwal) / 60000));
  }

  function send(ctx, tujuan, teks) {
    return ctx.io.send(tujuan, teks);
  }
  function notifyStatus(ctx, teks) {
    var r = send(ctx, 'STATUS', teks);
    if (!r[0] && ctx.io.log) ctx.io.log('[status-gagal] ' + r[1]);
    return r[0];
  }

  // ---------------------------------------------------------------- data
  function loadBook(ctx) {
    var t = Date.now();
    if (ctx.book !== null && t - ctx.bookT < BOOK_TTL_MS) return ctx.book;
    ctx.book = L.loadBook(ctx.io);
    ctx.bookT = Date.now();
    return ctx.book;
  }

  function fetchClickupRobust(ctx, attempts, delay) {
    attempts = attempts || 3;
    delay = delay === undefined ? 3000 : delay;
    var cu = ctx.cu;
    if (cu.tasks !== null || Py.truthy(cu.err)) {
      if (Date.now() - cu.t < CU_TTL_MS) return [cu.tasks || [], cu.err];
    }
    var last = null;
    for (var i = 0; i < attempts; i++) {
      try {
        var rows = ctx.io.clickupFetch() || [];
        var valid = rows.filter(function (r) {
          return !Py.truthy(r._err);
        });
        if (valid.length) {
          ctx.cu = { t: Date.now(), tasks: valid, err: null };
          return [valid, null];
        }
        last = rows.length
          ? rows.slice(0, 3).map(function (r) {
              return Py.str(r._err);
            }).join('; ')
          : '0 task dari API';
      } catch (e) {
        last = Py.excStr(e);
      }
      if (i + 1 < attempts) ctx.io.sleep(delay);
    }
    var out = last || 'tidak ada task setelah beberapa percobaan';
    ctx.cu = { t: Date.now(), tasks: [], err: out };
    return [[], out];
  }

  /** generate(part, attempts) → [teks|null, error|null] */
  function generate(ctx, part, attempts) {
    attempts = attempts || 2;
    var last = '';
    for (var i = 0; i < attempts; i++) {
      try {
        var book = loadBook(ctx);
        var cu = fetchClickupRobust(ctx);
        var txt = L.buildPart(ctx.io, book, cu[0] || [], ctx.io.now(), part, cu[1]);
        if (txt && txt.trim()) return [txt, null];
        last = 'output kosong';
      } catch (e) {
        last = Py.excStr(e);
      }
      if (i + 1 < attempts) ctx.io.sleep(5000);
    }
    return [null, last];
  }

  function validator(part) {
    return part === 'CG' ? G.validateCg : G.validateCs;
  }

  function naFindings() {
    return (L.state.lastNaFindings || []).slice();
  }

  /** _snapshot_for → [book, A, snap, jumlahTask, cerr] */
  function snapshotFor(ctx, part) {
    var book = loadBook(ctx);
    var cu = fetchClickupRobust(ctx);
    var tasks = cu[0],
      cerr = cu[1];
    var A;
    try {
      A = L.resolveA(book, ctx.io.now());
    } catch (e) {
      A = (book && book.cg_last) || ctx.io.now().date;
    }
    ctx.io.today = ctx.io.now();
    var snap = G.snapshot(ctx.io, book, A, tasks, cerr);
    return [book, A, snap, tasks && tasks.length ? tasks.length : 0, cerr];
  }

  function nilai(ctx, part, text) {
    var s = snapshotFor(ctx, part);
    var finds = naFindings();
    ctx.io.today = ctx.io.now();
    var res = G.asses(ctx.io, part, text, finds, s[2], s[0], s[1], s[3], s[4], ctx.io.today);
    return { book: s[0], A: s[1], snap: s[2], finds: finds, res: res };
  }

  function idemKey(part, date, role, session) {
    return 'scm-' + part.toLowerCase() + '-' + date + '-' + role + '-s' + session;
  }
  function arsip(ctx, part, session, kind, text, date) {
    try {
      return ctx.io.archive ? ctx.io.archive(part, session, kind, text, date) || '' : '';
    } catch (e) {
      return '';
    }
  }

  // ---------------------------------------------------------------- run_trial
  function runTrial(ctx, part, session) {
    var pesan = withState(ctx, part, function (st) {
      if (!sudahTerkirimUtama(st)) return null;
      var ke = st.ops_sent_session;
      var jam = Py.truthy(ke) ? G.hhmm(G.jamSlot(part, ROLE_OPS, ke)) : '?';
      st.hist.push({ t: hm(ctx.io.now()), date: ctx.io.now().date, part: part, s: session, skip: 'utama_sudah_terkirim', oleh_slot_sesi: ke });
      return '⏭️ *SCM ' + part + ' — sesi ' + session + ' dilewati*\n_Grup Utama sudah menerima laporan hari ini (slot ' + jam + ', sesi ' + Py.str(ke) + '). Semua sesi berikutnya berhenti sampai besok._';
    });
    if (pesan) {
      notifyStatus(ctx, pesan);
      return 0;
    }

    fetchClickupRobust(ctx);
    var g = generate(ctx, part);
    var text = g[0],
      err = g[1];
    if (text === null) {
      var msg = '⚠️ *SCM ' + part + ' — sesi ' + G.hhmm(G.jamSlot(part, ROLE_TRIAL, session)) + ' gagal menyusun laporan*\n_Error:_ ' + err + '\nSlot Mining Operations ' + G.hhmm(G.jamSlot(part, ROLE_OPS, session)) + ' tidak akan dikirimi.';
      send(ctx, 'TRIAL', msg);
      notifyStatus(ctx, msg);
      return 1;
    }

    var v = validator(part)(text);
    var ok = v[0],
      errors = v[1];
    if (!ok) {
      var g2 = generate(ctx, part, 1);
      if (g2[0]) {
        var v2 = validator(part)(g2[0]);
        if (v2[0]) {
          text = g2[0];
          ok = true;
          errors = [];
        }
      }
    }

    var n, snap, res, A, finds;
    try {
      n = nilai(ctx, part, text);
      snap = n.snap;
      res = n.res;
      A = n.A;
      finds = n.finds;
    } catch (e) {
      snap = { tersedia: false, alasan: Py.excMsg(e) };
      res = { complete: false, n_gagal: 1, n_total: 1, n_lolos: 0, ringkas: ['penilaian kelengkapan gagal: ' + Py.excMsg(e)], checks: [] };
      A = null;
      finds = [];
    }

    var baris;
    if (session === SESI_TERAKHIR)
      baris = res.complete ? '✅ Sesi terakhir: laporan akan dikirim apa adanya.' : 'ℹ️ Sesi terakhir: laporan akan dikirim apa adanya (data belum lengkap — hanya catatan, bukan penahan kirim).';
    else baris = G.barisStatus(part, ROLE_TRIAL, session, res.complete, res, finds);
    var teksUji = G.denganStatus(text, baris);

    var today = ctx.io.now().date;
    var key = idemKey(part, today, 'trial', session);
    var hasil = withState(ctx, part, function (st) {
      if (sudahTerkirimUtama(st)) return 0;
      if ((st.trial_sent || []).indexOf(session) >= 0) return 0;
      if (Object.prototype.hasOwnProperty.call(st.sent_keys || {}, key)) return 0;
      st.sent_keys = st.sent_keys || {};
      st.sent_keys[key] = { state: 'intent', t: hm(ctx.io.now()) };
      var r = send(ctx, 'TRIAL', teksUji);
      if (!r[0]) {
        st.sent_keys[key] = { state: 'failed', err: r[1], t: hm(ctx.io.now()) };
        notifyStatus(ctx, '🚨 *SCM ' + part + ' — gagal kirim ke Trial Karina* (Sesi ' + session + ')\n_' + r[1] + '_\n➡️ Slot Mining Operations sesi ini dilewati.');
        return 1;
      }
      st.sent_keys[key] = { state: 'sent', mid: r[1], t: hm(ctx.io.now()) };
      st.trial_sent.push(session);
      var ars = arsip(ctx, part, session, 'trial', teksUji, today);
      var status = res.complete ? STATUS_READY : STATUS_INCOMPLETE;
      st.sessions = st.sessions || {};
      st.sessions[String(session)] = {
        session_id: part + '-' + today + '-s' + session,
        trial_at: hm(ctx.io.now()),
        trial_mid: r[1],
        status: status,
        complete: res.complete,
        n_gagal: res.n_gagal,
        ringkas: res.ringkas.slice(0, 8),
        checks: res.checks,
        snapshot_hash: snap.hash === undefined ? null : snap.hash,
        snapshot_alasan: snap.alasan === undefined ? null : snap.alasan,
        snapshot_tertinggal: snap.site_tertinggal === undefined ? null : snap.site_tertinggal,
        ditutup_koreksi: snap.ditutup_koreksi === undefined ? null : snap.ditutup_koreksi,
        proyeksi_basis_lama: snap.proyeksi_basis_lama === undefined ? null : snap.proyeksi_basis_lama,
        cpP_statis: snap.cpP_statis === undefined ? null : snap.cpP_statis,
        arsip: ars,
        hash: ctx.io.sha256Hex(teksUji),
        text: text,
      };
      delete st.ready_session;
      delete st.ready_text;
      delete st.ready_hash;
      st.hist.push({ t: hm(ctx.io.now()), date: today, part: part, s: session, teknis_ok: ok, n_err: errors.length, n_na: finds.length, status: status, n_gagal: res.n_gagal, arsip: ars });
      return null;
    });
    if (hasil !== null) return hasil;

    var jamOps = G.hhmm(G.jamSlot(part, ROLE_OPS, session));
    if (res.complete) {
      notifyStatus(ctx, '✅ *SCM ' + part + ' — Sesi ' + session + ': ' + STATUS_READY + '*\n_' + res.n_lolos + ' dari ' + res.n_total + ' pemeriksaan LULUS._\nData s.d. *' + Py.str(A) + '* · snapshot `' + Py.str(snap.hash === undefined ? null : snap.hash) + '`\n➡️ Slot ' + jamOps + ' menarik ulang data dan menilai sendiri.');
    } else {
      var bar = res.ringkas.slice(0, 8).map(function (x) {
        return '• ' + x;
      }).join('\n');
      notifyStatus(ctx, '🟠 *SCM ' + part + ' — Sesi ' + session + ': ' + STATUS_INCOMPLETE + '*\n_Laporan tetap dikirim ke Trial Karina sesuai jadwal._\n*Pemeriksaan yang gagal (' + res.n_gagal + '/' + res.n_total + '):*\n' + bar + '\n➡️ Slot ' + jamOps + ' menilai ulang; kalau tetap tidak lengkap, pesannya balik ke Grup Uji.');
    }
    return 0;
  }

  // ---------------------------------------------------------------- run_ops
  function runOps(ctx, part, session) {
    var jamOps = G.hhmm(G.jamSlot(part, ROLE_OPS, session));
    var skip = withState(ctx, part, function (st) {
      if (!sudahTerkirimUtama(st)) return null;
      var ke = st.ops_sent_session;
      var jamKe = Py.truthy(ke) ? G.hhmm(G.jamSlot(part, ROLE_OPS, ke)) : '?';
      st.hist.push({ t: hm(ctx.io.now()), date: ctx.io.now().date, part: part, ops: session, skip: 'utama_sudah_terkirim', oleh_slot_sesi: ke });
      return '⏭️ *SCM ' + part + ' — slot ' + jamOps + ' dilewati*\n_Grup Utama sudah menerima laporan hari ini (slot ' + jamKe + ', sesi ' + Py.str(ke) + '). Tidak ada kiriman kedua._';
    });
    if (skip) {
      notifyStatus(ctx, skip);
      return 0;
    }

    var telat = menitTerlambat(ctx, part, ROLE_OPS, session);
    var batas = session === SESI_TERAKHIR ? TERLAMBAT_SESI_5 : TERLAMBAT_SESI_1_4;
    var bolehUtama = telat <= batas;

    fetchClickupRobust(ctx);
    var g = generate(ctx, part);
    var text = g[0],
      err = g[1];
    if (text === null) {
      var msg = '⚠️ *SCM ' + part + ' — slot Mining Operations ' + jamOps + ' gagal*\n_Data tidak bisa ditarik: ' + err + '_\nSlot ini dilewati; tidak ada pesan ke Mining Operations.';
      withState(ctx, part, function (st) {
        st.hist.push({ t: hm(ctx.io.now()), date: ctx.io.now().date, part: part, ops: session, gagal_tarik: Py.str(err) });
      });
      send(ctx, 'TRIAL', msg);
      notifyStatus(ctx, msg);
      return 1;
    }

    if (!validator(part)(text)[0]) {
      var g2 = generate(ctx, part, 1);
      if (g2[0] && validator(part)(g2[0])[0]) text = g2[0];
    }

    var res, finds;
    try {
      var n = nilai(ctx, part, text);
      res = n.res;
      finds = n.finds;
    } catch (e) {
      res = { complete: false, n_gagal: 1, n_total: 1, n_lolos: 0, ringkas: ['gagal menilai kelengkapan: ' + Py.excStr(e)], checks: [] };
      finds = [];
    }

    var teks, tujuan, kind, tandaiUtama;
    if (!bolehUtama) {
      teks = G.denganStatus(text, '⏱️ Job slot ' + jamOps + ' terlambat ' + telat + ' menit (batas ' + batas + '): tidak diteruskan ke Mining Operations.');
      tujuan = 'TRIAL';
      kind = 'ops_terlambat';
      tandaiUtama = false;
    } else if (session === SESI_TERAKHIR) {
      teks = G.denganStatus(text, res.complete ? null : G.catatanAwam(res, finds, false));
      tujuan = 'OPS';
      kind = 'ops';
      tandaiUtama = true;
    } else if (res.complete) {
      teks = text;
      tujuan = 'OPS';
      kind = 'ops';
      tandaiUtama = true;
    } else {
      teks = G.denganStatus(text, G.barisStatus(part, ROLE_OPS, session, false, res, finds));
      tujuan = 'TRIAL';
      kind = 'ops_dilewati';
      tandaiUtama = false;
    }

    var today = ctx.io.now().date;
    var key = idemKey(part, today, 'ops', session);
    var hasil = withState(ctx, part, function (st) {
      if (tandaiUtama && sudahTerkirimUtama(st)) return 0;
      var kst = (st.sent_keys || {})[key];
      if (kst !== undefined && kst !== null && kst.state !== 'failed') return 0;
      st.sent_keys = st.sent_keys || {};
      st.sent_keys[key] = { state: 'intent', t: hm(ctx.io.now()) };
      var r = send(ctx, tujuan, teks);
      if (!r[0]) {
        st.sent_keys[key] = { state: 'failed', err: r[1], t: hm(ctx.io.now()) };
        st.delivery_failed = { session: session, err: r[1], t: hm(ctx.io.now()) };
        st.hist.push({ t: hm(ctx.io.now()), date: today, part: part, ops: session, fail: r[1] });
        notifyStatus(ctx, '🚨 *SCM ' + part + ' — ' + STATUS_FAILED + '*\nGagal kirim slot ' + jamOps + ' (Sesi ' + session + ') ke ' + (tujuan === 'OPS' ? 'Mining Operations' : 'Grup Uji') + '.\n_' + r[1] + '_');
        return 1;
      }
      st.sent_keys[key] = { state: 'sent', mid: r[1], t: hm(ctx.io.now()) };
      var ars = arsip(ctx, part, session, kind, teks, today);
      st.hist.push({ t: hm(ctx.io.now()), date: today, part: part, ops: session, mid: r[1], tujuan: tujuan === 'OPS' ? 'ops' : 'trial', lengkap: !!res.complete, terlambat_menit: telat, n_gagal: res.n_gagal === undefined ? null : res.n_gagal, arsip: ars });
      if (tandaiUtama) {
        st.ops_sent_session = session;
        st.closed = true;
        st.closed_at = ymdhms(ctx.io.now());
        delete st.delivery_failed;
        st.sessions = st.sessions || {};
        var sess = st.sessions[String(session)] || {};
        sess.ops_at = hm(ctx.io.now());
        sess.ops_mid = r[1];
        sess.ops_arsip = ars;
        sess.status = STATUS_CLOSED;
        sess.complete = !!res.complete;
        if (session === SESI_TERAKHIR && !res.complete) sess.dikirim_apa_adanya = true;
        st.sessions[String(session)] = sess;
      }
      return null;
    });
    if (hasil !== null) return hasil;

    if (tandaiUtama) {
      if (res.complete)
        notifyStatus(ctx, '📤 *SCM ' + part + ' — ' + STATUS_CLOSED + '*\nTerkirim ke Mining Operations Kemilau slot ' + jamOps + ' (Sesi ' + session + '), data ditarik ulang saat kirim.\n_Laporan bagian ini sudah FINAL hari ini. Sesi berikutnya berhenti sampai besok._');
      else
        notifyStatus(ctx, '📤 *SCM ' + part + ' — sesi 5 dikirim APA ADANYA ke Mining Operations* (slot ' + jamOps + ')\n_Data belum lengkap (' + Py.str(res.n_gagal === undefined ? null : res.n_gagal) + '/' + Py.str(res.n_total === undefined ? null : res.n_total) + ' cek gagal), tapi sesi terakhir jadi tetap dikirim dengan catatan awam._\n_Laporan bagian ini FINAL hari ini; sesi berikutnya berhenti._');
    }
    if (tujuan === 'TRIAL') {
      if (!bolehUtama) notifyStatus(ctx, '⏱️ *SCM ' + part + ' — slot ' + jamOps + ' TERLAMBAT ' + telat + ' menit*\n_Dikirim ke Grup Uji, bukan Mining Operations._');
      else notifyStatus(ctx, '🟠 *SCM ' + part + ' — slot ' + jamOps + ' DILEWATI* (Sesi ' + session + ')\n_Data belum lengkap; pesan dikirim ke Grup Uji._\nGagal ' + Py.str(res.n_gagal === undefined ? null : res.n_gagal) + '/' + Py.str(res.n_total === undefined ? null : res.n_total) + ': ' + (res.ringkas || []).slice(0, 3).join('; '));
    }
    return 0;
  }

  // ---------------------------------------------------------------- ringkasan 16:00 (file-10)
  var BAGIAN = [['CG', 'Coal Getting'], ['CS', 'Supply Chain']];

  function jamKirim(st, sesi) {
    var s = (st.sessions || {})[String(sesi)] || {};
    if (Py.truthy(s.ops_at)) return [s.ops_at, s];
    var hist = (st.hist || []).slice().reverse();
    for (var i = 0; i < hist.length; i++) {
      var h = hist[i];
      if (h.ops === sesi && h.tujuan === 'ops' && Py.truthy(h.t)) return [h.t, s];
    }
    return [null, s];
  }

  function ringkasBagian(part, st) {
    var sesi = st.ops_sent_session;
    if (!Py.truthy(sesi)) {
      var dicoba = st.trial_sent || [];
      var ses = dicoba.length ? 'sesi ' + dicoba.map(Py.str).join(', ') : 'tidak ada';
      return '▪ *' + part + '*: TIDAK terkirim ke Mining Operations (dikirim ke Grup Uji: ' + ses + ')';
    }
    var r = jamKirim(st, sesi);
    var jam = r[0] || 'jam tidak tercatat',
      s = r[1];
    var lengkap = s.complete;
    var cara;
    if (Py.truthy(s.dikirim_apa_adanya) || (sesi === SESI_TERAKHIR && !Py.truthy(lengkap))) cara = 'dikirim apa adanya (sesi terakhir)';
    else if (Py.truthy(lengkap)) cara = 'data lengkap';
    else cara = 'dikirim tanpa catatan lengkap';
    return '▪ *' + part + '*: terkirim ke Mining Operations pukul ' + jam + ' (sesi ' + sesi + ', ' + cara + ')';
  }

  function penahan(st, maks) {
    maks = maks || 4;
    var hitung = new Map();
    var sessions = st.sessions || {};
    Object.keys(sessions).forEach(function (k) {
      var terlihat = new Set();
      (sessions[k].ringkas || []).forEach(function (r) {
        r = Py.str(r);
        L.SITES.forEach(function (site) {
          if (r.indexOf(site) >= 0 && !terlihat.has(site)) {
            hitung.set(site, (hitung.get(site) || 0) + 1);
            terlihat.add(site);
          }
        });
      });
    });
    if (!hitung.size) return [];
    return Array.from(hitung.entries())
      .sort(function (a, b) {
        return b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
      })
      .slice(0, maks)
      .map(function (kv) {
        return kv[0] + ' belum lengkap: ' + kv[1] + ' sesi';
      });
  }

  function buildRingkasan(ctx) {
    var baris = ['📋 *RINGKASAN HARIAN SCM — ' + L.hd(ctx.io.now().date) + '*', '_Rekap pengiriman hari ini (bukan laporan baru)._', ''];
    BAGIAN.forEach(function (b) {
      var st = loadState(ctx, b[0]);
      baris.push('*' + b[1] + '*');
      baris.push(ringkasBagian(b[0], st));
      var pen = penahan(st);
      if (pen.length) baris.push('_Penahan teratas:_ ' + pen.join(' · '));
      baris.push('');
    });
    baris.push('_Detail tiap sesi: dashboard & arsip._');
    return baris.join('\n').trim();
  }

  function ringkasan(ctx) {
    var teks = buildRingkasan(ctx);
    if (G.cpLen(teks) > G.MAX_UNIT) teks = G.cp(teks, G.MAX_UNIT - 20).replace(/\s+$/, '') + '\n\n_(dipotong)_';
    var r = send(ctx, 'TRIAL', teks);
    notifyStatus(ctx, r[0] ? teks : '🚨 gagal kirim ringkasan harian: ' + r[1]);
    return r[0] ? 0 : 1;
  }

  return {
    SESI_TERAKHIR: SESI_TERAKHIR,
    buatKonteks: buatKonteks,
    runTrial: runTrial,
    runOps: runOps,
    ringkasan: ringkasan,
    buildRingkasan: buildRingkasan,
    generate: generate,
    fetchClickupRobust: fetchClickupRobust,
    loadState: loadState,
  };
})();


// ##### 40_ClickUp.js #####
/**
 * ============================================================================
 *  CLICKUP — Bagian "Critical Activity" (terjemahan langsung Lydia Bot)
 * ============================================================================
 *    file-4 clickup_source.py  → fetchAll, cf, row, load(mode)
 *    file-1 fetch_clickup()    → fetchClickup (load; bila gagal/kosong → ambil per ID pinned)
 *  Mode 'parent' (bawaan Lydia): 11 task pinned + PARENT teratas dari task urgent lain yang belum selesai,
 *  diurutkan per due date. Satu kali tarik seluruh space, lalu disaring lokal.
 *
 *  io.http(url)            → JSON hasil GET (header Authorization = token); melempar bila gagal
 *  io.clickupCache.get()   → isi cache terakhir {id: task} atau null   (Lydia: /root/.hermes/state/clickup_all.json)
 *  io.clickupCache.set(o)
 *  io.log(teks)
 * ============================================================================
 */
var LydiaClickUp = (function () {
  var SPACE = '90188756270';
  var API = 'https://api.clickup.com/api/v2';
  var PINNED = ['86ewcv870', '86exk96p4', '86exrvkkk', '86exmk3cj', '86ewa9e3c', '86exd1868', '86expnupz', 'z9dbb3jdqr', '86exd0maq', '86ex1utdz', '86exmk5nm'];
  var SELESAI = ['done', 'closed', 'cancelled'];

  function has(o, k) {
    return o !== null && o !== undefined && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  }
  function get(o, k, d) {
    return has(o, k) ? o[k] : d === undefined ? null : d;
  }

  function fetchAll(io) {
    var lists = new Map();
    try {
      (get(io.http(API + '/space/' + SPACE + '/folder?archived=false'), 'folders', []) || []).forEach(function (f) {
        (get(f, 'lists', []) || []).forEach(function (l) {
          lists.set(l.id, l.name);
        });
      });
      (get(io.http(API + '/space/' + SPACE + '/list?archived=false'), 'lists', []) || []).forEach(function (l) {
        lists.set(l.id, l.name);
      });
    } catch (e) {
      try {
        return toMap(io.clickupCache.get()) || new Map();
      } catch (e2) {
        return new Map();
      }
    }
    var allt = new Map();
    lists.forEach(function (nm, lid) {
      var page = 0;
      for (;;) {
        var d;
        try {
          d = io.http(API + '/list/' + lid + '/task?archived=false&subtasks=true&include_closed=true&page=' + page);
        } catch (e) {
          break;
        }
        var ts = get(d, 'tasks', []) || [];
        ts.forEach(function (t) {
          t._list = nm;
          allt.set(t.id, t);
        });
        if (ts.length < 100) break;
        page++;
        if (page > 5) break;
      }
    });
    if (allt.size) {
      try {
        io.clickupCache.set(fromMap(allt));
      } catch (e) {}
    } else {
      try {
        var c = toMap(io.clickupCache.get());
        if (c) return c;
      } catch (e) {}
    }
    return allt;
  }
  function toMap(o) {
    if (o === null || o === undefined) return null;
    if (typeof o !== 'object') throw new TypeError('cache rusak');
    var m = new Map();
    Object.keys(o).forEach(function (k) {
      m.set(k, o[k]);
    });
    return m;
  }
  function fromMap(m) {
    var o = {};
    m.forEach(function (v, k) {
      o[k] = v;
    });
    return o;
  }

  /** _cf: custom field; dropdown = orderindex (0 VALID). */
  function cf(t, names) {
    if (typeof names === 'string') names = [names];
    var fields = get(t, 'custom_fields', []) || [];
    for (var i = 0; i < fields.length; i++) {
      var c = fields[i];
      if (names.indexOf(get(c, 'name')) < 0) continue;
      var v = get(c, 'value');
      if (v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
      if (typeof v === 'boolean') {
        if (!v) continue;
        return v;
      }
      if (typeof v === 'object' && !Array.isArray(v)) {
        if (get(v, 'percent_complete') === 0 && !Py.truthy(get(v, 'options'))) continue;
        if (Py.truthy(get(v, 'options')))
          return v.options.map(function (o) {
            return get(o, 'name', '');
          }).join('+');
        continue;
      }
      if (typeof v === 'number') {
        var opts = get(get(c, 'type_config', {}) || {}, 'options') || [];
        for (var j = 0; j < opts.length; j++) {
          try {
            if (Py.int(get(opts[j], 'orderindex')) === Py.int(v)) return get(opts[j], 'name');
          } catch (e) {}
        }
        return v;
      }
      return v;
    }
    return null;
  }

  /** _due: tanggal WITA dari due_date (ms). */
  function due(t) {
    var d = get(t, 'due_date');
    if (!Py.truthy(d)) return null;
    return Py.witaNow(Py.int(d)).date;
  }

  function row(t) {
    var site = cf(t, 'Site Operation');
    if (site === 'BMO1' || site === 'BMO2') site = 'BMO 1&2';
    if (site === 'All') site = null;
    return {
      id: t.id,
      name: t.name,
      status: t.status.status,
      due: due(t),
      site: site,
      dic: cf(t, 'DIC'),
      pri: get(get(t, 'priority') || {}, 'priority'),
      list: get(t, '_list'),
    };
  }

  function load(io, mode) {
    mode = mode || 'parent';
    var allt = fetchAll(io);
    var out = [];
    function add(tid) {
      var t = allt.get(tid);
      if (!Py.truthy(t)) {
        try {
          t = io.http(API + '/task/' + tid);
        } catch (e) {
          return;
        }
      }
      out.push(row(t));
    }
    PINNED.forEach(add);
    if (mode !== 'pinned') {
      var have = new Set(out.map(function (r) {
        return r.id;
      }));
      var parents = new Map();
      allt.forEach(function (t) {
        var pr = get(t, 'priority');
        if (Py.truthy(pr) && get(pr, 'priority') !== 'urgent') return;
        if (!Py.truthy(pr)) return;
        if (SELESAI.indexOf(t.status.status) >= 0) return;
        if (have.has(t.id)) return;
        var cur = t;
        var seen = new Set();
        while (Py.truthy(get(cur, 'parent')) && !seen.has(cur.id)) {
          seen.add(cur.id);
          var p = allt.get(cur.parent);
          if (!Py.truthy(p)) {
            p = null;
            try {
              p = io.http(API + '/task/' + cur.parent);
            } catch (e) {
              break;
            }
          }
          if (!Py.truthy(p)) break;
          cur = p;
        }
        if (!Py.truthy(cur) || have.has(cur.id)) return;
        if (SELESAI.indexOf(cur.status.status) >= 0) return;
        parents.set(cur.id, cur);
      });
      Array.from(parents.keys())
        .map(function (k, i) {
          return { k: k, i: i, d: due(parents.get(k)) || '2099-01-01' };
        })
        .sort(function (a, b) {
          return a.d < b.d ? -1 : a.d > b.d ? 1 : a.i - b.i;
        })
        .forEach(function (x) {
          out.push(row(parents.get(x.k)));
        });
    }
    return out;
  }

  /** R.fetch_clickup(): load(mode); bila gagal/kosong → ambil 11 task pinned satu per satu. */
  function fetchClickup(io, mode) {
    try {
      var rows = load(io, mode);
      if (rows.length) return rows;
    } catch (e) {
      if (io.log) io.log('# clickup_source gagal (' + Py.excMsg(e) + '); fallback ke fetch per-ID');
    }
    var out = [];
    PINNED.forEach(function (tid) {
      var t;
      try {
        t = io.http(API + '/task/' + tid);
      } catch (e) {
        out.push({ _err: tid + ': ' + Py.excMsg(e) });
        return;
      }
      function field(name) {
        var fs = get(t, 'custom_fields', []) || [];
        for (var i = 0; i < fs.length; i++) {
          var c = fs[i];
          if (get(c, 'name') !== name) continue;
          var v = get(c, 'value');
          if (v === null || v === '' || (Array.isArray(v) && !v.length)) return null;
          var opts = get(get(c, 'type_config', {}) || {}, 'options') || [];
          if (typeof v === 'number') {
            for (var j = 0; j < opts.length; j++) {
              try {
                if (Py.int(get(opts[j], 'orderindex')) === Py.int(v)) return get(opts[j], 'name');
              } catch (e) {}
            }
            return v;
          }
          return v;
        }
        return null;
      }
      var site = field('Site Operation');
      if (site === 'BMO1' || site === 'BMO2') site = 'BMO 1&2';
      var tail = Py.truthy(site) ? Py.str(site) : null;
      if (tail === 'All') tail = null;
      out.push({
        id: tid,
        name: t.name,
        status: t.status.status,
        due: Py.truthy(get(t, 'due_date')) ? Py.witaNow(Py.int(t.due_date)).date : null,
        site: tail,
        dic: field('DIC'),
      });
    });
    return out;
  }

  return { PINNED: PINNED, load: load, fetchClickup: fetchClickup, cf: cf };
})();


// ##### 50_Gas.js #####
/**
 * ============================================================================
 *  LAPORAN WA CG & CS (VERSI LYDIA) — PEREKAT GOOGLE APPS SCRIPT
 * ============================================================================
 *  Semua aturan, hitungan, format pesan = port Lydia Bot (file 01–40). File ini hanya
 *  menghubungkan ke Google: Script Properties, Sheets API, UrlFetchApp, Drive, trigger.
 *
 *  SCRIPT PROPERTIES (Project Settings → Script Properties) — nama sama dengan .env Lydia:
 *    SCM_GROUP_TRIAL     ID grup Uji (Trial Karina)            — WAJIB
 *    SCM_GROUP_OPS       ID grup Utama (Mining Operations Kemilau) — WAJIB (isi ID grup Uji dulu selama uji!)
 *    SCM_GROUP_STATUS    ID kanal status internal              — WAJIB
 *    CLICKUP_API         token ClickUp                          — WAJIB
 *    METABASE_API_KEY    atau METABASE_USER + METABASE_PASS     — WAJIB salah satu
 *    METABASE_URL        opsional (default https://metabase.beraucoal.co.id)
 *    WA_PROVIDER         kosong = DRY-RUN (tidak ada yang terkirim; dicatat ke log Drive) · fonnte
 *    FONNTE_TOKEN        token device Fonnte (bila WA_PROVIDER=fonnte)
 *    SCM_CLICKUP_MODE    opsional: parent (default) | pinned
 *    SCM_VERIFY_OPTA     opsional: 1 (default) | 0
 *    SCM_CG_OPTA_COUNTS  opsional: 0 (default) | 1 — CG terbukti OPTA (p3) dianggap tersedia walau cg_last Sheet
 *                        tertinggal (gerbang cek 9 & snapshot; flag Lydia 10 Des, di Hermes juga default 0)
 *    SHEET_ID            opsional (default = sheet "Simulasi supply chain harian 2026")
 *    SCM_MAJU_MENIT      opsional (default 5): job dijalankan N menit SEBELUM jam slot untuk menyusun laporan.
 *                        0 = jalan tepat di jam slot seperti Lydia. Batas terlambat tetap dihitung dari jam slot.
 *    SCM_KIRIM_DETIK     opsional (default 0): pesan Trial/Utama/ringkasan yang sudah jadi DITAHAN sampai
 *                        N detik sebelum jam slot, baru dikirim ke Fonnte → sampai ±tepat di jam slot, tidak
 *                        lebih awal walau laporan cepat jadi. Hanya untuk job terjadwal (bukan uji manual).
 *    SCM_FOLDER_ID       diisi OTOMATIS (folder Drive untuk state, cache, arsip, log)
 *
 *  Jalankan sekali dari editor: pasangTrigger()  → tick tiap 1 menit menjalankan slot yang jatuh tempo.
 * ============================================================================
 */

/** 21 job Lydia (jobs_scm.json): jam WITA, bagian, peran, sesi. Grace 5 menit, tanpa catch-up. */
var LYDIA_JOBS = (function () {
  var out = [];
  [['CG', 'trial', ['07:45', '08:45', '09:45', '10:45', '11:45']], ['CG', 'ops', ['08:00', '09:00', '10:00', '11:00', '12:00']],
   ['CS', 'trial', ['11:15', '12:15', '13:15', '14:15', '15:15']], ['CS', 'ops', ['11:30', '12:30', '13:30', '14:30', '15:30']]].forEach(function (j) {
    j[2].forEach(function (jam, i) {
      out.push({ id: j[0] + '-' + j[1] + '-s' + (i + 1), part: j[0], role: j[1], session: i + 1, jam: jam });
    });
  });
  out.push({ id: 'ringkasan', role: 'ringkasan', jam: '16:00' });
  return out.sort(function (a, b) {
    return a.jam < b.jam ? -1 : a.jam > b.jam ? 1 : 0;
  });
})();
var LYDIA_GRACE_MENIT = 5;
var LYDIA_MAJU_MENIT_DEFAULT = 5;
var LYDIA_KIRIM_DETIK_DEFAULT = 0;
/** Batas aman satu eksekusi (Apps Script memutus di 6 menit): penahanan tidak boleh melewati ini. */
var LYDIA_BATAS_EKSEKUSI_MS = 5 * 60e3;
/** Diisi lydiaTick untuk job terjadwal: { kirimPada: ms, mulai: ms }. Kosong = kirim langsung (uji manual). */
var LYDIA_TAHAN_ = null;
var LYDIA_DEFAULT_METABASE = 'https://metabase.beraucoal.co.id';
var LYDIA_DB_OLAP_OPTA = 15;
var LYDIA_CACHE_TTL_JAM = 12;

function lydiaProp_(name, fallback) {
  var v = PropertiesService.getScriptProperties().getProperty(name);
  v = v == null ? '' : String(v).trim();
  return v || (fallback == null ? '' : fallback);
}

function lydiaCfg_() {
  return {
    trial: lydiaProp_('SCM_GROUP_TRIAL'),
    ops: lydiaProp_('SCM_GROUP_OPS'),
    status: lydiaProp_('SCM_GROUP_STATUS'),
    clickup: lydiaProp_('CLICKUP_API') || lydiaProp_('ClickUp_API'),
    mbUrl: lydiaProp_('METABASE_URL', LYDIA_DEFAULT_METABASE).replace(/\/+$/, ''),
    mbKey: lydiaProp_('METABASE_API_KEY'),
    mbUser: lydiaProp_('METABASE_USER'),
    mbPass: lydiaProp_('METABASE_PASS'),
    provider: lydiaProp_('WA_PROVIDER').toLowerCase(),
    fonnte: lydiaProp_('FONNTE_TOKEN'),
    clickupMode: lydiaProp_('SCM_CLICKUP_MODE', 'parent'),
    verifyOpta: lydiaProp_('SCM_VERIFY_OPTA', '1') !== '0',
    cgOptaCounts: lydiaProp_('SCM_CG_OPTA_COUNTS', '0') === '1',
    sheetId: lydiaProp_('SHEET_ID', LydiaLaporan.SHEET_ID),
  };
}

/** Berapa menit job dimajukan dari jam slot (Script Property SCM_MAJU_MENIT, 0–30). */
function lydiaMajuMenit_() {
  var v = Number(lydiaProp_('SCM_MAJU_MENIT', String(LYDIA_MAJU_MENIT_DEFAULT)));
  return isFinite(v) && v >= 0 && v <= 30 ? Math.floor(v) : LYDIA_MAJU_MENIT_DEFAULT;
}

/** Berapa detik sebelum jam slot pesan dilepas ke Fonnte (Script Property SCM_KIRIM_DETIK, 0–120). */
function lydiaKirimDetik_() {
  var v = Number(lydiaProp_('SCM_KIRIM_DETIK', String(LYDIA_KIRIM_DETIK_DEFAULT)));
  return isFinite(v) && v >= 0 && v <= 120 ? Math.floor(v) : LYDIA_KIRIM_DETIK_DEFAULT;
}

/** Jam slot job hari ini (ms epoch), dari tanggal WITA `now`. */
function lydiaSlotMs_(job, nowMs) {
  return Date.parse(Py.witaNow(nowMs).date + 'T' + job.jam + ':00+08:00');
}

/** Tahan pengiriman sampai LYDIA_TAHAN_.kirimPada, tanpa melewati batas eksekusi. Tidak berlaku untuk STATUS. */
function lydiaTahanSampaiSlot_(tujuan) {
  if (!LYDIA_TAHAN_ || tujuan === 'STATUS') return;
  var now = Date.now();
  var tunggu = Math.min(LYDIA_TAHAN_.kirimPada - now, LYDIA_TAHAN_.mulai + LYDIA_BATAS_EKSEKUSI_MS - now);
  if (tunggu > 0) {
    lydiaLog_('tahan ' + Math.round(tunggu / 1000) + ' detik sampai jam kirim (' + tujuan + ')');
    Utilities.sleep(tunggu);
  }
  LYDIA_TAHAN_ = null; // satu kali per job: kiriman berikutnya (status, ulang) langsung
}

/** Jam jalan sebenarnya (menit sejak 00:00) = jam slot − SCM_MAJU_MENIT. */
function lydiaMenitJalan_(job, maju) {
  var hm = job.jam.split(':').map(Number);
  return hm[0] * 60 + hm[1] - maju;
}

/** Hapus rahasia dari teks error sebelum dicatat/dikirim. */
function lydiaBersih_(s, c) {
  s = String(s);
  [c.clickup, c.mbKey, c.mbPass, c.fonnte].forEach(function (k) {
    if (k) s = s.split(k).join('***');
  });
  return s;
}

// ---------------------------------------------------------------- HTTP gaya urllib Python
var LYDIA_ALASAN_HTTP = { 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 408: 'Request Timeout', 429: 'Too Many Requests', 500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout' };
function lydiaFetchJson_(url, opt) {
  opt = opt || {};
  var r;
  try {
    r = UrlFetchApp.fetch(url, { method: opt.method || 'get', headers: opt.headers || {}, contentType: opt.payload ? 'application/json' : undefined, payload: opt.payload ? JSON.stringify(opt.payload) : undefined, muteHttpExceptions: true });
  } catch (e) {
    throw Py.err('URLError', '<urlopen error ' + Py.excMsg(e) + '>');
  }
  var code = r.getResponseCode();
  if (code >= 400) throw Py.err('HTTPError', 'HTTP Error ' + code + ': ' + (LYDIA_ALASAN_HTTP[code] || 'Error'));
  var body = r.getContentText('UTF-8');
  return body.trim() ? JSON.parse(body) : null;
}

/** Klien Metabase (file-6 class Metabase). Hasil query identik dalam satu eksekusi dipakai ulang (hemat waktu 6 menit). */
function lydiaMetabase_(c) {
  if (!c.mbKey && !(c.mbUser && c.mbPass)) return null;
  var session = null,
    memo = {};
  function headers() {
    var h = {};
    if (c.mbKey) h['X-API-KEY'] = c.mbKey;
    else if (session) h['X-Metabase-Session'] = session;
    return h;
  }
  function login() {
    if (c.mbKey || session) return;
    var d = lydiaFetchJson_(c.mbUrl + '/api/session', { method: 'post', payload: { username: c.mbUser, password: c.mbPass } });
    if (!d || !d.id) throw Py.err('RuntimeError', 'login Metabase tidak mengembalikan session id');
    session = d.id;
  }
  function req(path, payload) {
    login();
    var key = path + '\u0001' + JSON.stringify(payload);
    if (!Object.prototype.hasOwnProperty.call(memo, key)) memo[key] = lydiaFetchJson_(c.mbUrl + path, { method: 'post', headers: headers(), payload: payload });
    return JSON.parse(JSON.stringify(memo[key]));
  }
  return {
    dataset: function (sql) {
      var d = req('/api/dataset', { database: LYDIA_DB_OLAP_OPTA, type: 'native', native: { query: sql, 'template-tags': {} } });
      if (!d) return [];
      if (d.status === 'failed') throw Py.err('RuntimeError', 'query gagal: ' + Py.str(d.error === undefined ? null : d.error));
      var data = d.data || {};
      var cols = (data.cols || []).map(function (x) {
        return x.name;
      });
      return (data.rows || []).map(function (row) {
        var o = {};
        cols.forEach(function (k, i) {
          o[k] = row[i];
        });
        return o;
      });
    },
    dataset_full: function (sql) {
      return req('/api/dataset/json', { database: LYDIA_DB_OLAP_OPTA, query: { database: LYDIA_DB_OLAP_OPTA, type: 'native', native: { query: sql, 'template-tags': {} } } }) || [];
    },
  };
}

// ---------------------------------------------------------------- Drive: state, cache, arsip, log
function lydiaFolder_() {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty('SCM_FOLDER_ID');
  if (id) {
    try {
      return DriveApp.getFolderById(id);
    } catch (e) {}
  }
  var f = DriveApp.createFolder('SCM Laporan WA (Apps Script) — state & arsip');
  p.setProperty('SCM_FOLDER_ID', f.getId());
  return f;
}
function lydiaSub_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function lydiaFile_(folder, name) {
  var it = folder.getFilesByName(name);
  return it.hasNext() ? it.next() : null;
}
function lydiaReadJson_(folder, name) {
  var f = lydiaFile_(folder, name);
  if (!f) return null;
  try {
    return JSON.parse(f.getBlob().getDataAsString('UTF-8'));
  } catch (e) {
    return null;
  }
}
function lydiaWriteText_(folder, name, text) {
  var f = lydiaFile_(folder, name);
  if (f) f.setContent(text);
  else folder.createFile(name, text, 'application/json');
}
function lydiaLog_(teks) {
  console.log(teks);
  try {
    var f = lydiaFolder_();
    var nama = 'log-' + Py.witaNow(Date.now()).date + '.txt';
    var file = lydiaFile_(f, nama);
    var baris = '[' + new Date().toISOString() + '] ' + teks + '\n';
    if (file) file.setContent(file.getBlob().getDataAsString('UTF-8') + baris);
    else f.createFile(nama, baris, 'text/plain');
  } catch (e) {
    console.log('gagal menulis log: ' + e);
  }
}

// ---------------------------------------------------------------- kirim WA
function lydiaKirim_(c, tujuan, teks) {
  var id = tujuan === 'TRIAL' ? c.trial : tujuan === 'OPS' ? c.ops : c.status;
  if (!id) return [false, 'SCM_GROUP_' + tujuan + ' tidak diset di Script Properties'];
  if (!c.provider) {
    lydiaLog_('DRY-RUN → ' + tujuan + ' (' + id + ')\n' + teks + '\n---');
    return [true, '{"dry_run":1}'];
  }
  if (c.provider === 'fonnte') {
    lydiaTahanSampaiSlot_(tujuan);
    try {
      var r = UrlFetchApp.fetch('https://api.fonnte.com/send', { method: 'post', headers: { Authorization: c.fonnte }, payload: { target: id, message: teks }, muteHttpExceptions: true });
      var j = {};
      try {
        j = JSON.parse(r.getContentText());
      } catch (e) {}
      if (r.getResponseCode() >= 300 || !j.status) return [false, 'Fonnte menolak (HTTP ' + r.getResponseCode() + '): ' + (j.reason || 'tanpa alasan')];
      lydiaLog_('TERKIRIM → ' + tujuan + ' (' + teks.length + ' char)');
      return [true, JSON.stringify(j.id || j)];
    } catch (e) {
      return [false, Py.excStr(e)];
    }
  }
  return [false, 'WA_PROVIDER tidak dikenal: ' + c.provider];
}

// ---------------------------------------------------------------- io untuk port Lydia
function lydiaIo_(c, nowFn) {
  var folder = lydiaFolder_();
  var state = lydiaSub_(folder, 'state'),
    cache = lydiaSub_(folder, 'cache'),
    arsipDir = lydiaSub_(folder, 'arsip');
  var mb = lydiaMetabase_(c);
  var io = {
    sheetsGet: function (range, render) {
      return Sheets.Spreadsheets.Values.get(c.sheetId, range, { valueRenderOption: render || 'UNFORMATTED_VALUE' }) || {};
    },
    metabase: mb,
    metabaseWhy: mb ? '' : 'kredensial Metabase belum ada (Script Properties METABASE_API_KEY / METABASE_USER+PASS)',
    verifyOpta: c.verifyOpta,
    cgOptaCounts: c.cgOptaCounts,
    readCache: function (kind) {
      var nama = 'opta_r3mmp_2026' + (kind === 'cg' ? '' : '_' + kind) + '.json';
      var f = lydiaFile_(cache, nama);
      if (!f) return null;
      if ((Date.now() - f.getLastUpdated().getTime()) / 3600e3 > LYDIA_CACHE_TTL_JAM) return null;
      return lydiaReadJson_(cache, nama);
    },
    writeCache: function (kind, isi) {
      var nama = 'opta_r3mmp_2026' + (kind === 'cg' ? '' : '_' + kind) + '.json';
      lydiaWriteText_(cache, nama, JSON.stringify({ fetched: new Date().toISOString(), year: isi.year, data: isi.data }));
    },
    now: function () {
      return Py.witaNow(nowFn ? nowFn() : Date.now());
    },
    send: function (tujuan, teks) {
      return lydiaKirim_(c, tujuan, teks);
    },
    http: function (url) {
      return lydiaFetchJson_(url, { headers: { Authorization: c.clickup } });
    },
    clickupCache: {
      get: function () {
        return lydiaReadJson_(cache, 'clickup_all.json');
      },
      set: function (o) {
        lydiaWriteText_(cache, 'clickup_all.json', JSON.stringify(o));
      },
    },
    loadState: function (part) {
      return lydiaReadJson_(state, part.toLowerCase() + '.json');
    },
    saveState: function (part, d) {
      lydiaWriteText_(state, part.toLowerCase() + '.json', JSON.stringify(d));
    },
    archive: function (part, session, kind, text, date) {
      var dir = lydiaSub_(arsipDir, date);
      var now = io.now();
      var n = 1,
        nama;
      do {
        nama = part.toLowerCase() + '_s' + session + '_' + kind + '_' + Py.pad2(now.H) + Py.pad2(now.M) + Py.pad2(now.S) + '_' + n + '.txt';
        n++;
      } while (lydiaFile_(dir, nama));
      dir.createFile(nama, text, 'text/plain');
      return date + '/' + nama;
    },
    sleep: function (ms) {
      Utilities.sleep(ms);
    },
    log: lydiaLog_,
    sha256Hex: function (s) {
      return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
        .map(function (b) {
          return ((b + 256) % 256).toString(16).padStart(2, '0');
        })
        .join('');
    },
  };
  io.clickupFetch = function () {
    return LydiaClickUp.fetchClickup(io, c.clickupMode);
  };
  return io;
}

/** Jalankan satu job (seperti wrapper scm_part_cron.sh → scm_pipeline.py). */
function lydiaJalankanJob_(job, nowFn) {
  var c = lydiaCfg_();
  var kurang = ['trial', 'ops', 'status'].filter(function (k) {
    return !c[k];
  });
  if (kurang.length) {
    lydiaLog_('⚠️ ' + job.id + ': Script Properties SCM_GROUP_' + kurang.join('/SCM_GROUP_').toUpperCase() + ' belum diisi — job tidak dijalankan.');
    return 2;
  }
  var io = lydiaIo_(c, nowFn);
  var ctx = LydiaPipeline.buatKonteks(io);
  var rc;
  try {
    if (job.role === 'trial') rc = LydiaPipeline.runTrial(ctx, job.part, job.session);
    else if (job.role === 'ops') rc = LydiaPipeline.runOps(ctx, job.part, job.session);
    else rc = LydiaPipeline.ringkasan(ctx);
  } catch (e) {
    rc = 1;
    var pesan = '⚠️ *SCM ' + (job.part || '') + '/' + job.role + ' — engine keluar rc=1*\n\n' + lydiaBersih_(Py.excStr(e), c);
    lydiaLog_(pesan + '\n' + (e && e.stack ? e.stack : ''));
    try {
      lydiaKirim_(c, 'STATUS', pesan);
    } catch (e2) {}
  }
  lydiaLog_('job ' + job.id + ' selesai rc=' + rc);
  return rc;
}

/** Slot yang jatuh tempo (0..5 menit sesudah jam jalan = jam slot − SCM_MAJU_MENIT) dan belum dijalankan hari ini. */
function lydiaJatuhTempo_(nowMs) {
  var n = Py.witaNow(nowMs);
  var menit = n.H * 60 + n.M;
  var p = PropertiesService.getScriptProperties();
  var maju = lydiaMajuMenit_();
  return LYDIA_JOBS.filter(function (j) {
    var beda = menit - lydiaMenitJalan_(j, maju);
    return beda >= 0 && beda <= LYDIA_GRACE_MENIT && !p.getProperty('scm_fired:' + n.date + ':' + j.id);
  });
}

/** Dipanggil trigger tiap 1 menit. Satu job per tick (batas 6 menit per eksekusi); sisanya tick berikutnya. */
function lydiaTick() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10 * 1000)) return;
  try {
    var now = Date.now();
    var due = lydiaJatuhTempo_(now);
    if (!due.length) return;
    var job = due[0];
    var p = PropertiesService.getScriptProperties();
    p.setProperty('scm_fired:' + Py.witaNow(now).date + ':' + job.id, String(now)); // tandai dulu: tanpa catch-up/ulang
    lydiaBersihkanPenanda_(now);
    LYDIA_TAHAN_ = { kirimPada: lydiaSlotMs_(job, now) - lydiaKirimDetik_() * 1000, mulai: now };
    lydiaJalankanJob_(job);
  } finally {
    LYDIA_TAHAN_ = null;
    lock.releaseLock();
  }
}

function lydiaBersihkanPenanda_(nowMs) {
  var p = PropertiesService.getScriptProperties();
  var batas = Py.addDays(Py.witaNow(nowMs).date, -3);
  Object.keys(p.getProperties()).forEach(function (k) {
    var m = /^scm_fired:(\d{4}-\d{2}-\d{2}):/.exec(k);
    if (m && m[1] < batas) p.deleteProperty(k);
  });
}

// ============================================================================
//  FUNGSI MANUAL (jalankan dari editor)
// ============================================================================

/** Pasang trigger tiap 1 menit (sekali saja). */
function pasangTrigger() {
  hapusTrigger();
  ScriptApp.newTrigger('lydiaTick').timeBased().everyMinutes(1).create();
  console.log('Trigger lydiaTick tiap 1 menit terpasang. Folder data: ' + lydiaFolder_().getUrl());
}

/** Matikan semua pengiriman otomatis. */
function hapusTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'lydiaTick') ScriptApp.deleteTrigger(t);
  });
}

/** Tampilkan 21 jadwal: jam jalan (dimajukan SCM_MAJU_MENIT) → jam slot. */
function lihatJadwal() {
  var maju = lydiaMajuMenit_();
  console.log('Job dijalankan ' + maju + ' menit sebelum jam slot (Script Property SCM_MAJU_MENIT).');
  LYDIA_JOBS.forEach(function (j) {
    var m = lydiaMenitJalan_(j, maju);
    console.log('jalan ' + Py.pad2(Math.floor(m / 60)) + ':' + Py.pad2(m % 60) + ' → slot ' + j.jam + ' WITA  ' + (j.role === 'ringkasan' ? 'Ringkasan harian → Grup Uji' : j.part + ' sesi ' + j.session + ' ' + (j.role === 'trial' ? 'Grup Uji (Trial Karina)' : 'Grup Utama (Mining Operations Kemilau)')));
  });
}

/** Susun laporan sekarang & tampilkan di log — TIDAK mengirim, TIDAK mengubah state. */
function lihatLaporanCG() {
  lydiaLihat_('CG');
}
function lihatLaporanCS() {
  lydiaLihat_('CS');
}
function lydiaLihat_(part) {
  var c = lydiaCfg_();
  var io = lydiaIo_(c);
  var ctx = LydiaPipeline.buatKonteks(io);
  var g = LydiaPipeline.generate(ctx, part);
  console.log(g[0] || 'GAGAL: ' + g[1]);
}

/** Cek koneksi: Sheet, Metabase, ClickUp (tanpa kirim). */
function cekKoneksi() {
  var c = lydiaCfg_();
  var io = lydiaIo_(c);
  var hasil = [];
  try {
    var b = LydiaLaporan.loadBook(io);
    hasil.push('✅ Sheet: ' + b.dates.length + ' kolom tanggal, data aktual terakhir ' + b.cg_last + ', sync ' + b.sync_k1);
  } catch (e) {
    hasil.push('❌ Sheet: ' + lydiaBersih_(Py.excStr(e), c));
  }
  try {
    if (!io.metabase) throw new Error(io.metabaseWhy);
    var p = LydiaLaporan.fetchCgP3(io, 2026, 1, Py.addDays(io.now().date, -1));
    hasil.push('✅ Metabase: p3 kemarin untuk ' + Object.keys(p).length + ' site');
  } catch (e) {
    hasil.push('❌ Metabase: ' + lydiaBersih_(Py.excStr(e), c));
  }
  try {
    var rows = io.clickupFetch();
    hasil.push((rows.some(function (r) { return r._err; }) ? '⚠️' : '✅') + ' ClickUp: ' + rows.length + ' task');
  } catch (e) {
    hasil.push('❌ ClickUp: ' + lydiaBersih_(Py.excStr(e), c));
  }
  hasil.push((c.provider ? '📤 Pengirim: ' + c.provider : '🧪 Pengirim: DRY-RUN (tidak ada pesan keluar)') + ' · grup Uji ' + (c.trial ? 'terisi' : 'KOSONG') + ' · Utama ' + (c.ops ? 'terisi' : 'KOSONG') + ' · Status ' + (c.status ? 'terisi' : 'KOSONG'));
  console.log(hasil.join('\n'));
}

/** Jalankan satu job sekarang juga, mis. jalankanJobSekarang('CG-trial-s1'). Mengikuti aturan penuh (bisa mengirim!). */
function jalankanJobSekarang(id) {
  var job = LYDIA_JOBS.filter(function (j) {
    return j.id === id;
  })[0];
  if (id == null || typeof id !== 'string')
    throw new Error(
      'jalankanJobSekarang butuh id job dan tidak bisa di-Run langsung dari toolbar. ' +
        'Pilih ujiKirimCGTrial / ujiKirimCSTrial di dropdown, atau buat fungsi: function uji(){ jalankanJobSekarang(\'CG-trial-s1\'); }',
    );
  if (!job) throw new Error('id job tidak dikenal: ' + id + ' (lihat lihatJadwal)');
  var lock = LockService.getScriptLock();
  lock.waitLock(60 * 1000);
  try {
    return lydiaJalankanJob_(job);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Uji kirim SEKARANG ke grup Uji (SCM_GROUP_TRIAL) + baris status — bisa dipilih & di-Run dari toolbar.
 * Mengikuti aturan penuh: mengirim sungguhan bila WA_PROVIDER=fonnte, dry-run bila kosong. Tidak menyentuh grup Utama.
 */
function ujiKirimCGTrial() {
  return jalankanJobSekarang('CG-trial-s1');
}
function ujiKirimCSTrial() {
  return jalankanJobSekarang('CS-trial-s1');
}

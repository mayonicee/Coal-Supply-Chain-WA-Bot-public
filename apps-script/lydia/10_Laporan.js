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

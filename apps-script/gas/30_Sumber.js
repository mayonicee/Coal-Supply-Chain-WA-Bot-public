/**
 * ============================================================================
 *  SUMBER DATA LUAR — Metabase (plan OPTA R3MMP) & ClickUp (Bagian 5 CS)
 * ============================================================================
 *  SQL R3MMP sama persis dengan bot Vercel (src/integrations/metabase.ts, salinan dari Hermes):
 *    plan YTD Coal Getting = parameter 5 "Pit to CPP" + 6 "ROM to CPP"
 *    plan Coal Barging     = parameter 9
 *  BMO 1 + BMO 2 dijumlahkan jadi BMO 1&2 (keduanya wajib ada).
 * ============================================================================
 */

/** Jalankan SQL native di Metabase → baris objek (nama kolom huruf kecil). */
function metabaseQuery_(c, sql) {
  var r = UrlFetchApp.fetch(c.metabaseUrl.replace(/\/$/, '') + '/api/dataset', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-api-key': c.metabaseKey },
    payload: JSON.stringify({ database: c.metabaseDb || 15, type: 'native', native: { query: sql } }),
    muteHttpExceptions: true,
  });
  if (r.getResponseCode() >= 300) throw new Error('Metabase HTTP ' + r.getResponseCode());
  var j = JSON.parse(r.getContentText());
  if (j.error) throw new Error('Metabase: ' + String(j.error).slice(0, 150));
  var cols = ((j.data && j.data.cols) || []).map(function (x) {
    return String(x.name).toLowerCase();
  });
  return ((j.data && j.data.rows) || []).map(function (row) {
    var o = {};
    cols.forEach(function (k, n) {
      o[k] = row[n];
    });
    return o;
  });
}

/**
 * Plan OPTA R3MMP tahun `year`: { cg, barging, errors{cg,barging} }.
 * cg/barging = { LMO: {0: ton Jan, …, 11: ton Des}, BMO: {...}, ... } atau null bila gagal.
 */
function ambilPlanOpta_(c, year) {
  var out = { cg: null, barging: null, errors: {} };
  if (!c.metabaseUrl || !c.metabaseKey) {
    out.errors.cg = out.errors.barging = 'METABASE_URL / METABASE_API_KEY belum diisi';
    return out;
  }
  var sql = function (q) {
    return q.split('{year}').join(String(Math.trunc(year)));
  };
  [
    ['cg', WaCore.R3MMP_SQL, 'CG'],
    ['barging', WaCore.R3MMP_BARG_SQL, 'barging'],
  ].forEach(function (x) {
    try {
      out[x[0]] = WaCore.sqlRowsToMonthly(metabaseQuery_(c, sql(x[1])), year, x[2]);
    } catch (e) {
      out.errors[x[0]] = bersihkan_(e, c);
    }
  });
  return out;
}

/** Task PARENT yang belum selesai di view ClickUp → [{name,status,site,dic,due}]. */
function ambilTaskClickUp_(c) {
  if (!c.clickupToken) throw new Error('ClickUp_API kosong');
  var all = [];
  for (var page = 0; page < 20; page++) {
    var r = UrlFetchApp.fetch('https://api.clickup.com/api/v2/view/' + encodeURIComponent(c.clickupView) + '/task?page=' + page, {
      headers: { Authorization: c.clickupToken },
      muteHttpExceptions: true,
    });
    if (r.getResponseCode() >= 300) throw new Error('ClickUp HTTP ' + r.getResponseCode());
    var j = JSON.parse(r.getContentText());
    var tasks = j.tasks || [];
    all = all.concat(tasks);
    if (j.last_page !== false || !tasks.length) break;
  }
  return WaCore.toParentTasks(all);
}

/** Waktu sync & tanggal aktual terakhir dari tab OPTA_sync_log (ditulis Apps Script OPTA Sync). */
function bacaSyncLog_(ss) {
  var sh = ss.getSheetByName('OPTA_sync_log');
  if (!sh) return { stamp: null, lastActual: null };
  var tz = ss.getSpreadsheetTimeZone();
  var k1 = String(sh.getRange('K1').getDisplayValue() || '');
  var m = k1.match(/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/);
  var stamp = m ? WaCore.dm(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))) + ' ' + m[4] + ':' + m[5] + ' WITA' : null;
  var last = sh.getLastRow();
  var lastActual = null;
  if (last >= 2)
    sh.getRange(2, 5, last - 1, 1)
      .getValues()
      .forEach(function (r) {
        var iso = keIso_(r[0], tz);
        if (iso && (!lastActual || iso > lastActual)) lastActual = iso;
      });
  return { stamp: stamp, lastActual: lastActual };
}

/** Nilai sel tanggal (Date / serial / teks yyyy-MM-dd) → 'yyyy-MM-dd' atau null. */
function keIso_(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  if (typeof v === 'number' && v > 36000 && v < 73000) return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5).toISOString().slice(0, 10);
  var s = String(v || '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

/** 'yyyy-MM-dd' → serial tanggal spreadsheet. */
function isoKeSerial_(iso) {
  var p = iso.split('-').map(Number);
  return Math.round((Date.UTC(p[0], p[1] - 1, p[2]) - Date.UTC(1899, 11, 30)) / 864e5);
}

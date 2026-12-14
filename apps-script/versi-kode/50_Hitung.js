/**
 * ============================================================================
 *  VERSI KODE — angka CG & CS dihitung DI DALAM KODE Apps Script
 * ============================================================================
 *  Isi sel dibaca langsung dari spreadsheet (getValues), lalu dihitung oleh WaCore:
 *  mesin hitung yang SAMA PERSIS dengan dashboard & bot Vercel (dibundel dari kode TypeScript),
 *  jadi angka WA = angka dashboard. Tidak ada tab tambahan di sheet (selain WA_Log).
 *
 *  Rumusnya ada di file 00_WaCore.js (hasil build, jangan diedit tangan). Sumbernya:
 *    CG : src/reports/cg/metrics.ts      CS : src/reports/site/metrics.ts + vendor/dashboard/model.ts
 *    teks: src/reports/cg/text.ts, src/reports/cs/text.ts   validasi: src/features/jadwal/validate.ts
 * ============================================================================
 */

var TAB_DIBACA = ['Skenario 0', 'Plan', 'remarks', 'OPTA_sync_log'];

/** Isi tab → format yang dibaca parser dashboard (tanggal = serial, kosong = null). */
function muatSpreadsheet_(ss) {
  var tz = ss.getSpreadsheetTimeZone();
  var wb = { SheetNames: [], Sheets: {} };
  ss.getSheets().forEach(function (sh) {
    var name = sh.getName();
    var want = TAB_DIBACA.some(function (n) {
      return n.toLowerCase() === name.trim().toLowerCase();
    });
    if (!want) return;
    var range = sh.getDataRange();
    var values = range.getValues().map(function (row) {
      return row.map(function (v) {
        if (v === '' || v == null) return null;
        if (v instanceof Date) return isoKeSerial_(Utilities.formatDate(v, tz, 'yyyy-MM-dd'));
        return v;
      });
    });
    var entry = { values: values };
    if (name === 'OPTA_sync_log') entry.display = range.getDisplayValues();
    wb.SheetNames.push(name);
    wb.Sheets[name] = entry;
  });
  return wb;
}

/**
 * Susun satu laporan. Dipanggil jadwal & fungsi uji.
 * @return {{text: string, issues: string[], cutoff: string}}
 */
function buatLaporan_(kind, now, cutoff) {
  var c = cfg_();
  WaCore.setWorkbook(muatSpreadsheet_(spreadsheet_()));
  var cut = cutoff || WaCore.cutoffFromWorkbook(now);
  var inp = { cutoff: cut };
  if (kind === 'CG') {
    try {
      inp.opta = ambilPlanOpta_(c, Number(cut.slice(0, 4)));
    } catch (e) {
      inp.optaError = bersihkan_(e, c);
    }
  } else {
    try {
      inp.tasks = ambilTaskClickUp_(c);
    } catch (e) {
      inp.tasks = null;
      inp.tasksError = bersihkan_(e, c);
    }
  }
  return WaCore.buildFromWorkbook(kind, now, inp);
}

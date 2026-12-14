/**
 * ============================================================================
 *  PENGIRIM PESAN — dipilih dari Script Property WA_PROVIDER
 * ============================================================================
 *   (kosong)  DRY-RUN : tidak ada yang terkirim; pesan dicatat di tab WA_Log. Aman untuk uji.
 *   fonnte             : WhatsApp lewat Fonnte (bisa kirim ke GRUP; API resmi Meta tidak bisa)
 *  Pindah dari dry-run → WhatsApp cukup ganti Script Property, tanpa ubah kode.
 *  Setiap kiriman (juga dry-run) dicatat di tab WA_Log.
 * ============================================================================
 */

function pengirim_(c) {
  if (c.provider === 'fonnte') {
    if (!c.fonnteToken) throw new Error('WA_PROVIDER=fonnte tetapi FONNTE_TOKEN kosong');
    return { name: 'fonnte', send: function (to, text) { kirimFonnte_(c.fonnteToken, to, text); catat_('fonnte', to, text); } };
  }
  return { name: 'dry-run', send: function (to, text) { catat_('dry-run (tidak terkirim)', to, text); } };
}

/** Fonnte: `to` = ID grup (1203…@g.us) atau nomor 62…. */
function kirimFonnte_(token, to, text) {
  var r = UrlFetchApp.fetch('https://api.fonnte.com/send', {
    method: 'post',
    headers: { Authorization: token },
    payload: { target: to, message: text },
    muteHttpExceptions: true,
  });
  var j = {};
  try {
    j = JSON.parse(r.getContentText());
  } catch (e) {}
  if (r.getResponseCode() >= 300 || !j.status) throw new Error('Fonnte menolak (HTTP ' + r.getResponseCode() + '): ' + (j.reason || 'tanpa alasan'));
}

/** Catat ke tab WA_Log (dibuat otomatis). Gagal mencatat tidak menggagalkan kiriman. */
function catat_(mode, to, text) {
  try {
    var ss = spreadsheet_();
    var sh = ss.getSheetByName(TAB_LOG);
    if (!sh) {
      sh = ss.insertSheet(TAB_LOG);
      sh.getRange(1, 1, 1, 4).setValues([['Waktu (WITA)', 'Mode', 'Tujuan', 'Teks']]);
      sh.setFrozenRows(1);
    }
    sh.appendRow([WaCore.witaStamp(Date.now()), mode, String(to), text]);
  } catch (e) {
    console.log('gagal mencatat ke ' + TAB_LOG + ': ' + e);
  }
}

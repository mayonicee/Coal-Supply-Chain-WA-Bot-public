/**
 * ============================================================================
 *  FUNGSI UJI — jalankan dari editor (pilih nama fungsi di toolbar → Run)
 * ============================================================================
 *   cekPengaturan()  : cek Script Properties wajib sudah diisi (tidak menampilkan isi rahasia).
 *   cobaCG()/cobaCS(): susun laporan SEKARANG, tampilkan teks + daftar masalah di log. Tidak mengirim apa pun.
 *   simulasiHariIni(): jalankan 12 slot hari ini dengan pengirim dry-run & penyimpanan sementara.
 *                      Tidak mengirim, tidak mengubah status asli.
 *   kirimSlot('cg-1-trial'): jalankan satu slot sekarang memakai WA_PROVIDER yang berlaku (BISA mengirim).
 *   lihatJadwal()    : daftar jam kirim.
 *   pasangTrigger() / hapusTrigger(): nyalakan / matikan pengiriman otomatis.
 * ============================================================================
 */

function cekPengaturan() {
  var c = cfg_();
  var baris = [];
  var cek = function (nama, ada, wajib, catatan) {
    baris.push((ada ? '✓' : wajib ? '✗' : '·') + ' ' + nama + (catatan ? ' — ' + catatan : ''));
  };
  cek('WA_PROVIDER', true, false, c.provider || 'kosong = DRY-RUN (aman, tidak ada pesan keluar)');
  cek('FONNTE_TOKEN', !!c.fonnteToken, c.provider === 'fonnte');
  cek('WA_TRIAL_GROUP', !!c.trial, true);
  cek('WA_OPS_GROUP', !!c.ops, true, c.ops && c.ops === c.trial ? 'sama dengan grup Trial (mode uji)' : '');
  cek('WA_ADMIN_CHAT', !!c.admin, true);
  cek('METABASE_API_KEY', !!c.metabaseKey, true, 'plan YTD CG & plan barging');
  cek('ClickUp_API', !!c.clickupToken, true, 'Bagian 5 CS');
  var trig = ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === 'jalankanJadwal';
  }).length;
  cek('Trigger jalankanJadwal', trig > 0, true, trig ? 'aktif' : 'belum dipasang → jalankan pasangTrigger()');
  try {
    cek('Akses spreadsheet', !!spreadsheet_().getSheetByName('Skenario 0'), true, c.sheetId);
  } catch (e) {
    cek('Akses spreadsheet', false, true, String(e));
  }
  console.log(baris.join('\n'));
  return baris.join('\n');
}

function coba_(kind) {
  var now = Date.now();
  var b = buatLaporan_(kind, now);
  var out = b.text + '\n\n' + new Array(61).join('=') + '\nBoleh ke Mining Operations Kemilau: ' + (b.issues.length ? 'TIDAK' : 'YA') +
    b.issues.map(function (x) { return '\n - ' + x; }).join('');
  console.log(out);
  return out;
}
function cobaCG() {
  return coba_('CG');
}
function cobaCS() {
  return coba_('CS');
}

/** 12 slot hari ini, tanpa kirim & tanpa menyentuh status asli. */
function simulasiHariIni() {
  var mem = {};
  var store = {
    get: function (k) { return k in mem ? mem[k] : null; },
    set: function (k, v) { mem[k] = v; },
    setNX: function (k, v) { if (k in mem) return false; mem[k] = v; return true; },
    del: function (k) { delete mem[k]; },
  };
  var outbox = [];
  var sender = { name: 'simulasi', send: function (to, text) { outbox.push({ to: to, text: text }); } };
  var day = WaCore.witaIso(Date.now());
  var cache = {};
  var baris = [];
  semuaSlot_().forEach(function (s) {
    var hm = s.time.split(':').map(Number);
    var t = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10), hm[0] - 8, hm[1]);
    var r = jalankanSlot_({
      report: s.report, session: s.session, stage: s.stage, now: t, store: store, sender: sender,
      targets: { trial: 'TRIAL-KARINA', ops: 'MINING-OPS-KEMILAU', admin: 'KARINA-CHATBOT' },
      build: function () {
        // data sama sepanjang simulasi: susun sekali per laporan (hemat kuota UrlFetch)
        if (!cache[s.report]) cache[s.report] = buatLaporan_(s.report, Date.now());
        return cache[s.report];
      },
    });
    baris.push(s.time + ' ' + s.report + ' sesi ' + s.session + ' ' + s.stage + ' → ' + r);
  });
  var n = function (to) { return outbox.filter(function (o) { return o.to === to; }).length; };
  baris.push('', 'Terkirim (simulasi): Trial ' + n('TRIAL-KARINA') + ' · Kemilau ' + n('MINING-OPS-KEMILAU') + ' · Karina Chat Bot ' + n('KARINA-CHATBOT'));
  console.log(baris.join('\n'));
  return baris.join('\n');
}

/** Jalankan satu slot sekarang (pakai WA_PROVIDER yang berlaku). Contoh: kirimSlot('cg-1-trial'). */
function kirimSlot(id) {
  var s = slotDariId_(id || 'cg-1-trial');
  if (!s) throw new Error('slot tidak dikenal: ' + id + ' (contoh: cg-1-trial, cs-2-ops)');
  var lock = LockService.getScriptLock();
  lock.waitLock(30 * 1000);
  try {
    var r = putaran_(Date.now(), { slots: [s], force: true });
    console.log(JSON.stringify(r));
    return r;
  } finally {
    lock.releaseLock();
  }
}

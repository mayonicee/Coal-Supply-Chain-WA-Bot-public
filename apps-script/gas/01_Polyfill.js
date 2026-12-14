/**
 * Pengaman format angka Indonesia (1.234,5) di Apps Script.
 * Template laporan memakai toLocaleString('id-ID'). Runtime V8 Apps Script biasanya sudah mendukung,
 * tapi bila tidak (hasilnya bukan "1.234,5"), fungsi di bawah dipasang sebagai pengganti.
 * Dijalankan otomatis saat script dimuat; tidak perlu dipanggil.
 */
(function pasangFormatIndonesia_() {
  var ok = false;
  try {
    ok = (1234.5).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) === '1.234,5' &&
      (0.125).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) === '0,13';
  } catch (e) {
    ok = false;
  }
  if (ok) return;
  var asli = Number.prototype.toLocaleString;
  Number.prototype.toLocaleString = function (loc, opt) {
    if (loc !== 'id-ID') return asli.apply(this, arguments);
    return formatIndonesia_(Number(this), opt || {});
  };
})();

/** 1234.5 → "1.234,5" (pembulatan setengah menjauhi nol, seperti Intl). */
function formatIndonesia_(v, opt) {
  if (!isFinite(v)) return String(v);
  var max = opt.maximumFractionDigits != null ? opt.maximumFractionDigits : Math.max(3, opt.minimumFractionDigits || 0);
  var min = opt.minimumFractionDigits != null ? Math.min(opt.minimumFractionDigits, max) : 0;
  var neg = v < 0;
  var f = Math.pow(10, max);
  // +1e-9 relatif: mengimbangi galat biner (0,125 → 0,13 seperti Intl, bukan 0,12).
  var r = Math.round(Math.abs(v) * f * (1 + 1e-12)) / f;
  var parts = r.toFixed(max).split('.');
  var frac = (parts[1] || '').replace(/0+$/, '');
  while (frac.length < min) frac += '0';
  var int = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  var s = int + (frac ? ',' + frac : '');
  return (neg && r !== 0 ? '-' : '') + s;
}

/**
 * ============================================================================
 *  JADWAL & RULES KIRIM (Trial Karina → validasi → Mining Operations Kemilau)
 * ============================================================================
 *  Sama dengan alur bot Vercel (src/features/jadwal/flow.ts):
 *   trial sesi N : susun laporan, cek, SELALU kirim ke grup Trial (walau belum lengkap).
 *                  Status VALID / BELUM VALID + daftar masalah → chat admin.
 *                  Isi sama persis dengan Trial sebelumnya hari itu → tidak dikirim ulang.
 *   ops sesi N   : laporan Trial sesi N VALID → kirim TEKS YANG SAMA ke Kemilau (maks 1×/hari/laporan),
 *                  sesi berikutnya hari itu dilewati.
 *                  Belum valid → tahan, coba sesi berikutnya. Sesi terakhir (SESI_TERAKHIR) masih gagal → tahan + eskalasi admin.
 *  CG & CS punya kunci sendiri. Grup hanya menerima teks laporan; status/error hanya ke admin.
 *
 *  Pemicu: trigger waktu Apps Script tiap TRIGGER_MENIT menit → jalankanJadwal().
 *  Pasang sekali dengan menjalankan pasangTrigger() dari editor.
 * ============================================================================
 */

/** Semua slot hari ini, urut jam. */
function semuaSlot_() {
  var out = [];
  ['CG', 'CS'].forEach(function (report) {
    DAFTAR_SESI.forEach(function (s) {
      ['trial', 'ops'].forEach(function (stage) {
        out.push({ report: report, session: s, stage: stage, time: JADWAL[report][s][stage] });
      });
    });
  });
  return out.sort(function (a, b) {
    return a.time < b.time ? -1 : a.time > b.time ? 1 : 0;
  });
}

/** 'cg-1-trial' → slot. */
function slotDariId_(id) {
  var m = /^(cg|cs)-(\d+)-(trial|ops)$/i.exec(String(id).trim());
  if (!m) return null;
  var report = m[1].toUpperCase(),
    session = Number(m[2]),
    stage = m[3].toLowerCase();
  if (!JADWAL[report][session]) return null;
  return { report: report, session: session, stage: stage, time: JADWAL[report][session][stage] };
}

function idSlot_(s) {
  return s.report.toLowerCase() + '-' + s.session + '-' + s.stage;
}

/** Menit WITA sejak 00:00. */
function menitWita_(now) {
  var d = new Date(now + 8 * 3600e3);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/** Slot yang jamnya sudah lewat ≤ JENDELA_MENIT menit. */
function slotJatuhTempo_(now) {
  var t = menitWita_(now);
  return semuaSlot_().filter(function (s) {
    var hm = s.time.split(':').map(Number);
    var diff = t - (hm[0] * 60 + hm[1]);
    return diff >= 0 && diff <= JENDELA_MENIT;
  });
}

// ---------------------------------------------------------------- penyimpanan status (anti kirim ganda)
// Kunci berisi tanggal (wa:2026-12-07:CG:...). Semua akses terjadi di dalam ScriptLock,
// jadi "tulis kalau belum ada" (setNX) aman walau trigger jalan bersamaan.

function storeBaru_() {
  var p = PropertiesService.getScriptProperties();
  return {
    get: function (k) {
      return p.getProperty(k);
    },
    set: function (k, v) {
      p.setProperty(k, v);
    },
    setNX: function (k, v) {
      if (p.getProperty(k) != null) return false;
      p.setProperty(k, v);
      return true;
    },
    del: function (k) {
      p.deleteProperty(k);
    },
  };
}

/** Hapus status yang lebih tua dari SIMPAN_STATUS_HARI. */
function bersihkanStatusLama_(now) {
  var p = PropertiesService.getScriptProperties();
  var batas = WaCore.witaIso(now, -SIMPAN_STATUS_HARI);
  Object.keys(p.getProperties()).forEach(function (k) {
    var m = /^wa:(\d{4}-\d{2}-\d{2}):/.exec(k);
    if (m && m[1] < batas) p.deleteProperty(k);
  });
}

/** Hash isi pesan tanpa jam "dihitung" → isi sama = hash sama. */
function hashIsi_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, WaCore.hashText(text), Utilities.Charset.UTF_8);
  return bytes
    .slice(0, 8)
    .map(function (b) {
      return ('0' + ((b + 256) % 256).toString(16)).slice(-2);
    })
    .join('');
}

function poin_(xs, max) {
  max = max || 8;
  var s = xs
    .slice(0, max)
    .map(function (x) {
      return '• ' + x;
    })
    .join('\n');
  return s + (xs.length > max ? '\n• …' + (xs.length - max) + ' lainnya' : '');
}

/**
 * Jalankan satu slot. Mengembalikan: valid | invalid | sent | held | skipped | already-ran | error.
 * i = { report, session, stage, now, store, sender, targets{trial,ops,admin}, build(), force, log() }
 */
function jalankanSlot_(i) {
  var date = WaCore.witaIso(i.now);
  var base = 'wa:' + date + ':' + i.report;
  var tag = '[' + i.report + ' ' + WaCore.dm(WaCore.isoToDate(date)) + ' · Sesi ' + i.session + '/' + SESI_TERAKHIR + ' · ' + (i.stage === 'trial' ? 'TRIAL' : 'KEMILAU') + ']';
  var opsTime = JADWAL[i.report][i.session].ops;
  var log = i.log || function () {};
  var admin = function (msg) {
    log('ADMIN ' + msg.replace(/\n/g, ' | '));
    if (!i.targets.admin) return;
    try {
      i.sender.send(i.targets.admin, msg);
    } catch (e) {
      log('gagal kirim status ke Karina Chat Bot: ' + (e && e.message ? e.message : e));
    }
  };

  var runKey = base + ':s' + i.session + ':' + i.stage + ':run';
  if (i.force) i.store.del(runKey);
  if (!i.store.setNX(runKey, WaCore.witaStamp(i.now))) return 'already-ran';
  var opsKey = base + ':ops';

  // ---------------------------------------------------------------- TRIAL
  if (i.stage === 'trial') {
    if (i.store.get(opsKey)) return 'skipped';
    var b;
    try {
      b = i.build();
    } catch (e) {
      admin(tag + ' ❌ ERROR saat menyusun laporan: ' + (e && e.message ? e.message : e) + '\nTidak ada yang dikirim ke grup.');
      return 'error';
    }
    var hash = hashIsi_(b.text);
    var valid = b.issues.length === 0;
    var note = '';
    if (!i.targets.trial) note = 'WA_TRIAL_GROUP kosong, laporan tidak dikirim.';
    else if (!i.store.setNX(base + ':trialhash:' + hash, '1')) note = 'Isi sama dengan laporan Trial sebelumnya hari ini, tidak dikirim ulang.';
    else
      try {
        i.sender.send(i.targets.trial, b.text);
        note = 'Terkirim ke Trial Karina.';
      } catch (e) {
        i.store.del(base + ':trialhash:' + hash);
        note = 'Gagal kirim ke Trial Karina: ' + (e && e.message ? e.message : e);
      }
    simpanTrial_(i.store, base + ':s' + i.session + ':trial', { valid: valid, text: b.text, hash: hash, issues: b.issues });
    if (valid) admin(tag + ' ✅ VALID. ' + note + '\nAkan dikirim ke Mining Operations Kemilau pukul ' + opsTime + ' WITA.');
    else
      admin(
        tag + ' ⚠️ BELUM VALID. ' + note + '\nTIDAK dikirim ke Mining Operations Kemilau pukul ' + opsTime + '; ' +
          (i.session < SESI_TERAKHIR ? 'dicoba lagi sesi berikutnya' : 'ini sesi terakhir') + '.\n' + poin_(b.issues),
      );
    return valid ? 'valid' : 'invalid';
  }

  // ---------------------------------------------------------------- KEMILAU (ops)
  if (i.store.get(opsKey)) return 'skipped';
  var rec = bacaTrial_(i.store, base + ':s' + i.session + ':trial');
  var reason = null;
  if (!rec) reason = 'laporan Trial sesi ' + i.session + ' tidak ada (slot Trial tidak jalan/error)';
  else if (!rec.valid) reason = 'laporan Trial belum valid:\n' + poin_(rec.issues);
  else if (!i.targets.ops) reason = 'WA_OPS_GROUP belum diisi';
  if (!reason && rec) {
    if (!i.store.setNX(opsKey, 'sending s' + i.session)) return 'skipped';
    try {
      i.sender.send(i.targets.ops, rec.text);
      i.store.set(opsKey, 'sent s' + i.session + ' ' + WaCore.witaStamp(i.now));
      admin(tag + ' ✅ Terkirim ke Mining Operations Kemilau (' + WaCore.witaStamp(i.now) + '), teks sama dengan Trial sesi ' + i.session + '. Sesi ' + i.report + ' berikutnya hari ini dilewati.');
      return 'sent';
    } catch (e) {
      i.store.del(opsKey); // boleh dicoba lagi sesi berikutnya
      reason = 'gagal kirim ke Mining Operations Kemilau: ' + (e && e.message ? e.message : e);
    }
  }
  if (i.session < SESI_TERAKHIR) admin(tag + ' ⏸️ DITAHAN: ' + reason + '\nDicoba lagi sesi ' + (i.session + 1) + '.');
  else admin(tag + ' 🛑 DITAHAN SAMPAI SESI TERAKHIR. ' + i.report + ' hari ini TIDAK dikirim ke Mining Operations Kemilau.\nKendala: ' + reason + '\nPerlu pengecekan manual.');
  return 'held';
}

/** Teks laporan Trial disimpan untuk dikirim ulang apa adanya ke Kemilau (batas 9 KB per property → dipecah). */
function simpanTrial_(store, key, rec) {
  var s = JSON.stringify(rec);
  var parts = [];
  for (var k = 0; k < s.length; k += 8000) parts.push(s.slice(k, k + 8000));
  store.set(key, String(parts.length));
  parts.forEach(function (p, n) {
    store.set(key + ':' + n, p);
  });
}
function bacaTrial_(store, key) {
  var n = Number(store.get(key) || 0);
  if (!n) return null;
  var s = '';
  for (var k = 0; k < n; k++) s += store.get(key + ':' + k) || '';
  try {
    return JSON.parse(s);
  } catch (e) {
    return null;
  }
}

/** Satu putaran: jalankan semua slot yang jatuh tempo. Dipanggil trigger (dan bisa manual). */
function putaran_(now, opts) {
  opts = opts || {};
  var c = cfg_();
  var sender = opts.sender || pengirim_(c);
  var store = opts.store || storeBaru_();
  var targets = { trial: c.trial, ops: c.ops, admin: c.admin };
  var slots = opts.slots || slotJatuhTempo_(now);
  var hasil = {};
  slots.forEach(function (s) {
    var id = idSlot_(s);
    hasil[id] = jalankanSlot_({
      report: s.report,
      session: s.session,
      stage: s.stage,
      now: now,
      store: store,
      sender: sender,
      targets: targets,
      force: !!opts.force,
      build: function () {
        return buatLaporan_(s.report, now, opts.cutoff);
      },
      log: function (l) {
        console.log('[wa] ' + id + ' ' + l);
      },
    });
  });
  return { mode: sender.name, hasil: hasil };
}

// ============================================================================
//  FUNGSI YANG DIJALANKAN (trigger / manual dari editor)
// ============================================================================

/** Dipanggil trigger tiap TRIGGER_MENIT menit. Jangan diganti namanya. */
function jalankanJadwal() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30 * 1000)) return; // putaran lain masih jalan
  try {
    var now = Date.now();
    bersihkanStatusLama_(now);
    var r = putaran_(now);
    if (Object.keys(r.hasil).length) console.log('[wa] ' + r.mode + ' ' + JSON.stringify(r.hasil));
  } finally {
    lock.releaseLock();
  }
}

/** Pasang trigger (sekali saja). Trigger lama dengan nama sama dihapus dulu. */
function pasangTrigger() {
  hapusTrigger();
  ScriptApp.newTrigger('jalankanJadwal').timeBased().everyMinutes(TRIGGER_MENIT).create();
  console.log('Trigger jalankanJadwal tiap ' + TRIGGER_MENIT + ' menit terpasang.');
}

/** Matikan pengiriman otomatis. */
function hapusTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'jalankanJadwal') ScriptApp.deleteTrigger(t);
  });
}

/** Daftar jadwal di log (cek bentrok & urutan). */
function lihatJadwal() {
  var seen = {};
  var masalah = [];
  semuaSlot_().forEach(function (s) {
    var id = s.report + ' sesi ' + s.session + ' ' + s.stage;
    if (seen[s.time]) masalah.push('Jadwal bentrok ' + s.time + ': ' + seen[s.time] + ' & ' + id);
    seen[s.time] = id;
    console.log(s.time + ' WITA  ' + s.report + ' sesi ' + s.session + ' ' + (s.stage === 'trial' ? 'Trial Karina' : 'Mining Operations Kemilau'));
  });
  ['CG', 'CS'].forEach(function (r) {
    DAFTAR_SESI.forEach(function (s) {
      if (JADWAL[r][s].trial >= JADWAL[r][s].ops) masalah.push(r + ' sesi ' + s + ': trial harus sebelum ops');
    });
  });
  console.log(masalah.length ? 'MASALAH:\n' + masalah.join('\n') : '✓ Jadwal tidak bentrok, semua Trial sebelum Kemilau');
}

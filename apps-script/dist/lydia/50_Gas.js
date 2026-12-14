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

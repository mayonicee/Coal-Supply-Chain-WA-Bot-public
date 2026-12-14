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

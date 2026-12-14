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

/**
 * ============================================================================
 *  CLICKUP — Bagian "Critical Activity" (terjemahan langsung Lydia Bot)
 * ============================================================================
 *    file-4 clickup_source.py  → fetchAll, cf, row, load(mode)
 *    file-1 fetch_clickup()    → fetchClickup (load; bila gagal/kosong → ambil per ID pinned)
 *  Mode 'parent' (bawaan Lydia): 11 task pinned + PARENT teratas dari task urgent lain yang belum selesai,
 *  diurutkan per due date. Satu kali tarik seluruh space, lalu disaring lokal.
 *
 *  io.http(url)            → JSON hasil GET (header Authorization = token); melempar bila gagal
 *  io.clickupCache.get()   → isi cache terakhir {id: task} atau null   (Lydia: /root/.hermes/state/clickup_all.json)
 *  io.clickupCache.set(o)
 *  io.log(teks)
 * ============================================================================
 */
var LydiaClickUp = (function () {
  var SPACE = '90188756270';
  var API = 'https://api.clickup.com/api/v2';
  var PINNED = ['86ewcv870', '86exk96p4', '86exrvkkk', '86exmk3cj', '86ewa9e3c', '86exd1868', '86expnupz', 'z9dbb3jdqr', '86exd0maq', '86ex1utdz', '86exmk5nm'];
  var SELESAI = ['done', 'closed', 'cancelled'];

  function has(o, k) {
    return o !== null && o !== undefined && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  }
  function get(o, k, d) {
    return has(o, k) ? o[k] : d === undefined ? null : d;
  }

  function fetchAll(io) {
    var lists = new Map();
    try {
      (get(io.http(API + '/space/' + SPACE + '/folder?archived=false'), 'folders', []) || []).forEach(function (f) {
        (get(f, 'lists', []) || []).forEach(function (l) {
          lists.set(l.id, l.name);
        });
      });
      (get(io.http(API + '/space/' + SPACE + '/list?archived=false'), 'lists', []) || []).forEach(function (l) {
        lists.set(l.id, l.name);
      });
    } catch (e) {
      try {
        return toMap(io.clickupCache.get()) || new Map();
      } catch (e2) {
        return new Map();
      }
    }
    var allt = new Map();
    lists.forEach(function (nm, lid) {
      var page = 0;
      for (;;) {
        var d;
        try {
          d = io.http(API + '/list/' + lid + '/task?archived=false&subtasks=true&include_closed=true&page=' + page);
        } catch (e) {
          break;
        }
        var ts = get(d, 'tasks', []) || [];
        ts.forEach(function (t) {
          t._list = nm;
          allt.set(t.id, t);
        });
        if (ts.length < 100) break;
        page++;
        if (page > 5) break;
      }
    });
    if (allt.size) {
      try {
        io.clickupCache.set(fromMap(allt));
      } catch (e) {}
    } else {
      try {
        var c = toMap(io.clickupCache.get());
        if (c) return c;
      } catch (e) {}
    }
    return allt;
  }
  function toMap(o) {
    if (o === null || o === undefined) return null;
    if (typeof o !== 'object') throw new TypeError('cache rusak');
    var m = new Map();
    Object.keys(o).forEach(function (k) {
      m.set(k, o[k]);
    });
    return m;
  }
  function fromMap(m) {
    var o = {};
    m.forEach(function (v, k) {
      o[k] = v;
    });
    return o;
  }

  /** _cf: custom field; dropdown = orderindex (0 VALID). */
  function cf(t, names) {
    if (typeof names === 'string') names = [names];
    var fields = get(t, 'custom_fields', []) || [];
    for (var i = 0; i < fields.length; i++) {
      var c = fields[i];
      if (names.indexOf(get(c, 'name')) < 0) continue;
      var v = get(c, 'value');
      if (v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
      if (typeof v === 'boolean') {
        if (!v) continue;
        return v;
      }
      if (typeof v === 'object' && !Array.isArray(v)) {
        if (get(v, 'percent_complete') === 0 && !Py.truthy(get(v, 'options'))) continue;
        if (Py.truthy(get(v, 'options')))
          return v.options.map(function (o) {
            return get(o, 'name', '');
          }).join('+');
        continue;
      }
      if (typeof v === 'number') {
        var opts = get(get(c, 'type_config', {}) || {}, 'options') || [];
        for (var j = 0; j < opts.length; j++) {
          try {
            if (Py.int(get(opts[j], 'orderindex')) === Py.int(v)) return get(opts[j], 'name');
          } catch (e) {}
        }
        return v;
      }
      return v;
    }
    return null;
  }

  /** _due: tanggal WITA dari due_date (ms). */
  function due(t) {
    var d = get(t, 'due_date');
    if (!Py.truthy(d)) return null;
    return Py.witaNow(Py.int(d)).date;
  }

  function row(t) {
    var site = cf(t, 'Site Operation');
    if (site === 'BMO1' || site === 'BMO2') site = 'BMO 1&2';
    if (site === 'All') site = null;
    return {
      id: t.id,
      name: t.name,
      status: t.status.status,
      due: due(t),
      site: site,
      dic: cf(t, 'DIC'),
      pri: get(get(t, 'priority') || {}, 'priority'),
      list: get(t, '_list'),
    };
  }

  function load(io, mode) {
    mode = mode || 'parent';
    var allt = fetchAll(io);
    var out = [];
    function add(tid) {
      var t = allt.get(tid);
      if (!Py.truthy(t)) {
        try {
          t = io.http(API + '/task/' + tid);
        } catch (e) {
          return;
        }
      }
      out.push(row(t));
    }
    PINNED.forEach(add);
    if (mode !== 'pinned') {
      var have = new Set(out.map(function (r) {
        return r.id;
      }));
      var parents = new Map();
      allt.forEach(function (t) {
        var pr = get(t, 'priority');
        if (Py.truthy(pr) && get(pr, 'priority') !== 'urgent') return;
        if (!Py.truthy(pr)) return;
        if (SELESAI.indexOf(t.status.status) >= 0) return;
        if (have.has(t.id)) return;
        var cur = t;
        var seen = new Set();
        while (Py.truthy(get(cur, 'parent')) && !seen.has(cur.id)) {
          seen.add(cur.id);
          var p = allt.get(cur.parent);
          if (!Py.truthy(p)) {
            p = null;
            try {
              p = io.http(API + '/task/' + cur.parent);
            } catch (e) {
              break;
            }
          }
          if (!Py.truthy(p)) break;
          cur = p;
        }
        if (!Py.truthy(cur) || have.has(cur.id)) return;
        if (SELESAI.indexOf(cur.status.status) >= 0) return;
        parents.set(cur.id, cur);
      });
      Array.from(parents.keys())
        .map(function (k, i) {
          return { k: k, i: i, d: due(parents.get(k)) || '2099-01-01' };
        })
        .sort(function (a, b) {
          return a.d < b.d ? -1 : a.d > b.d ? 1 : a.i - b.i;
        })
        .forEach(function (x) {
          out.push(row(parents.get(x.k)));
        });
    }
    return out;
  }

  /** R.fetch_clickup(): load(mode); bila gagal/kosong → ambil 11 task pinned satu per satu. */
  function fetchClickup(io, mode) {
    try {
      var rows = load(io, mode);
      if (rows.length) return rows;
    } catch (e) {
      if (io.log) io.log('# clickup_source gagal (' + Py.excMsg(e) + '); fallback ke fetch per-ID');
    }
    var out = [];
    PINNED.forEach(function (tid) {
      var t;
      try {
        t = io.http(API + '/task/' + tid);
      } catch (e) {
        out.push({ _err: tid + ': ' + Py.excMsg(e) });
        return;
      }
      function field(name) {
        var fs = get(t, 'custom_fields', []) || [];
        for (var i = 0; i < fs.length; i++) {
          var c = fs[i];
          if (get(c, 'name') !== name) continue;
          var v = get(c, 'value');
          if (v === null || v === '' || (Array.isArray(v) && !v.length)) return null;
          var opts = get(get(c, 'type_config', {}) || {}, 'options') || [];
          if (typeof v === 'number') {
            for (var j = 0; j < opts.length; j++) {
              try {
                if (Py.int(get(opts[j], 'orderindex')) === Py.int(v)) return get(opts[j], 'name');
              } catch (e) {}
            }
            return v;
          }
          return v;
        }
        return null;
      }
      var site = field('Site Operation');
      if (site === 'BMO1' || site === 'BMO2') site = 'BMO 1&2';
      var tail = Py.truthy(site) ? Py.str(site) : null;
      if (tail === 'All') tail = null;
      out.push({
        id: tid,
        name: t.name,
        status: t.status.status,
        due: Py.truthy(get(t, 'due_date')) ? Py.witaNow(Py.int(t.due_date)).date : null,
        site: tail,
        dic: field('DIC'),
      });
    });
    return out;
  }

  return { PINNED: PINNED, load: load, fetchClickup: fetchClickup, cf: cf };
})();

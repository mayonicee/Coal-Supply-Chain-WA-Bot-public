/**
 * ============================================================================
 *  PERILAKU PYTHON DI JAVASCRIPT — supaya angka & teks persis sama dengan Lydia Bot
 * ============================================================================
 *  Lydia Bot ditulis dalam Python. Beberapa perilaku dasar Python berbeda dari JS:
 *   - f"{x:.1f}" membulatkan nilai biner PERSIS; seri (…,x5 tepat) → ke angka GENAP.
 *     JS toFixed membulatkan seri ke ATAS. Contoh: 0.125 → Python '0.12', JS '0.13'.
 *   - float('abc') melempar error; num() Lydia mengubahnya jadi None.
 *   - Pembagian dengan nol melempar ZeroDivisionError (JS memberi Infinity).
 *  Semua fungsi di sini dipakai port Lydia; jangan ganti dengan toFixed/Number biasa.
 * ============================================================================
 */
var Py = (function () {
  /** Exception bergaya Python: e.name = nama tipe, e.message = str(e). */
  function err(name, msg) {
    var e = new Error(msg);
    e.name = name;
    return e;
  }
  /** f"{type(e).__name__}: {e}" */
  function excStr(e) {
    if (e && e.message !== undefined) return (e.name || 'Exception') + ': ' + e.message;
    return 'Exception: ' + String(e);
  }
  /** str(e) */
  function excMsg(e) {
    return e && e.message !== undefined ? e.message : String(e);
  }

  /** Tambah 1 pada string digit desimal ("0999" → "1000"). */
  function incDigits(s) {
    var a = s.split('');
    var i = a.length - 1;
    while (i >= 0) {
      if (a[i] === '9') {
        a[i] = '0';
        i--;
      } else {
        a[i] = String(Number(a[i]) + 1);
        return a.join('');
      }
    }
    return '1' + a.join('');
  }

  /** f"{x:.{d}f}" Python (pembulatan half-even pada nilai biner persis). */
  function fixed(x, d) {
    if (x === Infinity) return 'inf';
    if (x === -Infinity) return '-inf';
    if (x !== x) return 'nan';
    var neg = x < 0 || (x === 0 && 1 / x < 0);
    var ax = Math.abs(x);
    var out;
    if (ax >= 1e21) out = ax.toFixed(d);
    else {
      var exact = ax.toFixed(100); // ekspansi desimal persis nilai biner (≤100 digit)
      var p = exact.split('.');
      var ip = p[0],
        fr = p[1] || '';
      var keep = fr.slice(0, d),
        rest = fr.slice(d);
      var up = false;
      var c = rest.charAt(0);
      if (c > '5') up = true;
      else if (c === '5') {
        if (/[1-9]/.test(rest.slice(1))) up = true;
        else {
          var last = d > 0 ? keep.charAt(d - 1) : ip.charAt(ip.length - 1);
          up = Number(last) % 2 === 1;
        }
      }
      var digits = ip + keep;
      if (up) digits = incDigits(digits);
      var nInt = digits.length - d;
      out = d > 0 ? digits.slice(0, nInt) + '.' + digits.slice(nInt) : digits;
      out = out.replace(/^0+(?=\d)/, '');
    }
    return (neg ? '-' : '') + out;
  }

  /** Pemisah ribuan gaya Python f"{x:,}" untuk string angka "1234567.89". */
  function commas(s) {
    var neg = s.charAt(0) === '-';
    if (neg) s = s.slice(1);
    var p = s.split('.');
    p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + p.join('.');
  }

  /** round(x, d) Python → Number. */
  function round(x, d) {
    return Number(fixed(x, d));
  }

  /** float(x) Python: melempar bila tidak bisa. */
  function float(x) {
    if (typeof x === 'number') return x;
    if (typeof x === 'boolean') return x ? 1 : 0;
    if (x === null || x === undefined) throw err('TypeError', "float() argument must be a string or a real number, not 'NoneType'");
    var s = String(x).trim();
    var low = s.toLowerCase();
    if (/^[+-]?(nan)$/.test(low)) return NaN;
    if (/^[+-]?(inf|infinity)$/.test(low)) return low.charAt(0) === '-' ? -Infinity : Infinity;
    if (!/^[+-]?((\d(_?\d)*)(\.(\d(_?\d)*)?)?|\.\d(_?\d)*)([eE][+-]?\d(_?\d)*)?$/.test(s)) throw err('ValueError', "could not convert string to float: '" + s + "'");
    return Number(s.replace(/_/g, ''));
  }

  /** num() Lydia: float atau null. */
  function num(x) {
    try {
      return float(x);
    } catch (e) {
      return null;
    }
  }

  /** int(x) Python untuk angka (potong ke arah nol). */
  function int(x) {
    var v = float(x);
    if (!isFinite(v)) throw err(v !== v ? 'ValueError' : 'OverflowError', v !== v ? 'cannot convert float NaN to integer' : 'cannot convert float infinity to integer');
    return Math.trunc(v);
  }

  /** Pembagian yang melempar ZeroDivisionError seperti Python. */
  function div(a, b) {
    if (b === 0) throw err('ZeroDivisionError', 'float division by zero');
    return a / b;
  }

  /** Truthiness Python untuk nilai angka/null/string. */
  function truthy(v) {
    if (v === null || v === undefined) return false;
    if (typeof v === 'number') return v !== 0; // NaN truthy di Python, 0/0.0 falsy
    if (typeof v === 'string') return v.length > 0;
    if (Array.isArray(v)) return v.length > 0;
    var tag = Object.prototype.toString.call(v);
    if (tag === '[object Map]' || tag === '[object Set]') return v.size > 0;
    if (tag === '[object Object]') return Object.keys(v).length > 0; // dict kosong {} falsy seperti Python
    return !!v;
  }

  /** str(x) Python untuk nilai sel. */
  function str(x) {
    if (x === null || x === undefined) return 'None';
    if (x === true) return 'True';
    if (x === false) return 'False';
    return String(x);
  }

  // ---------------------------------------------------------------- tanggal (ISO 'YYYY-MM-DD', UTC murni)
  function isoFromUtc(ms) {
    return new Date(ms).toISOString().slice(0, 10);
  }
  function isoToUtc(iso) {
    return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  }
  function addDays(iso, n) {
    return isoFromUtc(isoToUtc(iso) + n * 864e5);
  }
  function daysBetween(a, b) {
    return Math.round((isoToUtc(a) - isoToUtc(b)) / 864e5);
  }
  /** calendar.monthrange(y, m)[1] */
  function monthDays(y, m) {
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
  /** XL_BASE + timedelta(days=int(n)) */
  function serialToIso(n) {
    return isoFromUtc(Date.UTC(1899, 11, 30) + int(n) * 864e5);
  }
  /** date.fromisoformat yang ketat (melempar bila salah). */
  function checkIso(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw err('ValueError', "Invalid isoformat string: '" + s + "'");
    var t = isoToUtc(s);
    if (isoFromUtc(t) !== s) throw err('ValueError', 'day is out of range for month');
    return s;
  }
  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  /** Waktu "sekarang" WITA (UTC+8) dari epoch ms → field seperti datetime Python. */
  function witaNow(ms) {
    var d = new Date(ms + 8 * 3600e3);
    return {
      ms: ms,
      y: d.getUTCFullYear(),
      m: d.getUTCMonth() + 1,
      d: d.getUTCDate(),
      H: d.getUTCHours(),
      M: d.getUTCMinutes(),
      S: d.getUTCSeconds(),
      date: d.toISOString().slice(0, 10),
    };
  }

  return {
    err: err,
    excStr: excStr,
    excMsg: excMsg,
    fixed: fixed,
    commas: commas,
    round: round,
    float: float,
    num: num,
    int: int,
    div: div,
    truthy: truthy,
    str: str,
    isoFromUtc: isoFromUtc,
    isoToUtc: isoToUtc,
    addDays: addDays,
    daysBetween: daysBetween,
    monthDays: monthDays,
    serialToIso: serialToIso,
    checkIso: checkIso,
    pad2: pad2,
    witaNow: witaNow,
  };
})();

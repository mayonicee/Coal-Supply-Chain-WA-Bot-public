// Laporan WA CG & CS — versi-kode — tempel SELURUH isi file ini ke Code.gs di editor Apps Script.

// ##### 00_Pengaturan.js #####
/**
 * ============================================================================
 *  LAPORAN WA CG & CS — PENGATURAN
 * ============================================================================
 *  Ubah jam kirim, tujuan default, dan batas di file ini saja.
 *
 *  RAHASIA (token, API key, ID grup) TIDAK ditulis di sini. Isi di:
 *    Project Settings (ikon gerigi) → Script Properties → Add script property
 *
 *    WA_PROVIDER       kosong = DRY-RUN (tidak ada pesan keluar, hanya dicatat di tab WA_Log)
 *                      fonnte   = kirim ke WhatsApp lewat Fonnte
 *    FONNTE_TOKEN      token device Fonnte
 *    WA_TRIAL_GROUP    ID grup Trial Karina   (Fonnte: 1203…@g.us)
 *    WA_OPS_GROUP      ID grup Mining Operations Kemilau (isi ID grup Trial dulu selama uji!)
 *    WA_ADMIN_CHAT     nomor admin "Karina Chat Bot" (62…)
 *    METABASE_API_KEY  API key Metabase (plan OPTA R3MMP)
 *    METABASE_URL      opsional, default https://metabase.beraucoal.co.id
 *    METABASE_DB_ID    opsional, default 15 (OLAP OPTA)
 *    ClickUp_API       token pribadi ClickUp
 *    CLICKUP_VIEW_ID   opsional, default 8ct2pd8-71958
 *    SHEET_ID          opsional, default = sheet "Simulasi supply chain harian 2026"
 * ============================================================================
 */

/** Jadwal kirim (WITA). trial = grup Trial Karina (uji), ops = grup Mining Operations Kemilau. */
var JADWAL = {
  CG: {
    1: { trial: '07:45', ops: '08:00' },
    2: { trial: '08:45', ops: '09:00' },
    3: { trial: '09:45', ops: '10:00' },
    4: { trial: '10:45', ops: '11:00' },
    5: { trial: '11:45', ops: '12:00' },
  },
  CS: {
    1: { trial: '11:15', ops: '11:30' },
    2: { trial: '12:15', ops: '12:30' },
    3: { trial: '13:15', ops: '13:30' },
    4: { trial: '14:15', ops: '14:30' },
    5: { trial: '15:15', ops: '15:30' },
  },
};
/** Nomor sesi 1..N, diturunkan dari JADWAL (sama dengan src/features/jadwal/schedule.ts). */
var DAFTAR_SESI = Object.keys(JADWAL.CG).map(Number).sort(function (a, b) {
  return a - b;
});
var SESI_TERAKHIR = DAFTAR_SESI[DAFTAR_SESI.length - 1];

/** Trigger berjalan tiap N menit; slot dianggap "jatuh tempo" sampai JENDELA_MENIT sesudah jamnya. */
var TRIGGER_MENIT = 5;
var JENDELA_MENIT = 14;

/** Status (kunci anti kirim ganda) disimpan sekian hari, lalu dihapus otomatis. */
var SIMPAN_STATUS_HARI = 3;

/** Nama tab log di spreadsheet (dry-run & riwayat kirim). */
var TAB_LOG = 'WA_Log';

/** Baca satu Script Property (rapikan spasi). */
function prop_(name, fallback) {
  var v = PropertiesService.getScriptProperties().getProperty(name);
  v = v == null ? '' : String(v).trim();
  return v || (fallback == null ? '' : fallback);
}

/** Semua pengaturan yang dipakai saat jalan. */
function cfg_() {
  return {
    provider: prop_('WA_PROVIDER').toLowerCase(),
    fonnteToken: prop_('FONNTE_TOKEN'),
    trial: prop_('WA_TRIAL_GROUP'),
    ops: prop_('WA_OPS_GROUP'),
    admin: prop_('WA_ADMIN_CHAT'),
    metabaseUrl: prop_('METABASE_URL', 'https://metabase.beraucoal.co.id'),
    metabaseKey: prop_('METABASE_API_KEY'),
    metabaseDb: Number(prop_('METABASE_DB_ID', '15')),
    clickupToken: prop_('ClickUp_API') || prop_('CLICKUP_API'),
    clickupView: prop_('CLICKUP_VIEW_ID', WaCore.DEFAULT_VIEW_ID),
    sheetId: prop_('SHEET_ID', WaCore.SHEET_ID),
  };
}

/** Hapus rahasia dari pesan error sebelum dikirim/dicatat. */
function bersihkan_(msg, c) {
  var s = String(msg && msg.message ? msg.message : msg);
  [c.metabaseKey, c.clickupToken, c.fonnteToken].forEach(function (k) {
    if (k) s = s.split(k).join('***');
  });
  return s.slice(0, 200);
}

function spreadsheet_() {
  return SpreadsheetApp.openById(cfg_().sheetId);
}


// ##### 00_WaCore.js #####
// =============================================================================
//  00_WaCore.js — DIBUAT OTOMATIS oleh apps-script/build.mjs. JANGAN DIEDIT DI SINI.
//  Isinya rumus & template laporan dari kode bot (folder src/), sama dengan dashboard.
//  Ubah rumus di src/, lalu jalankan `npm run build` di folder apps-script/.
// =============================================================================
"use strict";
var WaCore = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // core/entry.ts
  var entry_exports = {};
  __export(entry_exports, {
    CG_BLOCKS: () => CG_BLOCKS,
    CG_LABEL: () => CG_LABEL,
    CG_SITES: () => CG_SITES,
    CS_PARTS: () => CS_PARTS,
    DASHBOARD_URL: () => DASHBOARD_URL,
    DAY: () => DAY2,
    DEFAULT_VIEW_ID: () => DEFAULT_VIEW_ID,
    FLOAT_STOCK: () => FLOAT_STOCK,
    R3MMP_BARG_SQL: () => R3MMP_BARG_SQL,
    R3MMP_SQL: () => R3MMP_SQL,
    SHEET_ID: () => SHEET_ID,
    SOURCE_NAME: () => SOURCE_NAME,
    WA_LABEL: () => WA_LABEL,
    WA_SITES: () => WA_SITES,
    achv: () => achv,
    assemble: () => assemble,
    buildFromWorkbook: () => buildFromWorkbook,
    cutoffFromWorkbook: () => cutoffFromWorkbook,
    dm: () => dm,
    dmy: () => dmy,
    groupRanges: () => groupRanges,
    hashText: () => hashText,
    idNum: () => idNum,
    isoToDate: () => isoToDate,
    kt: () => kt,
    mt: () => mt,
    pct: () => pct2,
    pickCutoff: () => pickCutoff,
    setWorkbook: () => setWorkbook,
    sqlRowsToMonthly: () => sqlRowsToMonthly,
    taskLines: () => taskLines,
    textFromCgReport: () => textFromCgReport,
    textFromCsReport: () => textFromCsReport,
    toParentTasks: () => toParentTasks,
    validateText: () => validateText,
    witaIso: () => witaIso,
    witaStamp: () => witaStamp
  });

  // core/xlsx-shim.ts
  var current = null;
  var decodeCol = (s) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  function setWorkbook(wb) {
    const Sheets = {};
    for (const name of wb.SheetNames)
      Sheets[name] = new Proxy(wb.Sheets[name], {
        get(t, prop) {
          var _a;
          if (typeof prop === "string") {
            const m = /^([A-Z]+)(\d+)$/.exec(prop);
            if (m) {
              const v = (_a = t.values[Number(m[2]) - 1]) == null ? void 0 : _a[decodeCol(m[1])];
              return v == null ? void 0 : { v };
            }
          }
          return t[prop];
        }
      });
    current = { SheetNames: wb.SheetNames, Sheets };
  }
  function read(_data, opts) {
    if (!current) throw new Error("Isi spreadsheet belum dimuat (setWorkbook belum dipanggil)");
    if (!(opts == null ? void 0 : opts.sheets)) return current;
    const names = current.SheetNames.filter((n) => opts.sheets.includes(n));
    return { SheetNames: names, Sheets: Object.fromEntries(names.map((n) => [n, current.Sheets[n]])) };
  }
  function encode_col(c) {
    let s = "";
    for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s;
    return s;
  }
  function sheet_to_json(sh, opts) {
    var _a;
    if (!sh) return [];
    if (opts && opts.raw === false) return ((_a = sh.display) != null ? _a : sh.values.map((r) => r.map((v) => v == null ? "" : String(v)))).map((r) => r.slice());
    return sh.values.map((r) => r.slice());
  }
  var utils = { sheet_to_json, encode_col };

  // ../src/vendor/dashboard/config.ts
  var SHEET_ID = "1FcbzjAWYETLT72RGZY4OZfhnRVrt-NWdAoL852jDUJQ";
  var AUTO_REFRESH_MS = 15 * 60 * 1e3;
  var FLOAT_STOCK = {
    asOf: "End Sep 2026",
    sites: { LMO: 27930, BMO: 124721, SMO: 26576, GMO: 73861, BMO3: 30982 }
  };

  // ../src/vendor/dashboard/model/base.ts
  var SITES = ["LMO", "BMO", "SMO", "GMO", "BMO3"];
  var MON = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  var MONL = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
  var DAY = 864e5;
  var K = {
    ink: "var(--ink)",
    text2: "var(--text2)",
    muted: "var(--muted)",
    grey: "var(--grey)",
    red: "var(--red)",
    headBg: "var(--head-bg)",
    headFg: "var(--head-fg)",
    rowYtd: "var(--row-ytd)",
    rowTotal: "var(--row-total)",
    rowGrand: "var(--row-grand)",
    blue: "var(--blue)",
    teal: "var(--teal)",
    teal2: "var(--teal2)",
    orange: "var(--orange)",
    brown: "var(--brown)",
    purple: "var(--purple)",
    slate: "var(--slate)",
    amber: "var(--amber)"
  };
  var RED = K.red;
  var INK = K.ink;

  // ../src/vendor/dashboard/model/numbers.ts
  function fmt(n) {
    const r = Math.round(n);
    return (r < 0 ? "−" : "") + Math.abs(r).toLocaleString("id-ID");
  }
  function pct(a, b) {
    return a < 0 ? "defisit" : Math.round(a / b * 100) + "%";
  }
  function sum(a) {
    return a.reduce((s, v) => s + v, 0);
  }

  // ../src/vendor/dashboard/model/data.ts
  function fmtStamp(ms) {
    const d = new Date(ms), tz = "Asia/Makassar";
    const day = d.toLocaleDateString("id-ID", { timeZone: tz, weekday: "long", day: "numeric", month: "short", year: "numeric" });
    const time = d.toLocaleTimeString("id-ID", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).replace(".", ":");
    return `${day} · ${time} WITA`;
  }
  function toDesignData(wb, fileName, lastModified) {
    var _a;
    const S = wb.daily.sections;
    const n = wb.daily.dates.length;
    const z = (v) => typeof v === "number" && Number.isFinite(v) ? v : 0;
    const row = (id, site) => {
      var _a2;
      return (_a2 = S[id]) == null ? void 0 : _a2.rows.find((r) => r.site === site);
    };
    const daily = (r) => Array.from({ length: n }, (_, i) => z(r == null ? void 0 : r.values[i]));
    const stock = (r) => [z(r == null ? void 0 : r.ytd), ...daily(r)];
    const capOf2 = (id, site) => {
      var _a2;
      return z((_a2 = row(id, site)) == null ? void 0 : _a2.ytd);
    };
    const sites = {};
    for (const s of SITES) {
      const cg = row("cg", s), bg = row("barging", s), cppR = row("cppStock", s);
      if (!cg || !bg || !cppR) throw new Error(`data site ${s} tidak lengkap (CG/Barging/CPP Stock)`);
      const ptrR = row("ptr", s);
      const ptr = ptrR ? daily(ptrR) : null;
      let cpp = stock(cppR), cppCap = capOf2("capCpp", s);
      const suaran = row("cppStock", "Suaran");
      if (s === "BMO" && suaran) {
        const su = stock(suaran);
        cpp = cpp.map((v, k) => v + su[k]);
        cppCap += capOf2("capCpp", "Suaran");
      }
      sites[s] = {
        cg: daily(cg),
        bg: daily(bg),
        cpp,
        rom: stock(row("pitRom", s)),
        ptr: ptr && sum(ptr) > 0 ? ptr : null,
        ytdCg: z(cg.ytd),
        ytdBg: z(((_a = row("bargingCum", s)) != null ? _a : bg).ytd),
        cppCap,
        romCap: capOf2("capPitRom", s)
      };
    }
    const haul = row("hauling", "BMO");
    if (haul) {
      Object.assign(sites.BMO, { haul: daily(haul), haulYtd: z(haul.ytd) });
      const bu = row("hauling", "BUMA"), mt2 = row("hauling", "MTL");
      if (bu) Object.assign(sites.BMO, { haulBuma: daily(bu), haulBumaYtd: z(bu.ytd) });
      if (mt2) Object.assign(sites.BMO, { haulMtl: daily(mt2), haulMtlYtd: z(mt2.ytd) });
    }
    const cb = row("cppStock", "BMO"), cs = row("cppStock", "Suaran");
    if (cb) Object.assign(sites.BMO, { cppBmo: stock(cb), capBmo: capOf2("capCpp", "BMO") });
    if (cs) Object.assign(sites.BMO, { cppSuaran: stock(cs), capSuaran: capOf2("capCpp", "Suaran") });
    let sob = null, sobMonth = "";
    const months = [];
    const P = wb.plan;
    if (P) {
      const actualIdx = P.months.map((m, i) => m.actual ? i : -1).filter((i) => i >= 0);
      actualIdx.forEach((i) => months.push(`${P.months[i].year}-${String(P.months[i].month + 1).padStart(2, "0")}`));
      const monthly = (id, key) => {
        var _a2;
        return (_a2 = P.sections[id]) == null ? void 0 : _a2.rows.forEach((r) => {
          if (r.site && r.site in sites && !sites[r.site][key]) sites[r.site][key] = actualIdx.map((i) => z(r.values[i]));
        });
      };
      monthly("cgActual", "cgM");
      monthly("bargingActual", "bgM");
      const sb = P.sections.stockOnBarge;
      if (sb) {
        sob = {};
        let lastC = -1;
        for (const r of sb.rows) {
          let c = -1;
          r.values.forEach((v, j) => {
            if (v != null) c = j;
          });
          sob[r.label.toUpperCase()] = c >= 0 ? r.values[c] : 0;
          if (c >= 0) lastC = c;
        }
        const m = lastC >= 0 ? P.months[lastC] : null;
        if (m == null ? void 0 : m.actual) sobMonth = `${m.year}-${String(m.month + 1).padStart(2, "0")}`;
      }
    }
    return {
      dates: wb.daily.dates.map((iso) => {
        const [y, m, d] = iso.split("-").map(Number);
        return new Date(Date.UTC(y, m - 1, d));
      }),
      sites,
      updated: fmtStamp(lastModified),
      file: fileName,
      sob,
      sobMonth,
      months,
      remarks: wb.remarks.map((r) => ({ site: r.site, no: r.no == null ? "" : String(r.no), activity: r.activity, dic: r.dic, status: r.status, remarks: r.remarks }))
    };
  }
  var FLOWS = ["cg", "bg", "ptr", "haul", "haulBuma", "haulMtl"];
  var STOCKS = ["cpp", "rom", "cppBmo", "cppSuaran"];
  function applyActual(D, until) {
    if (!until || D.actDates) return D;
    const [y, m, dd] = until.split("-").map(Number), t = Date.UTC(y, m - 1, dd);
    let k = D.dates.findIndex((d) => d.getTime() > t);
    if (k < 0) k = D.dates.length;
    if (k <= 0 || k >= D.dates.length) return { ...D, orig: D };
    const s0 = (a) => a ? a.slice(0, k).reduce((x, v) => x + v, 0) : 0;
    const sites = {}, act = {};
    for (const s of SITES) {
      const S = D.sites[s], O = { ...S };
      const R = S, W = O;
      FLOWS.forEach((key) => {
        if (R[key]) W[key] = R[key].slice(k);
      });
      STOCKS.forEach((key) => {
        if (R[key]) W[key] = R[key].slice(k);
      });
      O.ytdCg = (S.ytdCg || 0) + s0(S.cg);
      O.ytdBg = (S.ytdBg || 0) + s0(S.bg);
      if (S.haul) O.haulYtd = (S.haulYtd || 0) + s0(S.haul);
      if (S.haulBuma) O.haulBumaYtd = (S.haulBumaYtd || 0) + s0(S.haulBuma);
      if (S.haulMtl) O.haulMtlYtd = (S.haulMtlYtd || 0) + s0(S.haulMtl);
      if (O.ptr && !O.ptr.some((v) => v > 0)) O.ptr = null;
      sites[s] = O;
      act[s] = {};
      FLOWS.forEach((key) => {
        if (R[key]) act[s][key] = R[key].slice(0, k);
      });
      STOCKS.forEach((key) => {
        if (R[key]) act[s][key] = R[key].slice(1, k + 1);
      });
    }
    return { ...D, dates: D.dates.slice(k), sites, act, actDates: D.dates.slice(0, k), ytdBase: new Date(D.dates[0].getTime() - DAY), orig: D };
  }

  // ../src/vendor/dashboard/model/context.ts
  var N = 94;
  var DATES = [];
  var SEGS = [];
  var ACT_DATES = [];
  var YTD_BASE = /* @__PURE__ */ new Date();
  function setContext(D) {
    DATES = D.dates;
    N = DATES.length;
    SEGS = [];
    ACT_DATES = D.actDates || [];
    YTD_BASE = D.ytdBase || new Date(DATES[0].getTime() - DAY);
    DATES.forEach((d, i) => {
      const key = d.getUTCFullYear() * 12 + d.getUTCMonth(), last = SEGS[SEGS.length - 1];
      if (last && last.key === key) last.b = i + 1;
      else SEGS.push({ key, m: d.getUTCMonth(), y: d.getUTCFullYear(), a: i, b: i + 1, label: "" });
    });
    SEGS.forEach((g) => {
      const first = DATES[g.a].getUTCDate(), lastD = DATES[g.b - 1].getUTCDate();
      const dim = new Date(Date.UTC(g.y, g.m + 1, 0)).getUTCDate();
      g.label = first === 1 && lastD === dim ? MONL[g.m] : `${first}–${lastD} ${MON[g.m]}`;
    });
  }
  function lab(d) {
    return d.getUTCDate() + " " + MON[d.getUTCMonth()];
  }
  function dayLab(i) {
    return lab(DATES[i]);
  }
  function dlab(k) {
    return k === 0 ? lab(new Date(DATES[0].getTime() - DAY)) : dayLab(k - 1);
  }

  // ../src/vendor/dashboard/model/simulate.ts
  function simulate(D, s) {
    const S = D.sites[s];
    const adj = [], adjCpp = [S.cpp[0]], inflow = [];
    let avail = S.cpp[0];
    for (let i = 0; i < N; i++) {
      const inf = S.cpp[i + 1] - S.cpp[i] + S.bg[i];
      inflow.push(inf);
      const supply = Math.max(0, avail) + inf;
      const x = Math.max(0, Math.min(S.bg[i], supply));
      adj.push(x);
      avail = supply - x;
      adjCpp.push(avail);
    }
    return { cg: S.cg, bg: S.bg, adj, adjCpp, inflow, cpp: S.cpp, rom: S.rom, ptr: S.ptr };
  }
  function evaluate(D, s) {
    const S = D.sites[s], d = simulate(D, s);
    const q = { cg: sum(d.cg), bg: sum(d.bg), adj: sum(d.adj) };
    const full = { cg: S.ytdCg + q.cg, bg: S.ytdBg + q.bg, adj: S.ytdBg + q.adj };
    return { s, S, d, q, full, cppEnd: d.cpp[N], romEnd: d.rom[N], lb: lastBargeIdx(d.bg), issues: [] };
  }
  function lastBargeIdx(bg) {
    for (let i = bg.length - 1; i >= 0; i--) if (bg[i] > 0) return i;
    return bg.length - 1;
  }

  // ../src/vendor/dashboard/model/issues.ts
  function buildIssues(e) {
    const { s, S, d, q } = e, out = [];
    const add = (sev, activity, dic, remarks) => out.push({ site: s, sev, activity, dic, remarks, status: "On Progress" });
    const cppNeg = d.cpp.findIndex((v) => v < 0);
    if (cppNeg >= 0) add("crit", `Stock CPP ${s} mulai minus ${dlab(cppNeg)} (terendah ${fmt(Math.min(...d.cpp))} t)`, "PQSC", "Perlu dilakukan sinkronisasi antara target coal dan supply barging");
    const over = d.cpp.map((v, k) => ({ v, k })).filter((o) => S.cppCap > 0 && o.v > S.cppCap);
    if (over.length) {
      const pk = over.reduce((a, b) => b.v > a.v ? b : a);
      add("crit", `Stock CPP ${s} melebihi kapasitas ${fmt(S.cppCap)} t selama ${over.length} hari (${dlab(over[0].k)} – ${dlab(over[over.length - 1].k)}), puncak ${pct(pk.v, S.cppCap)}`, "PQSC", "Percepat barging sampai stock CPP ≤ kapasitas");
    }
    if (d.ptr) {
      const romNeg = d.rom.findIndex((v) => v < 0);
      if (romNeg >= 0) add("crit", `Stock Pit ROM ${s} mulai minus ${dlab(romNeg)} (akhir ${fmt(d.rom[N])} t) — coal getting/RTC melebihi PTR`, "Operation", `Sinkronkan target coal getting dengan PTR (selisih ±${fmt(-d.rom[N] / N)} t/hari)`);
      else {
        const low = Math.min(...d.rom), lk = d.rom.indexOf(low);
        if (low < q.cg / N) add("warn", `Stock Pit ROM ${s} hampir habis: ${fmt(low)} t pada ${dlab(lk)}`, "Operation", "Pastikan PTR harian sesuai plan agar coal getting tidak terhenti");
      }
      if (S.romCap > 0 && d.rom.some((v) => v > S.romCap)) add("crit", `Stock Pit ROM ${s} melebihi kapasitas ${fmt(S.romCap)} t`, "Operation", "Percepat RTC / hauling ke CPP");
    }
    if (S.cppSuaran) {
      const sn = S.cppSuaran.findIndex((v) => v < 0);
      if (sn >= 0) add("crit", `Stock Suaran mulai minus ${dlab(sn)} (terendah ${fmt(Math.min(...S.cppSuaran))} t) — barging dari Suaran melebihi hauling BinSua`, "PQSC", "Perlu dilakukan sinkronisasi antara hauling BinSua dan supply barging di Suaran");
    }
    if (q.cg < q.bg) add("warn", `Coal getting plan ${s} (${fmt(q.cg)} t) lebih kecil dari coal barging plan (${fmt(q.bg)} t)`, "Planning", "Review keseimbangan target coal getting dan barging pada Plan R3MMP");
    const lb = lastBargeIdx(d.bg), cppL = d.cpp[lb + 1];
    const lastSeg = SEGS[SEGS.length - 1];
    const lastBg = d.bg.slice(lastSeg.a, lastSeg.b).filter((v) => v > 0);
    const avg = lastBg.length ? sum(lastBg) / lastBg.length : 0;
    if (cppL > 0 && avg > 0 && cppL / avg < 5)
      add("warn", `Stock CPP ${s} di hari terakhir barging (${dayLab(lb)}) hanya ±${(cppL / avg).toLocaleString("id-ID", { maximumFractionDigits: 1 })} hari barging`, "Planning", "Jaga buffer stock CPP: tahan sebagian barging atau naikkan coal getting");
    return out;
  }

  // ../src/vendor/dashboard/model/view.ts
  function evaluateSites(D0, cutoff) {
    const D = applyActual(D0, cutoff);
    setContext(D);
    const E = {};
    SITES.forEach((s) => {
      E[s] = evaluate(D, s);
      E[s].issues = buildIssues(E[s]);
    });
    return { D, E };
  }

  // ../src/vendor/dashboard/excelDate.ts
  var EPOCH_UTC = Date.UTC(1899, 11, 30);
  var DAY_MS = 864e5;
  function serialToDate(serial) {
    return new Date(EPOCH_UTC + Math.round(serial) * DAY_MS);
  }
  function serialToIso(serial) {
    return serialToDate(serial).toISOString().slice(0, 10);
  }
  function looksLikeSerial(v) {
    return typeof v === "number" && Number.isFinite(v) && v > 36e3 && v < 73e3;
  }

  // ../src/vendor/dashboard/parseWorkbook.ts
  var ParseError = class extends Error {
    constructor(issues) {
      super(issues.map(formatIssue).join("\n"));
      __publicField(this, "issues");
      this.name = "ParseError";
      this.issues = issues;
    }
  };
  function formatIssue(i) {
    return `[${i.sheet}${i.row ? ` baris ${i.row}` : ""}] ${i.message}`;
  }
  var SHEET_DAILY = "Skenario 0";
  var SHEET_PLAN = "Plan";
  var SHEET_REMARKS = "remarks";
  var DAILY_SECTIONS = {
    cg: "cg",
    "hauling binsua": "hauling",
    "cg cumulative": "cgCum",
    "hauling binsua cumulative": "haulingCum",
    barging: "barging",
    "barging cumulative": "bargingCum",
    "cpp stock": "cppStock",
    ptr: "ptr",
    rtc: "rtc",
    ptc: "ptc",
    "ptc + rtc": "ptcRtc",
    "pit rom": "pitRom",
    "capacity pit rom": "capPitRom",
    "capacity cpp": "capCpp"
  };
  var DAILY_OPTIONAL = ["ptcRtc"];
  var PLAN_SECTIONS = {
    "coal getting aktual": "cgActual",
    "coal getting actual": "cgActual",
    "coal barging actual": "bargingActual",
    "coal barging aktual": "bargingActual",
    ptr: "ptr",
    "prorate ptr": "proratePtr",
    rtc: "rtc",
    "prorate rtc": "prorateRtc",
    "coal hauling binsua": "hauling",
    "prorate hauling": "prorateHauling",
    ptc: "ptc",
    "prorate ptc": "proratePtc",
    barging: "barging",
    "prorate barging": "prorateBarging",
    "stock on barge": "stockOnBarge"
  };
  var PLAN_GROUP = "r3mmp";
  var MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  var MONTH_NAMES_ID = ["jan", "feb", "mar", "apr", "mei", "jun", "jul", "agu", "sep", "okt", "nov", "des"];
  var MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function cleanLabel(v) {
    if (v == null) return "";
    return String(v).replace(/&amp;/gi, "&").replace(/ /g, " ").replace(/\s+/g, " ").trim();
  }
  function normalizeKey(label) {
    return label.toLowerCase().replace(/\s*\+\s*/g, " + ");
  }
  function toSiteKey(label) {
    const k = label.toUpperCase().replace(/\s+/g, "");
    if (k === "LMO") return "LMO";
    if (k === "BMO" || k === "BMO1&2" || k === "BMO1-2" || k === "BMO1,2") return "BMO";
    if (k === "BMO3") return "BMO3";
    if (k === "SMO") return "SMO";
    if (k === "GMO") return "GMO";
    if (k === "SUARAN") return "Suaran";
    if (k === "BUMA") return "BUMA";
    if (k === "MTL") return "MTL";
    return null;
  }
  function toNum(v) {
    if (v == null || v === "") return null;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string") {
      const s = v.trim().replace(/\s/g, "");
      if (!s || s.startsWith("#")) return null;
      const n = Number(s.replace(/,/g, ""));
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }
  function readGrid(wb, name) {
    const actual = wb.SheetNames.find((n) => n.trim().toLowerCase() === name.toLowerCase());
    if (!actual) return null;
    return utils.sheet_to_json(wb.Sheets[actual], { header: 1, raw: true, defval: null });
  }
  function pick(row, cols) {
    return cols.map((c) => toNum(row[c]));
  }
  function variantBase(key) {
    const m = /^(.*?)\s*(?:\(\d+\)|\d+)$/.exec(key);
    return m && m[1] ? m[1] : null;
  }
  function scanBlocks(grid, startIdx, names, groups, sheet, warnings, firstBlock) {
    var _a;
    const blocks = [];
    let current2 = null;
    let group = null;
    let inVariant = false;
    if (firstBlock) {
      current2 = { ...firstBlock, excelRow: startIdx + 1, row: [], group, sites: [] };
      blocks.push(current2);
      startIdx += 1;
    }
    for (let i = startIdx; i < grid.length; i++) {
      const row = (_a = grid[i]) != null ? _a : [];
      const label = cleanLabel(row[0]);
      if (!label) continue;
      const key = normalizeKey(label);
      if (groups.includes(key)) {
        group = key;
        current2 = null;
        inVariant = false;
        continue;
      }
      const id = names[key];
      if (!id) {
        const base = variantBase(key);
        if (base && names[base]) {
          inVariant = true;
          current2 = null;
          continue;
        }
      }
      const isDuplicate = !!id && blocks.some((b) => b.id === id && b.group === group);
      if (inVariant) {
        if (!id || isDuplicate) continue;
        inVariant = false;
      }
      if (id) {
        if (isDuplicate) {
          warnings.push({ sheet, row: i + 1, message: `Section "${label}" muncul dua kali; yang dipakai yang pertama.` });
          current2 = null;
          continue;
        }
        current2 = { id, label, excelRow: i + 1, row, group, sites: [] };
        blocks.push(current2);
        continue;
      }
      if (!current2) {
        warnings.push({ sheet, row: i + 1, message: `Label "${label}" tidak berada di bawah section yang dikenal — dilewati.` });
        continue;
      }
      if (!toSiteKey(label)) {
        warnings.push({ sheet, row: i + 1, message: `Site "${label}" di section "${current2.label}" tidak dikenal (tetap dimuat, tidak ikut filter site).` });
      }
      current2.sites.push({ label, excelRow: i + 1, row });
    }
    return blocks;
  }
  function parseDaily(grid, warnings) {
    const sheet = SHEET_DAILY;
    const headerIdx = grid.slice(0, 15).findIndex((r) => (r != null ? r : []).slice(2).filter(looksLikeSerial).length >= 3);
    if (headerIdx < 0) {
      throw new ParseError([{ sheet, message: "Baris header tanggal tidak ditemukan (kolom C dst harus berisi tanggal)." }]);
    }
    const header = grid[headerIdx];
    const dateCols = [];
    for (let c = 2; c < header.length && looksLikeSerial(header[c]); c++) dateCols.push(c);
    const totalCol = header.findIndex((v, c) => c > dateCols[dateCols.length - 1] && cleanLabel(v).toLowerCase() === "total");
    const serials = dateCols.map((c) => Math.round(header[c]));
    for (let k = 1; k < serials.length; k++) {
      if (serials[k] !== serials[k - 1] + 1) {
        warnings.push({
          sheet,
          row: headerIdx + 1,
          message: `Tanggal tidak berurutan di kolom ${utils.encode_col(dateCols[k])} (${serialToIso(serials[k - 1])} → ${serialToIso(serials[k])}).`
        });
      }
    }
    const headLabel = cleanLabel(header[0]);
    const headId = DAILY_SECTIONS[normalizeKey(headLabel)];
    if (headId !== "cg") {
      warnings.push({ sheet, row: headerIdx + 1, message: `Kolom A header berisi "${headLabel}", diharapkan "CG". Dianggap section CG.` });
    }
    const blocks = scanBlocks(grid, headerIdx, DAILY_SECTIONS, [], sheet, warnings, { id: "cg", label: headLabel || "CG" });
    const toRow = (s) => ({
      label: s.label,
      site: toSiteKey(s.label),
      excelRow: s.excelRow,
      ytd: toNum(s.row[1]),
      values: pick(s.row, dateCols),
      total: totalCol >= 0 ? toNum(s.row[totalCol]) : null
    });
    const sections = {};
    for (const b of blocks) {
      const isHeader = b.id === "cg" && b.row.length === 0;
      const values = isHeader ? dateCols.map(() => null) : pick(b.row, dateCols);
      const sec = {
        id: b.id,
        label: b.label,
        excelRow: b.excelRow,
        ytd: isHeader ? null : toNum(b.row[1]),
        values,
        hasOwnValues: values.some((v) => v != null),
        total: !isHeader && totalCol >= 0 ? toNum(b.row[totalCol]) : null,
        rows: b.sites.map(toRow)
      };
      if (sec.rows.length === 0 && !DAILY_OPTIONAL.includes(b.id)) {
        warnings.push({ sheet, row: b.excelRow, message: `Section "${b.label}" tidak punya baris site.` });
      }
      sections[b.id] = sec;
    }
    const missing = Object.values(DAILY_SECTIONS).filter(
      (id, i, arr) => arr.indexOf(id) === i && !sections[id] && !DAILY_OPTIONAL.includes(id)
    );
    for (const id of missing) {
      const label = Object.keys(DAILY_SECTIONS).find((k) => DAILY_SECTIONS[k] === id);
      warnings.push({ sheet, message: `Section "${label}" tidak ditemukan di kolom A.` });
    }
    return { serials, dates: serials.map(serialToIso), sections };
  }
  function monthOf(v) {
    if (looksLikeSerial(v)) return serialToDate(v).getUTCMonth();
    const s = cleanLabel(v).toLowerCase().slice(0, 3);
    const i = MONTH_NAMES.indexOf(s);
    return i >= 0 ? i : MONTH_NAMES_ID.indexOf(s) >= 0 ? MONTH_NAMES_ID.indexOf(s) : null;
  }
  function parsePlan(grid, warnings) {
    const sheet = SHEET_PLAN;
    const headerIdx = grid.slice(0, 15).findIndex((r) => (r != null ? r : []).slice(1).filter((v) => monthOf(v) != null).length >= 6);
    if (headerIdx < 0) {
      warnings.push({ sheet, message: "Baris header bulan (Jan–Dec) tidak ditemukan — bagian Plan disembunyikan." });
      return null;
    }
    const header = grid[headerIdx];
    const monthCols = [];
    const months = [];
    for (let c = 1; c < header.length; c++) {
      const m = monthOf(header[c]);
      if (m == null) {
        if (monthCols.length) break;
        continue;
      }
      monthCols.push(c);
      const serial = looksLikeSerial(header[c]);
      months.push({ month: m, label: MONTH_LABELS[m], actual: serial, year: serial ? serialToDate(header[c]).getUTCFullYear() : null });
    }
    const totalCol = monthCols[monthCols.length - 1] + 1;
    const blocks = scanBlocks(grid, headerIdx, PLAN_SECTIONS, [PLAN_GROUP], sheet, warnings);
    const sections = {};
    for (const b of blocks) {
      const isHeaderRow = b.excelRow === headerIdx + 1;
      const values = isHeaderRow ? monthCols.map(() => null) : pick(b.row, monthCols);
      const sec = {
        id: b.id,
        label: b.label,
        excelRow: b.excelRow,
        r3mmp: b.group === PLAN_GROUP,
        values,
        hasOwnValues: values.some((v) => v != null),
        total: isHeaderRow ? null : toNum(b.row[totalCol]),
        rows: b.sites.map((s) => ({
          label: s.label,
          site: toSiteKey(s.label),
          excelRow: s.excelRow,
          ytd: null,
          values: pick(s.row, monthCols),
          total: toNum(s.row[totalCol])
        }))
      };
      sections[b.id] = sec;
    }
    for (const id of ["cgActual", "bargingActual"]) {
      if (!sections[id]) warnings.push({ sheet, message: `Blok "${id === "cgActual" ? "Coal Getting Aktual" : "Coal Barging Actual"}" tidak ditemukan.` });
    }
    return { months, sections };
  }
  function statusKey(s) {
    const k = s.toLowerCase();
    if (k.includes("done") || k.includes("selesai") || k.includes("close")) return "done";
    if (k.includes("delay") || k.includes("terlambat")) return "delay";
    if (k.includes("progress") || k.includes("open") || k.includes("ongoing")) return "progress";
    return "other";
  }
  function parseRemarks(grid, warnings) {
    var _a;
    const sheet = SHEET_REMARKS;
    const headerIdx = grid.slice(0, 10).findIndex((r) => (r != null ? r : []).some((v) => cleanLabel(v).toLowerCase().startsWith("aktivitas")));
    if (headerIdx < 0) {
      warnings.push({ sheet, message: 'Header "Aktivitas/Issue" tidak ditemukan — tabel issue kosong.' });
      return [];
    }
    const header = grid[headerIdx].map((v) => cleanLabel(v).toLowerCase());
    const col = (prefix) => header.findIndex((h) => h.startsWith(prefix));
    const c = { site: col("site"), no: col("no"), act: col("aktivitas"), dic: col("dic"), status: col("status"), remarks: col("remark") };
    for (const [k, v] of Object.entries(c)) {
      if (v < 0) warnings.push({ sheet, row: headerIdx + 1, message: `Kolom "${k}" tidak ditemukan di header.` });
    }
    const out = [];
    let lastSite = "";
    for (let i = headerIdx + 1; i < grid.length; i++) {
      const row = (_a = grid[i]) != null ? _a : [];
      const site = c.site >= 0 ? cleanLabel(row[c.site]) : "";
      if (site) lastSite = site;
      const activity = c.act >= 0 ? cleanLabel(row[c.act]) : "";
      if (!activity) continue;
      const status = c.status >= 0 ? cleanLabel(row[c.status]) : "";
      const no = c.no >= 0 ? row[c.no] : null;
      out.push({
        site: lastSite,
        siteKey: toSiteKey(lastSite),
        no: typeof no === "number" || typeof no === "string" ? no : null,
        activity,
        dic: c.dic >= 0 ? cleanLabel(row[c.dic]) : "",
        status,
        statusKey: statusKey(status),
        remarks: c.remarks >= 0 ? cleanLabel(row[c.remarks]) : "",
        excelRow: i + 1
      });
    }
    return out;
  }
  function parseWorkbook(data) {
    let wb;
    try {
      wb = read(data, { type: "array" });
    } catch (e) {
      throw new ParseError([{ sheet: "-", message: `File bukan xlsx yang valid: ${e.message}` }]);
    }
    const warnings = [];
    const dailyGrid = readGrid(wb, SHEET_DAILY);
    if (!dailyGrid) {
      throw new ParseError([{ sheet: SHEET_DAILY, message: `Sheet "${SHEET_DAILY}" tidak ditemukan. Sheet yang ada: ${wb.SheetNames.join(", ")}.` }]);
    }
    const daily = parseDaily(dailyGrid, warnings);
    const planGrid = readGrid(wb, SHEET_PLAN);
    if (!planGrid) warnings.push({ sheet: SHEET_PLAN, message: "Sheet tidak ditemukan — bagian Plan disembunyikan." });
    const plan = planGrid ? parsePlan(planGrid, warnings) : null;
    const remarksGrid = readGrid(wb, SHEET_REMARKS);
    if (!remarksGrid) warnings.push({ sheet: SHEET_REMARKS, message: "Sheet tidak ditemukan — tabel issue kosong." });
    const remarks = remarksGrid ? parseRemarks(remarksGrid, warnings) : [];
    return { daily, plan, remarks, warnings };
  }

  // ../src/lib/format.ts
  var MON2 = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  var DAY2 = 864e5;
  function num(v, digits) {
    const s = Math.abs(v).toLocaleString("id-ID", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    const isZero = Number(Math.abs(v).toFixed(digits)) === 0;
    return (v < 0 && !isZero ? "−" : "") + s;
  }
  var mt = (t) => num(t / 1e6, 2);
  var kt = (t) => num(t / 1e3, 0);
  var kt1 = (t) => num(t / 1e3, 1);
  var pct2 = (a, b) => b > 0 ? Math.round(a / b * 100) + "%" : "–";
  var dm = (d) => `${d.getUTCDate()} ${MON2[d.getUTCMonth()]}`;
  var dmy = (d) => `${dm(d)} ${d.getUTCFullYear()}`;
  var monShort = (m) => MON2[m];
  function dayRange(a, b) {
    if (a.getTime() === b.getTime()) return dm(a);
    if (a.getUTCMonth() === b.getUTCMonth()) return `${a.getUTCDate()}–${dm(b)}`;
    return `${dm(a)}–${dm(b)}`;
  }
  function groupRanges(dates) {
    const out = [];
    let start = null, prev = null;
    for (const d of dates) {
      if (start && prev && d.getTime() - prev.getTime() === DAY2) {
        prev = d;
        continue;
      }
      if (start && prev) out.push(dayRange(start, prev));
      start = prev = d;
    }
    if (start && prev) out.push(dayRange(start, prev));
    return out;
  }
  function witaIso(now, offsetDays = 0) {
    return new Date(now + 8 * 36e5 + offsetDays * DAY2).toISOString().slice(0, 10);
  }
  var isoToDate = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  };
  function witaStamp(ms) {
    const d = new Date(ms + 8 * 36e5);
    const hh = String(d.getUTCHours()).padStart(2, "0"), mm = String(d.getUTCMinutes()).padStart(2, "0");
    return `${dm(d)} ${hh}:${mm} WITA`;
  }

  // ../src/integrations/sheet.ts
  var SOURCE_NAME = "Simulasi supply chain harian 2026.xlsx";
  var DASHBOARD_URL = "https://monitoring-coal-supply-chain-26.vercel.app";
  var EXPORT_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=xlsx`;
  function loadWorkbook(buf, loadedAt) {
    const wb = parseWorkbook(buf);
    const D = toDesignData(wb, SOURCE_NAME, loadedAt);
    const log = readSyncLog(buf);
    return { wb, D, syncStamp: log.stamp, lastActual: log.lastActual };
  }
  function readSyncLog(buf) {
    var _a, _b;
    try {
      const x = read(buf, { type: "array", sheets: ["OPTA_sync_log"] });
      const sh = x.Sheets["OPTA_sync_log"];
      if (!sh) return { stamp: null, lastActual: null };
      const v = (_a = sh["K1"]) == null ? void 0 : _a.v;
      const m = typeof v === "string" && v.match(/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/);
      const stamp = m ? `${dm(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])))} ${m[4]}:${m[5]} WITA` : null;
      let lastActual = null;
      const rows = utils.sheet_to_json(sh, { header: 1, raw: false });
      for (const row of rows.slice(1)) {
        const d = String((_b = row == null ? void 0 : row[4]) != null ? _b : "").trim().slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && (!lastActual || d > lastActual)) lastActual = d;
      }
      return { stamp, lastActual };
    } catch {
      return { stamp: null, lastActual: null };
    }
  }
  function pickCutoff(yesterday, lastActual) {
    return lastActual && lastActual < yesterday ? lastActual : yesterday;
  }

  // ../src/reports/cg/metrics.ts
  var CG_SITES = ["LMO", "BMO", "BMO3", "SMO", "GMO"];
  var CG_LABEL = { LMO: "LMO", BMO: "BMO 1&2", BMO3: "BMO3", SMO: "SMO", GMO: "GMO" };
  var sumOrNull = (xs) => xs.some((v) => v == null) ? null : xs.reduce((s, v) => s + v, 0);
  function total(rows) {
    return { label: "Total", actual: sumOrNull(rows.map((r) => r.actual)), plan: sumOrNull(rows.map((r) => r.plan)) };
  }
  function ytdFromMonthly(monthly, month, day, daysInMonth) {
    if (!monthly) return null;
    let t = 0;
    for (let m = 0; m < month; m++) {
      if (monthly[m] == null) return null;
      t += monthly[m];
    }
    if (monthly[month] == null) return null;
    return t + monthly[month] / daysInMonth * day;
  }
  function buildCg(wb, cutoff, opta) {
    var _a, _b, _c, _d;
    const ytdNote = "plan YTD OPTA R3MMP belum tersedia", bargNote = "plan barging OPTA R3MMP belum tersedia";
    const issues = [];
    const dates = wb.daily.dates;
    const idx = dates.indexOf(cutoff);
    const [y, mo, d] = cutoff.split("-").map(Number);
    const m = mo - 1;
    const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    if (idx < 0) issues.push(`Tanggal cutoff ${cutoff} tidak ada di Skenario 0`);
    const prefix = cutoff.slice(0, 8);
    const monthIdx = dates.map((s, i) => s.startsWith(prefix) && i <= idx ? i : -1).filter((i) => i >= 0);
    if (idx >= 0 && (!monthIdx.length || !dates[monthIdx[0]].endsWith("-01"))) issues.push("Data harian bulan berjalan tidak mulai tanggal 1 (MTD tidak bisa dihitung)");
    const row = (sec, site) => {
      var _a2;
      return (_a2 = wb.daily.sections[sec]) == null ? void 0 : _a2.rows.find((r) => r.site === site);
    };
    const at = (sec, site) => {
      var _a2, _b2;
      return idx < 0 ? null : (_b2 = (_a2 = row(sec, site)) == null ? void 0 : _a2.values[idx]) != null ? _b2 : null;
    };
    const mtd = (sec, site) => {
      const r = row(sec, site);
      if (!r || idx < 0 || !monthIdx.length) return null;
      const vals = monthIdx.map((i) => r.values[i]);
      return vals.every((v) => v == null) ? null : vals.reduce((s, v) => s + (v != null ? v : 0), 0);
    };
    const pm = wb.plan ? wb.plan.months.findIndex((x) => x.month === m) : -1;
    const planMonth = (ids, site) => {
      if (pm < 0) return null;
      const vals = ids.map((id) => {
        var _a2, _b2, _c2;
        return (_c2 = (_b2 = (_a2 = wb.plan.sections[id]) == null ? void 0 : _a2.rows.find((r) => r.site === site)) == null ? void 0 : _b2.values[pm]) != null ? _c2 : null;
      });
      return vals.every((v) => v == null) ? null : vals.reduce((s, v) => s + (v != null ? v : 0), 0);
    };
    const daily = (p) => p == null ? null : p / dim;
    const toMtd = (p) => p == null ? null : p / dim * d;
    const na = (r, why) => {
      var _a2;
      return r.actual == null || r.plan == null ? { ...r, note: (_a2 = r.note) != null ? _a2 : why } : r;
    };
    const cgDaily = [], cgMtd = [], cgYtd = [], bgDaily = [], bgMtd = [];
    for (const s of CG_SITES) {
      const pCg = planMonth(["rtc", "ptc"], s), pBg = (_c = (_b = (_a = opta == null ? void 0 : opta.barging) == null ? void 0 : _a[s]) == null ? void 0 : _b[m]) != null ? _c : null;
      cgDaily.push(na({ label: CG_LABEL[s], actual: at("cg", s), plan: daily(pCg) }, "data tidak tersedia di sumber"));
      cgMtd.push(na({ label: CG_LABEL[s], actual: mtd("cg", s), plan: toMtd(pCg) }, "data tidak tersedia di sumber"));
      cgYtd.push(na({ label: CG_LABEL[s], actual: at("cgCum", s), plan: ytdFromMonthly((_d = opta == null ? void 0 : opta.cg) == null ? void 0 : _d[s], m, d, dim) }, ytdNote));
      bgDaily.push(na({ label: CG_LABEL[s], actual: at("barging", s), plan: daily(pBg) }, pBg == null ? bargNote : "data tidak tersedia di sumber"));
      bgMtd.push(na({ label: CG_LABEL[s], actual: mtd("barging", s), plan: toMtd(pBg) }, pBg == null ? bargNote : "data tidak tersedia di sumber"));
    }
    const hDaily = [], hMtd = [];
    for (const h of ["BUMA", "MTL"]) {
      const p = planMonth(["hauling"], h);
      hDaily.push(na({ label: h, actual: at("hauling", h), plan: daily(p) }, "data tidak tersedia di sumber"));
      hMtd.push(na({ label: h, actual: mtd("hauling", h), plan: toMtd(p) }, "data tidak tersedia di sumber"));
    }
    const mk = (no, title, unit, digits, rows) => ({ no, title, unit, digits, rows, total: total(rows) });
    const blocks = [
      mk(1, "Coal Getting Daily", "kton", 1, cgDaily),
      mk(2, "Coal Getting MTD", "kton", 0, cgMtd),
      mk(3, "Coal Getting YTD", "Mt", 2, cgYtd),
      mk(4, "Coal Hauling Daily", "kton", 1, hDaily),
      mk(5, "Coal Hauling BinSua MTD", "kton", 0, hMtd),
      mk(6, "Coal Barging Daily", "kton", 1, bgDaily),
      mk(7, "Coal Barging MTD", "kton", 0, bgMtd)
    ];
    for (const b of blocks)
      for (const r of b.rows) {
        if (r.actual == null || r.plan == null) issues.push(`${b.no}. ${b.title} ${r.label}: ${r.actual == null ? "actual" : "plan"} n/a (${r.note})`);
        else if (r.plan !== 0 && r.plan === r.actual) issues.push(`${b.no}. ${b.title} ${r.label}: plan sama persis dengan actual, cek sumber plan`);
      }
    return { cutoff, blocks, issues };
  }

  // ../src/reports/cg/text.ts
  function idNum(v, digits) {
    if (v == null) return "n/a";
    const s = Math.abs(v).toLocaleString("id-ID", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    return (v < 0 && Number(Math.abs(v).toFixed(digits)) !== 0 ? "−" : "") + s;
  }
  var achv = (a, p) => a == null || p == null || p === 0 ? "n/a" : `${Math.round(a / p * 100)}%`;
  function lagDays(cutoff, now) {
    return Math.round((isoToDate(witaIso(now, -1)).getTime() - isoToDate(cutoff).getTime()) / DAY2);
  }
  function cgText(i) {
    const r = i.report;
    const today = isoToDate(witaIso(i.now));
    const cut = isoToDate(r.cutoff);
    const lag = lagDays(r.cutoff, i.now);
    const pStart = new Date(cut.getTime() + DAY2);
    const pEnd = new Date(Date.UTC(pStart.getUTCFullYear(), pStart.getUTCMonth() + 1, 0));
    const L = [
      `📊 *Monitoring Coal Supply Chain ${today.getUTCFullYear()} – All Site (As of ${dmy(today)})*`,
      `🗓️ _Aktual s.d. ${dm(cut)}${lag > 0 ? ` ⚠️ data H-1 belum masuk (${lag} hari)` : ""} · Plan R3MMP ${dm(pStart)}–${dm(pEnd)}_`,
      "📌 *BAGIAN 1 · ACHIEVEMENT PRODUKSI*"
    ];
    const scale = (v, unit) => v == null ? null : unit === "Mt" ? v / 1e6 : v / 1e3;
    const line = (x, unit, digits) => `${idNum(scale(x.actual, unit), digits)}/${idNum(scale(x.plan, unit), digits)} · ${achv(x.actual, x.plan)}`;
    for (const b of r.blocks) {
      L.push(`*${b.no}. ${b.title}* _${b.unit}_`);
      for (const x of b.rows) L.push(`▪ ${x.label} ${line(x, b.unit, b.digits)}${x.actual == null || x.plan == null ? ` _(${x.note})_` : ""}`);
      L.push(`▪ *Total: ${line(b.total, b.unit, b.digits)}*`);
    }
    const sync = i.syncStamp ? `sync ${i.syncStamp}` : "waktu sync tidak tersedia";
    L.push("", `🔗 Dashboard: ${i.dashboardUrl}`, `📁 _Sumber: ${i.sourceName} · data s.d. ${dm(cut)} · ${sync} · dihitung ${witaStamp(i.now)}_`);
    return L.join("\n");
  }

  // ../src/integrations/clickup/tasks.ts
  function taskIcon(t, now) {
    const st = t.status.toLowerCase();
    if (st === "late" || st.includes("overdue") || t.due != null && t.due < now) return "⛔";
    if (st.includes("progress")) return "⏳";
    return "🗓️";
  }
  var ORDER = ["⛔", "⏳", "🗓️"];
  function siteText(raw) {
    const s = raw.toUpperCase().replace(/\s+/g, "");
    if (!s || s === "ALL") return "";
    if (s === "BMO" || s === "BMO1" || s === "BMO2" || s === "BMO1&2") return "BMO 1&2";
    return raw.trim();
  }
  function taskLines(tasks, now, max = 12) {
    const rows = tasks.map((t) => ({ t, icon: taskIcon(t, now) })).sort((a, b) => {
      var _a, _b;
      return ORDER.indexOf(a.icon) - ORDER.indexOf(b.icon) || ((_a = a.t.due) != null ? _a : Infinity) - ((_b = b.t.due) != null ? _b : Infinity);
    });
    const lines = rows.slice(0, max).map(({ t, icon }) => {
      const due = t.due != null ? `due ${dm(new Date(t.due + 8 * 36e5))}` : "tanpa due date";
      return [`${icon} ${t.name.trim()}`, siteText(t.site), t.dic || "", due].filter(Boolean).join(" · ");
    });
    if (rows.length > max) lines.push(`_+${rows.length - max} task lainnya, lihat dashboard_`);
    return lines;
  }

  // ../src/reports/site/metrics.ts
  var WA_SITES = ["LMO", "BMO", "BMO3", "SMO", "GMO"];
  var WA_LABEL = { LMO: "LMO", BMO: "BMO 1&2", BMO3: "BMO3", SMO: "SMO", GMO: "GMO" };
  var LOW_DAYS = 5;
  var LOW_SUARAN = 0.1;
  var sum2 = (a) => a.reduce((s, v) => s + v, 0);
  var mean = (a) => {
    const w = a.filter((v) => v > 0);
    return w.length ? sum2(w) / w.length : 0;
  };
  function buildReport(wb, D0, cutoff) {
    var _a;
    const { D, E } = evaluateSites(D0, cutoff);
    const dates = D.dates;
    const N2 = dates.length;
    const stockDate = (k) => k === 0 ? new Date(dates[0].getTime() - DAY2) : dates[k - 1];
    const cutoffDate = ((_a = D.actDates) == null ? void 0 : _a.length) ? D.actDates[D.actDates.length - 1] : new Date(dates[0].getTime() - DAY2);
    const stockInfo = (vals, cap, lb) => ({
      open: { value: vals[0], date: dates[0] },
      close: { value: vals[lb + 1], date: dates[lb] },
      cap,
      flat: vals.every((v) => Math.abs(v - vals[0]) < 0.5)
    });
    const firstNeg = (label, vals) => {
      const k = vals.findIndex((v) => v < 0);
      return k < 0 ? null : { label, start: stockDate(k), value: Math.min(...vals) };
    };
    const firstOver = (label, vals, cap) => {
      if (cap <= 0) return null;
      const k = vals.findIndex((v) => v > cap);
      return k < 0 ? null : { label, start: stockDate(k), value: Math.max(...vals) };
    };
    const daysOfMonth = (m, y) => dates.map((d, i) => d.getUTCMonth() === m && d.getUTCFullYear() === y ? i : -1).filter((i) => i >= 0);
    const sites = {};
    for (const s of SITES) {
      const e = E[s], S = e.S, d = e.d;
      const floating = FLOAT_STOCK.sites[s] || 0;
      const cut = e.full.adj - e.full.bg;
      const cutMonths = [...new Set(d.bg.map((v, i) => d.adj[i] < v - 0.5 ? dates[i].getUTCMonth() : -1).filter((m) => m >= 0))];
      const r = {
        site: s,
        label: WA_LABEL[s],
        cg: { full: e.full.cg, ytd: e.full.cg - e.q.cg, plan: e.q.cg },
        barging: { plan: e.full.bg, adjusted: e.full.adj, cut, cutMonths, floating, shipment: e.full.adj + floating },
        cpp: stockInfo(d.cpp, S.cppCap, e.lb),
        rom: d.ptr || S.romCap > 0 || d.rom.some((v) => Math.abs(v) > 0.5) ? stockInfo(d.rom, S.romCap, e.lb) : null,
        mtd: mtdInfo(wb, D, s),
        negative: [],
        over: [],
        low: []
      };
      const isB = s === "BMO" && S.cppBmo && S.cppSuaran;
      if (isB) r.split = { bmo: stockInfo(S.cppBmo, S.capBmo || 0, e.lb), suaran: stockInfo(S.cppSuaran, S.capSuaran || 0, e.lb) };
      const neg = isB ? [firstNeg("CPP BMO", S.cppBmo), firstNeg("Suaran", S.cppSuaran)] : [firstNeg(`CPP ${r.label}`, d.cpp)];
      if (d.ptr) neg.push(firstNeg(`Pit ROM ${r.label}`, d.rom));
      r.negative = neg.filter((x) => !!x);
      if (isB) {
        const o = firstOver("CPP BMO", S.cppBmo, S.capBmo || 0);
        if (o) {
          const idx = daysOfMonth(o.start.getUTCMonth(), o.start.getUTCFullYear());
          const haul = mean(idx.map((i) => (S.haul || [])[i] || 0)), cg = mean(idx.map((i) => d.cg[i]));
          o.action = haul > 0 && cg > haul ? `naikkan hauling BinSua ${(haul / 1e3).toLocaleString("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} → ≥ ${Math.round(cg / 1e3)} kton/hari` : "percepat hauling BinSua ke Suaran";
          r.over.push(o);
        }
        const os = firstOver("Suaran", S.cppSuaran, S.capSuaran || 0);
        if (os) r.over.push({ ...os, action: "percepat barging dari Suaran" });
      } else {
        const o = firstOver(`CPP ${r.label}`, d.cpp, S.cppCap);
        if (o) r.over.push({ ...o, action: `percepat barging (puncak ${Math.round(o.value / S.cppCap * 100)}% kap.)` });
      }
      if (d.ptr && S.romCap > 0) {
        const o = firstOver(`Pit ROM ${r.label}`, d.rom, S.romCap);
        if (o) {
          const stop = dates.filter((_, i) => d.cg[i] <= 0 && (d.ptr[i] || 0) > 0);
          o.action = stop.length ? `atur PTR/RTC ${groupRanges(stop).join(", ")}` : "percepat RTC ke CPP";
          r.over.push(o);
        }
      }
      if (isB) {
        const su = r.split.suaran;
        if (su.close.value >= 0 && su.cap > 0 && su.close.value < su.cap * LOW_SUARAN) r.low.push(`Suaran turun ke ${Math.round(su.close.value / 1e3).toLocaleString("id-ID")} kton (${dm(su.close.date)})`);
      } else if (!r.negative.some((f) => f.label.startsWith("CPP"))) {
        const last = dates[N2 - 1];
        const avg = mean(daysOfMonth(last.getUTCMonth(), last.getUTCFullYear()).map((i) => d.bg[i]));
        const v = r.cpp.close.value;
        if (v > 0 && avg > 0 && v / avg < LOW_DAYS)
          r.low.push(`CPP ${r.label} turun ke ${Math.round(v / 1e3).toLocaleString("id-ID")} kton (±${(v / avg).toLocaleString("id-ID", { maximumFractionDigits: 1 })} hari barging)`);
      }
      sites[s] = r;
    }
    return {
      asOf: dates[0],
      cutoff: cutoffDate,
      planEnd: dates[N2 - 1],
      sites,
      floatingTotal: sum2(SITES.map((s) => FLOAT_STOCK.sites[s] || 0))
    };
  }
  function mtdInfo(wb, D, s) {
    var _a, _b;
    const act = (_b = (_a = D.act) == null ? void 0 : _a[s]) == null ? void 0 : _b.cg, actDates = D.actDates;
    if (!wb.plan || !act || !(actDates == null ? void 0 : actDates.length)) return null;
    const cut = actDates[actDates.length - 1];
    const m = cut.getUTCMonth(), y = cut.getUTCFullYear();
    const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const day = cut.getUTCDate();
    const remainingDays = dim - day;
    if (remainingDays <= 0) return null;
    const mi = wb.plan.months.findIndex((x) => x.month === m && !x.actual);
    if (mi < 0) return null;
    const planOf = (id) => {
      var _a2, _b2;
      return ((_b2 = (_a2 = wb.plan.sections[id]) == null ? void 0 : _a2.rows.find((r) => r.site === s)) == null ? void 0 : _b2.values[mi]) || 0;
    };
    const planMonth = planOf("rtc") + planOf("ptc");
    if (planMonth <= 0) return null;
    const inMonth = actDates.map((d, i) => d.getUTCMonth() === m && d.getUTCFullYear() === y ? i : -1).filter((i) => i >= 0);
    if (!inMonth.length || actDates[inMonth[0]].getUTCDate() !== 1) return null;
    const actual = sum2(inMonth.map((i) => act[i] || 0));
    const planRate = planMonth / dim, planMtd = planRate * day;
    return { month: m, remainingDays, planMonth, planRate, actual, actualRate: actual / day, planMtd, gap: actual - planMtd, required: Math.max(0, planMonth - actual) / remainingDays };
  }

  // ../src/reports/cs/text.ts
  var sum3 = (a) => a.reduce((s, v) => s + v, 0);
  var NEG_EPS = 500;
  var two = (t) => (t / 1e3).toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var delta = (t) => (t < 0 ? "−" : "+") + (Math.abs(t) >= 1e5 ? Math.round(Math.abs(t) / 1e3).toLocaleString("id-ID") : two(Math.abs(t)));
  var capPct = (v, cap) => cap > 0 ? `${v < 0 ? "-" : ""}${pct2(Math.abs(v), cap)}` : "n/a";
  function stockLine(label, s, when, boldNeg) {
    const v = s.close.value;
    if (v < 0 && boldNeg) return `▪ ${label} *${kt(v)} kton* 🔻 (${when})`;
    return `▪ ${label} ${kt(v)} kton · ${capPct(v, s.cap)} kap. (${when})`;
  }
  function flagNeg(f) {
    return `${f.label} mulai *${dm(f.start)}* (${kt1(f.value)} kton)`;
  }
  function csText(i) {
    const r = i.report, S = WA_SITES.map((s) => r.sites[s]);
    const today = isoToDate(witaIso(i.now));
    const lag = Math.round((isoToDate(witaIso(i.now, -1)).getTime() - r.cutoff.getTime()) / DAY2);
    const year = today.getUTCFullYear();
    const L = [
      `📊 *Monitoring Coal Supply Chain ${year} – All Site (As of ${dmy(today)})*`,
      `🗓️ _Aktual s.d. ${dm(r.cutoff)}${lag > 0 ? ` ⚠️ data H-1 belum masuk (${lag} hari)` : ""} · Plan R3MMP ${dm(r.asOf)}–${dm(r.planEnd)}_`,
      ""
    ];
    L.push(`⛏️ *BAGIAN 1 · OUTLOOK COAL GETTING ${year}*`);
    S.forEach((x) => L.push(`▪ ${x.label} ${mt(x.cg.full)} Mt`));
    L.push(`*Total ${mt(sum3(S.map((x) => x.cg.full)))} Mt* _(YTD ${mt(sum3(S.map((x) => x.cg.ytd)))} + plan ${mt(sum3(S.map((x) => x.cg.plan)))} Mt)_`, "");
    L.push(`🚢 *BAGIAN 2 · OUTLOOK BARGING/SHIPMENT ${year}*`);
    S.forEach(
      (x) => L.push(`▪ ${x.label} ${mt(x.barging.adjusted)} / ${mt(x.barging.shipment)} Mt${x.barging.cut < -NEG_EPS ? ` _(${kt(x.barging.cut)} kton)_` : ""}`)
    );
    const cutAll = sum3(S.map((x) => x.barging.cut));
    L.push(
      `*Total ${mt(sum3(S.map((x) => x.barging.adjusted)))} / ${mt(sum3(S.map((x) => x.barging.shipment)))} Mt*${cutAll < -NEG_EPS ? ` _(${kt(cutAll)} kton)_` : ""}`,
      `_+ floating stock ${mt(r.floatingTotal)} Mt (shipment)_`,
      ""
    );
    L.push("📦 *BAGIAN 3 · OUTLOOK STOCK*", "🏭 *1. Stockpile CPP (akhir barging)*");
    S.forEach((x) => {
      L.push(stockLine(x.label, x.cpp, dm(x.cpp.close.date), true));
      if (x.split) {
        const b = x.split.bmo.close.value, su = x.split.suaran.close.value;
        L.push(`   ↳ CPP BMO ${kt(b)} kton · ${capPct(b, x.split.bmo.cap)} · Suaran ${kt(su)} kton · ${capPct(su, x.split.suaran.cap)}`);
      }
    });
    const cO = sum3(S.map((x) => x.cpp.open.value)), cC = sum3(S.map((x) => x.cpp.close.value)), cCap = sum3(S.map((x) => x.cpp.cap));
    L.push(`*Total: opening ${kt(cO)} kton (${dm(r.cutoff)}) → closing ${kt(cC)} kton* · ${capPct(cC, cCap)} kap.`, "");
    L.push("⛰️ *2. Pit ROM (akhir barging)*");
    S.forEach((x) => L.push(x.rom ? stockLine(x.label, x.rom, x.rom.flat ? "tetap" : dm(x.rom.close.date), false) : `▪ ${x.label} tanpa Pit ROM`));
    const R = S.filter((x) => x.rom).map((x) => x.rom);
    const rC = sum3(R.map((x) => x.close.value));
    L.push(`*Total: opening ${kt(sum3(R.map((x) => x.open.value)))} kton (${dm(r.cutoff)}) → closing ${kt(rC)} kton* · ${capPct(rC, sum3(R.map((x) => x.cap)))} kap.`, "");
    L.push("⚠️ *BAGIAN 4 · ISSUE*");
    const M = S.filter((x) => x.mtd);
    if (M.length) {
      const m0 = M[0].mtd;
      L.push(`📈 *CG harian untuk kejar plan ${monShort(m0.month)}* (sisa ${m0.remainingDays} hari)`);
      const behind = M.filter((x) => x.mtd.gap < -NEG_EPS), ok = M.filter((x) => x.mtd.gap >= -NEG_EPS);
      behind.forEach((x) => {
        const t = x.mtd;
        L.push(`▪ ${x.label} ${two(t.planRate)} → *${two(t.required)} kton/hari* (${delta(t.required - t.planRate)}) · kurang ${kt(-t.gap)} kton`);
      });
      ok.forEach((x) => L.push(`▪ ${x.label} on track (+${kt(x.mtd.gap)} kton)`));
      const pr = sum3(M.map((x) => x.mtd.planRate)), rq = sum3(M.map((x) => x.mtd.required));
      L.push(`*Total: ${two(pr)} → ${two(rq)} kton/hari (${delta(rq - pr)})*`);
    }
    const neg = S.flatMap((x) => x.negative);
    if (neg.length) {
      L.push("🔻 *Stock negatif*");
      neg.forEach((f) => L.push(`▪ ${flagNeg(f)}`));
      if (cutAll < -NEG_EPS) L.push(`▪ Dampak: barging terkoreksi ${kt(cutAll)} kton`);
    }
    const over = S.flatMap((x) => x.over);
    if (over.length) {
      L.push("⬇️ *Stock perlu diturunkan*");
      over.forEach((f) => L.push(`▪ ${f.label} > kapasitas mulai *${dm(f.start)}*${f.action ? " → " + f.action : ""}`));
    }
    const low = S.flatMap((x) => x.low);
    if (low.length) L.push("⬆️ *Stock perlu dinaikkan*", ...low.map((t) => `▪ ${t}`));
    L.push("");
    L.push("📋 *BAGIAN 5 · CRITICAL ACTIVITY (CLICKUP)*", "_⛔ overdue · ⏳ in progress · 🗓️ to do_");
    if (!i.tasks) L.push("_n/a: data ClickUp tidak bisa diambil saat ini_");
    else L.push(...i.tasks.length ? taskLines(i.tasks, i.now, 25) : ["▪ Tidak ada task terbuka"]);
    L.push("", `🔗 Dashboard: ${i.dashboardUrl}`, `📁 _Sumber: ${i.sourceName} · ${i.syncStamp ? `sync ${i.syncStamp}` : "waktu sync tidak tersedia"}_`);
    return L.join("\n");
  }

  // ../src/features/jadwal/validate.ts
  var CG_BLOCKS = [
    "*1. Coal Getting Daily* _kton_",
    "*2. Coal Getting MTD* _kton_",
    "*3. Coal Getting YTD* _Mt_",
    "*4. Coal Hauling Daily* _kton_",
    "*5. Coal Hauling BinSua MTD* _kton_",
    "*6. Coal Barging Daily* _kton_",
    "*7. Coal Barging MTD* _kton_"
  ];
  var CG_ROWS = [5, 5, 5, 2, 2, 5, 5];
  var CS_PARTS = ["*BAGIAN 1 · OUTLOOK COAL GETTING", "*BAGIAN 2 · OUTLOOK BARGING/SHIPMENT", "*BAGIAN 3 · OUTLOOK STOCK*", "*BAGIAN 4 · ISSUE*", "*BAGIAN 5 · CRITICAL ACTIVITY (CLICKUP)*"];
  var NUM = "[−-]?[\\d.]+(?:,\\d+)?";
  var ROW = new RegExp(`^▪ (\\*Total: )?.*?\\s?(${NUM})/(${NUM}) · (\\d+)%`);
  function parseId(s) {
    const t = s.replace("−", "-");
    const dec = t.includes(",") ? t.split(",")[1].length : 0;
    return { v: Number(t.replace(/\./g, "").replace(",", ".")), half: 0.5 * 10 ** -dec };
  }
  function pctOk(a, p, shown) {
    const lo = (a.v - a.half) / (p.v + p.half) * 100;
    const hi = (a.v + a.half) / Math.max(p.v - p.half, 1e-9) * 100;
    return Math.floor(lo) - 1 <= shown && shown <= Math.ceil(hi) + 1;
  }
  function validateText(kind, text, now, dashboardUrl) {
    const out = [];
    const lines = text.split("\n");
    if (!lines[0].includes(`(As of ${dmy(isoToDate(witaIso(now)))})*`)) out.push("Judul 'As of' bukan tanggal hari ini");
    if (!lines.includes(`🔗 Dashboard: ${dashboardUrl}`)) out.push("Baris Dashboard hilang/salah");
    if (!lines.some((l) => l.startsWith("📁 _Sumber:"))) out.push("Baris Sumber hilang");
    if (lines.some((l) => l.includes("waktu sync tidak tersedia"))) out.push("Waktu sync OPTA → Sheet tidak tersedia");
    for (const l of lines) if (l.includes("n/a") && !l.includes("_(") && !l.startsWith("_") && !l.includes("· n/a*")) out.push(`n/a tanpa keterangan: ${l}`);
    if (kind === "CG") {
      CG_BLOCKS.forEach((h, bi) => {
        const at = lines.indexOf(h);
        if (at < 0) return void out.push(`Blok hilang: ${h}`);
        const site = [];
        let tot = null;
        for (const l of lines.slice(at + 1, at + 2 + CG_ROWS[bi])) {
          const m = l.match(ROW);
          if (!m) continue;
          const a = parseId(m[2]), p = parseId(m[3]);
          if (!pctOk(a, p, Number(m[4]))) out.push(`Persen tidak konsisten: ${l}`);
          if (m[1]) tot = { a: a.v, p: p.v, half: a.half };
          else site.push({ a: a.v, p: p.v });
        }
        if (tot && site.length === CG_ROWS[bi]) {
          const tol = tot.half * (site.length + 1) + 1e-9;
          const sa = site.reduce((s, x) => s + x.a, 0), sp = site.reduce((s, x) => s + x.p, 0);
          if (Math.abs(sa - tot.a) > tol || Math.abs(sp - tot.p) > tol) out.push(`Total ≠ jumlah site: ${h}`);
        }
      });
    } else {
      for (const p of CS_PARTS) if (!lines.some((l) => l.includes(p))) out.push(`Bagian hilang: ${p}`);
      if (lines.some((l) => l.includes("data ClickUp tidak bisa diambil"))) out.push("ClickUp tidak bisa diambil");
    }
    if (/data H-1 belum masuk/.test(lines[1] || "")) out.push("Data H-1 belum masuk (actual belum lengkap)");
    return out;
  }

  // ../src/integrations/clickup/view.ts
  var DEFAULT_VIEW_ID = "8ct2pd8-71958";
  function field(t, name) {
    var _a, _b;
    const f = (t.custom_fields || []).find((x) => x.name === name && x.value != null && x.value !== "");
    if (!f) return "";
    const opts = ((_a = f.type_config) == null ? void 0 : _a.options) || [];
    if (f.type === "drop_down") return ((_b = opts.find((o) => o.orderindex === f.value || o.id === f.value)) == null ? void 0 : _b.name) || "";
    if (f.type === "labels") {
      const ids = [].concat(f.value);
      return opts.filter((o) => ids.includes(o.id)).map((o) => o.label || o.name).join(", ");
    }
    return String(f.value).trim();
  }
  function toParentTasks(tasks) {
    return tasks.filter((t) => !t.parent).filter((t) => !["done", "closed"].includes(t.status.type) && !["done", "complete", "completed", "closed"].includes(t.status.status.toLowerCase())).map((t) => ({ name: t.name, status: t.status.status, site: field(t, "Site Operation"), dic: field(t, "DIC"), due: t.due_date ? Number(t.due_date) : null }));
  }

  // ../src/integrations/metabase.ts
  function optaSite(raw) {
    const k = String(raw).toUpperCase().replace(/[\s\-_]/g, "");
    if (k === "LMO" || k === "SMO" || k === "GMO" || k === "BMO3") return k;
    if (k === "BMO" || k === "BMO1&2" || k === "BMO1+2" || k === "BMO12") return "BMO";
    if (k === "BMO1") return "BMO_1";
    if (k === "BMO2") return "BMO_2";
    return null;
  }
  var BULAN = ["januari", "februari", "maret", "april", "mei", "juni", "juli", "agustus", "september", "oktober", "november", "desember"];
  function monthOf2(v, year) {
    const t = String(v != null ? v : "").trim();
    const byName = BULAN.indexOf(t.toLowerCase());
    if (byName >= 0) return byName;
    if (typeof v === "number" || /^\d{1,2}$/.test(t)) {
      const n = Number(t);
      return n >= 1 && n <= 12 ? n - 1 : null;
    }
    const m = t.match(/^(\d{4})-(\d{2})/);
    return m && Number(m[1]) === year ? Number(m[2]) - 1 : null;
  }
  function aggregate(rows, year, cols, keep, label) {
    var _a, _b, _c;
    const [cM, cS, cV] = cols;
    const out = {};
    const bmoParts = /* @__PURE__ */ new Map();
    for (const r of rows) {
      if (!keep(r)) continue;
      const m = monthOf2(r[cM], year);
      let site = optaSite(String((_a = r[cS]) != null ? _a : ""));
      const v = Number(r[cV]);
      if (m == null || !site || !Number.isFinite(v)) continue;
      if (site === "BMO_1" || site === "BMO_2") {
        if (!bmoParts.has(m)) bmoParts.set(m, /* @__PURE__ */ new Set());
        bmoParts.get(m).add(site);
        site = "BMO";
      }
      const o = (_b = out[site]) != null ? _b : out[site] = {};
      o[m] = ((_c = o[m]) != null ? _c : 0) + v;
    }
    const bad = [...bmoParts].filter(([, s]) => s.size !== 2).map(([m]) => m + 1);
    if (bad.length) throw new Error(`OPTA R3MMP ${label}: BMO 1 dan BMO 2 tidak lengkap untuk bulan ${bad.join(", ")} (keduanya wajib ada agar BMO 1&2 benar)`);
    if (!Object.keys(out).length) throw new Error(`OPTA R3MMP ${label}: query tidak mengembalikan data`);
    return out;
  }
  var ranked = (paramFilter, note) => `WITH ranked AS (
  SELECT t.transaction_id, t.site_id, s.name AS site,
         d.parameter_id, d.periode_bulan, d.nilai,
         ROW_NUMBER() OVER (
           PARTITION BY t.transaction_id, d.parameter_id, d.periode_bulan
           ORDER BY d.send_count DESC, d.updated_at DESC, d.detail_id DESC) rn
  FROM optadb_live.transaction_detail_data_planning d
  JOIN optadb_live.transaction_data_planning t
         ON t.transaction_id = d.transaction_id
  JOIN optadb_live.opta_m_sites s ON s.id = t.site_id
  WHERE t.type_id = 7                       -- R3MMP
    AND d.periode_tahun = {year}
    AND ${paramFilter}
    AND t.site_id <> 1                      -- ${note}
)
SELECT site, periode_bulan AS bln, SUM(nilai) AS ton
FROM ranked WHERE rn = 1
GROUP BY 1, 2`;
  var R3MMP_SQL = ranked("d.parameter_id IN (5, 6)            -- Pit to CPP + ROM to CPP", "All Site = total, jangan dijumlah");
  var R3MMP_BARG_SQL = ranked("d.parameter_id = 9                  -- Coal Barging", "All Site = total");
  function sqlRowsToMonthly(rows, year, label) {
    return aggregate(rows, year, ["bln", "site", "ton"], () => true, label);
  }

  // core/entry.ts
  function assemble(kind, now, text, pre) {
    const issues = pre.slice();
    for (const p of validateText(kind, text, now, DASHBOARD_URL)) if (!issues.includes(p)) issues.push(p);
    return [...new Set(issues)];
  }
  function buildFromWorkbook(kind, now, inp) {
    var _a, _b;
    const loaded = loadWorkbook(new ArrayBuffer(0), now);
    const cutoff = inp.cutoff || pickCutoff(witaIso(now, -1), loaded.lastActual);
    const common = { now, syncStamp: loaded.syncStamp, dashboardUrl: DASHBOARD_URL, sourceName: SOURCE_NAME };
    const pre = [];
    let text;
    if (kind === "CG") {
      const opta = (_a = inp.opta) != null ? _a : null;
      if (inp.optaError) pre.push(`Metabase: ${inp.optaError}`);
      else if (opta) {
        if (opta.errors.cg) pre.push(`Metabase plan CG: ${opta.errors.cg}`);
        if (opta.errors.barging) pre.push(`Metabase plan barging: ${opta.errors.barging}`);
      }
      const cg = buildCg(loaded.wb, cutoff, opta);
      pre.push(...cg.issues);
      text = cgText({ report: cg, ...common });
    } else {
      if (inp.tasks == null) pre.push(`ClickUp: ${inp.tasksError || "tidak bisa diambil"}`);
      text = csText({ report: buildReport(loaded.wb, loaded.D, cutoff), tasks: (_b = inp.tasks) != null ? _b : null, ...common });
    }
    if (loaded.wb.warnings.length) pre.push(`Parser sheet: ${loaded.wb.warnings.length} peringatan`);
    return { text, issues: assemble(kind, now, text, pre), cutoff };
  }
  function cutoffFromWorkbook(now) {
    return pickCutoff(witaIso(now, -1), loadWorkbook(new ArrayBuffer(0), now).lastActual);
  }
  function textFromCgReport(report, now, syncStamp) {
    return cgText({ report, now, syncStamp, dashboardUrl: DASHBOARD_URL, sourceName: SOURCE_NAME });
  }
  function textFromCsReport(report, tasks, now, syncStamp) {
    return csText({ report, tasks, now, syncStamp, dashboardUrl: DASHBOARD_URL, sourceName: SOURCE_NAME });
  }
  function hashText(text) {
    return text.replace(/ · dihitung \d{1,2} \w{3} \d{2}:\d{2} WITA/, "");
  }
  return __toCommonJS(entry_exports);
})();


// ##### 01_Polyfill.js #####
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


// ##### 10_Jadwal.js #####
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


// ##### 20_Kirim.js #####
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


// ##### 30_Sumber.js #####
/**
 * ============================================================================
 *  SUMBER DATA LUAR — Metabase (plan OPTA R3MMP) & ClickUp (Bagian 5 CS)
 * ============================================================================
 *  SQL R3MMP sama persis dengan bot Vercel (src/integrations/metabase.ts, salinan dari Hermes):
 *    plan YTD Coal Getting = parameter 5 "Pit to CPP" + 6 "ROM to CPP"
 *    plan Coal Barging     = parameter 9
 *  BMO 1 + BMO 2 dijumlahkan jadi BMO 1&2 (keduanya wajib ada).
 * ============================================================================
 */

/** Jalankan SQL native di Metabase → baris objek (nama kolom huruf kecil). */
function metabaseQuery_(c, sql) {
  var r = UrlFetchApp.fetch(c.metabaseUrl.replace(/\/$/, '') + '/api/dataset', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-api-key': c.metabaseKey },
    payload: JSON.stringify({ database: c.metabaseDb || 15, type: 'native', native: { query: sql } }),
    muteHttpExceptions: true,
  });
  if (r.getResponseCode() >= 300) throw new Error('Metabase HTTP ' + r.getResponseCode());
  var j = JSON.parse(r.getContentText());
  if (j.error) throw new Error('Metabase: ' + String(j.error).slice(0, 150));
  var cols = ((j.data && j.data.cols) || []).map(function (x) {
    return String(x.name).toLowerCase();
  });
  return ((j.data && j.data.rows) || []).map(function (row) {
    var o = {};
    cols.forEach(function (k, n) {
      o[k] = row[n];
    });
    return o;
  });
}

/**
 * Plan OPTA R3MMP tahun `year`: { cg, barging, errors{cg,barging} }.
 * cg/barging = { LMO: {0: ton Jan, …, 11: ton Des}, BMO: {...}, ... } atau null bila gagal.
 */
function ambilPlanOpta_(c, year) {
  var out = { cg: null, barging: null, errors: {} };
  if (!c.metabaseUrl || !c.metabaseKey) {
    out.errors.cg = out.errors.barging = 'METABASE_URL / METABASE_API_KEY belum diisi';
    return out;
  }
  var sql = function (q) {
    return q.split('{year}').join(String(Math.trunc(year)));
  };
  [
    ['cg', WaCore.R3MMP_SQL, 'CG'],
    ['barging', WaCore.R3MMP_BARG_SQL, 'barging'],
  ].forEach(function (x) {
    try {
      out[x[0]] = WaCore.sqlRowsToMonthly(metabaseQuery_(c, sql(x[1])), year, x[2]);
    } catch (e) {
      out.errors[x[0]] = bersihkan_(e, c);
    }
  });
  return out;
}

/** Task PARENT yang belum selesai di view ClickUp → [{name,status,site,dic,due}]. */
function ambilTaskClickUp_(c) {
  if (!c.clickupToken) throw new Error('ClickUp_API kosong');
  var all = [];
  for (var page = 0; page < 20; page++) {
    var r = UrlFetchApp.fetch('https://api.clickup.com/api/v2/view/' + encodeURIComponent(c.clickupView) + '/task?page=' + page, {
      headers: { Authorization: c.clickupToken },
      muteHttpExceptions: true,
    });
    if (r.getResponseCode() >= 300) throw new Error('ClickUp HTTP ' + r.getResponseCode());
    var j = JSON.parse(r.getContentText());
    var tasks = j.tasks || [];
    all = all.concat(tasks);
    if (j.last_page !== false || !tasks.length) break;
  }
  return WaCore.toParentTasks(all);
}

/** Waktu sync & tanggal aktual terakhir dari tab OPTA_sync_log (ditulis Apps Script OPTA Sync). */
function bacaSyncLog_(ss) {
  var sh = ss.getSheetByName('OPTA_sync_log');
  if (!sh) return { stamp: null, lastActual: null };
  var tz = ss.getSpreadsheetTimeZone();
  var k1 = String(sh.getRange('K1').getDisplayValue() || '');
  var m = k1.match(/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/);
  var stamp = m ? WaCore.dm(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))) + ' ' + m[4] + ':' + m[5] + ' WITA' : null;
  var last = sh.getLastRow();
  var lastActual = null;
  if (last >= 2)
    sh.getRange(2, 5, last - 1, 1)
      .getValues()
      .forEach(function (r) {
        var iso = keIso_(r[0], tz);
        if (iso && (!lastActual || iso > lastActual)) lastActual = iso;
      });
  return { stamp: stamp, lastActual: lastActual };
}

/** Nilai sel tanggal (Date / serial / teks yyyy-MM-dd) → 'yyyy-MM-dd' atau null. */
function keIso_(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  if (typeof v === 'number' && v > 36000 && v < 73000) return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5).toISOString().slice(0, 10);
  var s = String(v || '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

/** 'yyyy-MM-dd' → serial tanggal spreadsheet. */
function isoKeSerial_(iso) {
  var p = iso.split('-').map(Number);
  return Math.round((Date.UTC(p[0], p[1] - 1, p[2]) - Date.UTC(1899, 11, 30)) / 864e5);
}


// ##### 40_Uji.js #####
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


// ##### 50_Hitung.js #####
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

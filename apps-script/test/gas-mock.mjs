// Emulator kecil Google Apps Script untuk tes di Node:
//   - SpreadsheetApp: spreadsheet dari file xlsx; RUMUS dihitung HyperFormula (sisa dari versi-rumus yang sudah dihentikan)
//   - UrlFetchApp: Metabase/ClickUp/Fonnte palsu (tidak ada request internet)
//   - PropertiesService, LockService, Utilities, ScriptApp, console
// Lalu semua file dist/<versi>/*.js dijalankan di satu konteks vm, persis seperti di Apps Script.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { HyperFormula } from 'hyperformula';

const require = createRequire(import.meta.url);
// xlsx dari project bot (../../node_modules)
const XLSX = require('xlsx');

const A1 = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/;
const colNum = (s) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

export class MockSpreadsheet {
  constructor(xlsxPath) {
    const wb = XLSX.read(readFileSync(xlsxPath), { type: 'buffer' });
    const sheets = {};
    this.display = {};
    for (const name of wb.SheetNames) {
      const sh = wb.Sheets[name];
      const ref = sh['!ref'] ? XLSX.utils.decode_range(sh['!ref']) : null;
      const rows = [],
        disp = [];
      if (ref)
        for (let r = 0; r <= ref.e.r; r++) {
          const row = [],
            drow = [];
          for (let c = 0; c <= ref.e.c; c++) {
            const cell = sh[XLSX.utils.encode_cell({ r, c })];
            let v = cell ? cell.v : null;
            if (typeof v === 'string' && v.startsWith('=')) v = "'" + v; // teks, bukan rumus
            if (cell && cell.t === 'e') v = null;
            row.push(v ?? null);
            drow.push(cell ? (cell.w ?? String(cell.v ?? '')) : '');
          }
          rows.push(row);
          disp.push(drow);
        }
      sheets[name] = rows;
      this.display[name] = disp;
    }
    this.hf = HyperFormula.buildFromSheets(sheets, { licenseKey: 'gpl-v3', useArrayArithmetic: true, maxColumns: 2000, maxRows: 50000, precisionRounding: 16, precisionEpsilon: 0, smartRounding: false });
    this.formulaCount = 0;
  }
  getSheetByName(name) {
    const id = this.hf.getSheetId(name);
    return id === undefined ? null : new MockSheet(this, name);
  }
  getSheets() {
    return this.hf.getSheetNames().map((n) => new MockSheet(this, n));
  }
  insertSheet(name) {
    this.hf.addSheet(name);
    return new MockSheet(this, name);
  }
  deleteSheet(sh) {
    this.hf.removeSheet(this.hf.getSheetId(sh.getName()));
  }
  getSpreadsheetTimeZone() {
    return 'Asia/Makassar';
  }
}

class MockSheet {
  constructor(ss, name) {
    this.ss = ss;
    this.name = name;
  }
  get id() {
    return this.ss.hf.getSheetId(this.name);
  }
  getName() {
    return this.name;
  }
  getLastRow() {
    return this.ss.hf.getSheetDimensions(this.id).height;
  }
  getLastColumn() {
    return this.ss.hf.getSheetDimensions(this.id).width;
  }
  getMaxRows() {
    return Math.max(1000, this.getLastRow());
  }
  getDataRange() {
    return new MockRange(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn()));
  }
  getRange(a, b, c, d) {
    if (typeof a === 'string') {
      const m = A1.exec(a.replace(/\$/g, ''));
      if (!m) throw new Error('A1 tidak didukung mock: ' + a);
      const r1 = Number(m[2]),
        c1 = colNum(m[1]);
      const r2 = m[4] ? Number(m[4]) : r1,
        c2 = m[3] ? colNum(m[3]) : c1;
      return new MockRange(this, r1, c1, r2 - r1 + 1, c2 - c1 + 1);
    }
    return new MockRange(this, a, b, c ?? 1, d ?? 1);
  }
  clear() {
    const { height, width } = this.ss.hf.getSheetDimensions(this.id);
    if (height && width) this.ss.hf.setCellContents({ sheet: this.id, row: 0, col: 0 }, Array.from({ length: height }, () => Array(width).fill(null)));
    return this;
  }
  clearContents() {
    return this.clear();
  }
  appendRow(row) {
    this.getRange(this.getLastRow() + 1, 1, 1, row.length).setValues([row]);
  }
  setFrozenRows() {}
  setFrozenColumns() {}
  setColumnWidth() {}
  setColumnWidths() {}
  hideSheet() {}
  setTabColor() {}
  autoResizeColumns() {}
}

class MockRange {
  constructor(sh, row, col, nr, nc) {
    Object.assign(this, { sh, row, col, nr, nc });
  }
  get hf() {
    return this.sh.ss.hf;
  }
  addr(r, c) {
    return { sheet: this.sh.id, row: this.row - 1 + r, col: this.col - 1 + c };
  }
  getValues() {
    const out = [];
    for (let r = 0; r < this.nr; r++) {
      const row = [];
      for (let c = 0; c < this.nc; c++) {
        const v = this.hf.getCellValue(this.addr(r, c));
        row.push(v == null ? '' : typeof v === 'object' ? '#ERROR!' : v);
      }
      out.push(row);
    }
    return out;
  }
  getValue() {
    return this.getValues()[0][0];
  }
  getDisplayValues() {
    const disp = this.sh.ss.display[this.sh.name];
    return this.getValues().map((row, r) =>
      row.map((v, c) => {
        const d = disp?.[this.row - 1 + r]?.[this.col - 1 + c];
        const f = this.hf.getCellFormula(this.addr(r, c));
        return d != null && d !== '' && !f ? d : v === '' ? '' : String(v);
      }),
    );
  }
  getDisplayValue() {
    return this.getDisplayValues()[0][0];
  }
  getFormulas() {
    const out = [];
    for (let r = 0; r < this.nr; r++) {
      const row = [];
      for (let c = 0; c < this.nc; c++) row.push(this.hf.getCellFormula(this.addr(r, c)) ?? '');
      out.push(row);
    }
    return out;
  }
  setValues(vals) {
    if (vals.length !== this.nr || vals.some((r) => r.length !== this.nc)) throw new Error(`setValues: ukuran ${vals.length}x${vals[0]?.length} ≠ range ${this.nr}x${this.nc}`);
    // Array.from: salin dari realm vm ke realm Node (HyperFormula menolak array realm lain).
    const conv = Array.from(vals, (r) =>
      Array.from(r, (v) => {
        if (v != null && typeof v === 'object' && typeof v.getTime === 'function') return (v.getTime() - Date.UTC(1899, 11, 30)) / 864e5;
        if (v === '' || v == null) return null;
        if (typeof v === 'string' && v.startsWith('=')) this.sh.ss.formulaCount++;
        return v;
      }),
    );
    this.hf.setCellContents(this.addr(0, 0), conv);
    return this;
  }
  setFormulas(fs) {
    return this.setValues(fs);
  }
  setValue(v) {
    return this.setValues([[v]]);
  }
  setFormula(f) {
    return this.setFormulas([[f]]);
  }
  setNumberFormat() {
    return this;
  }
  setNumberFormats() {
    return this;
  }
  setFontWeight() {
    return this;
  }
  setFontWeights() {
    return this;
  }
  setFontStyle() {
    return this;
  }
  setBackground() {
    return this;
  }
  setBackgrounds() {
    return this;
  }
  setFontColor() {
    return this;
  }
  setNote() {
    return this;
  }
  setWrap() {
    return this;
  }
  setHorizontalAlignment() {
    return this;
  }
}

/** Server palsu untuk UrlFetchApp. */
export function mockFetch({ metabase = {}, clickupTasks = [], failClickUp = false, failMetabase = false, sent = [] }) {
  const resp = (code, obj) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(obj) });
  return {
    fetch(url, opt = {}) {
      if (url.includes('/api/dataset')) {
        if (failMetabase) return resp(500, { error: 'mati' });
        const q = JSON.parse(opt.payload).native.query;
        const rows = q.includes('IN (5, 6)') ? metabase.cg : metabase.barging;
        return resp(200, { data: { cols: [{ name: 'SITE' }, { name: 'BLN' }, { name: 'TON' }], rows: (rows || []).map((r) => [r.site, r.bln, r.ton]) } });
      }
      if (url.includes('api.clickup.com')) {
        if (failClickUp) return resp(401, { err: 'token' });
        return resp(200, { tasks: clickupTasks, last_page: true });
      }
      if (url.includes('api.fonnte.com')) {
        sent.push({ via: 'fonnte', to: opt.payload.target, text: opt.payload.message });
        return resp(200, { status: true });
      }
      throw new Error('URL tak terduga di tes: ' + url);
    },
  };
}

/** Muat project Apps Script hasil build ke konteks vm. */
export function loadGas(version, { ss, props = {}, fetch = mockFetch({}), now }) {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', version);
  const store = new Map(Object.entries(props));
  const triggers = [];
  const logs = [];
  const RealDate = Date;
  // now: angka (jam tetap) atau fungsi () => angka (jam bisa dimajukan oleh tes)
  const clock = typeof now === 'function' ? now : () => now ?? RealDate.now();
  class FakeDate extends RealDate {
    constructor(...a) {
      super(...(a.length ? a : [clock()]));
    }
    static now() {
      return clock();
    }
  }
  const ctx = {
    console: { log: (...a) => logs.push(a.join(' ')) },
    Date: now ? FakeDate : Date,
    SpreadsheetApp: { openById: () => ss, getActiveSpreadsheet: () => ss, flush() {} },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (store.has(k) ? store.get(k) : null),
        setProperty: (k, v) => {
          if (String(v).length > 9000) throw new Error('nilai property > 9 KB');
          store.set(k, String(v));
        },
        deleteProperty: (k) => store.delete(k),
        getProperties: () => Object.fromEntries(store),
      }),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, text) => [...createHash('sha256').update(text, 'utf8').digest()].map((b) => (b > 127 ? b - 256 : b)),
      formatDate: (d, _tz, fmt) => {
        const x = new RealDate(d.getTime() + 8 * 3600e3).toISOString();
        if (fmt === 'yyyy-MM-dd') return x.slice(0, 10);
        return x.slice(0, 10) + ' ' + x.slice(11, 19);
      },
      sleep() {},
    },
    UrlFetchApp: fetch,
    ScriptApp: {
      getProjectTriggers: () => triggers,
      deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: (fn) => ({ timeBased: () => ({ everyMinutes: (n) => ({ create: () => triggers.push({ getHandlerFunction: () => fn, n }) }) }) }),
    },
  };
  vm.createContext(ctx);
  const files = readdirSync(dir).filter((f) => f.endsWith('.js')).sort();
  for (const f of files) vm.runInContext(readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  return { ctx, store, logs, triggers };
}

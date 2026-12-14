// Bangun kasus uji diferensial dari ekspor sheet (.xlsx) + rawlog Lydia.
// Pemakaian: node gen-cases.mjs <sheet.xlsx> <rawlog.json> <folder-keluaran>
// Setiap kasus = satu input.json yang dibaca harness_lydia.py DAN run-js.mjs.
import * as XLSX from 'xlsx';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { mbKey } from './mb-key.mjs';

const [xlsxPath, rawPath, outDir] = process.argv.slice(2);
if (!outDir) throw new Error('pakai: node gen-cases.mjs <sheet.xlsx> <rawlog.json> <folder>');
mkdirSync(outDir, { recursive: true });
const wb = XLSX.read(readFileSync(xlsxPath), { type: 'buffer' });

/** Tiru values.get UNFORMATTED_VALUE: angka mentah, error = teksnya, sel kosong '' di tengah, ekor kosong dipangkas. */
function grid(sheet, r1, c1, r2, c2) {
  const sh = wb.Sheets[sheet];
  const rows = [];
  for (let r = r1; r <= r2; r++) {
    const row = [];
    for (let c = c1; c <= c2; c++) {
      const cell = sh[XLSX.utils.encode_cell({ r: r - 1, c: c - 1 })];
      if (!cell || cell.v === undefined || cell.v === null || cell.v === '') row.push('');
      else if (cell.t === 'e') row.push(cell.w);
      else row.push(cell.v);
    }
    while (row.length && row[row.length - 1] === '') row.pop();
    rows.push(row);
  }
  while (rows.length && !rows[rows.length - 1].length) rows.pop();
  return rows;
}

const baseRanges = {
  "'Skenario 0'!A1:CT140": grid('Skenario 0', 1, 1, 140, 98),
  "'Plan'!A1:R110": grid('Plan', 1, 1, 110, 18),
  "'OPTA_sync_log'!K1": grid('OPTA_sync_log', 1, 11, 1, 11),
  "'OPTA_sync_log'!H2:H2000": grid('OPTA_sync_log', 2, 8, 2000, 8),
  "'OPTA_sync_log'!A2:H2000": grid('OPTA_sync_log', 2, 1, 2000, 8),
};

// ---- Metabase: seri dari rawlog; status & p3 per hari disintesis dari seri Desember.
const raw = JSON.parse(readFileSync(rawPath, 'utf8'));
const baseMb = {};
for (const q of raw.metabase) baseMb[mbKey(q.sql)] = q.hasil;
const seri = [
  ...(baseMb['series|2026-12-01|9'] || []),
  ...(baseMb['series|2026-12-01|3,5,6'] || []),
  ...(baseMb['series|2026-11-01|3,5,6'] || []),
];
for (let i = 0; i < 61; i++) {
  const day = new Date(Date.UTC(2026, 10, 1) + i * 864e5).toISOString().slice(0, 10);
  const rows = seri.filter((r) => String(r.periode).slice(0, 10) === day);
  baseMb[`status|${day}|3,5,6,9`] = rows.map((r) => ({ site: r.site, par: r.par, status: 'Terkirim', ton: r.ton, n_row: r.n_row, n_null: r.n_null }));
  const p3 = {};
  rows.filter((r) => r.par === 3 && r.n_row > r.n_null).forEach((r) => (p3[r.site] = (p3[r.site] || 0) + r.ton));
  baseMb[`p3|${day}`] = Object.entries(p3).map(([site, ton]) => ({ site, ton, n_row: 1 }));
}
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
function r3(seed, sites) {
  const out = [];
  for (const [site, base] of Object.entries(sites)) BULAN.forEach((bln, m) => out.push({ site, bln, ton: base + seed * 1000 + m * 1234.5 }));
  return out;
}
baseMb.r3mmp_cg = r3(1, { LMO: 520000, 'BMO 1': 610000, 'BMO 2': 480000, 'BMO 3': 95000, SMO: 330000, GMO: 640000, 'All Site': 9e6 });
baseMb.r3mmp_barg = r3(2, { LMO: 500000, 'BMO 1 & 2': 1000000, 'BMO 3': 90000, SMO: 310000, GMO: 600000 });

const tasks = raw.clickup[0].rows.map(({ id, name, status, due, site, dic }) => ({ id, name, status, due, site, dic }));
const clone = (x) => JSON.parse(JSON.stringify(x));
const base = { now: '2026-12-07T12:01:00+08:00', ranges: baseRanges, metabase: baseMb, tasks, clickup_err: null };

const cases = {};
const add = (name, fn) => {
  const c = clone(base);
  fn && fn(c);
  cases[name] = c;
};
const syncRows = (c) => c.ranges["'OPTA_sync_log'!A2:H2000"];
const maxCgSerial = Math.max(...syncRows(base).filter((r) => ['PTR', 'RTC', 'PTC'].includes(r[2])).map((r) => Number(r[4]) || 0));

add('dasar-1201');
add('s1-0746', (c) => (c.now = '2026-12-07T07:46:00+08:00'));
add('s3-1316', (c) => (c.now = '2026-12-07T13:16:00+08:00'));
add('besok-0801', (c) => (c.now = '2026-12-08T08:01:00+08:00'));
add('lusa-0901', (c) => (c.now = '2026-12-09T09:01:00+08:00'));
add('awal-bulan-0102', (c) => (c.now = '2026-12-02T07:46:00+08:00'));
add('tgl-1', (c) => (c.now = '2026-12-01T07:46:00+08:00'));
// Batas bulan sungguhan: log sync dipotong seperti keadaan pagi itu (A jatuh ke November / 1 Des).
const serial = (iso) => Math.round((Date.parse(iso) - Date.UTC(1899, 11, 30)) / 864e5);
const potongLog = (c, iso) => (c.ranges["'OPTA_sync_log'!A2:H2000"] = syncRows(c).filter((r) => !(Number(r[4]) > serial(iso))));
add('batas-bulan-0112', (c) => {
  c.now = '2026-12-01T12:01:00+08:00';
  potongLog(c, '2026-11-30');
});
add('batas-bulan-0207', (c) => {
  c.now = '2026-12-02T07:46:00+08:00';
  potongLog(c, '2026-12-01');
});
add('batas-bulan-0207-h1-telat', (c) => {
  c.now = '2026-12-03T07:46:00+08:00';
  potongLog(c, '2026-11-29');
});
add('batas-bulan-0112-abc', (c) => {
  c.now = '2026-12-01T12:01:00+08:00';
  potongLog(c, '2026-11-30');
  naCase(c, '2026-11-30');
});
add('akhir-tahun', (c) => (c.now = '2027-01-01T07:46:00+08:00'));
add('sync-A-dihapus', (c) => {
  c.ranges["'OPTA_sync_log'!A2:H2000"] = syncRows(c).filter((r) => Number(r[4]) !== maxCgSerial);
});
add('sync-barging-dihapus', (c) => {
  c.ranges["'OPTA_sync_log'!A2:H2000"] = syncRows(c).filter((r) => r[2] !== 'Barging');
});
add('sync-kosong', (c) => {
  c.ranges["'OPTA_sync_log'!A2:H2000"] = [];
  c.ranges["'OPTA_sync_log'!K1"] = [];
});
add('tanpa-K1', (c) => (c.ranges["'OPTA_sync_log'!K1"] = []));
add('metabase-off', (c) => (c.metabase_off = true));
add('verify-off', (c) => (c.verify_opta = false));
add('series-error', (c) => (c.metabase['series|2026-12-01|9'] = { __error__: 'HTTP Error 502: Bad Gateway' }));
add('cg-series-error', (c) => (c.metabase['series|2026-11-01|3,5,6'] = { __error__: 'timeout' }));
add('r3mmp-error', (c) => {
  c.metabase.r3mmp_cg = { __error__: 'HTTP Error 500' };
  c.metabase.r3mmp_barg = { __error__: 'HTTP Error 500' };
});
add('r3mmp-kosong', (c) => {
  c.metabase.r3mmp_cg = [];
  c.metabase.r3mmp_barg = [];
});
add('r3mmp-bolong', (c) => {
  c.metabase.r3mmp_cg = c.metabase.r3mmp_cg.filter((r) => !(r.site === 'SMO' && r.bln === 'Maret'));
  c.metabase.r3mmp_barg = c.metabase.r3mmp_barg.filter((r) => !(r.site === 'GMO' && r.bln === 'Desember'));
});
// n/a kode a/b/c: hapus seri hari A untuk beberapa site, atur status/p3.
function naCase(c, day) {
  const drop = (rows, sites) => rows.filter((r) => !(String(r.periode).slice(0, 10) === day && sites.includes(r.site)));
  c.metabase['series|2026-12-01|9'] = drop(c.metabase['series|2026-12-01|9'], ['LMO', 'SMO', 'GMO']);
  c.metabase['series|2026-12-01|3,5,6'] = drop(c.metabase['series|2026-12-01|3,5,6'], ['BMO 1', 'BMO 2', 'BMO 3']);
  c.metabase[`p3|${day}`] = c.metabase[`p3|${day}`].filter((r) => !['LMO', 'BMO 3'].includes(r.site)).map((r) => (r.site === 'SMO' ? { ...r, ton: 2500000 } : r));
  c.metabase[`status|${day}|3,5,6,9`] = c.metabase[`status|${day}|3,5,6,9`]
    .filter((r) => r.site !== 'LMO')
    .map((r) => (r.site === 'GMO' && r.par === 9 ? { ...r, ton: 1500000 } : r));
}
add('na-kode-abc', (c) => naCase(c, '2026-12-06'));
add('na-kode-abc-sync-dihapus', (c) => {
  naCase(c, '2026-12-06');
  c.ranges["'OPTA_sync_log'!A2:H2000"] = syncRows(c).filter((r) => Number(r[4]) !== maxCgSerial);
});
add('opta-beda-sheet', (c) => {
  c.metabase['series|2026-12-01|9'] = c.metabase['series|2026-12-01|9'].map((r, i) => (i % 3 === 0 ? { ...r, ton: r.ton + 777.25 } : i % 7 === 0 ? { ...r, ton: 0 } : r));
  c.metabase['series|2026-12-01|3,5,6'] = c.metabase['series|2026-12-01|3,5,6'].map((r, i) => (i % 4 === 0 ? { ...r, ton: r.ton * 1.01 } : r));
  c.metabase['series|2026-06-01|3,5,6'] = c.metabase['series|2026-06-01|3,5,6'].map((r) => (r.site === 'BMO 2' ? { ...r, ton: r.ton + 1000 } : r));
});
add('status-error', (c) => {
  for (let d = 1; d <= 31; d++) c.metabase[`status|2026-12-${String(d).padStart(2, '0')}|3,5,6,9`] = { __error__: 'x' };
});
add('clickup-error', (c) => {
  c.clickup_err = 'HTTP Error 401: Unauthorized';
});
add('clickup-kosong', (c) => (c.tasks = []));
add('clickup-tanpa-due', (c) => {
  c.tasks = c.tasks.map((t, i) => (i % 2 ? { ...t, due: null } : t));
  c.tasks.push({ id: 'x1', name: 'Uji site=dic', status: 'to do', due: '2026-12-20', site: 'LMO', dic: 'LMO' });
});

for (const [name, c] of Object.entries(cases)) writeFileSync(path.join(outDir, name + '.json'), JSON.stringify(c));
console.log(Object.keys(cases).length + ' kasus →', outDir);

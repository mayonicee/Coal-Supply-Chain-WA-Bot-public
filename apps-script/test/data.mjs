// Data uji bersama: plan OPTA palsu (bentuk baris SQL Metabase) & task ClickUp palsu.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURE = path.join(here, '..', '..', 'tests', 'fixtures', 'supply-chain.xlsx');
/** Export sheet live (opsional): set env SHEET_XLSX=<path> untuk ikut menguji data terbaru. */
export const LIVE = process.env.SHEET_XLSX && existsSync(process.env.SHEET_XLSX) ? process.env.SHEET_XLSX : null;

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

/** Baris SQL R3MMP palsu: BMO dipecah BMO 1 + BMO 2 seperti di OPTA. */
export function optaRows(seed) {
  const sites = { LMO: 520000, 'BMO 1': 610000, 'BMO 2': 480000, BMO3: 95000, SMO: 330000, GMO: 640000 };
  const rows = [];
  for (const [site, base] of Object.entries(sites))
    BULAN.forEach((bln, m) => rows.push({ site, bln, ton: base + seed * 1000 + m * 1234.5 }));
  return rows;
}
export const METABASE = { cg: optaRows(1), barging: optaRows(2) };

const DAY = 864e5;
export function clickupTasks(now) {
  const f = (name, value, options) => ({ name, type: 'drop_down', value, type_config: { options } });
  const site = (i) => f('Site Operation', i, ['LMO', 'BMO1', 'SMO', 'GMO', 'All'].map((n, k) => ({ id: 'o' + k, name: n, orderindex: k })));
  const dic = (n) => ({ name: 'DIC', type: 'short_text', value: n });
  return [
    { name: 'Perbaikan jalan hauling KM 12', parent: null, status: { status: 'in progress', type: 'custom' }, due_date: String(now + 3 * DAY), custom_fields: [site(1), dic('Operation')] },
    { name: 'Izin dumping area baru', parent: null, status: { status: 'to do', type: 'open' }, due_date: String(now - 2 * DAY), custom_fields: [site(0), dic('License')] },
    { name: 'Subtask: survey', parent: 'abc', status: { status: 'to do', type: 'open' }, due_date: null, custom_fields: [] },
    { name: 'Sudah beres', parent: null, status: { status: 'done', type: 'done' }, due_date: null, custom_fields: [] },
    { name: 'Kalibrasi belt scale CPP', parent: null, status: { status: 'to do', type: 'open' }, due_date: null, custom_fields: [site(4), dic('PQSC')] },
  ];
}

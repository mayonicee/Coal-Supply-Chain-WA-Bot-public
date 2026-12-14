// Cek DATA: angka laporan WA (buildReport) = kartu KPI dashboard (buildView), per tab site.
//
//   npm run wa:check-data                                 # file bawaan, cutoff = default bot (OPTA_sync_log, maks. kemarin WITA)
//   npm run wa:check-data -- --cutoff 2026-11-21          # samakan dengan "Cutoff aktual" di dashboard
//   npm run wa:check-data -- --live                       # Google Sheet asli (butuh internet)
//   npm run wa:check-data -- --live --manual              # + daftar 5 angka untuk dicek manual ke Sheet
//   npm run wa:check-data -- --file ~/Downloads/sheet.xlsx
//
// Exit code 1 bila ada ❌.
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { FLOATING_STOCK_SHIPMENT } from '../src/vendor/dashboard/config.js';
import { fetchSheetXlsx, loadWorkbook } from '../src/integrations/sheet.js';
import { resolveCutoff } from './lib/cutoff.js';
import { formatManual, formatTable, manualList, runDataCheck, type Grid } from './lib/data-check.js';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const toBuf = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const now = Date.now();
const live = args.includes('--live');
const file = opt('file') || 'tests/fixtures/supply-chain.xlsx';
const buf = live ? await fetchSheetXlsx() : toBuf(readFileSync(file));
const L = loadWorkbook(buf, now);
// Default cutoff = default bot (pickCutoff: aktual terakhir OPTA_sync_log, maks. kemarin WITA), kecuali --cutoff.
const cut = resolveCutoff(opt('cutoff'), now, L.lastActual);
const cutoff = cut.cutoff;
const { report, rows } = runDataCheck(L.wb, L.D, cutoff, FLOATING_STOCK_SHIPMENT);

console.log(`cutoff ${cutoff} (${cut.source}) · sumber data: ${live ? 'Google Sheet (live)' : file} · ${L.syncStamp ? `sync ${L.syncStamp}` : 'waktu sync tidak tersedia'}\n`);
console.log(formatTable(rows));

if (args.includes('--manual')) {
  const wb = XLSX.read(buf, { type: 'array', sheets: ['Skenario 0'] });
  const grid = XLSX.utils.sheet_to_json(wb.Sheets['Skenario 0'], { header: 1, raw: true, defval: '' }) as Grid;
  console.log('\n=== Cek manual ke Google Sheet (bersama mentor) ===\n');
  console.log(formatManual(manualList(report, grid, cutoff)));
}
process.exitCode = rows.every((r) => r.ok) ? 0 : 1;

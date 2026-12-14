// Tes pengecek DATA (scripts/lib/data-check.ts). Jalankan: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as XLSX from 'xlsx';
import { FLOATING_STOCK_SHIPMENT } from '../src/vendor/dashboard/config.js';
import { buildView } from '../src/vendor/dashboard/model.js';
import { loadWorkbook } from '../src/integrations/sheet.js';
import { buildReport } from '../src/reports/site/metrics.js';
import { TABS, colLetter, compareRow, findDateCol, findRow, manualList, parseIdNumber, rowsForTab, runDataCheck, type Grid } from '../scripts/lib/data-check.js';

const b = readFileSync('tests/fixtures/supply-chain.xlsx');
const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const NOW = Date.UTC(2026, 10, 22, 1);
const CUTOFF = '2026-11-21';

test('1. file bawaan + cutoff 2026-11-21 -> semua baris ✅, semua tab ikut dicek', () => {
  const L = loadWorkbook(buf, NOW);
  const { rows } = runDataCheck(L.wb, L.D, CUTOFF, FLOATING_STOCK_SHIPMENT);
  assert.deepEqual(rows.filter((r) => !r.ok).map((r) => `${r.site} ${r.metric}`), []);
  for (const site of ['All Site', 'LMO', 'BMO 1&2', 'BMO3', 'SMO', 'GMO']) assert.ok(rows.some((r) => r.site === site), site);
  assert.equal(TABS.length, 6);
  // BMO: CPP BMO & Suaran terpisah + gabungan.
  assert.equal(rows.filter((r) => r.site === 'BMO 1&2' && /Stock (CPP BMO|Suaran|CPP gabungan)/.test(r.metric)).length, 3);
});

test('2. pembanding: selisih > 500 ton -> ❌, ≤ 500 ton -> ✅ (angka buatan)', () => {
  assert.equal(compareRow('LMO', 'x', 1_000_000, 1_000_000).ok, true);
  assert.equal(compareRow('LMO', 'x', 1_000_500, 1_000_000).ok, true);
  assert.equal(compareRow('LMO', 'x', 1_000_501, 1_000_000).ok, false);
  assert.equal(compareRow('LMO', 'x', -25_312, -24_000).ok, false);
  assert.equal(compareRow('LMO', 'x', 999_000, 1_000_000).diff, -1_000);
});

test('2b. kartu dashboard yang angkanya digeser 1.000 t ikut ketahuan (❌ di baris yang tepat)', () => {
  const L = loadWorkbook(buf, NOW);
  const r = buildReport(L.wb, L.D, CUTOFF);
  const kpis = buildView(L.D, CUTOFF, 'GMO', FLOATING_STOCK_SHIPMENT).v.kpis;
  const card = kpis.flatMap((g) => g.cards).find((c) => c.label.startsWith('Adjusted barging'))!;
  card.value = (parseIdNumber(card.value) + 1_000).toLocaleString('id-ID');
  const bad = rowsForTab(r, 'GMO', kpis).filter((x) => !x.ok);
  assert.deepEqual(bad.map((x) => x.metric), ['Adjusted barging']);
});

test('3. parser teks KPI format Indonesia', () => {
  assert.equal(parseIdNumber('6.401.234'), 6_401_234);
  assert.equal(parseIdNumber('−25.312'), -25_312);
  assert.equal(parseIdNumber('0'), 0);
  assert.equal(parseIdNumber('-25.312'), -25_312);
  assert.throws(() => parseIdNumber('6,4 Mt'));
});

test('lokasi cek manual: baris & kolom Sheet ditemukan, nilai sel = angka bot', () => {
  const L = loadWorkbook(buf, NOW);
  const r = buildReport(L.wb, L.D, CUTOFF);
  const x = XLSX.read(buf, { type: 'array', sheets: ['Skenario 0'] });
  const grid = XLSX.utils.sheet_to_json(x.Sheets['Skenario 0'], { header: 1, raw: true, defval: '' }) as Grid;
  assert.ok(findRow(grid, 'CPP Stock', 'LMO') > 0);
  assert.ok(findRow(grid, 'Capacity CPP', 'Suaran') > 0);
  assert.ok(findDateCol(grid, CUTOFF) > 1);
  assert.equal(colLetter(0), 'A');
  assert.equal(colLetter(56), 'BE');
  const items = manualList(r, grid, CUTOFF);
  assert.equal(items.length, 5);
  // Nilai sel Sheet = angka bot untuk opening LMO, YTD CG BMO, dan kapasitas.
  // Setiap angka yang ditulis bot harus muncul juga di nilai sel Sheet.
  const nums = (s: string): string[] => s.match(/−?\d{1,3}(?:\.\d{3})+|−?\d+/g) || [];
  for (const i of [0, 1, 2]) {
    const sheetNums = nums(items[i].sheet || '');
    for (const n of nums(items[i].bot)) assert.ok(sheetNums.includes(n), `${items[i].what}: bot ${items[i].bot} vs sheet ${items[i].sheet}`);
  }
});

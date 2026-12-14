// Versi KODE Apps Script vs bot TypeScript (acuan): teks & daftar masalah harus IDENTIK.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildOne, type Sources } from '../../src/features/jadwal/build.js';
import { sqlRowsToMonthly } from '../../src/integrations/metabase.js';
import { toParentTasks } from '../../src/integrations/clickup/view.js';
import { FIXTURE, LIVE, METABASE, clickupTasks } from './data.mjs';
import { MockSpreadsheet, loadGas, mockFetch } from './gas-mock.mjs';

const toBuf = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

function tsSources(file: string, now: number, opt: { metabase?: boolean; clickup?: boolean }): Sources {
  return {
    xlsx: async () => toBuf(readFileSync(file)),
    optaPlan: async (year) =>
      opt.metabase
        ? { cg: sqlRowsToMonthly(METABASE.cg, year, 'CG'), barging: sqlRowsToMonthly(METABASE.barging, year, 'barging'), errors: {} }
        : { cg: null, barging: null, errors: { cg: 'METABASE_URL / METABASE_API_KEY belum diisi', barging: 'METABASE_URL / METABASE_API_KEY belum diisi' } },
    tasks: async () => {
      if (!opt.clickup) throw new Error('ClickUp_API kosong');
      return toParentTasks(clickupTasks(now) as never);
    },
  };
}

const CASES = [
  { file: FIXTURE, label: 'fixture', now: Date.UTC(2026, 11, 7, 2, 0) },
  { file: FIXTURE, label: 'fixture-awal-bulan', now: Date.UTC(2026, 10, 2, 1, 0) },
  ...(LIVE ? [{ file: LIVE, label: 'sheet-live', now: Date.UTC(2026, 11, 7, 2, 0) }] : []),
];

for (const c of CASES)
  for (const kind of ['CG', 'CS'] as const)
    for (const withSrc of [true, false]) {
      test(`versi-kode ${kind} = bot TS · ${c.label} · ${withSrc ? 'Metabase+ClickUp ada' : 'tanpa kunci'}`, async () => {
        const expected = await buildOne(kind, c.now, tsSources(c.file, c.now, { metabase: withSrc, clickup: withSrc }));
        const props = withSrc ? { METABASE_API_KEY: 'mb-key', ClickUp_API: 'cu-token' } : {};
        const gas = loadGas('versi-kode', { ss: new MockSpreadsheet(c.file), props, now: c.now, fetch: mockFetch({ metabase: METABASE, clickupTasks: clickupTasks(c.now) }) });
        const got = gas.ctx.buatLaporan_(kind, c.now);
        assert.equal(got.text, expected.text);
        assert.deepEqual([...got.issues], expected.issues);
        assert.equal(got.cutoff, expected.cutoff);
      });
    }

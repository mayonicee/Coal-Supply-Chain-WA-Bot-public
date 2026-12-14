// Isi bundle `WaCore` untuk Google Apps Script (dibuat build.mjs → dist/*/00_WaCore.js).
//
// Semua rumus & template diambil dari kode bot di ../../src (TIDAK disalin/ditulis ulang), jadi teks
// WhatsApp dari Apps Script = teks dari bot Vercel = angka dashboard.
// File ini hanya menambah versi SINKRON dari src/features/jadwal/build.ts (Apps Script tidak memakai
// await; UrlFetchApp sudah sinkron).
import { setWorkbook, type ShimWorkbook } from './xlsx-shim';
import { DASHBOARD_URL, SOURCE_NAME, loadWorkbook, pickCutoff } from '../../src/integrations/sheet';
import { CG_LABEL, CG_SITES, buildCg, type CgReport, type OptaPlans } from '../../src/reports/cg/metrics';
import { achv, cgText, idNum } from '../../src/reports/cg/text';
import { csText } from '../../src/reports/cs/text';
import { WA_LABEL, WA_SITES, buildReport, type Report } from '../../src/reports/site/metrics';
import { CS_PARTS, CG_BLOCKS, validateText } from '../../src/features/jadwal/validate';
import { taskLines, type WaTask } from '../../src/integrations/clickup/tasks';
import { DEFAULT_VIEW_ID, toParentTasks } from '../../src/integrations/clickup/view';
import { R3MMP_BARG_SQL, R3MMP_SQL, sqlRowsToMonthly } from '../../src/integrations/metabase';
import { DAY, dm, dmy, groupRanges, isoToDate, kt, mt, pct, witaIso, witaStamp } from '../../src/lib/format';
import { FLOAT_STOCK, SHEET_ID } from '../../src/vendor/dashboard/config';

export type Kind = 'CG' | 'CS';

export interface Built {
  text: string;
  /** Kosong = valid untuk grup Mining Operations Kemilau. */
  issues: string[];
  cutoff: string;
}

/** Hasil sumber luar yang sudah diambil Apps Script (Metabase/ClickUp). */
export interface Inputs {
  /** Plan OPTA R3MMP; null = gagal total (lihat optaError). */
  opta?: { cg: OptaPlans['cg']; barging: OptaPlans['barging']; errors: { cg?: string; barging?: string } } | null;
  optaError?: string;
  /** Task ClickUp; null = gagal (lihat tasksError). */
  tasks?: WaTask[] | null;
  tasksError?: string;
  /** Paksa tanggal cutoff (YYYY-MM-DD), untuk uji. */
  cutoff?: string;
}

/** Satu laporan dari teks + masalah: urutan masalah sama dengan build.ts. */
export function assemble(kind: Kind, now: number, text: string, pre: string[]): string[] {
  const issues = pre.slice();
  for (const p of validateText(kind, text, now, DASHBOARD_URL)) if (!issues.includes(p)) issues.push(p);
  return [...new Set(issues)];
}

/**
 * VERSI KODE: susun laporan dari isi spreadsheet (setWorkbook sudah dipanggil).
 * Sama dengan buildOne() di src/features/jadwal/build.ts, tetapi sinkron.
 */
export function buildFromWorkbook(kind: Kind, now: number, inp: Inputs): Built {
  const loaded = loadWorkbook(new ArrayBuffer(0), now);
  const cutoff = inp.cutoff || pickCutoff(witaIso(now, -1), loaded.lastActual);
  const common = { now, syncStamp: loaded.syncStamp, dashboardUrl: DASHBOARD_URL, sourceName: SOURCE_NAME };
  const pre: string[] = [];
  let text: string;
  if (kind === 'CG') {
    const opta = inp.opta ?? null;
    if (inp.optaError) pre.push(`Metabase: ${inp.optaError}`);
    else if (opta) {
      if (opta.errors.cg) pre.push(`Metabase plan CG: ${opta.errors.cg}`);
      if (opta.errors.barging) pre.push(`Metabase plan barging: ${opta.errors.barging}`);
    }
    const cg = buildCg(loaded.wb, cutoff, opta);
    pre.push(...cg.issues);
    text = cgText({ report: cg, ...common });
  } else {
    if (inp.tasks == null) pre.push(`ClickUp: ${inp.tasksError || 'tidak bisa diambil'}`);
    text = csText({ report: buildReport(loaded.wb, loaded.D, cutoff), tasks: inp.tasks ?? null, ...common });
  }
  if (loaded.wb.warnings.length) pre.push(`Parser sheet: ${loaded.wb.warnings.length} peringatan`);
  return { text, issues: assemble(kind, now, text, pre), cutoff };
}

/** Tanggal cutoff yang akan dipakai buildFromWorkbook (untuk tahun query Metabase). */
export function cutoffFromWorkbook(now: number): string {
  return pickCutoff(witaIso(now, -1), loadWorkbook(new ArrayBuffer(0), now).lastActual);
}

/** VERSI RUMUS: teks CG dari angka yang dihitung rumus sheet (CgReport disusun Apps Script). */
export function textFromCgReport(report: CgReport, now: number, syncStamp: string | null): string {
  return cgText({ report, now, syncStamp, dashboardUrl: DASHBOARD_URL, sourceName: SOURCE_NAME });
}
/** VERSI RUMUS: teks CS dari angka yang dihitung rumus sheet (Report disusun Apps Script). */
export function textFromCsReport(report: Report, tasks: WaTask[] | null, now: number, syncStamp: string | null): string {
  return csText({ report, tasks, now, syncStamp, dashboardUrl: DASHBOARD_URL, sourceName: SOURCE_NAME });
}

/** sha256 isi pesan tanpa jam "dihitung" (pengganti contentHash di flow.ts; Apps Script memberi byte digest). */
export function hashText(text: string): string {
  return text.replace(/ · dihitung \d{1,2} \w{3} \d{2}:\d{2} WITA/, '');
}

export {
  setWorkbook,
  type ShimWorkbook,
  DASHBOARD_URL,
  SOURCE_NAME,
  SHEET_ID,
  FLOAT_STOCK,
  CG_SITES,
  CG_LABEL,
  WA_SITES,
  WA_LABEL,
  CG_BLOCKS,
  CS_PARTS,
  validateText,
  pickCutoff,
  taskLines,
  toParentTasks,
  DEFAULT_VIEW_ID,
  R3MMP_SQL,
  R3MMP_BARG_SQL,
  sqlRowsToMonthly,
  witaIso,
  witaStamp,
  isoToDate,
  dm,
  dmy,
  kt,
  mt,
  pct,
  DAY,
  groupRanges,
  idNum,
  achv,
};

// Laporan CG (Coal Getting) · BAGIAN 1 ACHIEVEMENT PRODUKSI (7 blok). Hanya angka, belum kalimat.
//
// Sumber (semua dari parser dashboard `parseWorkbook`, kecuali Plan YTD):
//   Actual harian  : Skenario 0 baris "CG" (= RTC + PTC), "Hauling BinSua" BUMA/MTL, "Barging"
//   Actual YTD     : Skenario 0 baris "CG cumulative" pada tanggal cutoff
//   Plan harian    : sheet Plan blok R3MMP (RTC + PTC, Coal Hauling Binsua, Barging) bulan cutoff ÷ jumlah hari bulan
//   Plan MTD       : plan harian × tanggal cutoff
//   Plan YTD CG    : Metabase OPTA R3MMP (Pit to CPP + ROM to CPP), bulan penuh Jan..bulan-1 + prorata bulan cutoff
// Tidak ada yang ditebak: data yang tidak ada = null (ditulis n/a + keterangan, dan laporan ditahan).
import type { PlanSectionId, Workbook } from '../../vendor/dashboard/types.js';

export type CgSite = 'LMO' | 'BMO' | 'BMO3' | 'SMO' | 'GMO';
export const CG_SITES: CgSite[] = ['LMO', 'BMO', 'BMO3', 'SMO', 'GMO'];
export const CG_LABEL: Record<CgSite, string> = { LMO: 'LMO', BMO: 'BMO 1&2', BMO3: 'BMO3', SMO: 'SMO', GMO: 'GMO' };

/** Plan bulanan per site: bulan 0 (Jan) … 11 (Des) → ton. */
export type MonthlyPlan = Partial<Record<CgSite, Record<number, number>>>;

export interface CgRow {
  label: string;
  actual: number | null;
  plan: number | null;
  /** Keterangan bila actual/plan n/a. */
  note?: string;
}
export interface CgBlock {
  no: number;
  title: string;
  unit: 'kton' | 'Mt';
  /** Desimal yang ditampilkan. */
  digits: number;
  rows: CgRow[];
  total: CgRow;
}
export interface CgReport {
  cutoff: string;
  blocks: CgBlock[];
  /** Masalah data (memblokir kirim ke group operasional). */
  issues: string[];
}

const sumOrNull = (xs: (number | null)[]) => (xs.some((v) => v == null) ? null : xs.reduce<number>((s, v) => s + (v as number), 0));

function total(rows: CgRow[]): CgRow {
  return { label: 'Total', actual: sumOrNull(rows.map((r) => r.actual)), plan: sumOrNull(rows.map((r) => r.plan)) };
}

/** Plan YTD = Σ bulan penuh sebelum bulan cutoff + prorata bulan cutoff. null bila ada bulan yang hilang. */
export function ytdFromMonthly(monthly: Record<number, number> | undefined, month: number, day: number, daysInMonth: number): number | null {
  if (!monthly) return null;
  let t = 0;
  for (let m = 0; m < month; m++) {
    if (monthly[m] == null) return null;
    t += monthly[m];
  }
  if (monthly[month] == null) return null;
  return t + (monthly[month] / daysInMonth) * day;
}

/** Plan dari OPTA R3MMP (Metabase). null = belum tersedia → n/a + keterangan. */
export interface OptaPlans {
  cg: MonthlyPlan | null;
  barging: MonthlyPlan | null;
}

export function buildCg(wb: Workbook, cutoff: string, opta: OptaPlans | null): CgReport {
  const ytdNote = 'plan YTD OPTA R3MMP belum tersedia',
    bargNote = 'plan barging OPTA R3MMP belum tersedia';
  const issues: string[] = [];
  const dates = wb.daily.dates;
  const idx = dates.indexOf(cutoff);
  const [y, mo, d] = cutoff.split('-').map(Number);
  const m = mo - 1;
  const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  if (idx < 0) issues.push(`Tanggal cutoff ${cutoff} tidak ada di Skenario 0`);

  const prefix = cutoff.slice(0, 8); // YYYY-MM-
  const monthIdx = dates.map((s, i) => (s.startsWith(prefix) && i <= idx ? i : -1)).filter((i) => i >= 0);
  if (idx >= 0 && (!monthIdx.length || !dates[monthIdx[0]].endsWith('-01'))) issues.push('Data harian bulan berjalan tidak mulai tanggal 1 (MTD tidak bisa dihitung)');

  const row = (sec: 'cg' | 'hauling' | 'barging' | 'cgCum', site: string) => wb.daily.sections[sec]?.rows.find((r) => r.site === site);
  const at = (sec: 'cg' | 'hauling' | 'barging' | 'cgCum', site: string) => (idx < 0 ? null : row(sec, site)?.values[idx] ?? null);
  const mtd = (sec: 'cg' | 'hauling' | 'barging', site: string) => {
    const r = row(sec, site);
    if (!r || idx < 0 || !monthIdx.length) return null;
    const vals = monthIdx.map((i) => r.values[i]);
    return vals.every((v) => v == null) ? null : vals.reduce<number>((s, v) => s + (v ?? 0), 0);
  };
  const pm = wb.plan ? wb.plan.months.findIndex((x) => x.month === m) : -1;
  const planMonth = (ids: PlanSectionId[], site: string) => {
    if (pm < 0) return null;
    const vals = ids.map((id) => wb.plan!.sections[id]?.rows.find((r) => r.site === site)?.values[pm] ?? null);
    return vals.every((v) => v == null) ? null : vals.reduce<number>((s, v) => s + (v ?? 0), 0);
  };
  const daily = (p: number | null) => (p == null ? null : p / dim);
  const toMtd = (p: number | null) => (p == null ? null : (p / dim) * d);
  const na = (r: CgRow, why: string): CgRow => (r.actual == null || r.plan == null ? { ...r, note: r.note ?? why } : r);

  const cgDaily: CgRow[] = [],
    cgMtd: CgRow[] = [],
    cgYtd: CgRow[] = [],
    bgDaily: CgRow[] = [],
    bgMtd: CgRow[] = [];
  for (const s of CG_SITES) {
    const pCg = planMonth(['rtc', 'ptc'], s),
      pBg = opta?.barging?.[s]?.[m] ?? null; // barging: OPTA R3MMP, BUKAN tab Plan (belum revisi terbaru)
    cgDaily.push(na({ label: CG_LABEL[s], actual: at('cg', s), plan: daily(pCg) }, 'data tidak tersedia di sumber'));
    cgMtd.push(na({ label: CG_LABEL[s], actual: mtd('cg', s), plan: toMtd(pCg) }, 'data tidak tersedia di sumber'));
    cgYtd.push(na({ label: CG_LABEL[s], actual: at('cgCum', s), plan: ytdFromMonthly(opta?.cg?.[s], m, d, dim) }, ytdNote));
    bgDaily.push(na({ label: CG_LABEL[s], actual: at('barging', s), plan: daily(pBg) }, pBg == null ? bargNote : 'data tidak tersedia di sumber'));
    bgMtd.push(na({ label: CG_LABEL[s], actual: mtd('barging', s), plan: toMtd(pBg) }, pBg == null ? bargNote : 'data tidak tersedia di sumber'));
  }
  const hDaily: CgRow[] = [],
    hMtd: CgRow[] = [];
  for (const h of ['BUMA', 'MTL']) {
    const p = planMonth(['hauling'], h);
    hDaily.push(na({ label: h, actual: at('hauling', h), plan: daily(p) }, 'data tidak tersedia di sumber'));
    hMtd.push(na({ label: h, actual: mtd('hauling', h), plan: toMtd(p) }, 'data tidak tersedia di sumber'));
  }
  const mk = (no: number, title: string, unit: 'kton' | 'Mt', digits: number, rows: CgRow[]): CgBlock => ({ no, title, unit, digits, rows, total: total(rows) });
  const blocks = [
    mk(1, 'Coal Getting Daily', 'kton', 1, cgDaily),
    mk(2, 'Coal Getting MTD', 'kton', 0, cgMtd),
    mk(3, 'Coal Getting YTD', 'Mt', 2, cgYtd),
    mk(4, 'Coal Hauling Daily', 'kton', 1, hDaily),
    mk(5, 'Coal Hauling BinSua MTD', 'kton', 0, hMtd),
    mk(6, 'Coal Barging Daily', 'kton', 1, bgDaily),
    mk(7, 'Coal Barging MTD', 'kton', 0, bgMtd),
  ];
  for (const b of blocks)
    for (const r of b.rows) {
      if (r.actual == null || r.plan == null) issues.push(`${b.no}. ${b.title} ${r.label}: ${r.actual == null ? 'actual' : 'plan'} n/a (${r.note})`);
      else if (r.plan !== 0 && r.plan === r.actual) issues.push(`${b.no}. ${b.title} ${r.label}: plan sama persis dengan actual, cek sumber plan`);
    }
  return { cutoff, blocks, issues };
}

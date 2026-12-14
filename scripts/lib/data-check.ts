// Pengecek DATA laporan WA: angka di laporan (buildReport) harus sama dengan kartu KPI dashboard (buildView).
//
// Kenapa kartu KPI sah sebagai pembanding? Kartu itu persis yang tampil di web (fungsi yang sama dipanggil
// src/App.tsx). Kalau angka WA = kartu KPI di semua tab, berarti WA = dashboard.
//
// Kenapa toleransi 500 ton? Laporan WA menampilkan kton yang dibulatkan; selisih < 0,5 kton tidak
// mengubah angka yang tampil. Selisih di atas itu bisa mengubah angka -> ❌.
import { FLOAT_STOCK } from '../../src/vendor/dashboard/config.js';
import { SITES, buildView, type DesignData, type KpiGroup, type Site, type Tab } from '../../src/vendor/dashboard/model.js';
import { buildReport, WA_LABEL, type Report } from '../../src/reports/site/metrics.js';
import type { Workbook } from '../../src/vendor/dashboard/types.js';

export const TOLERANCE_TON = 500;
export const TABS: Tab[] = ['ALL', 'LMO', 'BMO', 'BMO3', 'SMO', 'GMO'];

// ------------------------------------------------------------------ angka

/** Teks angka format Indonesia -> number. "6.401.234" -> 6401234, "−25.312" -> -25312, "0" -> 0. */
export function parseIdNumber(text: string): number {
  const t = String(text).trim();
  if (!/^[−-]?\d{1,3}(?:\.\d{3})*(?:,\d+)?$/.test(t)) throw new Error(`Bukan angka format Indonesia: "${text}"`);
  const neg = t.startsWith('−') || t.startsWith('-');
  const n = Number(t.replace(/^[−-]/, '').replace(/\./g, '').replace(',', '.'));
  return neg ? -n : n;
}

/** Ton -> "6.401.234" / "−25.312" (bulat). */
export const fmtTon = (n: number) => {
  const r = Math.round(n);
  return (r < 0 ? '−' : '') + Math.abs(r).toLocaleString('id-ID');
};

// ------------------------------------------------------------------ bandingkan

export interface Row {
  site: string;
  metric: string;
  wa: number;
  dash: number;
  diff: number;
  ok: boolean;
  note?: string;
}

/** Satu baris tabel: ✅ bila |WA − dashboard| ≤ toleransi. */
export function compareRow(site: string, metric: string, wa: number, dash: number, tol = TOLERANCE_TON, note?: string): Row {
  const diff = wa - dash;
  return { site, metric, wa, dash, diff, ok: Math.abs(diff) <= tol, note };
}

/** Nilai kartu KPI (sudah di-parse) yang labelnya diawali `prefix`. Kartu pertama yang cocok dipakai. */
export function cardValue(kpis: KpiGroup[], prefix: string): number {
  for (const g of kpis) for (const c of g.cards) if (c.label.startsWith(prefix)) return parseIdNumber(c.value);
  throw new Error(`Kartu KPI "${prefix}…" tidak ditemukan`);
}

const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);

/** Baris-baris pembanding untuk satu tab dashboard. */
export function rowsForTab(r: Report, tab: Tab, kpis: KpiGroup[], tol = TOLERANCE_TON): Row[] {
  const rows: Row[] = [];
  const add = (metric: string, wa: number, prefix: string, note?: string) => rows.push(compareRow(tab === 'ALL' ? 'All Site' : WA_LABEL[tab], metric, wa, cardValue(kpis, prefix), tol, note));
  const list: Site[] = tab === 'ALL' ? [...SITES] : [tab];
  const S = list.map((s) => r.sites[s]);
  const romNote = S.some((x) => !x.rom) ? `WA: "tanpa Pit ROM" (${S.filter((x) => !x.rom).map((x) => x.label).join(', ')}) dihitung 0` : undefined;

  add('Outlook CG', sum(S.map((x) => x.cg.full)), 'Coal getting 2026');
  add('Adjusted barging', sum(S.map((x) => x.barging.adjusted)), 'Adjusted barging 2026');
  if (tab === 'ALL') add('Adjusted shipment', sum(S.map((x) => x.barging.shipment)), 'Adjusted shipment 2026', 'barging + floating stock');

  const bmo = tab === 'BMO' ? r.sites.BMO.split : undefined;
  if (bmo) {
    add('Stock CPP BMO (hari akhir barging)', bmo.bmo.close.value, 'Stock CPP BMO');
    add('Stock Suaran (hari akhir barging)', bmo.suaran.close.value, 'Stock Suaran · ');
    rows.push(
      compareRow(WA_LABEL.BMO, 'Stock CPP gabungan (BMO + Suaran)', r.sites.BMO.cpp.close.value, cardValue(kpis, 'Stock CPP BMO') + cardValue(kpis, 'Stock Suaran · '), tol, 'dashboard = kartu CPP BMO + kartu Suaran'),
    );
  } else add('Stock CPP (hari akhir barging)', sum(S.map((x) => x.cpp.close.value)), 'Stock CPP · ');
  add('Stock Pit ROM (hari akhir barging)', sum(S.map((x) => x.rom?.close.value ?? 0)), 'Stock Pit ROM · ', romNote);
  return rows;
}

/**
 * Jalankan seluruh pembandingan. buildReport dan buildView memakai state modul (setContext), jadi
 * dipanggil BERURUTAN (await tidak dipakai di sini), satu tab per satu.
 */
export function runDataCheck(wb: Workbook, D: DesignData, cutoff: string, floatingShipment: number, tol = TOLERANCE_TON): { report: Report; rows: Row[] } {
  const report = buildReport(wb, D, cutoff);
  const rows: Row[] = [];
  for (const tab of TABS) rows.push(...rowsForTab(report, tab, buildView(D, cutoff, tab, floatingShipment).v.kpis, tol));
  return { report, rows };
}

/** Tabel untuk terminal. */
export function formatTable(rows: Row[]): string {
  const head = ['site', 'metrik', 'WA (ton)', 'dashboard (ton)', 'selisih', ''];
  const body = rows.map((r) => [r.site, r.metric, fmtTon(r.wa), fmtTon(r.dash), (r.diff > 0.5 ? '+' : '') + fmtTon(r.diff), r.ok ? '✅' : '❌']);
  const w = head.map((h, i) => Math.max(h.length, ...body.map((b) => b[i].length)));
  const right = [false, false, true, true, true, false];
  const line = (cells: string[]) => cells.map((c, i) => (right[i] ? c.padStart(w[i]) : c.padEnd(w[i]))).join(' | ').trimEnd();
  const L = [line(head), w.map((x) => '-'.repeat(x)).join('-|-'), ...body.map(line)];
  const notes = rows.filter((r) => r.note).map((r) => `  * ${r.site} · ${r.metric}: ${r.note}`);
  const bad = rows.filter((r) => !r.ok).length;
  return [...L, ...(notes.length ? ['', 'Catatan:', ...notes] : []), '', `Ringkasan: ${rows.length - bad}/${rows.length} baris cocok (toleransi ${fmtTon(TOLERANCE_TON)} t), ${bad} ❌.`].join('\n');
}

// ------------------------------------------------------------------ daftar cek manual (--manual)

/** Grid sheet: baris × kolom nilai mentah (angka/teks/serial tanggal Excel). */
export type Grid = unknown[][];

const norm = (v: unknown) => String(v ?? '').replace(/\s+/g, '').toLowerCase();
/** Kolom 0-based -> huruf ("0" -> A, 56 -> BE). */
export function colLetter(col: number): string {
  let s = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
/** Nilai sel tanggal -> ISO. Angka = serial Excel; teks "21-Nov-26" juga diterima. */
function cellIso(v: unknown): string | null {
  if (typeof v === 'number' && v > 40000 && v < 60000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'string' && /^\d{1,2}-\w{3}-\d{2}$/.test(v.trim())) {
    const d = new Date(v.trim().replace(/-(\d{2})$/, '-20$1') + ' UTC');
    return isNaN(+d) ? null : d.toISOString().slice(0, 10);
  }
  return null;
}
/** Baris (0-based) label `row` di bawah judul section `section` (kolom A), atau -1. */
export function findRow(grid: Grid, section: string, row: string): number {
  const start = grid.findIndex((r) => norm(r?.[0]) === norm(section));
  if (start < 0) return -1;
  for (let i = start + 1; i < grid.length && norm(grid[i]?.[0]) !== ''; i++) if (norm(grid[i][0]) === norm(row)) return i;
  return -1;
}
/** Kolom (0-based) tanggal `iso` di baris header (≤ 15 baris pertama), atau -1. */
export function findDateCol(grid: Grid, iso: string): number {
  for (let r = 0; r < Math.min(15, grid.length); r++) {
    const c = (grid[r] || []).findIndex((v, i) => i >= 2 && cellIso(v) === iso);
    if (c >= 0) return c;
  }
  return -1;
}
const num = (v: unknown) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0);
const at = (r: number, c: number) => (r >= 0 && c >= 0 ? `${colLetter(c)}${r + 1}` : '(tidak ketemu)');

export interface ManualItem {
  no: number;
  what: string;
  where: string;
  bot: string;
  sheet?: string;
}

/** 5 angka untuk dicek manual ke Google Sheet bersama mentor (Lapis B di PENJELASAN.md 4.2). */
export function manualList(r: Report, skenario: Grid, cutoff: string): ManualItem[] {
  const col = findDateCol(skenario, cutoff);
  const out: ManualItem[] = [];

  // 1) Stock CPP opening LMO = posisi akhir hari cutoff.
  const rCpp = findRow(skenario, 'CPP Stock', 'LMO');
  out.push({
    no: 1,
    what: `Stock CPP opening LMO (posisi akhir ${cutoff})`,
    where: `Skenario 0 · baris "CPP Stock" → "LMO" · kolom tanggal ${cutoff} → sel ${at(rCpp, col)}`,
    bot: `${fmtTon(r.sites.LMO.cpp.open.value)} t`,
    sheet: rCpp >= 0 && col >= 0 ? `${fmtTon(num(skenario[rCpp][col]))} t (nilai sel di file yang sama)` : undefined,
  });

  // 2) YTD CG BMO 1&2 = kolom YTD + CG harian s.d. cutoff.
  const rCg = findRow(skenario, 'CG', 'BMO 1&2');
  const ytdSep = rCg >= 0 ? num(skenario[rCg][1]) : 0;
  const daily = rCg >= 0 && col >= 0 ? sum(skenario[rCg].slice(2, col + 1).map(num)) : 0;
  out.push({
    no: 2,
    what: `YTD CG BMO 1&2 s.d. ${cutoff}`,
    where: `Skenario 0 · baris "CG" → "BMO 1&2" · kolom B (YTD) ${at(rCg, 1)} + jumlah ${at(rCg, 2)}:${at(rCg, col)}`,
    bot: `${fmtTon(r.sites.BMO.cg.ytd)} t`,
    sheet: rCg >= 0 && col >= 0 ? `${fmtTon(ytdSep)} + ${fmtTon(daily)} = ${fmtTon(ytdSep + daily)} t` : undefined,
  });

  // 3) Kapasitas CPP BMO & Suaran.
  const rB = findRow(skenario, 'Capacity CPP', 'BMO'),
    rS = findRow(skenario, 'Capacity CPP', 'Suaran');
  const sp = r.sites.BMO.split;
  out.push({
    no: 3,
    what: 'Kapasitas CPP BMO dan Suaran',
    where: `Skenario 0 · baris "Capacity CPP" → "BMO" ${at(rB, 1)} dan "Suaran" ${at(rS, 1)}`,
    bot: sp ? `BMO ${fmtTon(sp.bmo.cap)} t · Suaran ${fmtTon(sp.suaran.cap)} t` : `(tanpa pemisahan) ${fmtTon(r.sites.BMO.cpp.cap)} t`,
    sheet: rB >= 0 && rS >= 0 ? `BMO ${fmtTon(num(skenario[rB][1]))} t · Suaran ${fmtTon(num(skenario[rS][1]))} t` : undefined,
  });

  // 4) Plan CG bulan cutoff GMO = RTC + PTC blok R3MMP sheet Plan.
  const m = r.sites.GMO.mtd;
  const mon = r.cutoff.toLocaleString('id-ID', { month: 'long', timeZone: 'UTC' });
  out.push({
    no: 4,
    what: `Plan CG ${mon} GMO (RTC + PTC)`,
    where: `sheet Plan · blok R3MMP · baris RTC "GMO" + PTC "GMO" · kolom ${mon}`,
    bot: m ? `${fmtTon(m.planMonth)} t (plan/hari ${fmtTon(m.planRate)} t · aktual MTD ${fmtTon(m.actual)} t)` : 'tidak tersedia (tidak ada data MTD)',
  });

  // 5) Floating stock per site (input manual di src/vendor/dashboard/config.ts).
  out.push({
    no: 5,
    what: `Floating stock per site (as of ${FLOAT_STOCK.asOf})`,
    where: 'src/vendor/dashboard/config.ts → FLOAT_STOCK (bukan dari Sheet; cocokkan dengan angka resmi dari mentor)',
    bot: SITES.map((s) => `${WA_LABEL[s]} ${fmtTon(r.sites[s].barging.floating)}`).join(' · ') + ` · total ${fmtTon(r.floatingTotal)} t`,
  });
  return out;
}

export function formatManual(items: ManualItem[]): string {
  return items
    .map((x) => [`${x.no}) ${x.what}`, `   lokasi : ${x.where}`, `   bot    : ${x.bot}`, ...(x.sheet ? [`   sheet  : ${x.sheet}`] : []), `   cek    : [ ] cocok   [ ] beda → catatan: ________`].join('\n'))
    .join('\n\n');
}

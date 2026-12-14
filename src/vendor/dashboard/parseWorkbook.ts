import * as XLSX from 'xlsx';
import type {
  DailyData,
  DailySection,
  DailySectionId,
  ParseIssue,
  PlanData,
  PlanMonth,
  PlanSection,
  PlanSectionId,
  Remark,
  RemarkStatus,
  Series,
  SiteKey,
  SiteRow,
  Workbook,
} from './types';
import { looksLikeSerial, serialToDate, serialToIso } from './excelDate.js';

type Cell = string | number | boolean | Date | null;
type Grid = Cell[][];

/** Error fatal: dashboard tidak bisa ditampilkan. Pesan sudah menyebut sheet/baris. */
export class ParseError extends Error {
  issues: ParseIssue[];
  constructor(issues: ParseIssue[]) {
    super(issues.map(formatIssue).join('\n'));
    this.name = 'ParseError';
    this.issues = issues;
  }
}

export function formatIssue(i: ParseIssue): string {
  return `[${i.sheet}${i.row ? ` baris ${i.row}` : ''}] ${i.message}`;
}

const SHEET_DAILY = 'Skenario 0';
const SHEET_PLAN = 'Plan';
const SHEET_REMARKS = 'remarks';

// Nama section dicocokkan setelah normalizeKey() (lowercase, spasi rapat), bukan nomor baris,
// supaya parser tetap jalan kalau baris di Excel bertambah atau bergeser.
const DAILY_SECTIONS: Record<string, DailySectionId> = {
  cg: 'cg',
  'hauling binsua': 'hauling',
  'cg cumulative': 'cgCum',
  'hauling binsua cumulative': 'haulingCum',
  barging: 'barging',
  'barging cumulative': 'bargingCum',
  'cpp stock': 'cppStock',
  ptr: 'ptr',
  rtc: 'rtc',
  ptc: 'ptc',
  'ptc + rtc': 'ptcRtc',
  'pit rom': 'pitRom',
  'capacity pit rom': 'capPitRom',
  'capacity cpp': 'capCpp',
};
const DAILY_OPTIONAL: DailySectionId[] = ['ptcRtc'];

const PLAN_SECTIONS: Record<string, PlanSectionId> = {
  'coal getting aktual': 'cgActual',
  'coal getting actual': 'cgActual',
  'coal barging actual': 'bargingActual',
  'coal barging aktual': 'bargingActual',
  ptr: 'ptr',
  'prorate ptr': 'proratePtr',
  rtc: 'rtc',
  'prorate rtc': 'prorateRtc',
  'coal hauling binsua': 'hauling',
  'prorate hauling': 'prorateHauling',
  ptc: 'ptc',
  'prorate ptc': 'proratePtc',
  barging: 'barging',
  'prorate barging': 'prorateBarging',
  'stock on barge': 'stockOnBarge',
};
/** Header grup (tanpa data) — blok sesudahnya ditandai r3mmp. */
const PLAN_GROUP = 'r3mmp';

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_NAMES_ID = ['jan', 'feb', 'mar', 'apr', 'mei', 'jun', 'jul', 'agu', 'sep', 'okt', 'nov', 'des'];
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---------------------------------------------------------------- helpers

/** Bersihkan label: decode `&amp;`, rapatkan spasi, trim (`"BMO3 "` -> `"BMO3"`). */
export function cleanLabel(v: Cell | undefined): string {
  if (v == null) return '';
  return String(v)
    .replace(/&amp;/gi, '&')
    .replace(/ /g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeKey(label: string): string {
  return label.toLowerCase().replace(/\s*\+\s*/g, ' + ');
}

/** `BMO 1&2` dan `BMO` dianggap site yang sama untuk filter. */
export function toSiteKey(label: string): SiteKey | null {
  const k = label.toUpperCase().replace(/\s+/g, '');
  if (k === 'LMO') return 'LMO';
  if (k === 'BMO' || k === 'BMO1&2' || k === 'BMO1-2' || k === 'BMO1,2') return 'BMO';
  if (k === 'BMO3') return 'BMO3';
  if (k === 'SMO') return 'SMO';
  if (k === 'GMO') return 'GMO';
  if (k === 'SUARAN') return 'Suaran';
  if (k === 'BUMA') return 'BUMA';
  if (k === 'MTL') return 'MTL';
  return null;
}

/** Sel -> angka. Kosong/teks/error -> null (bukan 0, supaya garis chart putus). */
function toNum(v: Cell | undefined): number | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const s = v.trim().replace(/\s/g, '');
    if (!s || s.startsWith('#')) return null;
    const n = Number(s.replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function readGrid(wb: XLSX.WorkBook, name: string): Grid | null {
  const actual = wb.SheetNames.find((n) => n.trim().toLowerCase() === name.toLowerCase());
  if (!actual) return null;
  return XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[actual], { header: 1, raw: true, defval: null });
}

function pick(row: Cell[], cols: number[]): Series {
  return cols.map((c) => toNum(row[c]));
}

// ---------------------------------------------------------------- block scanner

interface RawBlock<Id extends string> {
  id: Id;
  label: string;
  excelRow: number;
  row: Cell[];
  group: string | null;
  sites: { label: string; excelRow: number; row: Cell[] }[];
}

/**
 * Deteksi section dari teks kolom A.
 * - Label yang cocok dengan daftar section = awal blok baru (baris itu sendiri boleh punya angka = total).
 * - Label lain di bawahnya = baris site milik blok aktif.
 * - Baris kosong = pemisah (dilewati).
 * - Label grup (mis. `R3MMP`) menandai blok-blok sesudahnya, tanpa data sendiri.
 * - Header blok variasi = nama section + akhiran nomor (`Hauling BinSua (2)`, `Coal Hauling Binsua 2`):
 *   blok coretan/hitungan alternatif di file. Blok itu dan semua baris sesudahnya dilewati tanpa
 *   peringatan, sampai muncul section asli yang belum pernah dipakai. Tanpa ini barisnya
 *   (mis. "BMO") ikut tercampur ke section di atasnya (Capacity CPP).
 */
function variantBase(key: string): string | null {
  const m = /^(.*?)\s*(?:\(\d+\)|\d+)$/.exec(key);
  return m && m[1] ? m[1] : null;
}

function scanBlocks<Id extends string>(
  grid: Grid,
  startIdx: number,
  names: Record<string, Id>,
  groups: string[],
  sheet: string,
  warnings: ParseIssue[],
  firstBlock?: { id: Id; label: string },
): RawBlock<Id>[] {
  const blocks: RawBlock<Id>[] = [];
  let current: RawBlock<Id> | null = null;
  let group: string | null = null;
  let inVariant = false;

  if (firstBlock) {
    current = { ...firstBlock, excelRow: startIdx + 1, row: [], group, sites: [] };
    blocks.push(current);
    startIdx += 1;
  }

  for (let i = startIdx; i < grid.length; i++) {
    const row = grid[i] ?? [];
    const label = cleanLabel(row[0]);
    if (!label) continue;
    const key = normalizeKey(label);

    if (groups.includes(key)) {
      group = key;
      current = null;
      inVariant = false;
      continue;
    }

    const id = names[key];
    if (!id) {
      const base = variantBase(key);
      if (base && names[base]) {
        inVariant = true;
        current = null;
        continue;
      }
    }
    const isDuplicate = !!id && blocks.some((b) => b.id === id && b.group === group);
    if (inVariant) {
      if (!id || isDuplicate) continue; // masih di dalam blok variasi
      inVariant = false;
    }
    if (id) {
      if (isDuplicate) {
        warnings.push({ sheet, row: i + 1, message: `Section "${label}" muncul dua kali; yang dipakai yang pertama.` });
        current = null;
        continue;
      }
      current = { id, label, excelRow: i + 1, row, group, sites: [] };
      blocks.push(current);
      continue;
    }

    if (!current) {
      warnings.push({ sheet, row: i + 1, message: `Label "${label}" tidak berada di bawah section yang dikenal — dilewati.` });
      continue;
    }
    if (!toSiteKey(label)) {
      warnings.push({ sheet, row: i + 1, message: `Site "${label}" di section "${current.label}" tidak dikenal (tetap dimuat, tidak ikut filter site).` });
    }
    current.sites.push({ label, excelRow: i + 1, row });
  }
  return blocks;
}

// ---------------------------------------------------------------- Skenario 0

function parseDaily(grid: Grid, warnings: ParseIssue[]): DailyData {
  const sheet = SHEET_DAILY;

  // Header = baris pertama yang punya deretan serial tanggal mulai kolom C.
  // Kolom A = "CG", kolom B = "YTD Sep", kolom C dst = serial Excel (46294 = 29 Sep 2026).
  const headerIdx = grid.slice(0, 15).findIndex((r) => (r ?? []).slice(2).filter(looksLikeSerial).length >= 3);
  if (headerIdx < 0) {
    throw new ParseError([{ sheet, message: 'Baris header tanggal tidak ditemukan (kolom C dst harus berisi tanggal).' }]);
  }
  const header = grid[headerIdx];

  // Kolom tanggal = deretan serial berturut-turut mulai kolom C; berhenti di sel pertama yang bukan tanggal
  // (di file asli ada kolom kosong lalu "Total").
  const dateCols: number[] = [];
  for (let c = 2; c < header.length && looksLikeSerial(header[c]); c++) dateCols.push(c);
  const totalCol = header.findIndex((v, c) => c > dateCols[dateCols.length - 1] && cleanLabel(v).toLowerCase() === 'total');

  const serials = dateCols.map((c) => Math.round(header[c] as number));
  for (let k = 1; k < serials.length; k++) {
    if (serials[k] !== serials[k - 1] + 1) {
      warnings.push({
        sheet,
        row: headerIdx + 1,
        message: `Tanggal tidak berurutan di kolom ${XLSX.utils.encode_col(dateCols[k])} (${serialToIso(serials[k - 1])} → ${serialToIso(serials[k])}).`,
      });
    }
  }

  const headLabel = cleanLabel(header[0]);
  const headId = DAILY_SECTIONS[normalizeKey(headLabel)];
  if (headId !== 'cg') {
    warnings.push({ sheet, row: headerIdx + 1, message: `Kolom A header berisi "${headLabel}", diharapkan "CG". Dianggap section CG.` });
  }

  // Baris header sekaligus section CG (angkanya = tanggal, jadi bukan nilai section).
  const blocks = scanBlocks(grid, headerIdx, DAILY_SECTIONS, [], sheet, warnings, { id: 'cg', label: headLabel || 'CG' });

  const toRow = (s: { label: string; excelRow: number; row: Cell[] }): SiteRow => ({
    label: s.label,
    site: toSiteKey(s.label),
    excelRow: s.excelRow,
    ytd: toNum(s.row[1]),
    values: pick(s.row, dateCols),
    total: totalCol >= 0 ? toNum(s.row[totalCol]) : null,
  });

  const sections: DailyData['sections'] = {};
  for (const b of blocks) {
    const isHeader = b.id === 'cg' && b.row.length === 0;
    const values = isHeader ? dateCols.map(() => null) : pick(b.row, dateCols);
    const sec: DailySection = {
      id: b.id,
      label: b.label,
      excelRow: b.excelRow,
      ytd: isHeader ? null : toNum(b.row[1]),
      values,
      hasOwnValues: values.some((v) => v != null),
      total: !isHeader && totalCol >= 0 ? toNum(b.row[totalCol]) : null,
      rows: b.sites.map(toRow),
    };
    if (sec.rows.length === 0 && !DAILY_OPTIONAL.includes(b.id)) {
      warnings.push({ sheet, row: b.excelRow, message: `Section "${b.label}" tidak punya baris site.` });
    }
    sections[b.id] = sec;
  }

  const missing = (Object.values(DAILY_SECTIONS) as DailySectionId[]).filter(
    (id, i, arr) => arr.indexOf(id) === i && !sections[id] && !DAILY_OPTIONAL.includes(id),
  );
  for (const id of missing) {
    const label = Object.keys(DAILY_SECTIONS).find((k) => DAILY_SECTIONS[k] === id);
    warnings.push({ sheet, message: `Section "${label}" tidak ditemukan di kolom A.` });
  }

  return { serials, dates: serials.map(serialToIso), sections };
}

// ---------------------------------------------------------------- Plan

function monthOf(v: Cell | undefined): number | null {
  // Jan–Sep disimpan sebagai serial Excel (46023 = Jan 2026), Oct–Dec sebagai teks.
  if (looksLikeSerial(v)) return serialToDate(v).getUTCMonth();
  const s = cleanLabel(v).toLowerCase().slice(0, 3);
  const i = MONTH_NAMES.indexOf(s);
  return i >= 0 ? i : MONTH_NAMES_ID.indexOf(s) >= 0 ? MONTH_NAMES_ID.indexOf(s) : null;
}

function parsePlan(grid: Grid, warnings: ParseIssue[]): PlanData | null {
  const sheet = SHEET_PLAN;
  // Baris 1 (jumlah hari per bulan) diabaikan. Header bulan = baris yang punya >= 6 sel bulan.
  const headerIdx = grid.slice(0, 15).findIndex((r) => (r ?? []).slice(1).filter((v) => monthOf(v) != null).length >= 6);
  if (headerIdx < 0) {
    warnings.push({ sheet, message: 'Baris header bulan (Jan–Dec) tidak ditemukan — bagian Plan disembunyikan.' });
    return null;
  }
  const header = grid[headerIdx];

  const monthCols: number[] = [];
  const months: PlanMonth[] = [];
  for (let c = 1; c < header.length; c++) {
    const m = monthOf(header[c]);
    if (m == null) {
      if (monthCols.length) break;
      continue;
    }
    monthCols.push(c);
    const serial = looksLikeSerial(header[c]);
    months.push({ month: m, label: MONTH_LABELS[m], actual: serial, year: serial ? serialToDate(header[c] as number).getUTCFullYear() : null });
  }
  // Kolom total tidak punya header: kolom tepat sesudah bulan terakhir.
  const totalCol = monthCols[monthCols.length - 1] + 1;

  const blocks = scanBlocks(grid, headerIdx, PLAN_SECTIONS, [PLAN_GROUP], sheet, warnings);
  // Baris header ("Coal Getting Aktual" + bulan) juga awal blok pertama; scanBlocks sudah
  // menangkapnya karena labelnya ada di daftar — tapi angka di baris itu adalah tanggal, bukan data.
  const sections: PlanData['sections'] = {};
  for (const b of blocks) {
    const isHeaderRow = b.excelRow === headerIdx + 1;
    const values = isHeaderRow ? monthCols.map(() => null) : pick(b.row, monthCols);
    const sec: PlanSection = {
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
        total: toNum(s.row[totalCol]),
      })),
    };
    sections[b.id] = sec;
  }
  for (const id of ['cgActual', 'bargingActual'] as PlanSectionId[]) {
    if (!sections[id]) warnings.push({ sheet, message: `Blok "${id === 'cgActual' ? 'Coal Getting Aktual' : 'Coal Barging Actual'}" tidak ditemukan.` });
  }
  return { months, sections };
}

// ---------------------------------------------------------------- remarks

function statusKey(s: string): RemarkStatus {
  const k = s.toLowerCase();
  if (k.includes('done') || k.includes('selesai') || k.includes('close')) return 'done';
  if (k.includes('delay') || k.includes('terlambat')) return 'delay';
  if (k.includes('progress') || k.includes('open') || k.includes('ongoing')) return 'progress';
  return 'other';
}

function parseRemarks(grid: Grid, warnings: ParseIssue[]): Remark[] {
  const sheet = SHEET_REMARKS;
  const headerIdx = grid.slice(0, 10).findIndex((r) => (r ?? []).some((v) => cleanLabel(v).toLowerCase().startsWith('aktivitas')));
  if (headerIdx < 0) {
    warnings.push({ sheet, message: 'Header "Aktivitas/Issue" tidak ditemukan — tabel issue kosong.' });
    return [];
  }
  const header = grid[headerIdx].map((v) => cleanLabel(v).toLowerCase());
  const col = (prefix: string) => header.findIndex((h) => h.startsWith(prefix));
  const c = { site: col('site'), no: col('no'), act: col('aktivitas'), dic: col('dic'), status: col('status'), remarks: col('remark') };
  for (const [k, v] of Object.entries(c)) {
    if (v < 0) warnings.push({ sheet, row: headerIdx + 1, message: `Kolom "${k}" tidak ditemukan di header.` });
  }

  const out: Remark[] = [];
  // Kolom Site hanya diisi di baris pertama tiap grup -> forward fill ke baris-baris di bawahnya.
  let lastSite = '';
  for (let i = headerIdx + 1; i < grid.length; i++) {
    const row = grid[i] ?? [];
    const site = c.site >= 0 ? cleanLabel(row[c.site]) : '';
    if (site) lastSite = site;
    const activity = c.act >= 0 ? cleanLabel(row[c.act]) : '';
    if (!activity) continue; // baris nomor tanpa aktivitas = placeholder kosong
    const status = c.status >= 0 ? cleanLabel(row[c.status]) : '';
    const no = c.no >= 0 ? row[c.no] : null;
    out.push({
      site: lastSite,
      siteKey: toSiteKey(lastSite),
      no: typeof no === 'number' || typeof no === 'string' ? no : null,
      activity,
      dic: c.dic >= 0 ? cleanLabel(row[c.dic]) : '',
      status,
      statusKey: statusKey(status),
      remarks: c.remarks >= 0 ? cleanLabel(row[c.remarks]) : '',
      excelRow: i + 1,
    });
  }
  return out;
}

// ---------------------------------------------------------------- entry

export function parseWorkbook(data: ArrayBuffer): Workbook {
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(data, { type: 'array' });
  } catch (e) {
    throw new ParseError([{ sheet: '-', message: `File bukan xlsx yang valid: ${(e as Error).message}` }]);
  }

  const warnings: ParseIssue[] = [];
  const dailyGrid = readGrid(wb, SHEET_DAILY);
  if (!dailyGrid) {
    throw new ParseError([{ sheet: SHEET_DAILY, message: `Sheet "${SHEET_DAILY}" tidak ditemukan. Sheet yang ada: ${wb.SheetNames.join(', ')}.` }]);
  }
  const daily = parseDaily(dailyGrid, warnings);

  const planGrid = readGrid(wb, SHEET_PLAN);
  if (!planGrid) warnings.push({ sheet: SHEET_PLAN, message: 'Sheet tidak ditemukan — bagian Plan disembunyikan.' });
  const plan = planGrid ? parsePlan(planGrid, warnings) : null;

  const remarksGrid = readGrid(wb, SHEET_REMARKS);
  if (!remarksGrid) warnings.push({ sheet: SHEET_REMARKS, message: 'Sheet tidak ditemukan — tabel issue kosong.' });
  const remarks = remarksGrid ? parseRemarks(remarksGrid, warnings) : [];

  return { daily, plan, remarks, warnings };
}

/** Ringkasan untuk `console.table` saat dev. */
export function summarize(wb: Workbook) {
  const last = (s: Series) => {
    for (let i = s.length - 1; i >= 0; i--) if (s[i] != null) return s[i];
    return null;
  };
  const daily = Object.values(wb.daily.sections).map((s) => ({
    section: s!.label,
    row: s!.excelRow,
    sites: s!.rows.map((r) => r.label).join(', '),
    ownValues: s!.hasOwnValues,
    ytd: s!.ytd,
    lastValue: last(s!.values),
  }));
  const plan = wb.plan
    ? Object.values(wb.plan.sections).map((s) => ({
        section: s!.label,
        row: s!.excelRow,
        r3mmp: s!.r3mmp,
        sites: s!.rows.map((r) => r.label).join(', '),
        total: s!.total,
      }))
    : [];
  return {
    range: `${wb.daily.dates[0]} → ${wb.daily.dates[wb.daily.dates.length - 1]} (${wb.daily.dates.length} hari)`,
    daily,
    plan,
    planMonths: wb.plan?.months.map((m) => m.label).join(' '),
    remarks: wb.remarks.map((r) => ({ site: r.site, no: r.no, activity: r.activity, status: r.status })),
    warnings: wb.warnings,
  };
}

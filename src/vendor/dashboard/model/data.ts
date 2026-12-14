// Struktur data desain: workbook hasil parser -> DesignData, pemotongan aktual vs plan (cutoff),
// dan seri stock rentang penuh untuk chart.
import type { SiteRow, Workbook } from '../types.js';
import { DAY, SITES, type Site } from './base.js';
import { sum } from './numbers.js';

export type FlowKey = 'cg' | 'bg' | 'ptr' | 'haul' | 'haulBuma' | 'haulMtl';
export type StockKey = 'cpp' | 'rom' | 'cppBmo' | 'cppSuaran';

export interface SiteData {
  cg: number[];
  bg: number[];
  /** Stock: N+1 nilai, indeks 0 = kolom B (posisi awal), indeks i+1 = akhir hari i. */
  cpp: number[];
  rom: number[];
  ptr: number[] | null;
  ytdCg: number;
  ytdBg: number;
  cppCap: number;
  romCap: number;
  haul?: number[];
  haulYtd?: number;
  haulBuma?: number[];
  haulBumaYtd?: number;
  haulMtl?: number[];
  haulMtlYtd?: number;
  cppBmo?: number[];
  capBmo?: number;
  cppSuaran?: number[];
  capSuaran?: number;
  cgM?: number[];
  bgM?: number[];
}

export interface RemarkIn {
  site: string;
  no: string;
  activity: string;
  dic: string;
  status: string;
  remarks: string;
}

export interface DesignData {
  dates: Date[];
  sites: Record<Site, SiteData>;
  updated: string;
  file: string;
  sob: Record<string, number> | null;
  sobMonth: string;
  months: string[];
  remarks: RemarkIn[];
  act?: Record<Site, Partial<Record<FlowKey | StockKey, number[]>>>;
  actDates?: Date[];
  ytdBase?: Date;
  /** Data sebelum dipotong cutoff (untuk chart rentang penuh). */
  orig?: DesignData;
}

/** Cap waktu "Terakhir update" — format desain: `Minggu, 25 Okt 2026 · 21:18 WITA`. */
export function fmtStamp(ms: number): string {
  const d = new Date(ms),
    tz = 'Asia/Makassar';
  const day = d.toLocaleDateString('id-ID', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
  const time = d.toLocaleTimeString('id-ID', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).replace('.', ':');
  return `${day} · ${time} WITA`;
}

/** Workbook hasil parser -> struktur data desain (sel kosong = 0, seperti desain). */
export function toDesignData(wb: Workbook, fileName: string, lastModified: number): DesignData {
  const S = wb.daily.sections;
  const n = wb.daily.dates.length;
  const z = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const row = (id: keyof typeof S, site: string) => S[id]?.rows.find((r) => r.site === site);
  const daily = (r?: SiteRow) => Array.from({ length: n }, (_, i) => z(r?.values[i]));
  const stock = (r?: SiteRow) => [z(r?.ytd), ...daily(r)];
  const capOf = (id: 'capCpp' | 'capPitRom', site: string) => z(row(id, site)?.ytd);

  const sites = {} as Record<Site, SiteData>;
  for (const s of SITES) {
    const cg = row('cg', s),
      bg = row('barging', s),
      cppR = row('cppStock', s);
    if (!cg || !bg || !cppR) throw new Error(`data site ${s} tidak lengkap (CG/Barging/CPP Stock)`);
    const ptrR = row('ptr', s);
    const ptr = ptrR ? daily(ptrR) : null;
    let cpp = stock(cppR),
      cppCap = capOf('capCpp', s);
    const suaran = row('cppStock', 'Suaran');
    // CPP BMO 1&2 termasuk stockpile Suaran.
    if (s === 'BMO' && suaran) {
      const su = stock(suaran);
      cpp = cpp.map((v, k) => v + su[k]);
      cppCap += capOf('capCpp', 'Suaran');
    }
    sites[s] = {
      cg: daily(cg),
      bg: daily(bg),
      cpp,
      rom: stock(row('pitRom', s)),
      ptr: ptr && sum(ptr) > 0 ? ptr : null,
      ytdCg: z(cg.ytd),
      ytdBg: z((row('bargingCum', s) ?? bg).ytd),
      cppCap,
      romCap: capOf('capPitRom', s),
    };
  }
  const haul = row('hauling', 'BMO');
  if (haul) {
    Object.assign(sites.BMO, { haul: daily(haul), haulYtd: z(haul.ytd) });
    const bu = row('hauling', 'BUMA'),
      mt = row('hauling', 'MTL');
    if (bu) Object.assign(sites.BMO, { haulBuma: daily(bu), haulBumaYtd: z(bu.ytd) });
    if (mt) Object.assign(sites.BMO, { haulMtl: daily(mt), haulMtlYtd: z(mt.ytd) });
  }
  const cb = row('cppStock', 'BMO'),
    cs = row('cppStock', 'Suaran');
  if (cb) Object.assign(sites.BMO, { cppBmo: stock(cb), capBmo: capOf('capCpp', 'BMO') });
  if (cs) Object.assign(sites.BMO, { cppSuaran: stock(cs), capSuaran: capOf('capCpp', 'Suaran') });

  // Plan: aktual bulanan (kolom bulan berupa serial = Jan–Sep) & stock on barge.
  let sob: Record<string, number> | null = null,
    sobMonth = '';
  const months: string[] = [];
  const P = wb.plan;
  if (P) {
    const actualIdx = P.months.map((m, i) => (m.actual ? i : -1)).filter((i) => i >= 0);
    actualIdx.forEach((i) => months.push(`${P.months[i].year}-${String(P.months[i].month + 1).padStart(2, '0')}`));
    const monthly = (id: 'cgActual' | 'bargingActual', key: 'cgM' | 'bgM') =>
      P.sections[id]?.rows.forEach((r) => {
        if (r.site && r.site in sites && !sites[r.site as Site][key]) sites[r.site as Site][key] = actualIdx.map((i) => z(r.values[i]));
      });
    monthly('cgActual', 'cgM');
    monthly('bargingActual', 'bgM');
    const sb = P.sections.stockOnBarge;
    if (sb) {
      sob = {};
      let lastC = -1;
      for (const r of sb.rows) {
        let c = -1;
        r.values.forEach((v, j) => {
          if (v != null) c = j;
        });
        sob[r.label.toUpperCase()] = c >= 0 ? (r.values[c] as number) : 0;
        if (c >= 0) lastC = c;
      }
      const m = lastC >= 0 ? P.months[lastC] : null;
      if (m?.actual) sobMonth = `${m.year}-${String(m.month + 1).padStart(2, '0')}`;
    }
  }

  return {
    dates: wb.daily.dates.map((iso) => {
      const [y, m, d] = iso.split('-').map(Number);
      return new Date(Date.UTC(y, m - 1, d));
    }),
    sites,
    updated: fmtStamp(lastModified),
    file: fileName,
    sob,
    sobMonth,
    months,
    remarks: wb.remarks.map((r) => ({ site: r.site, no: r.no == null ? '' : String(r.no), activity: r.activity, dic: r.dic, status: r.status, remarks: r.remarks })),
  };
}

// ---------------------------------------------------------------- aktual vs plan

const FLOWS: FlowKey[] = ['cg', 'bg', 'ptr', 'haul', 'haulBuma', 'haulMtl'];
const STOCKS: StockKey[] = ['cpp', 'rom', 'cppBmo', 'cppSuaran'];

/** Kolom harian s.d. `until` (ISO) dipindah ke YTD aktual; sisanya Plan R3MMP. */
export function applyActual(D: DesignData, until: string): DesignData {
  if (!until || D.actDates) return D;
  const [y, m, dd] = until.split('-').map(Number),
    t = Date.UTC(y, m - 1, dd);
  let k = D.dates.findIndex((d) => d.getTime() > t);
  if (k < 0) k = D.dates.length;
  if (k <= 0 || k >= D.dates.length) return { ...D, orig: D };
  const s0 = (a?: number[] | null) => (a ? a.slice(0, k).reduce((x, v) => x + v, 0) : 0);
  const sites = {} as Record<Site, SiteData>,
    act = {} as NonNullable<DesignData['act']>;
  for (const s of SITES) {
    const S = D.sites[s],
      O: SiteData = { ...S };
    const R = S as unknown as Record<string, number[] | null | undefined>,
      W = O as unknown as Record<string, number[] | null | undefined>;
    FLOWS.forEach((key) => {
      if (R[key]) W[key] = R[key]!.slice(k);
    });
    STOCKS.forEach((key) => {
      if (R[key]) W[key] = R[key]!.slice(k);
    });
    O.ytdCg = (S.ytdCg || 0) + s0(S.cg);
    O.ytdBg = (S.ytdBg || 0) + s0(S.bg);
    if (S.haul) O.haulYtd = (S.haulYtd || 0) + s0(S.haul);
    if (S.haulBuma) O.haulBumaYtd = (S.haulBumaYtd || 0) + s0(S.haulBuma);
    if (S.haulMtl) O.haulMtlYtd = (S.haulMtlYtd || 0) + s0(S.haulMtl);
    if (O.ptr && !O.ptr.some((v) => v > 0)) O.ptr = null;
    sites[s] = O;
    act[s] = {};
    FLOWS.forEach((key) => {
      if (R[key]) act[s][key] = R[key]!.slice(0, k);
    });
    STOCKS.forEach((key) => {
      if (R[key]) act[s][key] = R[key]!.slice(1, k + 1);
    });
  }
  return { ...D, dates: D.dates.slice(k), sites, act, actDates: D.dates.slice(0, k), ytdBase: new Date(D.dates[0].getTime() - DAY), orig: D };
}

// ---------------------------------------------------------------- seri chart rentang penuh

/** Seri stock rentang penuh (posisi awal + semua hari) untuk chart; tidak terpengaruh cutoff. */
export function fullStockSeries(D: DesignData, site: Site | 'ALL', key: StockKey): { dates: string[]; values: number[] } {
  const base = D.orig || D;
  const list: readonly Site[] = site === 'ALL' ? SITES : [site];
  const len = base.dates.length + 1;
  const values = Array.from({ length: len }, (_, i) => list.reduce((a: number, s) => a + ((base.sites[s][key] as number[] | undefined)?.[i] || 0), 0));
  const first = new Date(base.dates[0].getTime() - DAY);
  const dates = [first, ...base.dates].map((d) => d.toISOString().slice(0, 10));
  return { dates, values };
}

export function capOf(D: DesignData, site: Site | 'ALL', key: StockKey): number {
  const list: readonly Site[] = site === 'ALL' ? SITES : [site];
  return list.reduce((a: number, s) => {
    const S = D.sites[s];
    return a + (key === 'cpp' ? S.cppCap : key === 'rom' ? S.romCap : key === 'cppBmo' ? S.capBmo || 0 : S.capSuaran || 0);
  }, 0);
}

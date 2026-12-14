// LANGKAH 2 dari 3: angka -> "laporan" per site (masih angka, belum kalimat).
//
// Semua rumus dashboard (aktual vs plan, adjusted barging, stock CPP/Pit ROM) TIDAK ditulis ulang:
// diambil dari `evaluateSites()` di src/vendor/dashboard/model.ts. File ini hanya menambah hitungan yang
// dashboard belum punya:
//   - kejar plan CG bulan berjalan (MTD): tertinggal/on track, kebutuhan kton/hari
//   - daftar stock negatif / melebihi kapasitas / menipis + saran tindakannya
import { FLOAT_STOCK } from '../../vendor/dashboard/config.js';
import { SITES, evaluateSites, type DesignData, type Eval, type Site } from '../../vendor/dashboard/model.js';
import type { Workbook } from '../../vendor/dashboard/types.js';
import { DAY, dm, groupRanges } from '../../lib/format.js';

/** Urutan site di teks WA (sesuai template). */
export const WA_SITES: Site[] = ['LMO', 'BMO', 'BMO3', 'SMO', 'GMO'];
export const WA_LABEL: Record<Site, string> = { LMO: 'LMO', BMO: 'BMO 1&2', BMO3: 'BMO3', SMO: 'SMO', GMO: 'GMO' };

/** Batas "stock menipis": CPP < 5 hari barging (sama dengan aturan dashboard), Suaran < 10% kapasitas. */
const LOW_DAYS = 5;
const LOW_SUARAN = 0.1;

export interface StockPoint {
  value: number;
  date: Date;
}
export interface StockInfo {
  open: StockPoint;
  /** Posisi pada hari terakhir barging site itu. */
  close: StockPoint;
  cap: number;
  /** Tidak berubah sepanjang periode plan. */
  flat: boolean;
}
export interface MtdInfo {
  month: number;
  remainingDays: number;
  planMonth: number;
  /** Plan per hari (prorate) = plan bulan / jumlah hari. */
  planRate: number;
  actual: number;
  actualRate: number;
  planMtd: number;
  /** actual − planMtd (positif = di atas plan). */
  gap: number;
  /** max(0, planMonth − actual) / sisa hari. 0 = plan bulan ini sudah tercapai. */
  required: number;
}
export interface Flag {
  label: string;
  start: Date;
  value: number;
  action?: string;
}
export interface SiteReport {
  site: Site;
  label: string;
  cg: { full: number; ytd: number; plan: number };
  barging: { plan: number; adjusted: number; cut: number; cutMonths: number[]; floating: number; shipment: number };
  cpp: StockInfo;
  /** Khusus BMO 1&2: CPP BMO & Suaran terpisah (cpp di atas = gabungan). */
  split?: { bmo: StockInfo; suaran: StockInfo };
  rom: StockInfo | null;
  mtd: MtdInfo | null;
  negative: Flag[];
  over: Flag[];
  low: string[];
}
export interface Report {
  /** Hari pertama plan (= "As of" & tanggal opening stock). */
  asOf: Date;
  /** Hari terakhir aktual (cutoff). */
  cutoff: Date;
  planEnd: Date;
  sites: Record<Site, SiteReport>;
  floatingTotal: number;
}

const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
const mean = (a: number[]) => {
  const w = a.filter((v) => v > 0);
  return w.length ? sum(w) / w.length : 0;
};

export function buildReport(wb: Workbook, D0: DesignData, cutoff: string): Report {
  const { D, E } = evaluateSites(D0, cutoff);
  const dates = D.dates;
  const N = dates.length;
  /** Tanggal titik stock k (0 = posisi awal = akhir hari cutoff). */
  const stockDate = (k: number) => (k === 0 ? new Date(dates[0].getTime() - DAY) : dates[k - 1]);
  const cutoffDate = D.actDates?.length ? D.actDates[D.actDates.length - 1] : new Date(dates[0].getTime() - DAY);

  const stockInfo = (vals: number[], cap: number, lb: number): StockInfo => ({
    open: { value: vals[0], date: dates[0] },
    close: { value: vals[lb + 1], date: dates[lb] },
    cap,
    flat: vals.every((v) => Math.abs(v - vals[0]) < 0.5),
  });
  const firstNeg = (label: string, vals: number[]): Flag | null => {
    const k = vals.findIndex((v) => v < 0);
    return k < 0 ? null : { label, start: stockDate(k), value: Math.min(...vals) };
  };
  const firstOver = (label: string, vals: number[], cap: number): Flag | null => {
    if (cap <= 0) return null;
    const k = vals.findIndex((v) => v > cap);
    return k < 0 ? null : { label, start: stockDate(k), value: Math.max(...vals) };
  };
  /** Indeks hari plan pada bulan `m` (dari tanggal `from`). */
  const daysOfMonth = (m: number, y: number) => dates.map((d, i) => (d.getUTCMonth() === m && d.getUTCFullYear() === y ? i : -1)).filter((i) => i >= 0);

  const sites = {} as Record<Site, SiteReport>;
  for (const s of SITES) {
    const e: Eval = E[s],
      S = e.S,
      d = e.d;
    const floating = FLOAT_STOCK.sites[s] || 0;
    const cut = e.full.adj - e.full.bg;
    const cutMonths = [...new Set(d.bg.map((v, i) => (d.adj[i] < v - 0.5 ? dates[i].getUTCMonth() : -1)).filter((m) => m >= 0))];

    const r: SiteReport = {
      site: s,
      label: WA_LABEL[s],
      cg: { full: e.full.cg, ytd: e.full.cg - e.q.cg, plan: e.q.cg },
      barging: { plan: e.full.bg, adjusted: e.full.adj, cut, cutMonths, floating, shipment: e.full.adj + floating },
      cpp: stockInfo(d.cpp, S.cppCap, e.lb),
      rom: d.ptr || S.romCap > 0 || d.rom.some((v) => Math.abs(v) > 0.5) ? stockInfo(d.rom, S.romCap, e.lb) : null,
      mtd: mtdInfo(wb, D, s),
      negative: [],
      over: [],
      low: [],
    };
    const isB = s === 'BMO' && S.cppBmo && S.cppSuaran;
    if (isB) r.split = { bmo: stockInfo(S.cppBmo!, S.capBmo || 0, e.lb), suaran: stockInfo(S.cppSuaran!, S.capSuaran || 0, e.lb) };

    // --- stock negatif
    const neg = isB ? [firstNeg('CPP BMO', S.cppBmo!), firstNeg('Suaran', S.cppSuaran!)] : [firstNeg(`CPP ${r.label}`, d.cpp)];
    if (d.ptr) neg.push(firstNeg(`Pit ROM ${r.label}`, d.rom));
    r.negative = neg.filter((x): x is Flag => !!x);

    // --- melebihi kapasitas + saran tindakan
    if (isB) {
      const o = firstOver('CPP BMO', S.cppBmo!, S.capBmo || 0);
      if (o) {
        const idx = daysOfMonth(o.start.getUTCMonth(), o.start.getUTCFullYear());
        const haul = mean(idx.map((i) => (S.haul || [])[i] || 0)),
          cg = mean(idx.map((i) => d.cg[i]));
        o.action = haul > 0 && cg > haul ? `naikkan hauling BinSua ${(haul / 1e3).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} → ≥ ${Math.round(cg / 1e3)} kton/hari` : 'percepat hauling BinSua ke Suaran';
        r.over.push(o);
      }
      const os = firstOver('Suaran', S.cppSuaran!, S.capSuaran || 0);
      if (os) r.over.push({ ...os, action: 'percepat barging dari Suaran' });
    } else {
      const o = firstOver(`CPP ${r.label}`, d.cpp, S.cppCap);
      if (o) r.over.push({ ...o, action: `percepat barging (puncak ${Math.round((o.value / S.cppCap) * 100)}% kap.)` });
    }
    if (d.ptr && S.romCap > 0) {
      const o = firstOver(`Pit ROM ${r.label}`, d.rom, S.romCap);
      if (o) {
        // Hari RTC (= CG) 0 sementara PTR tetap jalan -> Pit ROM naik.
        const stop = dates.filter((_, i) => d.cg[i] <= 0 && (d.ptr![i] || 0) > 0);
        o.action = stop.length ? `atur PTR/RTC ${groupRanges(stop).join(', ')}` : 'percepat RTC ke CPP';
        r.over.push(o);
      }
    }

    // --- stock menipis (bukan negatif)
    if (isB) {
      const su = r.split!.suaran;
      if (su.close.value >= 0 && su.cap > 0 && su.close.value < su.cap * LOW_SUARAN) r.low.push(`Suaran turun ke ${Math.round(su.close.value / 1e3).toLocaleString('id-ID')} kton (${dm(su.close.date)})`);
    } else if (!r.negative.some((f) => f.label.startsWith('CPP'))) {
      const last = dates[N - 1];
      const avg = mean(daysOfMonth(last.getUTCMonth(), last.getUTCFullYear()).map((i) => d.bg[i]));
      const v = r.cpp.close.value;
      if (v > 0 && avg > 0 && v / avg < LOW_DAYS)
        r.low.push(`CPP ${r.label} turun ke ${Math.round(v / 1e3).toLocaleString('id-ID')} kton (±${(v / avg).toLocaleString('id-ID', { maximumFractionDigits: 1 })} hari barging)`);
    }
    sites[s] = r;
  }
  return {
    asOf: dates[0],
    cutoff: cutoffDate,
    planEnd: dates[N - 1],
    sites,
    floatingTotal: sum(SITES.map((s) => FLOAT_STOCK.sites[s] || 0)),
  };
}

/**
 * Kejar plan CG bulan cutoff. Plan CG bulanan = RTC + PTC di blok R3MMP sheet Plan
 * (LMO/BMO/SMO lewat RTC, GMO/BMO3 lewat PTC; LMO punya keduanya). Aktual MTD = jumlah CG harian
 * aktual (kolom s.d. cutoff di Skenario 0) pada bulan itu.
 */
function mtdInfo(wb: Workbook, D: DesignData, s: Site): MtdInfo | null {
  const act = D.act?.[s]?.cg,
    actDates = D.actDates;
  if (!wb.plan || !act || !actDates?.length) return null;
  const cut = actDates[actDates.length - 1];
  const m = cut.getUTCMonth(),
    y = cut.getUTCFullYear();
  const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const day = cut.getUTCDate();
  const remainingDays = dim - day;
  if (remainingDays <= 0) return null;
  const mi = wb.plan.months.findIndex((x) => x.month === m && !x.actual);
  if (mi < 0) return null;
  const planOf = (id: 'rtc' | 'ptc') => wb.plan!.sections[id]?.rows.find((r) => r.site === s)?.values[mi] || 0;
  const planMonth = planOf('rtc') + planOf('ptc');
  if (planMonth <= 0) return null;
  const inMonth = actDates.map((d, i) => (d.getUTCMonth() === m && d.getUTCFullYear() === y ? i : -1)).filter((i) => i >= 0);
  if (!inMonth.length || actDates[inMonth[0]].getUTCDate() !== 1) return null; // data aktual tidak mulai tgl 1
  const actual = sum(inMonth.map((i) => act[i] || 0));
  const planRate = planMonth / dim,
    planMtd = planRate * day;
  return { month: m, remainingDays, planMonth, planRate, actual, actualRate: actual / day, planMtd, gap: actual - planMtd, required: Math.max(0, planMonth - actual) / remainingDays };
}

// Remarks di bawah chart stock (port `stockChart()` desain; geometri digambar komponen).
import { LV, type Level, type Site } from './base.js';
import { dlab } from './context.js';
import type { StockKey } from './data.js';
import { fmt, pct } from './numbers.js';

interface Remark extends Level {
  text: string;
}

export interface StockChartModel {
  title: string;
  color: string;
  cap: number;
  capShown: boolean;
  remarks: Remark[];
  /** Kunci untuk mengambil seri stock rentang penuh (aktual + plan). */
  siteKey: Site | 'ALL';
  key: StockKey;
}

export function stockChart(title: string, vals: number[], cap: number, color: string, siteKey: Site | 'ALL', key: StockKey): StockChartModel {
  const n = vals.length;
  const dMax = Math.max(...vals),
    dMin = Math.min(...vals);
  const span0 = Math.max(dMax, 0) - Math.min(0, dMin);
  const capShown = cap > 0 && (cap <= span0 * 2.2 || dMax > cap);
  const overDays = vals.map((v, k) => ({ v, k })).filter((o) => cap > 0 && o.v > cap);
  const negDays = vals.map((v, k) => ({ v, k })).filter((o) => o.v < 0);
  const peak = Math.max(...vals),
    low = Math.min(...vals);
  const remarks: Remark[] = [];
  if (cap === 0 && peak === 0 && low === 0) remarks.push({ ...LV.info, text: 'Tidak ada stock & kapasitas Pit ROM — site memakai skema PTC (langsung ke CPP).' });
  if (overDays.length) {
    const pk = overDays.reduce((a, b) => (b.v > a.v ? b : a));
    remarks.push({ ...LV.crit, text: `Melebihi kapasitas ${fmt(cap)} t selama ${overDays.length} hari (${dlab(overDays[0].k)} – ${dlab(overDays[overDays.length - 1].k)}); puncak ${fmt(pk.v)} t = ${pct(pk.v, cap)} kapasitas pada ${dlab(pk.k)}.` });
  }
  if (negDays.length) remarks.push({ ...LV.crit, text: `Stock negatif mulai ${dlab(negDays[0].k)}; terendah ${fmt(low)} t. Stock fisik tidak mencukupi rencana.` });
  if (!overDays.length && !negDays.length && cap > 0) remarks.push({ ...LV.ok, text: `Dalam batas kapasitas ${fmt(cap)} t; utilisasi puncak ${pct(peak, cap)}, akhir periode ${pct(vals[n - 1], cap)}.` });
  if (!negDays.length && low >= 0 && cap > 0 && peak !== low && low < cap * 0.05) remarks.push({ ...LV.warn, text: `Hampir habis: titik terendah ${fmt(low)} t (${pct(low, cap)} kapasitas) pada ${dlab(vals.indexOf(low))}.` });
  if (cap > 0 && !capShown) remarks.push({ ...LV.info, text: `Garis kapasitas (${fmt(cap)} t) tidak ditampilkan agar skala proporsional — stock maksimal hanya ${pct(Math.max(peak, 0), cap)} kapasitas.` });
  if (cap > 0 && peak === low) remarks.push({ ...LV.info, text: `Stock tidak bergerak (${fmt(peak)} t) sepanjang periode plan.` });
  return { title, color, cap, capShown, remarks, siteKey, key };
}

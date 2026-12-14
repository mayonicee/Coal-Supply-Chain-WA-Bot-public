// Konteks periode plan yang sedang dihitung (tanggal, segmen bulan, tanggal aktual).
//
// PENTING: ini state modul yang diisi `setContext()` di awal buildView / evaluateSites, lalu dibaca
// modul lain (simulate, issues, kpi, table, stockChart). Variabel di bawah HANYA boleh diubah dari
// file ini; modul lain mengimpornya sebagai live binding ESM (`import { N } from './context.js'`),
// jadi selalu melihat nilai terbaru. Jangan menyalin nilainya ke konstanta modul lain di tingkat atas.
import { DAY, MON, MONL } from './base.js';
import type { DesignData } from './data.js';

export interface Seg {
  key: number;
  m: number;
  y: number;
  a: number;
  b: number;
  label: string;
}
export let N = 94,
  DATES: Date[] = [],
  SEGS: Seg[] = [],
  ACT_DATES: Date[] = [],
  YTD_BASE: Date = new Date();

export function setContext(D: DesignData) {
  DATES = D.dates;
  N = DATES.length;
  SEGS = [];
  ACT_DATES = D.actDates || [];
  YTD_BASE = D.ytdBase || new Date(DATES[0].getTime() - DAY);
  DATES.forEach((d, i) => {
    const key = d.getUTCFullYear() * 12 + d.getUTCMonth(),
      last = SEGS[SEGS.length - 1];
    if (last && last.key === key) last.b = i + 1;
    else SEGS.push({ key, m: d.getUTCMonth(), y: d.getUTCFullYear(), a: i, b: i + 1, label: '' });
  });
  SEGS.forEach((g) => {
    const first = DATES[g.a].getUTCDate(),
      lastD = DATES[g.b - 1].getUTCDate();
    const dim = new Date(Date.UTC(g.y, g.m + 1, 0)).getUTCDate();
    g.label = first === 1 && lastD === dim ? MONL[g.m] : `${first}–${lastD} ${MON[g.m]}`;
  });
}
export function lab(d: Date) {
  return d.getUTCDate() + ' ' + MON[d.getUTCMonth()];
}
export function dayLab(i: number) {
  return lab(DATES[i]);
}
/** Label titik stock k (0 = posisi awal = sehari sebelum DATES[0]). */
export function dlab(k: number) {
  return k === 0 ? lab(new Date(DATES[0].getTime() - DAY)) : dayLab(k - 1);
}

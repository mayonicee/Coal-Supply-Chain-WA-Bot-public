// Template pesan CG (Coal Getting). Ubah kata/emoji di file ini saja; angka dari cg/metrics.ts.
import { DAY, dm, dmy, isoToDate, witaIso, witaStamp } from '../../lib/format.js';
import type { CgReport, CgRow } from './metrics.js';

/** Angka gaya Indonesia dengan minus "−"; null → "n/a". */
export function idNum(v: number | null, digits: number): string {
  if (v == null) return 'n/a';
  const s = Math.abs(v).toLocaleString('id-ID', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return (v < 0 && Number(Math.abs(v).toFixed(digits)) !== 0 ? '−' : '') + s;
}
/** Achievement bulat: `153%`; plan 0/n/a → `n/a`. */
export const achv = (a: number | null, p: number | null) => (a == null || p == null || p === 0 ? 'n/a' : `${Math.round((a / p) * 100)}%`);

export interface CgTextInput {
  report: CgReport;
  now: number;
  syncStamp: string | null;
  dashboardUrl: string;
  sourceName: string;
}

/** Selisih hari antara kemarin (WITA) dan cutoff. 0 = data H-1 sudah masuk. */
export function lagDays(cutoff: string, now: number): number {
  return Math.round((isoToDate(witaIso(now, -1)).getTime() - isoToDate(cutoff).getTime()) / DAY);
}

export function cgText(i: CgTextInput): string {
  const r = i.report;
  const today = isoToDate(witaIso(i.now));
  const cut = isoToDate(r.cutoff);
  const lag = lagDays(r.cutoff, i.now);
  const pStart = new Date(cut.getTime() + DAY);
  const pEnd = new Date(Date.UTC(pStart.getUTCFullYear(), pStart.getUTCMonth() + 1, 0));
  const L = [
    `📊 *Monitoring Coal Supply Chain ${today.getUTCFullYear()} – All Site (As of ${dmy(today)})*`,
    `🗓️ _Aktual s.d. ${dm(cut)}${lag > 0 ? ` ⚠️ data H-1 belum masuk (${lag} hari)` : ''} · Plan R3MMP ${dm(pStart)}–${dm(pEnd)}_`,
    '📌 *BAGIAN 1 · ACHIEVEMENT PRODUKSI*',
  ];
  const scale = (v: number | null, unit: string) => (v == null ? null : unit === 'Mt' ? v / 1e6 : v / 1e3);
  const line = (x: CgRow, unit: string, digits: number) => `${idNum(scale(x.actual, unit), digits)}/${idNum(scale(x.plan, unit), digits)} · ${achv(x.actual, x.plan)}`;
  for (const b of r.blocks) {
    L.push(`*${b.no}. ${b.title}* _${b.unit}_`);
    for (const x of b.rows) L.push(`▪ ${x.label} ${line(x, b.unit, b.digits)}${x.actual == null || x.plan == null ? ` _(${x.note})_` : ''}`);
    L.push(`▪ *Total: ${line(b.total, b.unit, b.digits)}*`);
  }
  const sync = i.syncStamp ? `sync ${i.syncStamp}` : 'waktu sync tidak tersedia';
  L.push('', `🔗 Dashboard: ${i.dashboardUrl}`, `📁 _Sumber: ${i.sourceName} · data s.d. ${dm(cut)} · ${sync} · dihitung ${witaStamp(i.now)}_`);
  return L.join('\n');
}

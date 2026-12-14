// Baris task ClickUp di laporan CS (task diambil oleh ./view.ts).
// File ini hanya memilah & memberi ikon; tidak memanggil API.
import { dm } from '../../lib/format.js';

/** Bentuk task hasil ./view.ts (field yang dipakai saja). */
export interface WaTask {
  name: string;
  status: string;
  site: string;
  dic: string;
  due: number | null;
}

export type TaskIcon = '⛔' | '⏳' | '🗓️';

/** ⛔ status Late atau due date sudah lewat · ⏳ status mengandung "progress" · 🗓️ lainnya (to do). */
export function taskIcon(t: WaTask, now: number): TaskIcon {
  const st = t.status.toLowerCase();
  if (st === 'late' || st.includes('overdue') || (t.due != null && t.due < now)) return '⛔';
  if (st.includes('progress')) return '⏳';
  return '🗓️';
}

const ORDER: TaskIcon[] = ['⛔', '⏳', '🗓️'];

/** "Site Operation" ClickUp -> label template: BMO1/BMO2 -> `BMO 1&2`; All/kosong -> tanpa label site. */
export function siteText(raw: string): string {
  const s = raw.toUpperCase().replace(/\s+/g, '');
  if (!s || s === 'ALL') return '';
  if (s === 'BMO' || s === 'BMO1' || s === 'BMO2' || s === 'BMO1&2') return 'BMO 1&2';
  return raw.trim();
}

/** Baris-baris Bagian 4, urut ⛔ → ⏳ → 🗓️ lalu due date terdekat. */
export function taskLines(tasks: WaTask[], now: number, max = 12): string[] {
  const rows = tasks
    .map((t) => ({ t, icon: taskIcon(t, now) }))
    .sort((a, b) => ORDER.indexOf(a.icon) - ORDER.indexOf(b.icon) || (a.t.due ?? Infinity) - (b.t.due ?? Infinity));
  const lines = rows.slice(0, max).map(({ t, icon }) => {
    const due = t.due != null ? `due ${dm(new Date(t.due + 8 * 3600e3))}` : 'tanpa due date';
    return [`${icon} ${t.name.trim()}`, siteText(t.site), t.dic || '', due].filter(Boolean).join(' · ');
  });
  if (rows.length > max) lines.push(`_+${rows.length - max} task lainnya, lihat dashboard_`);
  return lines;
}

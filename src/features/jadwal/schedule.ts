// Jadwal laporan terjadwal (WITA, UTC+8). Ubah jam di sini saja.
//   trial = Group Trial Karina (validasi), ops = Group Mining Operations Kemilau.
export type Report = 'CG' | 'CS';
export type Stage = 'trial' | 'ops';

// Menambah/mengurangi sesi: ubah daftar di bawah saja; LAST_SESSION, slot, parseSlot & cek ikut otomatis.
// Ingat sesuaikan crontab cron-job.org (jam pertama s.d. jam slot terakhir) — lihat `npm run wa:jadwal -- jadwal`.
export const SCHEDULE: Record<Report, Record<number, { trial: string; ops: string }>> = {
  CG: {
    1: { trial: '07:45', ops: '08:00' },
    2: { trial: '08:45', ops: '09:00' },
    3: { trial: '09:45', ops: '10:00' },
    4: { trial: '10:45', ops: '11:00' },
    5: { trial: '11:45', ops: '12:00' },
  },
  CS: {
    1: { trial: '11:15', ops: '11:30' },
    2: { trial: '12:15', ops: '12:30' },
    3: { trial: '13:15', ops: '13:30' },
    4: { trial: '14:15', ops: '14:30' },
    5: { trial: '15:15', ops: '15:30' },
  },
};
/** Nomor sesi 1..N (sama untuk CG & CS). */
export const SESSIONS: number[] = Object.keys(SCHEDULE.CG).map(Number).sort((a, b) => a - b);
export const LAST_SESSION = SESSIONS[SESSIONS.length - 1];

export interface Slot {
  report: Report;
  session: number;
  stage: Stage;
  time: string;
}

export function allSlots(): Slot[] {
  const out: Slot[] = [];
  for (const report of ['CG', 'CS'] as Report[])
    for (const s of SESSIONS)
      for (const stage of ['trial', 'ops'] as Stage[]) out.push({ report, session: s, stage, time: SCHEDULE[report][s][stage] });
  return out.sort((a, b) => a.time.localeCompare(b.time));
}

/** `cg-1-trial` → Slot. */
export function parseSlot(id: string): Slot | null {
  const m = /^(cg|cs)-(\d+)-(trial|ops)$/i.exec(id.trim());
  if (!m) return null;
  const report = m[1].toUpperCase() as Report,
    session = Number(m[2]),
    stage = m[3].toLowerCase() as Stage;
  if (!SCHEDULE[report][session]) return null;
  return { report, session, stage, time: SCHEDULE[report][session][stage] };
}

/** Menit WITA sejak 00:00. */
export function witaMinutes(now: number): number {
  const d = new Date(now + 8 * 3600e3);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/** Slot yang jamnya sudah lewat ≤ `windowMin` menit (untuk mode `slot=auto`, cron tiap 5–15 menit). */
export function dueSlots(now: number, windowMin = 14): Slot[] {
  const t = witaMinutes(now);
  return allSlots().filter((s) => {
    const [h, m] = s.time.split(':').map(Number);
    const diff = t - (h * 60 + m);
    return diff >= 0 && diff <= windowMin;
  });
}

/** Cek jadwal: tidak bentrok & ops setelah trial. */
export function checkSchedule(): string[] {
  const out: string[] = [];
  const seen = new Map<string, string>();
  for (const s of allSlots()) {
    const id = `${s.report} sesi ${s.session} ${s.stage}`;
    if (seen.has(s.time)) out.push(`Jadwal bentrok ${s.time}: ${seen.get(s.time)} & ${id}`);
    seen.set(s.time, id);
  }
  for (const r of ['CG', 'CS'] as Report[]) for (const s of SESSIONS) if (SCHEDULE[r][s].trial >= SCHEDULE[r][s].ops) out.push(`${r} sesi ${s}: trial harus sebelum ops`);
  return out;
}

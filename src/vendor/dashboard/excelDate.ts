// Excel menyimpan tanggal sebagai jumlah hari sejak 1899-12-30 (epoch ini sudah
// mengkompensasi bug "29 Feb 1900" milik Lotus/Excel). Semua hitungan pakai UTC
// supaya zona waktu browser tidak menggeser tanggal satu hari.
const EPOCH_UTC = Date.UTC(1899, 11, 30);
const DAY_MS = 86_400_000;

/** Serial Excel -> Date (tengah malam UTC). */
export function serialToDate(serial: number): Date {
  return new Date(EPOCH_UTC + Math.round(serial) * DAY_MS);
}

/** Serial Excel -> `YYYY-MM-DD`. */
export function serialToIso(serial: number): string {
  return serialToDate(serial).toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` -> serial Excel. */
export function isoToSerial(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - EPOCH_UTC) / DAY_MS);
}

/** Tanggal lokal hari ini sebagai `YYYY-MM-DD`, digeser `offsetDays`. */
export function todayIso(offsetDays = 0): string {
  const now = new Date();
  const local = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) + offsetDays * DAY_MS);
  return local.toISOString().slice(0, 10);
}

/** Heuristik: angka di header yang masuk akal sebagai tanggal (tahun 2000–2100). */
export function looksLikeSerial(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 36_000 && v < 73_000;
}

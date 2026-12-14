// Format angka & tanggal untuk teks WhatsApp (gaya Indonesia: koma desimal, titik ribuan, minus "−").
// Semua fungsi di sini "pure": input angka -> output teks. Gampang dites.

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const DAY = 864e5;

function num(v: number, digits: number): string {
  const s = Math.abs(v).toLocaleString('id-ID', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  // Hindari "−0" / "−0,0".
  const isZero = Number(Math.abs(v).toFixed(digits)) === 0;
  return (v < 0 && !isZero ? '−' : '') + s;
}

/** Ton -> `6,40` (juta ton, 2 desimal). Satuan "Mt" ditulis oleh pemanggil. */
export const mt = (t: number) => num(t / 1e6, 2);
/** Ton -> `302` (ribu ton, bulat). */
export const kt = (t: number) => num(t / 1e3, 0);
/** Ton -> `87,5` (ribu ton, 1 desimal). */
export const kt1 = (t: number) => num(t / 1e3, 1);
/** Ton/hari -> kton/hari; <5 kton pakai 2 desimal (mis. 1,57), selain itu 1 desimal (mis. 47,0). */
export const rateDigits = (tPerDay: number) => (Math.abs(tPerDay) < 5000 ? 2 : 1);
export const rate = (tPerDay: number, digits = rateDigits(tPerDay)) => num(tPerDay / 1e3, digits);
/** Persen bulat: `63%`. */
export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) + '%' : '–');

/** Tanggal UTC -> `22 Nov`. */
export const dm = (d: Date) => `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
/** Tanggal UTC -> `22 Nov 2026`. */
export const dmy = (d: Date) => `${dm(d)} ${d.getUTCFullYear()}`;
export const monShort = (m: number) => MON[m];

/** Rentang hari berurutan -> `25–26 Des`, `6 Des`, `30 Nov–2 Des`. */
export function dayRange(a: Date, b: Date): string {
  if (a.getTime() === b.getTime()) return dm(a);
  if (a.getUTCMonth() === b.getUTCMonth()) return `${a.getUTCDate()}–${dm(b)}`;
  return `${dm(a)}–${dm(b)}`;
}

/** Kelompokkan daftar tanggal (urut) menjadi rentang berurutan. */
export function groupRanges(dates: Date[]): string[] {
  const out: string[] = [];
  let start: Date | null = null,
    prev: Date | null = null;
  for (const d of dates) {
    if (start && prev && d.getTime() - prev.getTime() === DAY) {
      prev = d;
      continue;
    }
    if (start && prev) out.push(dayRange(start, prev));
    start = prev = d;
  }
  if (start && prev) out.push(dayRange(start, prev));
  return out;
}

/** Tanggal hari ini (WITA, UTC+8) sebagai ISO `YYYY-MM-DD`, digeser `offsetDays`. */
export function witaIso(now: number, offsetDays = 0): string {
  return new Date(now + 8 * 3600e3 + offsetDays * DAY).toISOString().slice(0, 10);
}
export const isoToDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

/** Jam WITA: `26 Nov 08:22 WITA`. */
export function witaStamp(ms: number): string {
  const d = new Date(ms + 8 * 3600e3);
  const hh = String(d.getUTCHours()).padStart(2, '0'),
    mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${dm(d)} ${hh}:${mm} WITA`;
}

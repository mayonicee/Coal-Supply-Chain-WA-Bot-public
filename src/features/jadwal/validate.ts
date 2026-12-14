// Validasi TEKS akhir sebelum boleh dikirim ke group Mining Operations Kemilau.
// Lapis kedua, independen dari perhitungan: teks dibaca ulang lalu dicek.
//   CG: 7 blok lengkap, tiap persen konsisten dengan angka yang tertulis, Total = jumlah site.
//   CS: 5 bagian lengkap.
//   Keduanya: As of = hari ini, n/a wajib berketerangan, baris Dashboard & Sumber benar.
import { dmy, isoToDate, witaIso } from '../../lib/format.js';

export type Kind = 'CG' | 'CS';

export const CG_BLOCKS = [
  '*1. Coal Getting Daily* _kton_',
  '*2. Coal Getting MTD* _kton_',
  '*3. Coal Getting YTD* _Mt_',
  '*4. Coal Hauling Daily* _kton_',
  '*5. Coal Hauling BinSua MTD* _kton_',
  '*6. Coal Barging Daily* _kton_',
  '*7. Coal Barging MTD* _kton_',
];
const CG_ROWS = [5, 5, 5, 2, 2, 5, 5];
export const CS_PARTS = ['*BAGIAN 1 · OUTLOOK COAL GETTING', '*BAGIAN 2 · OUTLOOK BARGING/SHIPMENT', '*BAGIAN 3 · OUTLOOK STOCK*', '*BAGIAN 4 · ISSUE*', '*BAGIAN 5 · CRITICAL ACTIVITY (CLICKUP)*'];

const NUM = '[−-]?[\\d.]+(?:,\\d+)?';
const ROW = new RegExp(`^▪ (\\*Total: )?.*?\\s?(${NUM})/(${NUM}) · (\\d+)%`);

/** `1.234,5` → angka + setengah satuan terakhir (batas pembulatan). */
export function parseId(s: string): { v: number; half: number } {
  const t = s.replace('−', '-');
  const dec = t.includes(',') ? t.split(',')[1].length : 0;
  return { v: Number(t.replace(/\./g, '').replace(',', '.')), half: 0.5 * 10 ** -dec };
}

function pctOk(a: { v: number; half: number }, p: { v: number; half: number }, shown: number): boolean {
  const lo = ((a.v - a.half) / (p.v + p.half)) * 100;
  const hi = ((a.v + a.half) / Math.max(p.v - p.half, 1e-9)) * 100;
  return Math.floor(lo) - 1 <= shown && shown <= Math.ceil(hi) + 1;
}

export function validateText(kind: Kind, text: string, now: number, dashboardUrl: string): string[] {
  const out: string[] = [];
  const lines = text.split('\n');
  if (!lines[0].includes(`(As of ${dmy(isoToDate(witaIso(now)))})*`)) out.push("Judul 'As of' bukan tanggal hari ini");
  if (!lines.includes(`🔗 Dashboard: ${dashboardUrl}`)) out.push('Baris Dashboard hilang/salah');
  if (!lines.some((l) => l.startsWith('📁 _Sumber:'))) out.push('Baris Sumber hilang');
  if (lines.some((l) => l.includes('waktu sync tidak tersedia'))) out.push('Waktu sync OPTA → Sheet tidak tersedia');
  for (const l of lines) if (l.includes('n/a') && !l.includes('_(') && !l.startsWith('_') && !l.includes('· n/a*')) out.push(`n/a tanpa keterangan: ${l}`);

  if (kind === 'CG') {
    CG_BLOCKS.forEach((h, bi) => {
      const at = lines.indexOf(h);
      if (at < 0) return void out.push(`Blok hilang: ${h}`);
      const site: { a: number; p: number }[] = [];
      let tot: { a: number; p: number; half: number } | null = null;
      for (const l of lines.slice(at + 1, at + 2 + CG_ROWS[bi])) {
        const m = l.match(ROW);
        if (!m) continue;
        const a = parseId(m[2]),
          p = parseId(m[3]);
        if (!pctOk(a, p, Number(m[4]))) out.push(`Persen tidak konsisten: ${l}`);
        if (m[1]) tot = { a: a.v, p: p.v, half: a.half };
        else site.push({ a: a.v, p: p.v });
      }
      if (tot && site.length === CG_ROWS[bi]) {
        const tol = tot.half * (site.length + 1) + 1e-9;
        const sa = site.reduce((s, x) => s + x.a, 0),
          sp = site.reduce((s, x) => s + x.p, 0);
        if (Math.abs(sa - tot.a) > tol || Math.abs(sp - tot.p) > tol) out.push(`Total ≠ jumlah site: ${h}`);
      }
    });
  } else {
    for (const p of CS_PARTS) if (!lines.some((l) => l.includes(p))) out.push(`Bagian hilang: ${p}`);
    if (lines.some((l) => l.includes('data ClickUp tidak bisa diambil'))) out.push('ClickUp tidak bisa diambil');
  }
  if (/data H-1 belum masuk/.test(lines[1] || '')) out.push('Data H-1 belum masuk (actual belum lengkap)');
  return out;
}

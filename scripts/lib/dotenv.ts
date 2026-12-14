// Pemuat .env sederhana untuk script terminal (Vercel membaca env-nya sendiri, tidak memakai file ini).
import { existsSync, readFileSync } from 'node:fs';

/** Baca teks .env. Komentar & baris kosong dilewati; tanda kutip pembungkus dibuang. */
export function parseDotenv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return out;
}

/** Muat .env ke process.env (nilai yang sudah ada tidak ditimpa). Diam bila file tidak ada. */
export function loadDotenv(file = '.env'): void {
  if (!existsSync(file)) return;
  for (const [k, v] of Object.entries(parseDotenv(readFileSync(file, 'utf8')))) if (!process.env[k]) process.env[k] = v;
}

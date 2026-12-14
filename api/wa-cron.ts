// api/wa-cron.ts — pemicu laporan terjadwal (Vercel function /api/wa-cron).
//
// Dipanggil layanan cron GRATIS dari luar (cron-job.org), karena Vercel Cron versi gratis hanya 1×/hari.
//   GET /api/wa-cron?slot=auto          → jalankan slot yang jamnya baru lewat (≤ 14 menit). Cron tiap 15 menit.
//   GET /api/wa-cron?slot=cg-1-trial    → jalankan satu slot tertentu (alternatif: 12 job terpisah).
//   Header wajib: Authorization: Bearer <CRON_SECRET>
//
// Aman dipanggil berkali-kali: setiap slot dikunci di Upstash (lihat src/features/jadwal/store.ts), jadi
// panggilan ganda / retry tidak membuat pesan terkirim dua kali.
// Selama WA_PROVIDER bukan "fonnte", semuanya DRY-RUN (tidak ada pesan terkirim).
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { getSender } from '../src/integrations/messaging/sender.js';
import { buildOne, liveSources } from '../src/features/jadwal/build.js';
import { runSlot, targetsFromEnv } from '../src/features/jadwal/flow.js';
import { dueSlots, parseSlot, type Slot } from '../src/features/jadwal/schedule.js';
import { getStore } from '../src/features/jadwal/store.js';

export function authorized(header: string | undefined, secret: string | undefined): boolean {
  if (!secret || secret.length < 16 || !header?.startsWith('Bearer ')) return false;
  const a = Buffer.from(header.slice(7)),
    b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

function reply(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const env = process.env;
  if (!authorized(req.headers.authorization, env.CRON_SECRET)) return reply(res, 401, { error: 'unauthorized' });
  const q = new URL(req.url || '/', 'http://x').searchParams.get('slot') || 'auto';
  const now = Date.now();
  let slots: Slot[];
  if (q === 'auto') slots = dueSlots(now);
  else {
    const s = parseSlot(q);
    if (!s) return reply(res, 400, { error: `slot tidak dikenal: ${q}` });
    slots = [s];
  }
  try {
    const store = getStore(env),
      sender = getSender(env),
      targets = targetsFromEnv(env),
      src = liveSources(env);
    const results: Record<string, string> = {};
    for (const s of slots) {
      const id = `${s.report.toLowerCase()}-${s.session}-${s.stage}`;
      results[id] = await runSlot({ ...s, now, store, sender, targets, build: () => buildOne(s.report, now, src, env), log: (l) => console.log(`[wa-cron] ${id} ${l}`) });
    }
    reply(res, 200, { mode: sender.name, store: store.name, results });
  } catch (e) {
    console.error('[wa-cron]', (e as Error).message);
    reply(res, 500, { error: (e as Error).message });
  }
}

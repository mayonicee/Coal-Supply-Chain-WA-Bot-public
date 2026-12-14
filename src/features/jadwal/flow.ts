// Alur laporan terjadwal: Trial Karina → validasi → Mining Operations Kemilau.
//
//   trial sesi N : susun laporan, validasi, kirim ke Trial Karina (walau belum lengkap),
//                  status ke chat pribadi Karina Chat Bot.
//   ops sesi N   : kalau laporan Trial sesi N VALID → kirim TEKS YANG SAMA ke Kemilau (maks 1×/hari/laporan).
//                  Kalau tidak valid → tahan, coba sesi berikutnya. Sesi terakhir (LAST_SESSION) masih tidak valid → tahan + eskalasi.
// CG & CS punya kunci sendiri-sendiri, jadi tidak saling memengaruhi.
// Group hanya menerima teks laporan; semua status hanya ke Karina Chat Bot.
import type { Sender } from '../../integrations/messaging/sender.js';
import { dm, isoToDate, witaIso, witaStamp } from '../../lib/format.js';
import type { Built } from './build.js';
import { LAST_SESSION, SCHEDULE, type Report, type Stage } from './schedule.js';
import type { Store } from './store.js';

const TTL = 3 * 86400; // status disimpan 3 hari

export interface Targets {
  trial: string;
  ops: string;
  admin: string;
}
export function targetsFromEnv(env: Record<string, string | undefined>): Targets {
  return { trial: (env.WA_TRIAL_GROUP || '').trim(), ops: (env.WA_OPS_GROUP || '').trim(), admin: (env.WA_ADMIN_CHAT || '').trim() };
}

export interface SlotInput {
  report: Report;
  session: number;
  stage: Stage;
  now: number;
  store: Store;
  sender: Sender;
  targets: Targets;
  build: () => Promise<Built>;
  /** Jalankan ulang walau slot ini sudah pernah jalan (tidak melewati kunci kirim Kemilau). */
  force?: boolean;
  log?: (s: string) => void;
}

export type SlotResult = 'valid' | 'invalid' | 'sent' | 'held' | 'skipped' | 'already-ran' | 'error';

interface TrialRecord {
  valid: boolean;
  text: string;
  hash: string;
  issues: string[];
}

/** Hash isi pesan tanpa jam "dihitung" → isi sama = hash sama. */
export async function contentHash(text: string): Promise<string> {
  const t = text.replace(/ · dihitung \d{1,2} \w{3} \d{2}:\d{2} WITA/, '');
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(buf)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

const bullets = (xs: string[], max = 8) => xs.slice(0, max).map((x) => `• ${x}`).join('\n') + (xs.length > max ? `\n• …${xs.length - max} lainnya` : '');

export async function runSlot(i: SlotInput): Promise<SlotResult> {
  const date = witaIso(i.now);
  const base = `wa:${date}:${i.report}`;
  const tag = `[${i.report} ${dm(isoToDate(date))} · Sesi ${i.session}/${LAST_SESSION} · ${i.stage === 'trial' ? 'TRIAL' : 'KEMILAU'}]`;
  const opsTime = (SCHEDULE[i.report] as Record<number, { ops: string }>)[i.session].ops;
  const log = i.log ?? (() => undefined);
  const admin = async (msg: string) => {
    log(`ADMIN ${msg.replace(/\n/g, ' | ')}`);
    if (!i.targets.admin) return;
    try {
      await i.sender.send(i.targets.admin, msg);
    } catch (e) {
      log(`gagal kirim status ke Karina Chat Bot: ${(e as Error).message}`);
    }
  };

  const runKey = `${base}:s${i.session}:${i.stage}:run`;
  if (i.force) await i.store.del(runKey);
  if (!(await i.store.setNX(runKey, witaStamp(i.now), TTL))) return 'already-ran';
  const opsKey = `${base}:ops`;

  // ---------------------------------------------------------------- TRIAL
  if (i.stage === 'trial') {
    if (await i.store.get(opsKey)) return 'skipped';
    let b: Built;
    try {
      b = await i.build();
    } catch (e) {
      await admin(`${tag} ❌ ERROR saat menyusun laporan: ${(e as Error).message}\nTidak ada yang dikirim ke grup.`);
      return 'error';
    }
    const hash = await contentHash(b.text);
    const valid = b.issues.length === 0;
    let note = '';
    if (!i.targets.trial) note = 'WA_TRIAL_GROUP kosong, laporan tidak dikirim.';
    else if (!(await i.store.setNX(`${base}:trialhash:${hash}`, '1', TTL))) note = 'Isi sama dengan laporan Trial sebelumnya hari ini, tidak dikirim ulang.';
    else
      try {
        await i.sender.send(i.targets.trial, b.text);
        note = 'Terkirim ke Trial Karina.';
      } catch (e) {
        await i.store.del(`${base}:trialhash:${hash}`);
        note = `Gagal kirim ke Trial Karina: ${(e as Error).message}`;
      }
    const rec: TrialRecord = { valid, text: b.text, hash, issues: b.issues };
    await i.store.set(`${base}:s${i.session}:trial`, JSON.stringify(rec), TTL);
    if (valid) await admin(`${tag} ✅ VALID. ${note}\nAkan dikirim ke Mining Operations Kemilau pukul ${opsTime} WITA.`);
    else
      await admin(
        `${tag} ⚠️ BELUM VALID. ${note}\nTIDAK dikirim ke Mining Operations Kemilau pukul ${opsTime}; ${i.session < LAST_SESSION ? 'dicoba lagi sesi berikutnya' : 'ini sesi terakhir'}.\n${bullets(b.issues)}`,
      );
    return valid ? 'valid' : 'invalid';
  }

  // ---------------------------------------------------------------- KEMILAU (ops)
  if (await i.store.get(opsKey)) return 'skipped';
  const raw = await i.store.get(`${base}:s${i.session}:trial`);
  const rec = raw ? (JSON.parse(raw) as TrialRecord) : null;
  let reason: string | null = null;
  if (!rec) reason = `laporan Trial sesi ${i.session} tidak ada (slot Trial tidak jalan/error)`;
  else if (!rec.valid) reason = `laporan Trial belum valid:\n${bullets(rec.issues)}`;
  else if (!i.targets.ops) reason = 'WA_OPS_GROUP belum diisi';
  if (!reason && rec) {
    if (!(await i.store.setNX(opsKey, `sending s${i.session}`, TTL))) return 'skipped';
    try {
      await i.sender.send(i.targets.ops, rec.text);
      await i.store.set(opsKey, `sent s${i.session} ${witaStamp(i.now)}`, TTL);
      await admin(`${tag} ✅ Terkirim ke Mining Operations Kemilau (${witaStamp(i.now)}), teks sama dengan Trial sesi ${i.session}. Sesi ${i.report} berikutnya hari ini dilewati.`);
      return 'sent';
    } catch (e) {
      await i.store.del(opsKey); // boleh dicoba lagi sesi berikutnya
      reason = `gagal kirim ke Mining Operations Kemilau: ${(e as Error).message}`;
    }
  }
  if (i.session < LAST_SESSION) await admin(`${tag} ⏸️ DITAHAN: ${reason}\nDicoba lagi sesi ${i.session + 1}.`);
  else await admin(`${tag} 🛑 DITAHAN SAMPAI SESI TERAKHIR. ${i.report} hari ini TIDAK dikirim ke Mining Operations Kemilau.\nKendala: ${reason}\nPerlu pengecekan manual.`);
  return 'held';
}

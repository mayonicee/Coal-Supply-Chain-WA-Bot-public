// Rules jadwal Apps Script (jalankanSlot_) vs bot TS (runSlot): satu hari penuh, 20 slot (5 sesi), berbagai skenario.
// Hasil tiap slot DAN semua pesan keluar (tujuan + teks, termasuk status ke admin) harus identik.
// Lalu uji ujung-ke-ujung jalankanJadwal() lewat trigger palsu dengan Fonnte palsu.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runSlot } from '../../src/features/jadwal/flow.js';
import { allSlots } from '../../src/features/jadwal/schedule.js';
import { MemoryStore } from '../../src/features/jadwal/store.js';
import { FIXTURE, METABASE, clickupTasks } from './data.mjs';
import { MockSpreadsheet, loadGas, mockFetch } from './gas-mock.mjs';

type Built = { text: string; issues: string[]; cutoff: string };
type Plan = (report: 'CG' | 'CS', session: number) => Built | Error;
const T = { trial: 'grup-trial', ops: 'grup-kemilau', admin: 'admin' };
const HARI = Date.UTC(2026, 11, 6, 16, 0); // 7 Des 2026 00:00 WITA
const jam = (hm: string) => HARI + (Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3))) * 60e3;
const ok = (r: string, s: number, extra = ''): Built => ({ text: `*Laporan ${r}* sesi ${s}${extra} · dihitung 7 Des 0${s}:45 WITA`, issues: [], cutoff: '2026-12-06' });
const bad = (r: string, s: number, ...issues: string[]): Built => ({ text: `*Laporan ${r}* sesi ${s} (kurang)`, issues, cutoff: '2026-12-05' });

const SKENARIO: Record<string, { plan: Plan; failOps?: number[]; targets?: typeof T }> = {
  'langsung valid sesi 1': { plan: (r, s) => ok(r, s) },
  'belum valid sesi 1, valid sesi 2': { plan: (r, s) => (s === 1 ? bad(r, s, 'Sync OPTA belum jalan hari ini') : ok(r, s)) },
  'tidak valid sampai sesi terakhir (eskalasi)': {
    plan: (r, s) => bad(r, s, ...Array.from({ length: 10 }, (_, k) => `masalah ${k + 1}`)),
  },
  'isi sama dengan trial sebelumnya': { plan: (r) => bad(r, 1, 'cutoff lama') }, // teks identik tiap sesi → trial tidak dikirim ulang
  'error menyusun laporan': { plan: (r, s) => (s === 2 ? new Error('Sheet tidak bisa dibuka') : bad(r, s, 'x')) },
  'gagal kirim ke Kemilau sesi 1, sesi 2 berhasil': { plan: (r, s) => ok(r, s), failOps: [1] },
  'tujuan belum diisi': { plan: (r, s) => ok(r, s), targets: { trial: '', ops: '', admin: '' } },
  'Kemilau belum diisi': { plan: (r, s) => ok(r, s), targets: { ...T, ops: '' } },
};

function senderFor(out: string[], failOps: number[], sesi: () => number, viaPromise: boolean) {
  const send = (to: string, text: string) => {
    if (to === T.ops && failOps.includes(sesi())) throw new Error('HTTP 500');
    out.push(`${to} ⇐ ${text}`);
  };
  return viaPromise ? { name: 'tes', send: async (to: string, text: string) => send(to, text) } : { name: 'tes', send };
}

for (const [nama, sk] of Object.entries(SKENARIO))
  test(`jadwal 20 slot · ${nama} · Apps Script = bot TS`, async () => {
    const targets = sk.targets ?? T;
    const failOps = sk.failOps ?? [];
    const slots = allSlots();
    assert.equal(slots.length, 20);

    // ---- bot TS
    const tsOut: string[] = [];
    const tsRes: string[] = [];
    const store = new MemoryStore();
    let cur = 0;
    const tsSender = senderFor(tsOut, failOps, () => cur, true);
    for (const s of slots) {
      cur = s.session;
      const r = await runSlot({
        ...s, now: jam(s.time), store, sender: tsSender as never, targets,
        build: async () => { const b = sk.plan(s.report, s.session); if (b instanceof Error) throw b; return b as never; },
      });
      tsRes.push(`${s.time} ${s.report}-${s.session}-${s.stage}: ${r}`);
    }

    // ---- Apps Script
    const gas = loadGas('versi-kode', { ss: new MockSpreadsheet(FIXTURE), now: HARI });
    const gsOut: string[] = [];
    const gsRes: string[] = [];
    const gsStore = gas.ctx.storeBaru_();
    const gsSender = senderFor(gsOut, failOps, () => cur, false);
    for (const s of gas.ctx.semuaSlot_()) {
      cur = s.session;
      const r = gas.ctx.jalankanSlot_({
        report: s.report, session: s.session, stage: s.stage, now: jam(s.time), store: gsStore, sender: gsSender, targets,
        build: () => { const b = sk.plan(s.report, s.session); if (b instanceof Error) throw b; return b; },
      });
      gsRes.push(`${s.time} ${s.report}-${s.session}-${s.stage}: ${r}`);
    }

    assert.deepEqual(gsRes, tsRes, 'hasil per slot');
    assert.deepEqual(gsOut, tsOut, 'pesan keluar');
    // Aturan inti: Kemilau maks 1×/hari/laporan, dan teks = teks Trial.
    for (const r of ['CG', 'CS']) assert.ok(gsOut.filter((m) => m.startsWith(`${T.ops} ⇐ *Laporan ${r}*`)).length <= 1);
  });

test('jadwal: hasil per skenario sesuai aturan (bukan cuma sama dengan TS)', async () => {
  const gas = loadGas('versi-kode', { ss: new MockSpreadsheet(FIXTURE), now: HARI });
  const run = (plan: Plan) => {
    const out: string[] = [];
    const store = gas.ctx.storeBaru_();
    gas.store.clear();
    const res = gas.ctx.semuaSlot_().map((s: { report: 'CG' | 'CS'; session: number; stage: string; time: string }) =>
      gas.ctx.jalankanSlot_({ ...s, now: jam(s.time), store, targets: T, sender: { name: 't', send: (to: string, x: string) => out.push(`${to} ⇐ ${x}`) }, build: () => plan(s.report, s.session) }),
    );
    return { res: res.join(' '), out };
  };
  // Hasil yang diharapkan diturunkan dari ATURAN, per slot urut jam (jadi tetap benar bila jumlah sesi berubah):
  // sebelum sesi valid pertama → trial invalid / ops held · sesi valid pertama → valid / sent · sesudahnya → skipped.
  const slots: { report: string; session: number; stage: string }[] = gas.ctx.semuaSlot_();
  assert.equal(slots.length, 20);
  const expect = (firstValid: number | null) =>
    slots
      .map((s) =>
        firstValid === null || s.session < firstValid ? (s.stage === 'trial' ? 'invalid' : 'held') : s.session === firstValid ? (s.stage === 'trial' ? 'valid' : 'sent') : 'skipped',
      )
      .join(' ');
  const a = run((r, s) => ok(r, s));
  assert.equal(a.res, expect(1));
  const b = run((r, s) => (s === 1 ? bad(r, s, 'x') : ok(r, s)));
  assert.equal(b.res, expect(2));
  assert.ok(b.out.some((m) => m.includes('⏸️ DITAHAN') && m.includes('Dicoba lagi sesi 2')));
  const c = run((r, s) => bad(r, s, 'x'));
  assert.equal(c.res, expect(null));
  assert.ok(c.out.some((m) => /Sesi 5\/5/.test(m) && m.includes('🛑 DITAHAN SAMPAI SESI TERAKHIR')), 'eskalasi di sesi 5');
  assert.equal(c.out.filter((m) => m.includes('🛑 DITAHAN SAMPAI SESI TERAKHIR')).length, 2);
  assert.ok(!c.out.some((m) => m.startsWith(T.ops)), 'tidak valid → tidak ada yang ke Kemilau');
});

for (const versi of ['versi-kode'])
test(`jalankanJadwal ujung-ke-ujung (${versi}): trigger tiap 5 menit sehari penuh, Fonnte palsu`, () => {
  // 'telegram' = Script Property lama yang tertinggal: Telegram sudah dihapus, jadi harus jatuh ke dry-run.
  for (const provider of ['fonnte', '', 'telegram'] as const) {
    const sent: { via: string; to: string; text: string }[] = [];
    const ss = new MockSpreadsheet(FIXTURE);
    const props: Record<string, string> = {
      WA_PROVIDER: provider, FONNTE_TOKEN: 'tok', TELEGRAM_BOT_TOKEN: 'tg',
      WA_TRIAL_GROUP: T.trial, WA_OPS_GROUP: T.ops, WA_ADMIN_CHAT: T.admin,
      METABASE_API_KEY: 'mb', ClickUp_API: 'cu',
    };
    const fetch = mockFetch({ metabase: METABASE, clickupTasks: clickupTasks(HARI), sent });
    let now = HARI;
    const gas = loadGas(versi, { ss, props, fetch, now: () => now });
    gas.ctx.pasangTrigger();
    assert.equal(gas.triggers.length, 1);
    gas.ctx.pasangTrigger(); // dipasang dua kali → tetap satu
    assert.equal(gas.triggers.length, 1);
    // trigger tiap 5 menit 07:00–16:00 WITA, melewati slot terakhir 15:30 (jam palsu di vm mengikuti variabel now)
    for (now = jam('07:00'); now <= jam('16:00'); now += 5 * 60e3) gas.ctx.jalankanJadwal();
    const runKeys = [...gas.store.keys()].filter((k) => k.endsWith(':run'));
    assert.equal(runKeys.length, 20, `20 slot jalan tepat sekali (${provider || 'dry-run'})`);
    if (provider !== 'fonnte') {
      assert.equal(sent.length, 0, 'dry-run tidak mengirim apa pun');
      const log = ss.getSheetByName('WA_Log')!.getDataRange().getValues();
      assert.ok(log.length > 1 && log.slice(1).every((r: unknown[]) => String(r[1]).startsWith('dry-run')));
      continue;
    }
    assert.ok(sent.every((m) => m.via === provider));
    const trial = sent.filter((m) => m.to === T.trial);
    assert.ok(trial.some((m) => /CG|Coal Getting/i.test(m.text)) && trial.length >= 2, 'laporan CG & CS ke Trial');
    assert.ok(sent.filter((m) => m.to === T.admin).length >= 2, 'status ke admin');
  }
});

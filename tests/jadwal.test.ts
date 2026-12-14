// Tes laporan terjadwal (CG & CS → Trial Karina → Mining Operations Kemilau). Tanpa internet:
// file xlsx bawaan, Metabase/ClickUp/Fonnte di-mock, pengiriman DRY-RUN.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { authorized } from '../api/wa-cron.js';
import { buildCg, ytdFromMonthly, type CgReport } from '../src/reports/cg/metrics.js';
import { cgText } from '../src/reports/cg/text.js';
import { toParentTasks, type CuTask } from '../src/integrations/clickup/view.js';
import { csText } from '../src/reports/cs/text.js';
import { loadWorkbook } from '../src/integrations/sheet.js';
import { R3MMP_BARG_SQL, R3MMP_SQL, fetchOptaPlan, monthOf, sqlRowsToMonthly } from '../src/integrations/metabase.js';
import { buildReport } from '../src/reports/site/metrics.js';
import { DryRunSender, FonnteSender, getSender } from '../src/integrations/messaging/sender.js';
import { CS_PARTS, validateText } from '../src/features/jadwal/validate.js';
import type { Built } from '../src/features/jadwal/build.js';
import { runSlot, type Targets } from '../src/features/jadwal/flow.js';
import { allSlots, checkSchedule, dueSlots, parseSlot } from '../src/features/jadwal/schedule.js';
import { MemoryStore } from '../src/features/jadwal/store.js';

const b = readFileSync('tests/fixtures/supply-chain.xlsx');
const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const NOW = Date.UTC(2026, 10, 22, 1); // 22 Nov 2026 09:00 WITA
const CUTOFF = '2026-11-21';
const URL_ = 'https://monitoring-coal-supply-chain-26.vercel.app';
const common = { now: NOW, syncStamp: '22 Nov 06:00 WITA', dashboardUrl: URL_, sourceName: 'Sheet.xlsx' };

// ------------------------------------------------------------------ jadwal
test('jadwal: 5 sesi = 20 slot WITA, tidak bentrok, Trial selalu sebelum Kemilau', () => {
  assert.deepEqual(checkSchedule(), []);
  assert.equal(allSlots().length, 20);
  assert.deepEqual(parseSlot('cg-1-trial'), { report: 'CG', session: 1, stage: 'trial', time: '07:45' });
  assert.equal(parseSlot('cs-3-ops')!.time, '13:30');
  assert.equal(parseSlot('cg-5-trial')!.time, '11:45');
  assert.equal(parseSlot('cg-5-ops')!.time, '12:00');
  assert.equal(parseSlot('cs-5-ops')!.time, '15:30');
  assert.equal(parseSlot('cg-6-trial'), null);
  assert.equal(allSlots()[0].time, '07:45');
  assert.equal(allSlots().at(-1)!.time, '15:30');
  assert.equal(parseSlot('xx-1-ops'), null);
  // 08:05 WITA = 00:05 UTC → slot CG sesi 1 Kemilau (08:00)
  assert.deepEqual(dueSlots(Date.UTC(2026, 11, 2, 0, 5)).map((s) => `${s.report}${s.session}${s.stage}`), ['CG1ops']);
  assert.deepEqual(dueSlots(Date.UTC(2026, 11, 2, 0, 20)), []); // 08:20 → tidak ada
});

// ------------------------------------------------------------------ CG
test('CG: plan harian = (RTC + PTC R3MMP bulanan) ÷ hari dalam bulan, bukan actual', () => {
  const { wb } = loadWorkbook(buf, NOW);
  const cg = buildCg(wb, CUTOFF, null);
  assert.ok(cg.blocks[5].rows.every((r) => r.plan == null && /barging OPTA/.test(r.note!))); // barging tanpa OPTA → n/a, bukan tab Plan
  assert.equal(cg.blocks.length, 7);
  const lmo = cg.blocks[0].rows[0];
  assert.equal(lmo.label, 'LMO');
  assert.ok(Math.abs(lmo.plan! - (241014.78 + 73993.07) / 30) < 1, `plan LMO harian ${lmo.plan}`);
  // YTD tanpa Metabase → n/a + keterangan, dan memblokir Kemilau
  const ytd = cg.blocks[2];
  assert.ok(ytd.rows.every((r) => r.plan == null && r.note));
  assert.ok(cg.issues.some((x) => x.includes('YTD')));
});

test('CG: plan YTD = bulan penuh + prorata bulan berjalan', () => {
  const m: Record<number, number> = {};
  for (let i = 0; i < 12; i++) m[i] = 300;
  assert.equal(ytdFromMonthly(m, 10, 21, 30), 300 * 10 + 300 * (21 / 30));
  delete m[3];
  assert.equal(ytdFromMonthly(m, 10, 21, 30), null); // bulan hilang → n/a, bukan ditebak
});

function goodCg(): CgReport {
  const row = (label: string, a: number, p: number) => ({ label, actual: a, plan: p });
  const blk = (no: number, title: string, unit: 'kton' | 'Mt', digits: number, rows: ReturnType<typeof row>[]) => ({
    no,
    title,
    unit,
    digits,
    rows,
    total: row('Total', rows.reduce((s, r) => s + r.actual, 0), rows.reduce((s, r) => s + r.plan, 0)),
  });
  const five = (k: number) => [row('LMO', 9000 * k, 10000 * k), row('BMO 1&2', 45000 * k, 47000 * k), row('BMO3', 1500 * k, 1600 * k), row('SMO', 13000 * k, 14000 * k), row('GMO', 22000 * k, 23000 * k)];
  return {
    cutoff: CUTOFF,
    issues: [],
    blocks: [
      blk(1, 'Coal Getting Daily', 'kton', 1, five(1)),
      blk(2, 'Coal Getting MTD', 'kton', 0, five(21)),
      blk(3, 'Coal Getting YTD', 'Mt', 2, five(320)),
      blk(4, 'Coal Hauling Daily', 'kton', 1, [row('BUMA', 30000, 31000), row('MTL', 16000, 17000)]),
      blk(5, 'Coal Hauling BinSua MTD', 'kton', 0, [row('BUMA', 640000, 650000), row('MTL', 340000, 350000)]),
      blk(6, 'Coal Barging Daily', 'kton', 1, five(1.1)),
      blk(7, 'Coal Barging MTD', 'kton', 0, five(22)),
    ],
  };
}

test('CG: teks 7 blok lolos validasi; angka diubah → tertangkap', () => {
  const text = cgText({ report: goodCg(), ...common });
  for (const t of ['*1. Coal Getting Daily*', '*7. Coal Barging MTD*', '🔗 Dashboard:', '📁 _Sumber:']) assert.ok(text.includes(t), t);
  assert.deepEqual(validateText('CG', text, NOW, URL_), []);
  const tampered = text.replace('▪ LMO 9,0/10,0 · 90%', '▪ LMO 9,0/10,0 · 99%');
  assert.notEqual(tampered, text);
  assert.ok(validateText('CG', tampered, NOW, URL_).length > 0);
  assert.ok(validateText('CG', text.replace(/🔗 Dashboard:.*\n/, ''), NOW, URL_).some((x) => /Dashboard/.test(x)));
  assert.ok(validateText('CG', text.replace('*3. Coal Getting YTD*', '*3. YTD*'), NOW, URL_).length > 0);
});

// ------------------------------------------------------------------ Metabase OPTA R3MMP
// Angka = hasil query langsung yang dilaporkan Hermes untuk Desember 2026 (ton).
const CG_DES = [
  { site: 'BMO 1', bln: 'Desember', ton: 74229 },
  { site: 'BMO 2', bln: 'Desember', ton: 1178025 },
  { site: 'BMO 1 & 2', bln: 'Desember', ton: 0 },
  { site: 'BMO 3', bln: 'Desember', ton: 18218 },
  { site: 'GMO', bln: 'Desember', ton: 629000 },
  { site: 'LMO', bln: 'Desember', ton: 175587 },
  { site: 'SMO', bln: 'Desember', ton: 453333 },
];
const BARG_DES = [
  { site: 'LMO', bln: 'Desember', ton: 109258 },
  { site: 'BMO 1 & 2', bln: 'Desember', ton: 1311738 },
  { site: 'BMO 3', bln: 'Desember', ton: 38123 },
  { site: 'SMO', bln: 'Desember', ton: 407633 },
  { site: 'GMO', bln: 'Desember', ton: 700000 },
];

test('Metabase CG: BMO 1 dan BMO 2 dibaca DUA-DUANYA lalu dijumlahkan; satu saja → error', () => {
  const m = sqlRowsToMonthly(CG_DES, 2026, 'CG');
  assert.equal(m.BMO![11], 74229 + 1178025);
  // ÷ 31 = angka Hermes: LMO 5.664 · BMO 1&2 40.395 · BMO3 588 · SMO 14.624 · GMO 20.290
  const perDay = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Math.round(v![11] / 31)]));
  assert.deepEqual(perDay, { BMO: 40395, BMO3: 588, GMO: 20290, LMO: 5664, SMO: 14624 });
  assert.throws(() => sqlRowsToMonthly(CG_DES.filter((r) => r.site !== 'BMO 2'), 2026, 'CG'), /BMO 1 dan BMO 2/);
});

test('periode_bulan OPTA: nama bulan Indonesia dikenali (bukan dibuang)', () => {
  assert.equal(monthOf('Desember', 2026), 11);
  assert.equal(monthOf(' januari ', 2026), 0);
  assert.equal(monthOf(12, 2026), 11);
  assert.equal(monthOf('2026-03-01', 2026), 2);
  assert.equal(monthOf('Desembr', 2026), null);
});

test('SQL R3MMP sama persis dengan milik Hermes (parameter 5+6 dan 9, dedupe ROW_NUMBER)', () => {
  assert.match(R3MMP_SQL, /d\.parameter_id IN \(5, 6\)/);
  assert.match(R3MMP_BARG_SQL, /d\.parameter_id = 9 /);
  for (const q of [R3MMP_SQL, R3MMP_BARG_SQL]) {
    assert.match(q, /ORDER BY d\.send_count DESC, d\.updated_at DESC, d\.detail_id DESC\) rn/);
    assert.match(q, /t\.type_id = 7/);
    assert.match(q, /t\.site_id <> 1/);
    assert.match(q, /SELECT site, periode_bulan AS bln, SUM\(nilai\) AS ton/);
  }
});

test('OPTA barging: plan harian = R3MMP bulanan ÷ hari kalender (cocok dengan laporan Hermes Des)', () => {
  const { wb } = loadWorkbook(buf, NOW);
  const cg = buildCg(wb, '2026-12-01', { cg: sqlRowsToMonthly(CG_DES, 2026, 'CG'), barging: sqlRowsToMonthly(BARG_DES, 2026, 'barging') });
  const daily = Object.fromEntries(cg.blocks[5].rows.map((r) => [r.label, r.plan == null ? null : Math.round(r.plan / 100) / 10]));
  assert.deepEqual(daily, { LMO: 3.5, 'BMO 1&2': 42.3, BMO3: 1.2, SMO: 13.1, GMO: 22.6 });
});

test('OPTA: Metabase belum diisi → error jelas, tidak ada angka', async () => {
  const p = await fetchOptaPlan({ url: '', apiKey: '' }, 2026);
  assert.equal(p.cg, null);
  assert.equal(p.barging, null);
  assert.match(p.errors.barging!, /METABASE_API_KEY/);
});

// ------------------------------------------------------------------ ClickUp
test('ClickUp: hanya parent task yang belum selesai', () => {
  const t = (name: string, parent: string | null, status: string, type = 'custom'): CuTask => ({
    name,
    parent,
    status: { status, type },
    due_date: '1795564800000',
    custom_fields: [{ name: 'Site Operation', type: 'short_text', value: 'GMO' } as never],
  });
  const out = toParentTasks([t('Parent A', null, 'in progress'), t('Sub A1', 'x1', 'in progress'), t('Parent selesai', null, 'complete', 'closed'), t('Parent B', null, 'to do', 'open')]);
  assert.deepEqual(out.map((x) => x.name), ['Parent A', 'Parent B']);
  assert.equal(out[0].site, 'GMO');
});

// ------------------------------------------------------------------ CS
test('CS: 5 bagian lengkap, ClickUp gagal → n/a + tidak valid', () => {
  const L = loadWorkbook(buf, NOW);
  const report = buildReport(L.wb, L.D, CUTOFF);
  const tasks = JSON.parse(readFileSync('tests/fixtures/tasks-contoh.json', 'utf8'));
  const ok = csText({ report, tasks, ...common });
  for (const p of CS_PARTS) assert.ok(ok.includes(p), p);
  assert.ok(!validateText('CS', ok, NOW, URL_).some((x) => /ClickUp|BAGIAN/.test(x)));
  const fail = csText({ report, tasks: null, ...common });
  assert.match(fail, /n\/a: data ClickUp/);
  assert.ok(validateText('CS', fail, NOW, URL_).some((x) => /ClickUp/.test(x)));
});

// ------------------------------------------------------------------ Fonnte
test('Fonnte: bentuk request benar; default selalu dry-run', async () => {
  assert.equal(getSender({}).name, 'dry-run');
  assert.equal(getSender({ WA_PROVIDER: 'wablas' }).name, 'dry-run');
  assert.equal(getSender({ WA_PROVIDER: 'telegram', TELEGRAM_BOT_TOKEN: '123:ABC' }).name, 'dry-run'); // Telegram sudah dihapus → aman, tidak terkirim
  assert.throws(() => getSender({ WA_PROVIDER: 'fonnte' }), /FONNTE_TOKEN/);
  const orig = globalThis.fetch;
  let seen: { url: string; init: RequestInit } | null = null;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    seen = { url, init };
    return new Response(JSON.stringify({ status: true }), { status: 200 });
  }) as typeof fetch;
  try {
    await new FonnteSender('TOKEN-UJI').send('120363000000000000@g.us', 'halo *tebal*');
    assert.equal(seen!.url, 'https://api.fonnte.com/send');
    assert.equal((seen!.init.headers as Record<string, string>).Authorization, 'TOKEN-UJI');
    const body = new URLSearchParams(String(seen!.init.body));
    assert.equal(body.get('target'), '120363000000000000@g.us');
    assert.equal(body.get('message'), 'halo *tebal*');
    globalThis.fetch = (async () => new Response(JSON.stringify({ status: false, reason: 'invalid token' }), { status: 200 })) as unknown as typeof fetch;
    await assert.rejects(new FonnteSender('x').send('1@g.us', 'y'), /invalid token/);
  } finally {
    globalThis.fetch = orig;
  }
});

// ------------------------------------------------------------------ alur & anti-duplikasi
const T: Targets = { trial: 'TRIAL', ops: 'KEMILAU', admin: 'ADMIN' };
const at = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return Date.UTC(2026, 11, 2, h - 8, m);
};
async function day(builds: Record<string, Built | Error>, slots = allSlots()) {
  const store = new MemoryStore(),
    sender = new DryRunSender(),
    res: string[] = [];
  for (const s of slots) {
    const key = `${s.report}${s.session}`;
    const r = await runSlot({ ...s, now: at(s.time), store, sender, targets: T, build: async () => {
      const x = builds[key] ?? builds[s.report];
      if (x instanceof Error) throw x;
      return x;
    } });
    res.push(`${s.report}${s.session}${s.stage}:${r}`);
  }
  return { res, sender, store, to: (t: string) => sender.outbox.filter((o) => o.to === t) };
}
const ok = (txt: string): Built => ({ text: txt, issues: [], cutoff: CUTOFF });
const bad = (txt: string): Built => ({ text: txt, issues: ['Data H-1 belum masuk'], cutoff: CUTOFF });

test('alur: valid → Trial lalu Kemilau sekali, sesi berikutnya dilewati', async () => {
  const d = await day({ CG: ok('CG valid'), CS: ok('CS valid') });
  assert.equal(d.to('KEMILAU').length, 2);
  assert.deepEqual(d.to('KEMILAU').map((o) => o.text), ['CG valid', 'CS valid']); // teks SAMA dengan Trial
  assert.equal(d.to('TRIAL').length, 2);
  assert.ok(d.res.includes('CG2trial:skipped') && d.res.includes('CS3ops:skipped'));
  // grup hanya menerima teks laporan, status hanya ke ADMIN
  assert.ok(d.to('ADMIN').length >= 4);
  assert.ok([...d.to('TRIAL'), ...d.to('KEMILAU')].every((o) => !/VALID|DITAHAN|ERROR/.test(o.text)));
});

test('alur: tidak valid sampai sesi 5 (terakhir) → ditahan + eskalasi; Trial tetap terkirim', async () => {
  const d = await day({ CG: bad('CG belum lengkap'), CS: ok('CS valid') });
  assert.equal(d.to('KEMILAU').filter((o) => o.text.startsWith('CG')).length, 0);
  assert.equal(d.to('KEMILAU').filter((o) => o.text.startsWith('CS')).length, 1); // CS tidak terpengaruh
  assert.equal(d.to('TRIAL').filter((o) => o.text.startsWith('CG')).length, 1); // isi sama → tidak dikirim ulang
  assert.ok(d.to('ADMIN').some((o) => /CG .*Sesi 5\/5 .*DITAHAN SAMPAI SESI TERAKHIR/s.test(o.text)));
  assert.ok(!d.to('ADMIN').some((o) => /CG .*Sesi 3\/5 .*DITAHAN SAMPAI SESI TERAKHIR/s.test(o.text)), 'sesi 3 bukan lagi sesi terakhir');
  assert.deepEqual(d.res.filter((r) => r.startsWith('CG') && r.includes('ops')), ['CG1ops:held', 'CG2ops:held', 'CG3ops:held', 'CG4ops:held', 'CG5ops:held']);
});

test('alur: sesi 1 belum valid, sesi 2 valid → Kemilau pukul 09:00', async () => {
  const d = await day({ CG1: bad('CG v1'), CG2: ok('CG v2'), CG3: ok('CG v3'), CS: ok('CS') });
  assert.deepEqual(d.to('KEMILAU').map((o) => o.text), ['CG v2', 'CS']);
  assert.deepEqual(d.to('TRIAL').map((o) => o.text), ['CG v1', 'CG v2', 'CS']);
  assert.ok(d.res.includes('CG2ops:sent') && d.res.includes('CG3trial:skipped'));
});

test('alur: error saat menyusun → tidak ada yang ke grup, status ke Karina Chat Bot', async () => {
  const d = await day({ CG: new Error('Sheet tidak bisa diunduh'), CS: ok('CS') });
  assert.equal(d.to('TRIAL').filter((o) => o.text.startsWith('CG')).length, 0);
  assert.ok(d.to('ADMIN').some((o) => /ERROR saat menyusun laporan: Sheet tidak bisa diunduh/.test(o.text)));
});

test('anti-duplikasi: slot dipanggil dua kali → kedua kalinya already-ran', async () => {
  const store = new MemoryStore(),
    sender = new DryRunSender();
  const s = parseSlot('cg-1-trial')!,
    o = parseSlot('cg-1-ops')!;
  const go = (x: typeof s) => runSlot({ ...x, now: at(x.time), store, sender, targets: T, build: async () => ok('CG') });
  assert.equal(await go(s), 'valid');
  assert.equal(await go(s), 'already-ran');
  assert.equal(await go(o), 'sent');
  assert.equal(await go(o), 'already-ran');
  assert.equal(await runSlot({ ...o, now: at(o.time), store, sender, targets: T, force: true, build: async () => ok('CG') }), 'skipped'); // --force tidak bisa kirim Kemilau 2×
  assert.equal(sender.outbox.filter((x) => x.to === 'KEMILAU').length, 1);
});

// ------------------------------------------------------------------ API
test('API /api/wa-cron: tanpa/ salah secret ditolak', () => {
  const sec = 'rahasia-panjang-1234567890';
  assert.equal(authorized(undefined, sec), false);
  assert.equal(authorized('Bearer salah', sec), false);
  assert.equal(authorized(`Bearer ${sec}`, undefined), false); // CRON_SECRET belum diisi → tolak semua
  assert.equal(authorized('Bearer pendek', 'pendek'), false); // secret terlalu pendek
  assert.equal(authorized(`Bearer ${sec}`, sec), true);
});

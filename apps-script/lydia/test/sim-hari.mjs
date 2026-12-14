// Simulasi HARI PENUH: pipeline ASLI Lydia (harness_pipeline.py) vs port Apps Script, langkah demi langkah.
// Setiap pesan yang dikirim (ke Grup Uji / Utama / Status) harus identik, juga kode keluar & state akhir.
// Data dasar = run produksi Lydia 8 Des 08:24 (sheet + Metabase + ClickUp + cache R3MMP yang terekam).
// Pemakaian: node sim-hari.mjs <folder run-sama> <tag> <folder-kerja> [nama-skenario]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { mbKey, mbAnswer } from './mb-key.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const FILES = ['01_Py.js', '10_Laporan.js', '20_Gerbang.js', '30_Pipeline.js'];
const SRC = FILES.map((f) => readFileSync(path.join(here, '..', f), 'utf8'));

const [dir, tag, work, only] = process.argv.slice(2);
if (!work) throw new Error('pakai: node sim-hari.mjs <folder run-sama> <tag> <folder-kerja> [skenario]');
mkdirSync(work, { recursive: true });
const baca = (f) => readFileSync(path.join(dir, `${tag}_${f}`), 'utf8');
const sheet = JSON.parse(baca('sheet.json'));
const raw = JSON.parse(baca('rawlog_CG.json'));
const metabase = {};
for (const q of [...raw.metabase, ...JSON.parse(baca('rawlog_CS.json')).metabase]) metabase[mbKey(q.sql)] = q.hasil;
const base = {
  ranges: sheet.range,
  metabase,
  r3mmp_cache: { cg: JSON.parse(baca('cache_opta_r3mmp_2026.json')), barg: JSON.parse(baca('cache_opta_r3mmp_2026_barg.json')) },
  tasks: raw.clickup[0].rows.map(({ id, name, status, due, site, dic }) => ({ id, name, status, due, site, dic })),
};

// ---------------------------------------------------------------- skenario
const T = (hhmm, day = '2026-12-08') => `${day}T${hhmm}:00+08:00`;
const CG = [['07:46', '08:01'], ['08:46', '09:01'], ['09:46', '10:01'], ['10:46', '11:01'], ['11:46', '12:01']];
const CS = [['11:16', '11:31'], ['12:16', '12:31'], ['13:16', '13:31'], ['14:16', '14:31'], ['15:16', '15:31']];
const hari = (day = '2026-12-08', extra = {}) => {
  const s = [];
  const sesi = (part, jam, n) => {
    s.push({ now: T(jam[0], day), run: 'trial', part, session: n, ...(extra[`${part}${n}t`] || {}) });
    s.push({ now: T(jam[1], day), run: 'ops', part, session: n, ...(extra[`${part}${n}o`] || {}) });
  };
  CG.slice(0, 4).forEach((j, i) => sesi('CG', j, i + 1));
  CS.slice(0, 1).forEach((j, i) => sesi('CS', j, i + 1));
  sesi('CG', CG[4], 5);
  CS.slice(1).forEach((j, i) => sesi('CS', j, i + 2));
  s.push({ now: T('16:00', day), run: 'ringkasan' });
  return s;
};
// Hilangkan seri p9 hari A untuk GMO → barging GMO n/a (kode a) → gerbang tidak lengkap.
const tanpaGmo = (() => {
  const k = 'series|2026-12-01|9';
  return { [k]: (metabase[k] || []).filter((r) => !(r.site === 'GMO' && String(r.periode).startsWith('2026-12-07'))) };
})();
// Data "sudah masuk": baris sync PTR/RTC/PTC (dan section lain) 6 Des disalin jadi 7 Des → cg_last = 7 Des.
const LOG = "'OPTA_sync_log'!A2:H2000";
const serial = (iso) => Math.round((Date.parse(iso) - Date.UTC(1899, 11, 30)) / 864e5);
const syncMasuk = (sections) => {
  const rows = sheet.range[LOG];
  const tambah = rows
    .filter((r) => Number(r[4]) === serial('2026-12-06') && (!sections || sections.includes(r[2])))
    .map((r) => [String(r[0]).replace('2026-12-06', '2026-12-07'), r[1], r[2], r[3], serial('2026-12-07'), ...r.slice(5)]);
  return { [LOG]: [...rows, ...tambah] };
};
const lengkap = syncMasuk(null);
const cgSaja = syncMasuk(['PTR', 'RTC', 'PTC']);
const mbMati =Object.fromEntries(Object.keys(metabase).map((k) => [k, { __error__: 'HTTP Error 502: Bad Gateway' }]));

const SKENARIO = {
  'hari-penuh': { steps: hari() },
  'hari-penuh-opta-counts (SCM_CG_OPTA_COUNTS=1)': { cg_opta_counts: true, steps: hari() },
  'hari-penuh-gmo-kosong': { steps: hari().map((s) => ({ ...s, metabase: tanpaGmo })) },
  // Pagi data belum lengkap, sesi 3 data masuk → terkirim di sesi 3, sesi sesudahnya berhenti.
  'lengkap-di-sesi-3': {
    steps: hari('2026-12-08', Object.fromEntries(['CG1t', 'CG1o', 'CG2t', 'CG2o'].map((k) => [k, { metabase: tanpaGmo }]))),
  },
  'data-masuk-semua': { steps: hari().map((s) => ({ ...s, ranges: lengkap })) },
  'data-masuk-cg-saja': { steps: hari().map((s) => ({ ...s, ranges: cgSaja })) },
  'data-masuk-sesi-3': {
    steps: hari().map((s) => (s.now >= T('09:40') ? { ...s, ranges: lengkap } : s)),
  },
  'data-masuk-ops-gagal-kirim': {
    steps: hari('2026-12-08', { CG1o: { send_fail: ['OPS'] }, CS2o: { send_fail: ['OPS'] } }).map((s) => ({ ...s, ranges: lengkap })),
  },
  'ops-terlambat': {
    steps: [
      { now: T('07:46'), run: 'trial', part: 'CG', session: 1 },
      { now: T('08:15'), run: 'ops', part: 'CG', session: 1 },
      { now: T('12:31'), run: 'ops', part: 'CG', session: 5 },
      { now: T('16:00'), run: 'ringkasan' },
    ],
  },
  'kirim-gagal': {
    steps: [
      { now: T('07:46'), run: 'trial', part: 'CG', session: 1, send_fail: ['TRIAL'] },
      { now: T('08:01'), run: 'ops', part: 'CG', session: 1, send_fail: ['OPS', 'TRIAL'] },
      { now: T('08:02'), run: 'ops', part: 'CG', session: 1 },
      { now: T('12:01'), run: 'ops', part: 'CG', session: 5, send_fail: ['OPS'] },
      { now: T('12:05'), run: 'ops', part: 'CG', session: 5 },
      { now: T('16:00'), run: 'ringkasan', send_fail: ['TRIAL'] },
    ],
  },
  'clickup-error': {
    steps: [
      { now: T('11:16'), run: 'trial', part: 'CS', session: 1, clickup_raise: 'HTTP Error 401: Unauthorized' },
      { now: T('11:31'), run: 'ops', part: 'CS', session: 1, tasks: [] },
      { now: T('12:16'), run: 'trial', part: 'CS', session: 2, tasks: base.tasks.slice(0, 3) },
      { now: T('12:31'), run: 'ops', part: 'CS', session: 2, tasks: [{ _err: '86ewcv870: timeout' }, { _err: 'x: 429' }] },
    ],
  },
  'metabase-mati': {
    steps: [
      { now: T('07:46'), run: 'trial', part: 'CG', session: 1, metabase: mbMati },
      { now: T('08:01'), run: 'ops', part: 'CG', session: 1, metabase: mbMati },
      { now: T('11:16'), run: 'trial', part: 'CS', session: 1, metabase: mbMati },
    ],
  },
  'sheet-gagal': {
    steps: [
      { now: T('07:46'), run: 'trial', part: 'CG', session: 1, ranges: { "'Skenario 0'!A1:CT140": { __error__: 'HttpError 503' } } },
      { now: T('08:01'), run: 'ops', part: 'CG', session: 1, ranges: { "'OPTA_sync_log'!A2:H2000": [] } },
      { now: T('08:46'), run: 'trial', part: 'CG', session: 2, ranges: { "'Skenario 0'!BH41:BM41|FORMULA": [[5, '=A1', 7]], "'Skenario 0'!BH44:BM44|FORMULA": [['=B2', '=B3']] } },
    ],
  },
  'ganti-hari': {
    steps: [
      { now: T('07:46'), run: 'trial', part: 'CG', session: 1 },
      { now: T('12:01'), run: 'ops', part: 'CG', session: 5 },
      { now: T('12:02'), run: 'trial', part: 'CG', session: 5 },
      { now: T('12:03'), run: 'ops', part: 'CG', session: 5 },
      { now: T('07:46', '2026-12-09'), run: 'trial', part: 'CG', session: 1 },
      { now: T('08:01', '2026-12-09'), run: 'ops', part: 'CG', session: 1 },
      { now: T('16:00', '2026-12-09'), run: 'ringkasan' },
    ],
  },
};

// ---------------------------------------------------------------- port JS
function runJsSkenario(sk) {
  const store = new Map();
  const steps = [];
  for (const st of sk.steps) {
    const ranges = { ...sk.base.ranges, ...(st.ranges || {}) };
    const mb = { ...sk.base.metabase, ...(st.metabase || {}) };
    const tasks = 'tasks' in st ? st.tasks : sk.base.tasks;
    const sends = [];
    const ctxVm = vm.createContext({ console });
    SRC.forEach((s, i) => vm.runInContext(s, ctxVm, { filename: FILES[i] }));
    const Py = vm.runInContext('Py', ctxVm);
    const P = vm.runInContext('LydiaPipeline', ctxVm);
    const nowMs = Date.parse(st.now);
    const io = {
      sheetsGet: (range, render) => {
        const v = ranges[render && render !== 'UNFORMATTED_VALUE' ? `${range}|${render}` : range];
        if (v && !Array.isArray(v) && v.__error__) throw Object.assign(new Error(v.__error__), { name: 'RuntimeError' });
        return v === undefined ? {} : { values: JSON.parse(JSON.stringify(v)) };
      },
      metabase: { dataset: (sql) => mbAnswer(mb, sql), dataset_full: (sql) => mbAnswer(mb, sql) },
      metabaseWhy: '',
      verifyOpta: true,
      cgOptaCounts: sk.cg_opta_counts === true,
      readCache: (kind) => (sk.base.r3mmp_cache[kind] ? JSON.parse(JSON.stringify(sk.base.r3mmp_cache[kind])) : null),
      now: () => Py.witaNow(nowMs),
      send: (to, text) => {
        sends.push([to, text]);
        return (st.send_fail || []).includes(to) ? [false, 'HTTPError: HTTP Error 500: Internal Server Error'] : [true, '{"uji":1}'];
      },
      clickupFetch: () => {
        if (st.clickup_raise) throw Object.assign(new Error(st.clickup_raise), { name: 'RuntimeError' });
        return JSON.parse(JSON.stringify(tasks));
      },
      loadState: (part) => (store.has(part) ? JSON.parse(store.get(part)) : null),
      saveState: (part, d) => store.set(part, JSON.stringify(d)),
      archive: () => '',
      sleep: () => {},
      log: () => {},
      sha256Hex: (s) => createHash('sha256').update(s, 'utf8').digest('hex'),
    };
    const ctx = P.buatKonteks(io);
    const rec = {};
    try {
      rec.rc = st.run === 'trial' ? P.runTrial(ctx, st.part, st.session) : st.run === 'ops' ? P.runOps(ctx, st.part, st.session) : P.ringkasan(ctx);
    } catch (e) {
      rec.error = `${e.name}: ${e.message}\n${e.stack}`;
    }
    rec.sends = sends;
    steps.push(rec);
  }
  const states = {};
  for (const part of ['CG', 'CS']) states[part] = store.has(part) ? JSON.parse(store.get(part)) : null;
  return { steps, states };
}

// Bagian state yang dibandingkan: semua kecuali id arsip/pesan (path berkas Lydia vs id Apps Script).
function bersihState(s) {
  if (!s) return s;
  const c = JSON.parse(JSON.stringify(s));
  for (const h of c.hist || []) {
    delete h.arsip;
  }
  for (const v of Object.values(c.sessions || {})) {
    delete v.arsip;
    delete v.ops_arsip;
  }
  return c;
}
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));

function beda(a, b) {
  const la = String(a).split('\n'),
    lb = String(b).split('\n');
  const i = la.findIndex((l, n) => l !== lb[n]);
  const j = i < 0 ? la.length : i;
  return `baris ${j + 1}\n      PY: ${JSON.stringify(la[j])}\n      JS: ${JSON.stringify(lb[j])}`;
}

let gagal = 0,
  total = 0;
for (const [nama, sk0] of Object.entries(SKENARIO)) {
  if (only && nama !== only) continue;
  total++;
  const sk = { base, ...sk0 };
  const file = path.join(work, `sim-${nama}.json`);
  writeFileSync(file, JSON.stringify(sk));
  const py = JSON.parse(execFileSync('python', ['-I', path.join(here, 'harness_pipeline.py'), file], { maxBuffer: 256 << 20, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }).toString('utf8'));
  const js = runJsSkenario(sk);
  writeFileSync(path.join(work, `sim-${nama}.out.json`), JSON.stringify({ py, js }, null, 1));
  const salah = [];
  py.steps.forEach((p, i) => {
    const j = js.steps[i];
    const st = sk.steps[i];
    const lbl = `langkah ${i + 1} (${st.now.slice(5, 16)} ${st.run} ${st.part || ''}${st.session || ''})`;
    if (p.error || j.error) {
      if (!(p.error && j.error)) salah.push(`${lbl}: error PY=${p.error || '-'} | JS=${(j.error || '-').split('\n')[0]}`);
    }
    if (p.rc !== j.rc) salah.push(`${lbl}: rc PY=${p.rc} JS=${j.rc}`);
    if (p.sends.length !== j.sends.length) salah.push(`${lbl}: jumlah kiriman PY=${p.sends.length} [${p.sends.map((x) => x[0])}] JS=${j.sends.length} [${j.sends.map((x) => x[0])}]`);
    p.sends.forEach((s, k) => {
      const t = j.sends[k];
      if (!t) return;
      if (s[0] !== t[0]) salah.push(`${lbl} kiriman ${k + 1}: tujuan PY=${s[0]} JS=${t[0]}`);
      else if (s[1] !== t[1]) salah.push(`${lbl} kiriman ${k + 1} ke ${s[0]}: ${beda(s[1], t[1])}`);
    });
  });
  for (const part of ['CG', 'CS']) if (canon(bersihState(py.states[part])) !== canon(bersihState(js.states[part]))) salah.push(`state ${part} berbeda`);
  const nKirim = py.steps.reduce((n, s) => n + s.sends.length, 0);
  if (salah.length) {
    gagal++;
    console.log(`✗ ${nama} (${sk.steps.length} langkah, ${nKirim} kiriman)\n  ` + salah.slice(0, 12).join('\n  '));
  } else {
    const ke = {};
    py.steps.forEach((s) => s.sends.forEach(([t]) => (ke[t] = (ke[t] || 0) + 1)));
    console.log(`✓ ${nama}: ${sk.steps.length} langkah, ${nKirim} kiriman identik ${JSON.stringify(ke)}`);
  }
}
console.log(`\n${total - gagal}/${total} skenario identik`);
process.exitCode = gagal ? 1 : 0;

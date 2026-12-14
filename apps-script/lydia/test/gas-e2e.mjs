// Uji UJUNG-KE-UJUNG Apps Script (versi Lydia) di emulator: trigger lydiaTick() tiap menit 07:40–16:10,
// Sheets/Metabase/ClickUp/Fonnte/Drive palsu (data golden 8 Des). Setiap pesan yang sampai ke Fonnte
// dibandingkan dengan pipeline ASLI Lydia (harness_pipeline.py) yang dijalankan pada jam yang sama.
// Pemakaian: node gas-e2e.mjs <folder run-sama> <tag> <folder-kerja> [skenario]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { mbKey } from './mb-key.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const FILES = ['01_Py.js', '10_Laporan.js', '20_Gerbang.js', '30_Pipeline.js', '40_ClickUp.js', '50_Gas.js'];
const [dir, tag, work, only] = process.argv.slice(2);
if (!work) throw new Error('pakai: node gas-e2e.mjs <folder run-sama> <tag> <folder-kerja> [skenario]');
mkdirSync(work, { recursive: true });
const baca = (f) => readFileSync(path.join(dir, `${tag}_${f}`), 'utf8');
const sheet = JSON.parse(baca('sheet.json'));
const rawCg = JSON.parse(baca('rawlog_CG.json'));
const metabase = {};
for (const q of [...rawCg.metabase, ...JSON.parse(baca('rawlog_CS.json')).metabase]) metabase[mbKey(q.sql)] = q.hasil;
const cache = { cg: JSON.parse(baca('cache_opta_r3mmp_2026.json')), barg: JSON.parse(baca('cache_opta_r3mmp_2026_barg.json')) };
const rows = rawCg.clickup[0].rows;
const tasks = rows.map(({ id, name, status, due, site, dic }) => ({ id, name, status, due, site, dic }));

// ---- ClickUp palsu yang menghasilkan baris rawlog yang sama persis
const SITE_OPS = ['LMO', 'BMO1', 'BMO3', 'SMO', 'GMO', 'All'].map((name, orderindex) => ({ id: 'o' + orderindex, name, orderindex }));
const siteIdx = (s) => (s === null ? null : s === 'BMO 1&2' ? 1 : SITE_OPS.findIndex((o) => o.name === s));
const cuTasks = rows.map((r) => ({
  id: r.id,
  name: r.name,
  status: { status: r.status },
  due_date: r.due ? String(Date.parse(r.due + 'T10:00:00+08:00')) : null,
  priority: r.pri ? { priority: r.pri } : null,
  parent: null,
  custom_fields: [
    ...(r.site !== null ? [{ name: 'Site Operation', type: 'drop_down', value: siteIdx(r.site), type_config: { options: SITE_OPS } }] : []),
    ...(r.dic !== null ? [{ name: 'DIC', type: 'short_text', value: r.dic }] : []),
  ],
}));
// Baris tambahan berprioritas non-urgent muncul di Lydia karena ia PARENT dari subtask urgent → buat subtasknya.
rows.slice(11).forEach((r, i) => {
  if (r.pri !== 'urgent') cuTasks.push({ id: 'sub' + i, name: 'Subtask ' + i, status: { status: 'to do' }, due_date: null, priority: { priority: 'urgent' }, parent: r.id, custom_fields: [] });
});

// ---------------------------------------------------------------- emulator Apps Script
function emulator(sk) {
  let clock = 0;
  const props = new Map(Object.entries(sk.props));
  const fonnte = [];
  const ranges = { ...sheet.range, ...(sk.ranges || {}) };
  const mb = { ...metabase, ...(sk.metabase || {}) };
  let nid = 0;
  class File {
    constructor(name, content) {
      this.id = 'file' + ++nid;
      this.name = name;
      this.content = content;
      this.t = clock;
    }
    getId() { return this.id; }
    getName() { return this.name; }
    setContent(c) { this.content = c; this.t = clock; return this; }
    getBlob() { const c = this.content; return { getDataAsString: () => c }; }
    getLastUpdated() { return new Date(this.t); }
    getUrl() { return 'https://drive/' + this.id; }
  }
  const byId = new Map();
  class Folder extends File {
    constructor(name) { super(name, ''); this.folders = []; this.files = []; byId.set(this.id, this); }
    createFolder(n) { const f = new Folder(n); this.folders.push(f); return f; }
    createFile(n, c) { const f = new File(n, c); this.files.push(f); return f; }
    getFoldersByName(n) { return iter(this.folders.filter((f) => f.name === n)); }
    getFilesByName(n) { return iter(this.files.filter((f) => f.name === n)); }
  }
  const iter = (a) => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
  const root = new Folder('root');
  const jsonResp = (code, obj) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(obj) });
  const answer = (sql) => {
    const v = mb[mbKey(sql)] ?? [];
    if (!Array.isArray(v)) return null;
    return v.map((r) => ({ ...r }));
  };
  const UrlFetchApp = {
    fetch(url, opt = {}) {
      if (url.startsWith('https://api.fonnte.com/')) {
        if ((sk.fonnteFail || []).includes(opt.payload.target)) return jsonResp(200, { status: false, reason: 'device disconnected' });
        fonnte.push({ t: clock, to: opt.payload.target, text: opt.payload.message });
        return jsonResp(200, { status: true, id: ['m' + fonnte.length] });
      }
      if (url.startsWith('https://metabase.beraucoal.co.id/api/')) {
        if (opt.headers['X-API-KEY'] !== 'mbk') return jsonResp(401, {});
        const p = JSON.parse(opt.payload);
        if (url.endsWith('/api/dataset/json')) {
          const r = answer(p.query.native.query);
          return r ? jsonResp(200, r) : jsonResp(502, {});
        }
        const r = answer(p.native.query);
        if (!r) return jsonResp(502, {});
        const cols = r.length ? Object.keys(r[0]) : [];
        return jsonResp(200, { status: 'completed', data: { cols: cols.map((name) => ({ name })), rows: r.map((o) => cols.map((c) => o[c])) } });
      }
      if (url.startsWith('https://api.clickup.com/api/v2/')) {
        if (opt.headers.Authorization !== 'cu-token' || sk.clickupDown) return jsonResp(401, { err: 'Token invalid' });
        const u = url.slice('https://api.clickup.com/api/v2'.length);
        if (u.includes('/folder?')) return jsonResp(200, { folders: [{ id: 'f1', lists: [{ id: 'L1', name: 'Mine Planning' }] }] });
        if (u.includes('/list?')) return jsonResp(200, { lists: [] });
        if (u.startsWith('/list/L1/task')) return jsonResp(200, { tasks: u.endsWith('page=0') ? JSON.parse(JSON.stringify(cuTasks)) : [] });
        const m = /^\/task\/(.+)$/.exec(u);
        const t = m && cuTasks.find((x) => x.id === m[1]);
        return t ? jsonResp(200, t) : jsonResp(404, {});
      }
      throw new Error('URL tak terduga: ' + url);
    },
  };
  const ctx = vm.createContext({
    console: { log: () => {}, error: () => {} },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => props.set(k, String(v)),
        deleteProperty: (k) => props.delete(k),
        getProperties: () => Object.fromEntries(props),
      }),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} }) },
    Sheets: {
      Spreadsheets: {
        Values: {
          get: (id, range, opt) => {
            const key = opt && opt.valueRenderOption && opt.valueRenderOption !== 'UNFORMATTED_VALUE' ? `${range}|${opt.valueRenderOption}` : range;
            const v = ranges[key];
            return v === undefined ? { range } : { range, values: JSON.parse(JSON.stringify(v)) };
          },
        },
      },
    },
    UrlFetchApp,
    DriveApp: {
      createFolder: (n) => root.createFolder(n),
      getFolderById: (id) => { const f = byId.get(id); if (!f) throw new Error('tidak ada'); return f; },
    },
    Utilities: {
      sleep: (ms) => { clock += ms; }, // jam palsu ikut maju selama "tidur" (penahanan kirim & jeda ulang)
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => [...createHash('sha256').update(s, 'utf8').digest()].map((b) => (b > 127 ? b - 256 : b)),
    },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => {} }) }) }) },
  });
  vm.runInContext('Date.now = function () { return __clock(); };', Object.assign(ctx, { __clock: () => clock }));
  FILES.forEach((f) => vm.runInContext(readFileSync(path.join(here, '..', f), 'utf8'), ctx, { filename: f }));
  return {
    ctx,
    fonnte,
    props,
    setClock: (t) => (clock = t),
    run: (code) => vm.runInContext(code, ctx),
  };
}

// ---------------------------------------------------------------- skenario
const PROPS = { SCM_GROUP_TRIAL: 'g-uji', SCM_GROUP_OPS: 'g-utama', SCM_GROUP_STATUS: 'g-status', CLICKUP_API: 'cu-token', METABASE_API_KEY: 'mbk', WA_PROVIDER: 'fonnte', FONNTE_TOKEN: 'fn-token' };
const LOG = "'OPTA_sync_log'!A2:H2000";
const serial = (iso) => Math.round((Date.parse(iso) - Date.UTC(1899, 11, 30)) / 864e5);
const lengkap = {
  [LOG]: [
    ...sheet.range[LOG],
    ...sheet.range[LOG].filter((r) => Number(r[4]) === serial('2026-12-06')).map((r) => [String(r[0]).replace('2026-12-06', '2026-12-07'), r[1], r[2], r[3], serial('2026-12-07'), ...r.slice(5)]),
  ],
};
const SK = {
  'hari-data-golden': { props: PROPS, maju: 5 },
  'hari-data-lengkap': { props: PROPS, ranges: lengkap, maju: 5 },
  'fonnte-utama-gagal': { props: PROPS, ranges: lengkap, fonnteFail: ['g-utama'], maju: 5 },
  'tanpa-maju (SCM_MAJU_MENIT=0)': { props: { ...PROPS, SCM_MAJU_MENIT: '0' }, ranges: lengkap, maju: 0 },
  'maju-tidak-sah → default 5': { props: { ...PROPS, SCM_MAJU_MENIT: 'abc' }, maju: 5 },
  'opta-counts (SCM_CG_OPTA_COUNTS=1)': { props: { ...PROPS, SCM_CG_OPTA_COUNTS: '1' }, maju: 5, cgOptaCounts: true },
};

const TUJUAN = { 'g-uji': 'TRIAL', 'g-utama': 'OPS', 'g-status': 'STATUS' };
let gagal = 0,
  total = 0;
for (const [nama, sk] of Object.entries(SK)) {
  if (only && nama !== only) continue;
  total++;
  const em = emulator(sk);
  // cache R3MMP seperti Lydia (ditulis 07:46 oleh job pagi): taruh di folder Drive sebelum hari mulai
  em.setClock(Date.parse('2026-12-08T07:30:00+08:00'));
  em.ctx.__cache = cache;
  em.run("(function(){var io=lydiaIo_(lydiaCfg_()); io.writeCache('cg',{year:2026,data:__cache.cg.data}); io.writeCache('barg',{year:2026,data:__cache.barg.data});})()");
  // tick tiap menit; catat job yang jalan
  const jalan = [];
  for (let t = Date.parse('2026-12-08T07:40:00+08:00'); t <= Date.parse('2026-12-08T16:10:00+08:00'); t += 60e3) {
    em.setClock(t);
    const before = new Set(em.props.keys());
    em.run('lydiaTick()');
    for (const k of em.props.keys()) if (!before.has(k) && k.startsWith('scm_fired:')) jalan.push({ t, id: k.split(':').slice(2).join(':') });
  }
  // langkah Python pada jam yang sama
  const steps = jalan.map(({ t, id }) => {
    const now = new Date(t + 8 * 3600e3).toISOString().slice(0, 16) + ':00+08:00';
    if (id === 'ringkasan') return { now, run: 'ringkasan' };
    const [part, role, s] = id.split('-');
    return { now, run: role, part, session: Number(s.slice(1)) };
  });
  const send_fail = (sk.fonnteFail || []).map((g) => TUJUAN[g]);
  const skPy = { cg_opta_counts: sk.cgOptaCounts === true, base: { ranges: { ...sheet.range, ...(sk.ranges || {}) }, metabase, r3mmp_cache: cache, tasks }, steps: steps.map((s) => ({ ...s, send_fail, fail_info: 'Fonnte menolak (HTTP 200): device disconnected' })) };
  const file = path.join(work, `e2e-${nama}.json`);
  writeFileSync(file, JSON.stringify(skPy));
  const py = JSON.parse(execFileSync('python', ['-I', path.join(here, 'harness_pipeline.py'), file], { maxBuffer: 256 << 20, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }).toString('utf8'));
  const pySends = py.steps.flatMap((s, i) => s.sends.filter(([to]) => !send_fail.includes(to)).map(([to, text]) => ({ i, to, text })));
  const gasSends = em.fonnte.map((f) => ({ to: TUJUAN[f.to], text: f.text, t: f.t }));
  writeFileSync(path.join(work, `e2e-${nama}.out.json`), JSON.stringify({ jalan, pySends, gasSends }, null, 1));
  const salah = [];
  if (jalan.length !== 21) salah.push(`job jalan ${jalan.length}, seharusnya 21`);
  // tiap job jalan tepat (jam slot − maju) menit
  const JADWAL = em.run('JSON.stringify(LYDIA_JOBS)');
  for (const j of JSON.parse(JADWAL)) {
    const r = jalan.find((x) => x.id === j.id);
    const [h, m] = j.jam.split(':').map(Number);
    const harus = Date.parse(`2026-12-08T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+08:00`) - sk.maju * 60e3;
    if (r && r.t !== harus) salah.push(`${j.id} jalan ${new Date(r.t + 8 * 3600e3).toISOString().slice(11, 16)}, seharusnya ${j.jam} − ${sk.maju} menit`);
    // pesan pertama job ini ke grup (bukan status) dilepas ke Fonnte tepat di jam slot (SCM_KIRIM_DETIK=0),
    // atau langsung saat jalan bila job sudah lewat jam slot (maju=0)
    if (!r) continue;
    const slot = harus + sk.maju * 60e3;
    const k1 = em.fonnte.find((f) => f.t >= r.t && f.t < r.t + 6 * 60e3 && TUJUAN[f.to] !== 'STATUS');
    if (k1) {
      const ok = sk.maju > 0 ? k1.t === slot : k1.t === r.t;
      if (!ok) salah.push(`${j.id}: pesan ke ${TUJUAN[k1.to]} dilepas ${new Date(k1.t + 8 * 3600e3).toISOString().slice(11, 19)}, jam slot ${j.jam}`);
    }
  }
  if (pySends.length !== gasSends.length) salah.push(`jumlah kiriman PY=${pySends.length} GAS=${gasSends.length}`);
  // Jam "terkirim ke Mining Operations pukul HH:MM" = jam kirim nyata. Python (Lydia) jalan & kirim di jam mulai job;
  // Apps Script menyusun di (slot − maju) lalu MENAHAN kirim sampai jam slot → jamnya harus = jam slot Utama.
  const JAM_KIRIM = /(terkirim ke Mining Operations pukul )(\d\d:\d\d)/g;
  const SLOT_OPS = new Set(JSON.parse(JADWAL).filter((j) => j.role === 'ops').map((j) => j.jam));
  const samakanJam = (s) => (sk.maju > 0 ? s.replace(JAM_KIRIM, '$1<jam>') : s);
  for (const g of gasSends)
    for (const m of g.text.matchAll(JAM_KIRIM)) if (!SLOT_OPS.has(m[2])) salah.push(`ringkasan: "pukul ${m[2]}" bukan jam slot Utama`);
  pySends.forEach((p, k) => {
    const g = gasSends[k];
    if (!g) return;
    if (p.to !== g.to) salah.push(`kiriman ${k + 1}: tujuan PY=${p.to} GAS=${g.to}`);
    else if (samakanJam(p.text) !== samakanJam(g.text)) {
      const a = samakanJam(p.text).split('\n'),
        b = samakanJam(g.text).split('\n');
      const i = a.findIndex((l, n) => l !== b[n]);
      salah.push(`kiriman ${k + 1} ke ${p.to}, baris ${i + 1}\n     PY : ${JSON.stringify(a[i])}\n     GAS: ${JSON.stringify(b[i])}`);
    }
  });
  const jam = jalan.map((j) => new Date(j.t + 8 * 3600e3).toISOString().slice(11, 16) + ' ' + j.id);
  if (salah.length) {
    gagal++;
    console.log(`✗ ${nama}\n  ` + salah.slice(0, 10).join('\n  '));
  } else {
    const ke = {};
    gasSends.forEach((s) => (ke[s.to] = (ke[s.to] || 0) + 1));
    console.log(`✓ ${nama}: ${jalan.length} job (${jam[0]} … ${jam[jam.length - 1]}), ${gasSends.length} pesan Fonnte identik dengan Lydia ${JSON.stringify(ke)}`);
  }
}
console.log(`\n${total - gagal}/${total} skenario ujung-ke-ujung identik`);
process.exitCode = gagal ? 1 : 0;

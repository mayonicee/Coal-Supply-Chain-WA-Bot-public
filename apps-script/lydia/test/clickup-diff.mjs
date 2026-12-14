// Tes diferensial ClickUp: clickup_source.load() + R.fetch_clickup() ASLI Lydia vs port Apps Script, API palsu.
// Pemakaian: node clickup-diff.mjs <folder-kerja>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const FILES = ['01_Py.js', '40_ClickUp.js'];
const SRC = FILES.map((f) => readFileSync(path.join(here, '..', f), 'utf8'));
const work = process.argv[2];
if (!work) throw new Error('pakai: node clickup-diff.mjs <folder-kerja>');
mkdirSync(work, { recursive: true });

const API = 'https://api.clickup.com/api/v2';
const SPACE = '90188756270';
const PINNED = ['86ewcv870', '86exk96p4', '86exrvkkk', '86exmk3cj', '86ewa9e3c', '86exd1868', '86expnupz', 'z9dbb3jdqr', '86exd0maq', '86ex1utdz', '86exmk5nm'];
const SITE_OPS = ['LMO', 'BMO1', 'BMO2', 'SMO', 'GMO', 'BMO3', 'All'].map((n, i) => ({ id: 'o' + i, name: n, orderindex: i % 2 ? String(i) : i }));
const DIC_OPS = ['BMO 1', 'License', 'MCS', 'SMO', 'BMO 3'].map((n, i) => ({ id: 'd' + i, name: n, orderindex: i }));
const ms = (iso) => String(Date.parse(iso + 'T10:00:00+08:00'));

let seq = 0;
function task(o) {
  seq++;
  const id = o.id || 't' + seq;
  const cf = [];
  if (o.site !== undefined) cf.push({ name: 'Site Operation', type: 'drop_down', value: o.site, type_config: { options: SITE_OPS } });
  if (o.dic !== undefined) cf.push(typeof o.dic === 'number' ? { name: 'DIC', type: 'drop_down', value: o.dic, type_config: { options: DIC_OPS } } : { name: 'DIC', type: 'short_text', value: o.dic });
  if (o.extra) cf.push(...o.extra);
  return {
    id,
    name: o.name || 'Task ' + id,
    status: { status: o.status || 'to do' },
    due_date: o.due ? ms(o.due) : o.due === 0 ? '0' : null,
    priority: o.pri === undefined ? { priority: 'urgent' } : o.pri && { priority: o.pri },
    parent: o.parent || null,
    custom_fields: cf,
  };
}

function ruang() {
  seq = 0;
  const L1 = [],
    L2 = [],
    L3 = [];
  PINNED.forEach((id, i) => {
    if (i === 9) return; // satu pinned tidak ada di space → diambil lewat /task/{id}
    L1.push(task({ id, name: 'Pinned ' + i, status: ['late', 'on progress', 'done', 'to do'][i % 4], due: `2026-${String((i % 12) + 1).padStart(2, '0')}-15`, site: i % 7, dic: i % 3 ? i % 5 : 'Teks DIC ' + i }));
  });
  // urgent belum selesai: berdiri sendiri, subtask 2 tingkat, parent hilang (diambil via API), parent selesai
  L2.push(task({ id: 'p1', name: 'Parent A', due: '2026-12-20', site: 1, pri: 'high' }));
  L2.push(task({ id: 'c1', parent: 'p1', due: '2026-12-01' }));
  L2.push(task({ id: 'c2', parent: 'c1', status: 'in progress' }));
  L2.push(task({ id: 'u1', name: 'Urgent tanpa due', site: 0, dic: 0 }));
  L2.push(task({ id: 'u2', name: 'Urgent due awal', due: '2026-11-02', site: 6 }));
  L2.push(task({ id: 'c3', parent: 'hilang1' }));
  L2.push(task({ id: 'c4', parent: 'hilang2' }));
  L2.push(task({ id: 'c5', parent: 'p2' }));
  L2.push(task({ id: 'p2', name: 'Parent selesai', status: 'done' }));
  L2.push(task({ id: 'h1', pri: 'high' }));
  L2.push(task({ id: 'n1', pri: null }));
  L2.push(task({ id: 'x1', status: 'cancelled' }));
  L2.push(task({ id: 'c6', parent: PINNED[0] }));
  L2.push(task({ id: 'b1', name: 'Field aneh', extra: [{ name: 'Site Operation', value: { options: [{ name: 'LMO' }, { name: 'SMO' }] } }, { name: 'DIC', value: true }] }));
  L2.push(task({ id: 'b2', name: 'Field progress', extra: [{ name: 'Site Operation', value: { percent_complete: 0 } }, { name: 'DIC', value: false }, { name: 'DIC', value: 'Kedua' }] }));
  L2.push(task({ id: 'b3', name: 'Dropdown tak dikenal', site: 42, dic: '' }));
  for (let i = 0; i < 230; i++) L3.push(task({ id: 'm' + i, pri: i % 50 === 0 ? 'urgent' : 'normal', due: `2026-12-${String((i % 28) + 1).padStart(2, '0')}`, status: i % 3 ? 'to do' : 'done' }));
  const http = {
    [`${API}/space/${SPACE}/folder?archived=false`]: { folders: [{ id: 'f1', lists: [{ id: 'L1', name: 'Mine Planning' }, { id: 'L2', name: 'BMO 3 Dept' }] }] },
    [`${API}/space/${SPACE}/list?archived=false`]: { lists: [{ id: 'L3', name: 'Folderless' }] },
    [`${API}/task/${PINNED[9]}`]: task({ id: PINNED[9], name: 'Pinned via API', due: '2026-12-31', site: 3 }),
    [`${API}/task/hilang1`]: task({ id: 'hilang1', name: 'Parent dari API', due: '2026-10-10' }),
    [`${API}/task/hilang2`]: { __error__: 'HTTP Error 404: Not Found' },
  };
  const pages = (lid, arr) => {
    for (let p = 0; p * 100 <= arr.length; p++) http[`${API}/list/${lid}/task?archived=false&subtasks=true&include_closed=true&page=${p}`] = { tasks: arr.slice(p * 100, p * 100 + 100) };
  };
  pages('L1', L1);
  pages('L2', L2);
  pages('L3', L3);
  return http;
}

const base = ruang();
const tanpa = (h, pola) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k, pola.test(k) ? { __error__: 'HTTP Error 429: Too Many Requests' } : v]));
const cacheLama = { lama1: task({ id: 'lama1', name: 'Dari cache', due: '2026-09-09' }), [PINNED[0]]: task({ id: PINNED[0], name: 'Pinned dari cache' }) };
const SK = {
  normal: { http: base },
  pinned: { http: base, mode: 'pinned' },
  'folder-gagal-ada-cache': { http: tanpa(base, /folder\?/), cache: cacheLama },
  'folder-gagal-tanpa-cache': { http: tanpa(base, /folder\?/) },
  'list-gagal-ada-cache': { http: tanpa(base, /\/list\/L\d\/task/), cache: cacheLama },
  'semua-gagal': { http: tanpa(base, /./) },
  'semua-gagal-ada-cache-kosong': { http: tanpa(base, /./), cache: {} },
};

function runJs(inp) {
  const ctx = vm.createContext({ console });
  SRC.forEach((s, i) => vm.runInContext(s, ctx, { filename: FILES[i] }));
  const C = vm.runInContext('LydiaClickUp', ctx);
  let cache = inp.cache === undefined ? null : JSON.parse(JSON.stringify(inp.cache));
  const io = {
    http: (url) => {
      const v = inp.http[url];
      if (v === undefined) throw Object.assign(new Error(`HTTP Error 404: Not Found (${url})`), { name: 'RuntimeError' });
      if (v && v.__error__) throw Object.assign(new Error(v.__error__), { name: 'RuntimeError' });
      return JSON.parse(JSON.stringify(v));
    },
    clickupCache: { get: () => (cache === null ? null : JSON.parse(JSON.stringify(cache))), set: (o) => (cache = JSON.parse(JSON.stringify(o))) },
    log: () => {},
  };
  const out = {};
  try {
    out.load = C.load(io, inp.mode || 'parent');
  } catch (e) {
    out.load_error = `${e.name}: ${e.message}`;
  }
  try {
    out.fetch = C.fetchClickup(io, inp.mode || 'parent');
  } catch (e) {
    out.fetch_error = `${e.name}: ${e.message}`;
  }
  out.cache_after = cache;
  return JSON.parse(JSON.stringify(out));
}

const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
let gagal = 0;
for (const [nama, inp] of Object.entries(SK)) {
  const file = path.join(work, `cu-${nama}.json`);
  writeFileSync(file, JSON.stringify(inp));
  const py = JSON.parse(execFileSync('python', ['-I', path.join(here, 'harness_clickup.py'), file], { maxBuffer: 64 << 20, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }).toString('utf8'));
  const js = runJs(inp);
  writeFileSync(path.join(work, `cu-${nama}.out.json`), JSON.stringify({ py, js }, null, 1));
  const salah = ['load', 'load_error', 'fetch', 'fetch_error', 'cache_after'].filter((k) => canon(py[k]) !== canon(js[k]));
  if (salah.length) {
    gagal++;
    console.log(`✗ ${nama}: beda di ${salah.join(', ')}`);
    for (const k of salah.filter((k) => Array.isArray(py[k]))) {
      const i = py[k].findIndex((r, n) => canon(r) !== canon((js[k] || [])[n]));
      console.log(`   ${k}[${i}] PY=${JSON.stringify(py[k][i])}\n   ${k}[${i}] JS=${JSON.stringify((js[k] || [])[i])} (n PY=${py[k].length} JS=${(js[k] || []).length})`);
    }
  } else console.log(`✓ ${nama}: load ${py.load ? py.load.length : py.load_error} baris, fetch ${py.fetch ? py.fetch.length : py.fetch_error} baris`);
}
console.log(`\n${Object.keys(SK).length - gagal}/${Object.keys(SK).length} skenario ClickUp identik`);
process.exitCode = gagal ? 1 : 0;

// Tes diferensial: kode Python ASLI Lydia vs port Apps Script, input sama → keluaran harus identik.
// Pemakaian: node run-diff.mjs <folder-kasus> [nama-kasus]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { mbAnswer } from './mb-key.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = ['01_Py.js', '10_Laporan.js'].map((f) => readFileSync(path.join(here, '..', f), 'utf8'));
const NO_CREDS = 'kredensial Metabase belum ada (env METABASE_API_KEY / METABASE_USER+PASS, atau /root/.hermes/state/metabase_creds.json)';

export function runJs(inp) {
  const ctx = vm.createContext({ console });
  SRC.forEach((s, i) => vm.runInContext(s, ctx, { filename: ['01_Py.js', '10_Laporan.js'][i] }));
  const L = vm.runInContext('LydiaLaporan', ctx);
  const Py = vm.runInContext('Py', ctx);
  const mb = { dataset: (sql) => mbAnswer(inp.metabase, sql), dataset_full: (sql) => mbAnswer(inp.metabase, sql) };
  const io = {
    sheetsGet: (range) => (inp.ranges[range] === undefined ? {} : { values: JSON.parse(JSON.stringify(inp.ranges[range])) }),
    metabase: inp.metabase_off ? null : mb,
    metabaseWhy: inp.metabase_off ? NO_CREDS : '',
    verifyOpta: inp.verify_opta !== false,
    readCache: (kind) => (inp.r3mmp_cache && inp.r3mmp_cache[kind] ? JSON.parse(JSON.stringify(inp.r3mmp_cache[kind])) : null),
  };
  const out = {};
  try {
    const now = Py.witaNow(Date.parse(inp.now.replace(/(\.\d{3})\d+/, '$1')));
    const book = L.loadBook(io);
    out.A = L.resolveA(book, now);
    out.cg_last = book.cg_last;
    const full = L.build(io, book, inp.tasks || [], now, inp.clickup_err || null);
    out.full = full;
    const parts = L.splitParts(full);
    out.cg = parts.CG;
    out.cs = L.renumberCs(parts.CS);
    out.finds = JSON.parse(JSON.stringify(L.state.lastNaFindings));
  } catch (e) {
    out.error = String(e && e.stack ? e.stack : e);
  }
  return out;
}

export function runPy(file) {
  const r = execFileSync('python', ['-I', path.join(here, 'harness_lydia.py'), file], { maxBuffer: 64 << 20 });
  return JSON.parse(r.toString('utf8'));
}

const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));

function firstDiff(a, b) {
  const la = String(a).split('\n'),
    lb = String(b).split('\n');
  for (let i = 0; i < Math.max(la.length, lb.length); i++)
    if (la[i] !== lb[i]) return `baris ${i + 1}\n   PY: ${JSON.stringify(la[i])}\n   JS: ${JSON.stringify(lb[i])}`;
  return '(sama)';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  const only = process.argv[3];
  const files = readdirSync(dir).filter((f) => f.endsWith('.json') && !f.endsWith('.out.json') && (!only || f === only + '.json'));
  let ok = 0;
  for (const f of files) {
    const file = path.join(dir, f);
    const inp = JSON.parse(readFileSync(file, 'utf8'));
    const py = runPy(file),
      js = runJs(inp);
    writeFileSync(file.replace(/\.json$/, '.out.json'), JSON.stringify({ py, js }, null, 1));
    const bad = [];
    if (py.error || js.error) {
      if (!(py.error && js.error)) bad.push(`error PY=${py.error || '-'} | JS=${js.error || '-'}`);
    } else {
      for (const k of ['A', 'cg_last', 'full', 'cg', 'cs']) if (py[k] !== js[k]) bad.push(`${k}: ${typeof py[k] === 'string' && py[k].includes('\n') ? firstDiff(py[k], js[k]) : JSON.stringify(py[k]) + ' ≠ ' + JSON.stringify(js[k])}`);
      if (canon(py.finds) !== canon(js.finds)) bad.push('finds berbeda');
    }
    if (bad.length) console.log(`✗ ${f}\n  ` + bad.join('\n  '));
    else {
      ok++;
      console.log(`✓ ${f}${py.error ? ' (keduanya error: ' + py.error + ')' : ''}`);
    }
  }
  console.log(`\n${ok}/${files.length} identik`);
  process.exitCode = ok === files.length ? 0 : 1;
}

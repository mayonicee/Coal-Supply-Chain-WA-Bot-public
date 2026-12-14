// Kasus sintetis untuk perubahan Lydia 14 Des (docs/lydia-bot/kode-20261214): input golden 8 Des dimutasi supaya
// SETIAP cabang baru terpicu (Pit ROM negatif dengan/tanpa CPP negatif, blok "Stock perlu dinaikkan",
// "Mendekati penuh" hanya proyeksi d > A, CPP yang kelebihan tidak diulang tapi Pit ROM-nya tetap, tanpa Metabase,
// tanpa verifikasi OPTA). Tiap kasus: Python asli vs Apps Script harus identik byte-per-byte, DAN penanda cabang
// (harus ada / tidak boleh ada) dicek supaya kasusnya benar-benar menguji yang dimaksud.
// Pemakaian: node kasus-14des.mjs <folder run-sama> <tag> <folder-kerja>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { mbKey } from './mb-key.mjs';
import { runJs, runPy } from './run-diff.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const [dir, tag, work] = process.argv.slice(2);
if (!work) throw new Error('pakai: node kasus-14des.mjs <folder run-sama> <tag> <folder-kerja>');
mkdirSync(work, { recursive: true });
const baca = (f) => readFileSync(path.join(dir, `${tag}_${f}`), 'utf8');
const sheet = JSON.parse(baca('sheet.json'));
const meta = JSON.parse(baca('META.json'));
const raw = JSON.parse(baca('rawlog_CS.json'));
const metabase = {};
for (const q of raw.metabase) metabase[mbKey(q.sql)] = q.hasil;
const cu = raw.clickup[0];
const base = {
  now: meta.hasil.CS.now_iso,
  ranges: sheet.range,
  metabase,
  r3mmp_cache: { cg: JSON.parse(baca('cache_opta_r3mmp_2026.json')), barg: JSON.parse(baca('cache_opta_r3mmp_2026_barg.json')) },
  tasks: cu.rows.map(({ id, name, status, due, site, dic }) => ({ id, name, status, due, site, dic })),
  clickup_err: cu.error || null,
};

// Baris sheet (sama dengan konstanta 10_Laporan.js / scm_supply_chain_report.py)
const CPP = { LMO: 41, 'BMO 1&2': 42, SMO: 43, GMO: 44, BMO3: 45 };
const PITROM = { LMO: 77, 'BMO 1&2': 78, SMO: 79, GMO: 80, BMO3: 81 };
const CAP_PITROM = { LMO: 85, 'BMO 1&2': 86, SMO: 87, GMO: 88, BMO3: 89 };
const CAP_CPP = { LMO: 93, 'BMO 1&2': 94, SMO: 95, GMO: 96, BMO3: 97 };
const SITES = Object.keys(CPP);
const GRID = "'Skenario 0'!A1:CT140";

// Peta tanggal → kolom & A, dibaca lewat loadBook JS (logika sama dengan Python, sudah diuji golden).
const ctx = vm.createContext({ console });
for (const f of ['01_Py.js', '10_Laporan.js']) vm.runInContext(readFileSync(path.join(here, '..', f), 'utf8'), ctx, { filename: f });
const L = vm.runInContext('LydiaLaporan', ctx);
const Py = vm.runInContext('Py', ctx);
const io0 = { sheetsGet: (r) => (base.ranges[r] === undefined ? {} : { values: JSON.parse(JSON.stringify(base.ranges[r])) }), metabase: null, metabaseWhy: '', verifyOpta: false, readCache: () => null };
const book0 = L.loadBook(io0);
const A = L.resolveA(book0, Py.witaNow(Date.parse(base.now)));
const dates = book0.dates;
const lbOf = (s) => book0.last_barging(s);
const nanti = dates.filter((d) => d > A);
const plus = (n) => Py.addDays(A, n);

function salin() {
  return JSON.parse(JSON.stringify(base));
}
function sel(inp, row, d) {
  const g = inp.ranges[GRID];
  const c = book0.dc.get(d);
  const r = g[row - 1];
  return r && c < r.length ? r[c] : '';
}
function set(inp, row, d, v) {
  const g = inp.ranges[GRID];
  const c = book0.dc.get(d);
  if (c === undefined) throw new Error(`tanggal ${d} tidak ada di sheet`);
  while (g.length < row) g.push([]);
  const r = g[row - 1];
  while (r.length <= c) r.push('');
  r[c] = v;
}
const cap = (row) => Number(sel(base, row, '2026-12-31'));
function netralkanCppNegatif(inp) {
  for (const s of SITES) for (const d of dates) if (typeof sel(inp, CPP[s], d) === 'number' && sel(inp, CPP[s], d) < 0) set(inp, CPP[s], d, 0.5);
}

const kasus = {
  'pitrom-neg-tanpa-cpp-neg': {
    // Bug _satu_desimal Lydia (NameError): Pit ROM negatif, CPP negatif tidak ada.
    ubah: (inp) => {
      netralkanCppNegatif(inp);
      set(inp, PITROM.LMO, plus(1), -4200.0);
    },
    ada: ['🔻 *Stock negatif*', '▪ Pit ROM LMO mulai *' + L.hd(plus(1)) + '*'],
    tidak: ['▪ CPP BMO3 mulai'],
  },
  'pitrom-neg-dan-cpp-neg': {
    ubah: (inp) => set(inp, PITROM.LMO, plus(1), -4200.0),
    ada: ['▪ Pit ROM LMO mulai *' + L.hd(plus(1)) + '*'],
  },
  'pitrom-neg-sampai-akhir': {
    // Pit ROM negatif sampai akhir barging → Bagian 4 tanpa % kap.; dikecualikan dari "dinaikkan".
    ubah: (inp) => nanti.forEach((d, i) => set(inp, PITROM.SMO, d, -1000.0 - 37 * i)),
    ada: ['▪ SMO *−', '▪ Pit ROM SMO mulai *' + L.hd(plus(1)) + '*'],
    tidak: ['▪ Pit ROM SMO 4.829 t'],
  },
  'cpp-over-pitrom-95': {
    // Lydia _uji_pitrom_neg bagian 2: CPP LMO kelebihan → tidak diulang di ≥90%, Pit ROM LMO 95% tetap muncul.
    ubah: (inp) => {
      set(inp, CPP.LMO, plus(2), cap(CAP_CPP.LMO) * 1.1);
      nanti.forEach((d) => set(inp, PITROM.LMO, d, cap(CAP_PITROM.LMO) * 0.95));
    },
    ada: ['▪ CPP LMO ', '▪ Pit ROM LMO ', '⚠️ *Mendekati penuh'],
    tidakDiBlok: ['⚠️ *Mendekati penuh', '▪ CPP LMO '],
  },
  'mendekati-hanya-aktual': {
    // ≥90% hanya di hari A (aktual) → tidak boleh muncul (aturan baru d > A).
    ubah: (inp) => {
      for (const d of dates) if (d >= A) set(inp, CPP.SMO, d, cap(CAP_CPP.SMO) * 0.5);
      set(inp, CPP.SMO, A, cap(CAP_CPP.SMO) * 0.95);
    },
    tidak: ['▪ CPP SMO '],
  },
  'mendekati-nilai-tanggal-mulai': {
    // nilai = tanggal "mulai", bukan akhir barging
    ubah: (inp) => {
      for (const d of dates) if (d >= A) set(inp, CPP.GMO, d, cap(CAP_CPP.GMO) * 0.5);
      set(inp, CPP.GMO, plus(3), cap(CAP_CPP.GMO) * 0.93);
    },
    ada: ['▪ CPP GMO ' + Py.fixed((cap(CAP_CPP.GMO) * 0.93) / 1000, 1).replace('.', ',') + ' kton · 93% kap. mulai ' + L.hd(plus(3))],
  },
  'dinaikkan-cpp-tipis': {
    ubah: (inp) => set(inp, CPP.GMO, lbOf('GMO'), 1234.0),
    ada: ['▪ CPP GMO 1.234 t (±1 hari barging)'],
  },
  'dinaikkan-tidak-ada': {
    ubah: (inp) => {
      for (const s of SITES) {
        if (lbOf(s)) set(inp, CPP[s], lbOf(s), 5e6); // jauh di atas AMBANG_STOK_HARI hari barging plan
        if (cap(CAP_PITROM[s])) for (const d of dates) if (d >= A) set(inp, PITROM[s], d, cap(CAP_PITROM[s]) * 0.6);
      }
    },
    ada: ['⬆️ *Stock perlu dinaikkan*\n▪ Tidak ada'],
  },
  'metabase-mati': {
    // plan R3MMP & barging plan None → "dinaikkan" tidak bisa menilai
    ubah: (inp) => {
      inp.metabase_off = true;
      inp.r3mmp_cache = null;
    },
    ada: ['⬆️ *Stock perlu dinaikkan*\n▪ Tidak ada'],
  },
  'tanpa-verifikasi-opta': {
    ubah: (inp) => {
      inp.verify_opta = false;
    },
    tidak: ['_Koreksi OPTA'],
  },
  'koreksi-opta-dasar': {
    ubah: () => {},
    ada: ['_Koreksi OPTA +12,9 kton pada 8 hari (Sheet kurang BMO 1); Sheet/dashboard 32,39 Mt._'],
  },
};

let ok = 0,
  n = 0;
for (const [nama, k] of Object.entries(kasus)) {
  n++;
  const inp = salin();
  k.ubah(inp);
  const file = path.join(work, `k14-${nama}.json`);
  writeFileSync(file, JSON.stringify(inp));
  const py = runPy(file),
    js = runJs(inp);
  const bad = [];
  if (py.error || js.error) bad.push(`error PY=${py.error || '-'} | JS=${js.error ? js.error.split('\n')[0] : '-'}`);
  else {
    if (py.cs !== js.cs) {
      const a = py.cs.split('\n'),
        b = js.cs.split('\n');
      const i = a.findIndex((l, j) => l !== b[j]);
      bad.push(`CS beda baris ${i + 1}\n     PY: ${JSON.stringify(a[i])}\n     JS: ${JSON.stringify(b[i])}`);
    }
    if (py.full !== js.full) bad.push('full beda');
    for (const t of k.ada || []) if (!py.cs.includes(t)) bad.push(`penanda tidak muncul: ${JSON.stringify(t)}`);
    for (const t of k.tidak || []) if (py.cs.includes(t)) bad.push(`penanda tak boleh muncul: ${JSON.stringify(t)}`);
    if (k.tidakDiBlok) {
      const [blok, t] = k.tidakDiBlok;
      const seg = py.cs.slice(py.cs.indexOf(blok)).split('\n\n')[0];
      if (seg.includes(t)) bad.push(`${JSON.stringify(t)} dobel di blok ${blok}`);
    }
  }
  if (bad.length) console.log(`✗ ${nama}\n   ` + bad.join('\n   '));
  else {
    ok++;
    console.log(`✓ ${nama}: CS identik (${py.cs.length} char)`);
  }
}
console.log(`\n${ok}/${n} kasus 14 Des identik (A = ${A})`);
process.exitCode = ok === n ? 0 : 1;

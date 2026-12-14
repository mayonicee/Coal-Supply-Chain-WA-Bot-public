// Tes GOLDEN: teks CG/CS yang BENAR-BENAR dihasilkan Lydia Bot di produksi (satu run, sheet + Metabase + ClickUp +
// cache R3MMP terekam) harus sama byte-per-byte dengan (a) kode Python asli lewat harness, dan (b) port Apps Script.
// Pemakaian: node golden.mjs <folder run-sama> <tag, mis. 2026-12-08_run2> <folder-kerja>
//
// Sejak paket Lydia 14 Des (docs/lydia-bot/kode-20261214) kode Python asli BERBEDA dari kode yang membuat teks
// produksi 8 Des. Maka: (1) Apps Script WAJIB identik byte-per-byte dengan Python asli; (2) selisih Python asli vs
// teks produksi hanya boleh persis daftar PERUBAHAN_LYDIA di bawah (baris hilang/baris baru), tidak lebih tidak kurang.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { mbKey } from './mb-key.mjs';
import { runJs, runPy } from './run-diff.mjs';

// Selisih teks produksi 8 Des → kode Lydia 14 Des (fix-14des-final): koreksi OPTA di outlook CG, k1s() 1 desimal di
// outlook barging, blok "Stock perlu dinaikkan" yang kini selalu dicetak & benar-benar memeriksa stock rendah.
const PERUBAHAN_LYDIA = {
  CG: { hilang: [], baru: [] },
  CS: {
    hilang: ['▪ BMO3 0,99 / 1,02 Mt _(−8 kton)_', '▪ GMO 7,85 / 7,92 Mt _(−4 kton)_', '*Total 32,29 / 32,58 Mt* _(−12 kton)_'],
    baru: [
      '_Koreksi OPTA +12,9 kton pada 8 hari (Sheet kurang BMO 1); Sheet/dashboard 32,39 Mt._',
      '▪ BMO3 0,99 / 1,02 Mt _(−8,4 kton)_',
      '▪ GMO 7,85 / 7,92 Mt _(−3,7 kton)_',
      '*Total 32,29 / 32,58 Mt* _(−12,1 kton)_',
      '',
      '⬆️ *Stock perlu dinaikkan*',
      '▪ CPP BMO 1&2 210.739 t (±5 hari barging)',
      '▪ Pit ROM SMO 4.829 t pada 7 Des',
    ],
  },
};
/** Selisih baris (multiset) a → b: [hilang, baru]. */
function selisih(a, b) {
  const sisa = new Map();
  for (const l of b) sisa.set(l, (sisa.get(l) || 0) + 1);
  const hilang = [];
  for (const l of a) {
    if (sisa.get(l)) sisa.set(l, sisa.get(l) - 1);
    else hilang.push(l);
  }
  const baru = [];
  const pakai = new Map();
  for (const l of a) pakai.set(l, (pakai.get(l) || 0) + 1);
  for (const l of b) {
    if (pakai.get(l)) pakai.set(l, pakai.get(l) - 1);
    else baru.push(l);
  }
  return [hilang, baru];
}

const [dir, tag, work] = process.argv.slice(2);
if (!work) throw new Error('pakai: node golden.mjs <folder run-sama> <tag> <folder-kerja>');
mkdirSync(work, { recursive: true });
const baca = (f) => readFileSync(path.join(dir, `${tag}_${f}`), 'utf8');
const sheet = JSON.parse(baca('sheet.json'));
const meta = JSON.parse(baca('META.json'));
const cache = { cg: JSON.parse(baca('cache_opta_r3mmp_2026.json')), barg: JSON.parse(baca('cache_opta_r3mmp_2026_barg.json')) };

let gagal = 0;
for (const part of ['CG', 'CS']) {
  const raw = JSON.parse(baca(`rawlog_${part}.json`));
  const metabase = {};
  for (const q of raw.metabase) {
    const k = mbKey(q.sql);
    if (metabase[k] && JSON.stringify(metabase[k]) !== JSON.stringify(q.hasil)) console.log(`  ! ${part}: SQL ${k} dipanggil dua kali dengan hasil BERBEDA`);
    metabase[k] = q.hasil;
  }
  const cu = raw.clickup[0];
  const want0 = baca(`teks_${part}.txt`);
  // now_iso direkam run_sama2b SEBELUM fetch ClickUp (~30 dtk); generate() membaca now_wita() SESUDAHNYA.
  // Teks hanya memakai tanggal + HH:MM, jadi pakai menit yang tercetak di footer Lydia sendiri bila bergeser.
  let now = meta.hasil[part].now_iso;
  const jam = want0.match(/dihitung \d{2} \S+ (\d{2}):(\d{2}) WITA/);
  if (jam && now.slice(11, 16) !== `${jam[1]}:${jam[2]}`) {
    console.log(`  i ${part}: now_iso ${now.slice(11, 19)} → ${jam[1]}:${jam[2]}:00 (menit di footer Lydia)`);
    now = `${now.slice(0, 11)}${jam[1]}:${jam[2]}:00+08:00`;
  }
  const inp = {
    now,
    ranges: sheet.range,
    metabase,
    r3mmp_cache: cache,
    tasks: cu.rows.map(({ id, name, status, due, site, dic }) => ({ id, name, status, due, site, dic })),
    clickup_err: cu.error || null,
  };
  const file = path.join(work, `golden-${part}.json`);
  writeFileSync(file, JSON.stringify(inp));
  const want = baca(`teks_${part}.txt`);
  const py = runPy(file),
    js = runJs(inp);
  const key = part.toLowerCase();
  writeFileSync(path.join(work, `golden-${part}.out.json`), JSON.stringify({ want, py: py[key] ?? py.error, js: js[key] ?? js.error }, null, 1));
  const pyT = py[key] ?? py.error,
    jsT = js[key] ?? js.error;
  // (1) Apps Script = Python asli (kode Lydia terbaru), byte-per-byte.
  if (jsT === pyT) console.log(`✓ ${part} Apps Script = Python asli (${String(pyT).length} char)`);
  else {
    gagal++;
    const a = String(pyT).split('\n'),
      b = String(jsT).split('\n');
    const i = a.findIndex((l, n) => l !== b[n]);
    console.log(`✗ ${part} Apps Script beda dari Python asli di baris ${i + 1}\n   PYTHON: ${JSON.stringify(a[i])}\n   JS    : ${JSON.stringify(b[i])}`);
  }
  // (2) Python asli vs teks produksi: selisih harus persis PERUBAHAN_LYDIA.
  const [hilang, baru] = selisih(want.split('\n'), String(pyT).split('\n'));
  // Daftar selisih hanya untuk dump 8 Des (dibuat kode Lydia lama); run lain (mis. 2026-12-14_run1) harus sama persis.
  const harap = tag === '2026-12-08_run2' ? PERUBAHAN_LYDIA[part] : { hilang: [], baru: [] };
  const sama = (x, y) => JSON.stringify([...x].sort()) === JSON.stringify([...y].sort());
  if (sama(hilang, harap.hilang) && sama(baru, harap.baru))
    console.log(`✓ ${part} Python asli = teks Lydia ${tag}` + (hilang.length + baru.length ? ` + ${hilang.length} baris diganti/${baru.length} baris baru (perubahan Lydia 14 Des)` : ''));
  else {
    gagal++;
    console.log(`✗ ${part} selisih Python asli vs teks Lydia ${tag} tidak sesuai PERUBAHAN_LYDIA\n   hilang: ${JSON.stringify(hilang)}\n   baru  : ${JSON.stringify(baru)}`);
  }
}
process.exitCode = gagal ? 1 : 0;

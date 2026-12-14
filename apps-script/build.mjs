// Build project Apps Script siap pakai:
//   dist/lydia/        PORT LYDIA BOT (pesan identik dengan bot produksi Hermes) ← yang dipasang
//   dist/versi-kode/   versi 1 (acuan bot TS) — arsip, jangan dipasang
// Masing-masing berisi file terpisah (untuk clasp push) + SATU-FILE.gs (untuk copy-paste ke editor).
//   node build.mjs
import { build } from 'esbuild';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const p = (...a) => path.join(here, ...a);

const res = await build({
  entryPoints: [p('core/entry.ts')],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'WaCore',
  platform: 'neutral',
  target: 'es2019',
  charset: 'utf8',
  legalComments: 'none',
  alias: { xlsx: p('core/xlsx-shim.ts') },
  logLevel: 'warning',
});
const core =
  '// =============================================================================\n' +
  '//  00_WaCore.js — DIBUAT OTOMATIS oleh apps-script/build.mjs. JANGAN DIEDIT DI SINI.\n' +
  '//  Isinya rumus & template laporan dari kode bot (folder src/), sama dengan dashboard.\n' +
  '//  Ubah rumus di src/, lalu jalankan `npm run build` di folder apps-script/.\n' +
  '// =============================================================================\n' +
  res.outputFiles[0].text.replace(/^var WaCore = /m, 'var WaCore = ');

const manifest = {
  timeZone: 'Asia/Makassar',
  runtimeVersion: 'V8',
  exceptionLogging: 'STACKDRIVER',
  oauthScopes: [
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/script.external_request',
    'https://www.googleapis.com/auth/script.scriptapp',
  ],
};

const list = (dir) =>
  readdirSync(p(dir))
    .filter((f) => f.endsWith('.js'))
    .sort()
    .map((f) => ({ name: f, text: readFileSync(p(dir, f), 'utf8') }));

for (const v of ['versi-kode']) {
  const out = p('dist', v);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const files = [{ name: '00_WaCore.js', text: core }, ...list('gas'), ...list(v)].sort((a, b) => a.name.localeCompare(b.name));
  for (const f of files) writeFileSync(path.join(out, f.name), f.text);
  writeFileSync(path.join(out, 'appsscript.json'), JSON.stringify(manifest, null, 2) + '\n');
  // Satu file untuk copy-paste: urutan sama (WaCore paling atas).
  const one = files.map((f) => `// ##### ${f.name} #####\n${f.text}`).join('\n\n');
  writeFileSync(path.join(out, 'SATU-FILE.gs'), `// Laporan WA CG & CS — ${v} — tempel SELURUH isi file ini ke Code.gs di editor Apps Script.\n\n${one}`);
  console.log(`${v}: ${files.length} file, SATU-FILE.gs ${(one.length / 1024).toFixed(0)} KB`);
}

// ---------------------------------------------------------------- dist/lydia
// Urutan file PENTING: modul saling memakai saat dimuat (Py → Laporan → Gerbang → Pipeline → ClickUp → Gas).
{
  const out = p('dist', 'lydia');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const files = list('lydia');
  for (const f of files) writeFileSync(path.join(out, f.name), f.text);
  const lydiaManifest = {
    timeZone: 'Asia/Makassar',
    runtimeVersion: 'V8',
    exceptionLogging: 'STACKDRIVER',
    dependencies: { enabledAdvancedServices: [{ userSymbol: 'Sheets', serviceId: 'sheets', version: 'v4' }] },
    oauthScopes: [
      'https://www.googleapis.com/auth/spreadsheets.readonly',
      'https://www.googleapis.com/auth/script.external_request',
      'https://www.googleapis.com/auth/script.scriptapp',
      'https://www.googleapis.com/auth/drive',
    ],
  };
  writeFileSync(path.join(out, 'appsscript.json'), JSON.stringify(lydiaManifest, null, 2) + '\n');
  const one = files.map((f) => `// ##### ${f.name} #####\n${f.text}`).join('\n\n');
  writeFileSync(
    path.join(out, 'SATU-FILE.gs'),
    '// Laporan WA CG & CS — port Lydia Bot — tempel SELURUH isi file ini ke Code.gs di editor Apps Script.\n' +
      '// Wajib: aktifkan layanan lanjutan "Google Sheets API" (Services → + → Google Sheets API, v4, ID: Sheets).\n\n' +
      one,
  );
  console.log(`lydia: ${files.length} file, SATU-FILE.gs ${(one.length / 1024).toFixed(0)} KB`);
}

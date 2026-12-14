// Jalankan semua tes port Lydia sekaligus:  npm run test:lydia   (atau: node lydia/test/semua.mjs [<folder-kasus-run-diff>])
// Butuh: Node ≥ 18 + Python 3 (menjalankan kode ASLI Lydia di docs/lydia-bot/kode-20261214/kode sebagai pembanding).
// Data uji: docs/lydia-bot/run-sama2-20261208 (dump produksi 8 Des 08:24). run-diff 30 kasus hanya jalan bila
// folder kasusnya diberikan (dibuat gen-cases.mjs dari xlsx live — data nyata, tidak disimpan di repo).
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const run2 = path.join(here, '..', '..', '..', 'docs', 'lydia-bot', 'run-sama2-20261208', 'run-sama');
const tag = '2026-12-08_run2';
const work = mkdtempSync(path.join(os.tmpdir(), 'lydia-tes-'));
const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' };
delete env.WA_PROVIDER; // jangan pernah kirim sungguhan saat tes

const suites = [
  ['golden (teks produksi Lydia)', 'golden.mjs', [run2, tag, path.join(work, 'golden')]],
  ['kasus-14des (cabang baru Lydia 14 Des)', 'kasus-14des.mjs', [run2, tag, path.join(work, 'k14')]],
  ['sim-hari (pipeline sehari)', 'sim-hari.mjs', [run2, tag, path.join(work, 'sim')]],
  ['clickup-diff', 'clickup-diff.mjs', [path.join(work, 'cu')]],
  ['gas-e2e (emulator Apps Script)', 'gas-e2e.mjs', [run2, tag, path.join(work, 'e2e')]],
];
if (process.argv[2]) suites.unshift(['run-diff (kasus laporan)', 'run-diff.mjs', [process.argv[2]]]);

const hasil = [];
for (const [nama, file, args] of suites) {
  console.log(`\n=== ${nama} ===`);
  const r = spawnSync(process.execPath, [path.join(here, file), ...args], { stdio: 'inherit', env });
  hasil.push([nama, r.status === 0]);
}
rmSync(work, { recursive: true, force: true });
console.log('\n=== RINGKASAN ===');
for (const [nama, ok] of hasil) console.log(`${ok ? 'LULUS' : 'GAGAL'}  ${nama}`);
if (!process.argv[2]) console.log('(run-diff dilewati — beri folder kasus dari gen-cases.mjs untuk ikut menjalankannya)');
process.exitCode = hasil.every(([, ok]) => ok) ? 0 : 1;

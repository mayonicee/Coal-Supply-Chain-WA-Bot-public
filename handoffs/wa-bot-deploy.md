# Deploy bot WA: DUA versi terpisah (Vercel TS & Apps Script Lydia) + repo GitHub private
Status: BERJALAN · Service: seluruh repo bot · Diperbarui: 2026-12-08

## Keputusan user (8 Des)
- Dua versi dibuat terpisah dan keduanya harus jalan: (A) Vercel TS + cron-job.org, (B) apps-script/ (port Lydia, trigger Apps Script).
  Satu repo, dua deploy: apps-script/versi-kode & tesnya mengimpor ../../src, jadi tidak bisa dipecah ke repo lain tanpa refactor.
- Repo private di akun **akbarfadhilla**. docs/lydia-bot ikut (tanpa __pycache__/zip).

## Status terakhir
- ✅ Tes sebelum commit: bot 59/59 · apps-script 18/18 · test:lydia LULUS semua.
- ✅ 8 Des 19b4d52: jadwal 5 sesi (20 slot, 07:45–15:30); crontab cron-job.org `*/15 7-15 * * *` Asia/Makassar
  (simulasi: 20/20 slot tepat sekali). cron-job.org "Karina Bot" sudah dibuat user; URL harus diakhiri /api/wa-cron?slot=auto.
  karina-bot.vercel.app = Vercel tim bipc1, terhubung ke GitHub akbarfadhilla/Coal-Supply-Chain-WA-Bot (main).
- ✅ 8 Des 13:46 WITA: kode 5 sesi (696708f) di-deploy production lewat Vercel CLI dari `git archive HEAD`
  (dpl_FAiiEz6s9GV5un1pyBKJgZPMWjDA; build: 59/59 tes, termasuk "5 sesi = 20 slot"); /api/wa-cron tanpa header = 401.
- ✅ 8 Des: GitHub main = 5e89c81 (di-push akun **mayonicee**, kini collaborator write; remote origin TANPA `akbarfadhilla@`).
  5e89c81 = Telegram & Meta Cloud API/bot tanya-jawab DIHAPUS (tes bot 30/30, apps-script 18/18, lydia LULUS).
- ✅ 8 Des 15:20 WITA: production = 7a17b4e, deploy CLI sebagai akbarfadhilla dari `git archive HEAD`
  (karina-ptj7nu3np-bipc1; build 30/30; /api/wa-cron 401, /api/wa-webhook 404).
- ⚠️ Auto-deploy dari GitHub TERBLOKIR bila PEMBUAT COMMIT bukan akbarfadhilla ("commit author doesn't have permission").
  Tim bipc1 = paket Hobby → tidak bisa menambah anggota tim. Jalan: commit dengan identitas git akbarfadhilla di repo ini,
  atau deploy CLI (`git archive HEAD` → folder sementara → `vercel link --project karina-bot --scope bipc1` → `vercel deploy --prod`).
- 9 Des: KEPUTUSAN USER = `.env.example` dihapus (cukup `.env` lokal); rujukan README/docs diarahkan ke README
  "Di mana env". Commit 025f174 di branch `bersih-kode` (BELUM merge ke main) — lihat BERSIH_20261209.md.
- ⚠️ Env production baru 7: CLICKUP_VIEW_ID, METABASE_DB_ID/API_KEY/URL, WA_TRIAL_GROUP, FONNTE_TOKEN, ClickUp_API.
  KURANG: CRON_SECRET (tanpa ini SEMUA panggilan cron 401), UPSTASH_REDIS_REST_URL/TOKEN (di Vercel wajib),
  WA_OPS_GROUP, WA_ADMIN_CHAT, WA_PROVIDER (kosong = dry-run).
- ✅ Versi A lokal: `npm run wa:jadwal -- run cg-1-trial --live` → VALID (dry-run, WA_PROVIDER kosong saat itu).
- `.env.example` di laptop berisi token asli (salah tempel) → SENGAJA tidak di-commit; user kembalikan sendiri.
- `image.png` di root = screenshot nomor HP anggota grup → di-.gitignore (/*.png), jangan di-commit.

## Langkah berikutnya
1. [x] Repo private dibuat & di-push (main = 5e89c81). [x] Production = 7a17b4e (CLI). [ ] Auto-deploy: putuskan identitas commit (lihat ⚠️ di atas).
2. [ ] Versi A: Vercel project baru (import repo, root = folder repo) → env (README "Di mana env") → Upstash → CRON_SECRET.
3. [ ] Versi A: cron-job.org `GET /api/wa-cron?slot=auto` tiap 15 mnt Asia/Makassar + header Bearer → Test run = dry-run.
4. [ ] Versi B: pasang dist/lydia/SATU-FILE.gs di script.google.com (apps-script/README "Pemasangan"), Script Properties,
       cekKoneksi, dry-run sehari.
5. [ ] Uji kirim ke grup UJI: A dan B jangan ke grup yang sama tanpa sadar (pesan dobel; Lydia/Hermes juga kirim ke Trial).
6. [ ] Pilih SATU versi untuk Kemilau, hanya setelah job Lydia di Hermes dimatikan.

## Jangan lakukan
- Jangan isi grup Kemilau di A maupun B selama Lydia (Hermes) masih kirim → laporan dobel di grup kerja.
- Jangan commit `.env.example` yang berisi token; jangan commit gambar di root.
- Token ClickUp & Fonnte sempat tampil di screenshot chat 8 Des → regenerate sebelum produksi.

# Laporan WA (CG & CS) versi Google Apps Script — samakan dengan Lydia Bot
Status: BERJALAN · Service: apps-script/ (project bot) · Diperbarui: 2026-12-08 (dist/lydia siap pasang, semua tes lulus)

## Sedang dikerjakan
Menerjemahkan kode Lydia Bot (Hermes, yang mengirim WA di produksi) ke Apps Script, supaya pesan CG & CS identik.
Versi apps-script pertama (2 varian, acuan bot TS) SELESAI & 26 tes lulus, tapi acuannya ternyata SALAH → tidak dipasang.

## Status terakhir
- ✅ 8 Des: port laporan (file 1+5+6) → `apps-script/lydia/01_Py.js` (perilaku Python) + `10_Laporan.js` (LydiaLaporan).
  Tes diferensial `apps-script/lydia/test/` (harness_lydia.py jalankan Python ASLI; run-diff.mjs bandingkan) →
  **30/30 kasus identik** (full/cg/cs/A/cg_last/finds): jam sesi, besok/lusa, batas bulan, akhir tahun, sync dihapus,
  n/a kode a/b/c, OPTA≠sheet, Metabase mati/error, R3MMP error/bolong, ClickUp error/kosong, verify off.
  Jalankan: `node lydia/test/gen-cases.mjs <sheet.xlsx> <rawlog.json> <dir>` lalu `node lydia/test/run-diff.mjs <dir>`
  (xlsx live 7 Des 14:29 ada di scratchpad sesi — data nyata, jangan di-commit).
- BELUM commit: seluruh `apps-script/` (lydia/ + versi-kode arsip), docs/lydia-bot/, handoffs/.
- Kode Lydia diterima 7 Des (hash zip cocok): `docs/lydia-bot/kode-20261207/` (file-1 report 1827 baris, 2 completeness,
  3 pipeline, 4 clickup, 5 audit_fix, 6 opta_plan). Semua sudah dibaca. Kurang: `scm_snapshot.py` (dipakai file 2/3),
  `scm_ringkasan_harian.py` (16:00), definisi cron/wrapper.
- Data mentah 16:15 (Metabase 15 query + ClickUp 14 task, K1 16:10:02): `docs/lydia-bot/rawlog-20261207/`.
  TIDAK memuat: query R3MMP (Lydia cache 12 jam), teks hasil Lydia untuk run itu, isi sheet saat itu.
- Spesifikasi ringkas `docs/lydia-bot/SPEK.md` + 3 pesan asli `contoh-*.txt` (07:46, 12:01, 13:16).

## Temuan dari kode Lydia (yang mengubah rancangan)
- Lydia membaca sheet per NOMOR BARIS tetap: Skenario 0 A1:CT140 (UNFORMATTED), Plan A1:R110, OPTA_sync_log A2:H2000 & K1.
  Baris: CG_CUM 15-19, CG harian 3-7, BARG_CUM 34-38, BARG_DAY 27-31, CPP 41-45, SUARAN 46, CPP_TOT 40, PITROM 77-81,
  PITROM_TOT 76, CAP_PITROM 85-89, CAP_CPP 93-97, CAP_SUARAN 98, hauling 11/12 (harian) 23/24 (kum), BinSua BMO 102;
  Plan: RTC 35-39, PTC 58-62, hauling 50/51. Urutan baris sheet LMO,BMO,SMO,GMO,BMO3.
- Satu build() → teks penuh, lalu split_parts: CG = BAGIAN 1 tanpa baris kosong; CS = bagian 2–6 dinomori ulang 1–5.
- "Aktual" per sel hanya bila OPTA_sync_log punya (section, site) di tanggal itu; selain itu audit OPTA / p3 / n/a.
- Ada blok yang belum muncul di contoh: "⬆️ Stock perlu dinaikkan / ▪ Tidak ada", "⚠️ Mendekati penuh (≥90%)",
  catatan "⚠️ data H-1 belum masuk", "_Verifikasi OPTA gagal_".
- versi-rumus TIDAK realistis menyamai Lydia (audit OPTA per hari via Metabase tidak bisa jadi rumus sheet) → usul dihentikan.
- Pembulatan Python `f"{x:.1f}"` = half-even pada nilai biner pas; JS toFixed = half-up → perlu helper sendiri.

## Langkah berikutnya
1. [x] 8 Des diterima (zip asli di `docs/lydia-bot/zip/`, di-.gitignore; hash kode 503616…ce7 cocok):
       `kode-20261208/kode-scm/` (file 1–8 SAMA persis dgn 7 Des; baru: file-9 scm_snapshot, file-10 ringkasan_harian),
       `jadwal-20261208/jadwal-cron/` (21 job hermes cron, JADWAL.md, ENV-YANG-DIPAKAI.md, 27 wrapper),
       `run-sama-20261208/run-sama/` (teks CG/CS + rawlog 17 SQL termasuk status/p3 asli + cache R3MMP, run 08:13).
       KEPUTUSAN USER 8 Des: hentikan versi-rumus; sesi 5 apa adanya ke Kemilau; status ke grup status — semua "seperti Lydia".
       Kurang untuk uji golden run-sama: grid sheet saat 08:13 (K1 sudah 08:15:16 saat dicek) → minta Lydia dump
       values.get UNFORMATTED 5 range dalam run yang sama (lihat 1b).
1b. [x] 8 Des: `run-sama2-20261208/` (sheet 5 range UNFORMATTED + rawlog + cache R3MMP + teks, run 08:24). Tes GOLDEN
       `node lydia/test/golden.mjs ../docs/lydia-bot/run-sama2-20261208/run-sama 2026-12-08_run2 <dir>` →
       CG (1695 char) & CS (2770 char) Apps Script = teks produksi Lydia byte-per-byte. Catatan: now CG diambil dari
       menit footer (now_iso direkam sebelum fetch ClickUp ±30 dtk). Port kini juga membaca cache R3MMP (io.readCache).
       Metabase bisa diakses dari internet umum (konfirmasi user 8 Des) → UrlFetchApp ke Metabase OK.
2. [x] Baca file 2, 3, 4.
3. [x] Port file 1+5+6 → `apps-script/lydia/` — identik 30/30 (8 Des).
4. [x] 8 Des: `20_Gerbang.js` (snapshot + 9 cek + validator + baris status), `30_Pipeline.js` (runTrial/runOps/
       ringkasan), `40_ClickUp.js`. Tes: `sim-hari.mjs` (pipeline ASLI via harness_pipeline.py vs JS, data golden
       run2) **13/13 skenario identik** (hari penuh, data masuk sesi 1/3, kirim gagal, telat, ClickUp/Metabase/sheet
       error, ganti hari; hash snapshot pun sama); `clickup-diff.mjs` **7/7** (API palsu, cache, fallback per-ID).
5. [x] ClickUp space + pinned + parent urgent → 40_ClickUp.js (lihat 4).
       Ke-4 suite jalan dari folder apps-script: run-diff 30/30 · golden CG+CS · sim-hari 13/13 · clickup 7/7.
4b. [x] 8 Des: versi-rumus + tesnya dipindah keluar repo (arsip di scratchpad sesi); build & jadwal.test hanya versi-kode.
6. [x] 8 Des: `50_Gas.js` (trigger 1 menit, 21 job, Drive state, Metabase/ClickUp/Fonnte) → `npm run build` =
       `dist/lydia/SATU-FILE.gs` (147 KB) + appsscript.json (Sheets API v4). `npm run test:lydia [-- <kasus>]` →
       run-diff 30/30 · golden · sim-hari 13/13 · clickup 7/7 · gas-e2e 3/3 LULUS; `npm test` 18/18. README ditulis ulang.
7. [x] 8 Des: di-commit atas perintah user (abec4d3; tes ulang: npm test 18/18, test:lydia semua LULUS).
       Deploy kedua versi dilacak di handoffs/wa-bot-deploy.md.
7b. [x] 9 Des: user lapor pesan sampai ±3 menit telat → `SCM_MAJU_MENIT` (default 3) di 50_Gas.js: job jalan
       jam slot − 3 menit; batas telat & label tetap jam slot. gas-e2e 5/5 (termasuk maju=0 & nilai tidak sah),
       semua suite LULUS. Commit + push 5f8f5e6 (9 Des; ulang: apps-script 18/18, bot 30/30, test:lydia LULUS).
       User perlu tempel ulang dist/lydia/SATU-FILE.gs.
7c. [x] 9 Des: masih telat (Fonnte) → default SCM_MAJU_MENIT 3 → 5 (job 07:40 … 15:55). gas-e2e 5/5, apps-script
       18/18, test:lydia LULUS. User: tempel ulang SATU-FILE.gs; Script Property SCM_MAJU_MENIT (bila diisi) ikut diubah ke 5.
7d. [x] 9 Des: maju 5 → slot 10:45 sampai 10:43 (terlalu awal) → Fix #2: susun lebih awal, TAHAN kirim sampai jam slot
       (SCM_KIRIM_DETIK default 0). Semua suite LULUS. [ ] User: tempel ulang SATU-FILE.gs, amati jam sampai 1 hari →
       tandai Fix #2 LIVE di CHANGELOG_FIXES.md.
8. [ ] User: pasang di script.google.com (README "Pemasangan"), isi Script Properties, cekKoneksi, dry-run sehari,
       lalu Fonnte ke grup Uji (OPS & STATUS = ID grup Uji). Ke Kemilau hanya setelah job Lydia di Hermes dimatikan.

## Jangan lakukan
- Jangan pasang apps-script versi 1 (acuan bot TS ≠ Lydia).
- Jangan pakai async/await untuk alur utama di Apps Script (UrlFetchApp sinkron).
- Jangan kirim apa pun saat tes: WA_PROVIDER kosong = dry-run.
- Jangan edit dist/ langsung — ubah sumber lalu `npm run build`.
- Jangan ubah perilaku "aneh" Lydia diam-diam (mis. `BMO3 (BMO3: …)`, total MTD `479,0`) — tujuan = identik; perbaikan
  baru setelah identik dan disetujui user.

# Catatan Perbaikan — Coal Supply Chain WA Bot

Terbaru di atas. Cari dulu dengan `grep -n -i "<gejala>" CHANGELOG_FIXES.md` sebelum memperbaiki bug.

<!-- ENTRI BARU DI BAWAH BARIS INI -->

### Fix #3 — Apps Script: port perbaikan Lydia 14 Des (laporan CS beda dengan dashboard) + flag OPTA 10 Des

| | |
|---|---|
| Tanggal | 2026-12-14 |
| File | `apps-script/lydia/10_Laporan.js`, `20_Gerbang.js`, `50_Gas.js` (+ build `dist/lydia/*`, `SATU-FILE.gs`); tes `lydia/test/golden.mjs`, `kasus-14des.mjs` (baru), `sim-hari.mjs`, `gas-e2e.mjs`, `semua.mjs`, `harness_*.py`; acuan `docs/lydia-bot/kode-20261214/` |
| Masalah | CS Lydia beda dengan dashboard: outlook CG tanpa alasan koreksi, penalti barging bulat vs total 1 desimal ("−6" vs "−6,5"), Pit ROM negatif tidak muncul di "Stock negatif" & tampil "-1% kap.", "Stock perlu dinaikkan" selalu "Tidak ada", "Mendekati penuh" memakai hari aktual & nilai dari tanggal lain. Lydia memperbaikinya 14 Des (Python sudah aktif di cron Hermes); Apps Script masih versi lama. |
| Akar | Basis port = kode Lydia 8 Des (`f0c225c4…`). Selisih yang harus diport: `scm_supply_chain_report.py` (diff FINAL `394f8330…` → `260d5d18…`), `scm_completeness.py` & `scm_snapshot.py` (10 Des: `SCM_CG_OPTA_COUNTS`, kunci snapshot `opta_cg_terbukti`/`catatan_opta`, cek 9 memeriksa OPTA sebelum gagal). 9 modul lain identik dengan salinan 8 Des. |
| Fix | `k1s()`, `AMBANG_STOK_HARI`=5, baris "Koreksi OPTA …", plan dari YTD belum dibulatkan, Pit ROM negatif (Bagian 4 & Stock negatif), blok "Stock perlu dinaikkan" selalu dicetak (CPP < 5 hari barging plan; Pit ROM < plan CG harian), "Mendekati penuh" hanya d > A + nilai tanggal "mulai" + CPP di `over` tidak diulang. `satuDesimal` jadi deklarasi fungsi di luar `if` (tidak menyalin bug NameError Lydia / hoisting `var`). Gerbang: `cgProofOpta`, cek 9 baru, Script Property `SCM_CG_OPTA_COUNTS` (default 0). Harness memuat `kode-20261214/kode/`. |
| Verifikasi | zip sha256 `eb7de041…` cocok, 22/22 file = MANIFEST. `npm run test:lydia` 2026-12-14: golden CG+CS Apps Script = Python asli byte-per-byte (CS 2965 char; vs teks produksi 8 Des selisih persis 3 baris diganti + 8 baris baru dari Lydia); kasus-14des 11/11 (Pit ROM negatif tanpa CPP negatif, CPP kelebihan + Pit ROM 95%, dll.); sim-hari 14/14 (cabang cek 9 baru terpicu 68× di hari-penuh; skenario flag=1: 26 kiriman identik); clickup-diff 7/7; gas-e2e 6/6 (termasuk Script Property flag=1). `npm test` apps-script 18/18. **Data nyata** (run-sama Lydia `2026-12-14_run1`, 14:34 WITA, zip sha256 `aaac400a…`, 11/11 file = MANIFEST, hash modul Hermes = `kode-20261214`): golden CG (1664 char) & CS (3083 char) Apps Script = Python asli = teks Lydia byte-per-byte; teks CS run ini = `CS_14des_SESUDAH.txt` kecuali baris footer (jam sync/dihitung). **Apps Script user 14 Des 14:49 WITA** (`lihatLaporanCS`, sesudah tempel `SATU-FILE.gs`): teks CS sama dengan run Lydia kecuali footer; semua angka cocok dengan dashboard 14:50 (CG 32.379.820 t = "Sheet/dashboard 32,38 Mt"; selisih outlook 32,39 = koreksi +15,0 kton yang disebut di laporan). |
| Pelajaran | Paket dari Lydia hanya membawa kode & teks keluaran; untuk membuktikan identik pada hari nyata perlu dump input (sheet + rawlog Metabase/ClickUp) hari itu juga. Golden berbasis teks produksi lama harus memisahkan "JS = Python baru" dari "Python baru vs produksi lama". |
| Log Keyword | `k1s`, `AMBANG_STOK_HARI`, Koreksi OPTA, Stock perlu dinaikkan, Pit ROM negatif, Mendekati penuh, `_satu_desimal`, `SCM_CG_OPTA_COUNTS`, `opta_cg_terbukti`, kode-20261214, lydia-selisih-dashboard |
| Deploy | ✅ LIVE 2026-12-14 14:49 WITA — `SATU-FILE.gs` ditempel ke `Code.gs` oleh user (commit `52907c0`, `1b3da04`). Lanjutan terpisah: sel CG BMO 1&2 di Sheet hanya berisi BMO 2 → perbaiki lewat OPTA Sync. |

### Fix #2 — Apps Script: pesan sampai tidak tepat jam slot (telat ±3 menit, lalu 2 menit terlalu awal)

| | |
|---|---|
| Tanggal | 2026-12-09 |
| File | `apps-script/lydia/50_Gas.js` (+ build `dist/lydia/50_Gas.js`, `SATU-FILE.gs`), `apps-script/lydia/test/gas-e2e.mjs`, `apps-script/README.md`, `docs/PANDUAN-PEMEGANG-PROJECT.md` §5b |
| Masalah | Job jalan di jam slot → pesan sampai ±3 menit telat. `SCM_MAJU_MENIT`=3 (5f8f5e6) → masih telat; =5 (490165b) → slot 10:45 sampai **10:43**. |
| Akar | Waktu sampai = jam mulai job + lama menyusun laporan (Sheet/Metabase/ClickUp, tidak tetap: ±40 dtk–3 mnt) + Fonnte. Memajukan jam mulai saja hanya menggeser rata-rata; variasinya tetap → kadang telat, kadang terlalu awal. |
| Fix | Pisahkan "menyusun" dan "mengirim": job tetap mulai `SCM_MAJU_MENIT` (5) lebih awal, lalu pesan pertama ke grup (Trial/Utama/ringkasan) **ditahan** dengan `Utilities.sleep` sampai jam slot − `SCM_KIRIM_DETIK` (default 0), maks 5 menit sejak job mulai. Hanya untuk job terjadwal (`lydiaTick`); status & uji manual tidak ditahan. Pipeline/teks Lydia tidak diubah. |
| Verifikasi | Emulator (jam palsu ikut maju saat sleep): 21 job/hari, pesan grup pertama tiap job dilepas **tepat** di jam slot (dicek per job); "terkirim ke Mining Operations pukul" = jam slot Utama; teks lain identik dengan Python Lydia. `test:lydia` golden/sim-hari/clickup-diff/gas-e2e 5/5 LULUS; apps-script `npm test` 18/18. **PENDING verifikasi** di Apps Script user (tempel ulang `SATU-FILE.gs`, amati jam sampai 1 hari). |
| Pelajaran | Untuk ketepatan jam kirim, jangan menebak lama proses dengan memajukan jadwal — susun lebih awal lalu tahan sampai jamnya. Perhatikan batas eksekusi 6 menit Apps Script. |
| Log Keyword | `SCM_MAJU_MENIT`, `SCM_KIRIM_DETIK`, `tahan … detik sampai jam kirim`, telat, terlalu awal, 10:43, apps-script-wa |
| Deploy | Manual: tempel ulang `apps-script/dist/lydia/SATU-FILE.gs` ke `Code.gs` → Ctrl+S. Script Property `SCM_MAJU_MENIT` (bila diisi) = 5 atau hapus. |

### Fix #1 — Apps Script: `id job tidak dikenal: undefined` saat Run `jalankanJobSekarang` dari toolbar

| | |
|---|---|
| Tanggal | 2026-12-08 |
| File | `apps-script/lydia/50_Gas.js` → build `apps-script/dist/lydia/50_Gas.js`, `SATU-FILE.gs`; `apps-script/README.md`; `docs/PANDUAN-PEMEGANG-PROJECT.md` §5b |
| Masalah | Saat uji pertama versi Apps Script, user memilih `jalankanJobSekarang` di dropdown → Run → `Error: id job tidak dikenal: undefined (lihat lihatJadwal)` di `Code.gs:3933`. |
| Akar | Tombol Run Apps Script memanggil fungsi **tanpa argumen**, sedangkan `jalankanJobSekarang(id)` butuh id. README hanya menyuruh membuat fungsi pembungkus sendiri — mudah terlewat, dan pesan errornya tidak menjelaskan penyebab. |
| Fix | Tambah `ujiKirimCGTrial()` / `ujiKirimCSTrial()` (tanpa argumen, job `CG-trial-s1` / `CS-trial-s1`, hanya grup Uji + status) yang bisa langsung di-Run; `jalankanJobSekarang()` tanpa id kini melempar pesan yang menunjuk ke fungsi itu. Logika job tidak diubah. |
| Verifikasi | `npm run test:lydia`: golden, sim-hari, clickup-diff, gas-e2e (3/3, 42 pesan identik dengan Lydia) LULUS. Uji vm atas `SATU-FILE.gs`: kedua fungsi baru ada; `jalankanJobSekarang()` → pesan "butuh id job…"; `jalankanJobSekarang('x')` → "id job tidak dikenal: x". ✅ **LIVE 2026-12-08 17:06 WITA** di Apps Script user: Run `ujiKirimCGTrial` → `TERKIRIM → TRIAL (1717 char)`, `job CG-trial-s1 selesai rc=0`. (Baris status sempat ditolak Fonnte Free "invalid message request on free package" — masalah terpisah di sisi paket Fonnte, berhasil pada percobaan berikutnya; lihat panduan §5b/FAQ.) |
| Pelajaran | Fungsi yang dimaksudkan dipanggil manual di Apps Script harus tanpa argumen; fungsi berargumen perlu pesan error yang menyebut cara pakainya. |
| Log Keyword | `id job tidak dikenal`, `undefined`, `jalankanJobSekarang`, `ujiKirimCGTrial`, toolbar Run |
| Deploy | Manual: tempel ulang `apps-script/dist/lydia/SATU-FILE.gs` ke `Code.gs` di project Apps Script → Ctrl+S. |

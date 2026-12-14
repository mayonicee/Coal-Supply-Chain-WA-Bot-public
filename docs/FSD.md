# FSD — Bot Laporan WhatsApp Coal Supply Chain (CG & CS)

Functional Specification Document · diperbarui **2026-12-14** · basis kode: commit `44f57c3` + perubahan belum di-commit (port Lydia 14 Des, branch `bersih-kode`)
Pasangan teknis: [TSD.md](TSD.md). Dokumen ini disusun dari kode; hal yang tidak terbukti di kode ditandai `PERLU KONFIRMASI`.

Repo ini berisi **dua versi bot** yang menghasilkan laporan yang sama dan dijalankan terpisah:

| Kode | Nama di dokumen | Sumber | Dipasang di |
|---|---|---|---|
| **A** | Versi Vercel | `api/`, `src/`, `scripts/` | Vercel + cron-job.org + Upstash |
| **B** | Versi Apps Script (port Lydia) | `apps-script/lydia/` → build `apps-script/dist/lydia/` | Google Apps Script (trigger tiap menit) |
| — | Apps Script versi 1 | `apps-script/versi-kode/`, `gas/`, `core/`, `dist/versi-kode/` | **USANG — arsip, jangan dipasang** (acuannya bot TS, bukan Lydia; lihat `handoffs/apps-script-wa.md`) |

"Lydia" = Lydia Bot, bot Python di server Hermes yang saat ini mengirim laporan produksi. Kode aslinya disalin
ke `docs/lydia-bot/kode-20261214/kode/` (paket Lydia 14 Des; salinan lama `kode-20261208/`) dan menjadi acuan perilaku versi B.

---

## 1. Ringkasan sistem & status implementasi

**Tujuan** (draf dari README): mengirim laporan **Coal Getting (CG)** dan **Coal Stock / Supply Chain (CS)** terjadwal
ke grup WhatsApp. Semua angka dihitung kode dari Google Sheet "Simulasi supply chain harian 2026", Metabase OPTA,
dan ClickUp, bukan dikarang AI. Setiap laporan dikirim dulu ke grup uji (Trial Karina) dan baru diteruskan ke grup
kerja (Mining Operations Kemilau) kalau lolos pemeriksaan.
`PERLU KONFIRMASI: rumusan tujuan bisnis resmi dan siapa pemakai laporan di grup Kemilau.`

### Versi Vercel (A)

| Fitur | Status | Sumber |
|---|---|---|
| Endpoint cron `/api/wa-cron` (auth Bearer, `slot=auto`/slot tertentu) | Selesai | `api/wa-cron.ts` |
| Jadwal 5 sesi × CG/CS × trial/ops = 20 slot | Selesai | `src/features/jadwal/schedule.ts` |
| Susun laporan CG 7 blok | Selesai | `src/reports/cg/metrics.ts`, `src/reports/cg/text.ts` |
| Susun laporan CS 5 bagian | Selesai | `src/reports/cs/text.ts`, `src/reports/site/metrics.ts` |
| Validasi teks + isu data | Selesai | `src/features/jadwal/validate.ts`, `src/features/jadwal/build.ts` |
| Alur Trial → Kemilau + anti dobel | Selesai | `src/features/jadwal/flow.ts`, `src/features/jadwal/store.ts` |
| Pengirim Fonnte / dry-run | Selesai | `src/integrations/messaging/sender.ts` |
| CLI preview/simulasi/run/cek | Selesai | `scripts/wa-jadwal.ts`, `scripts/check-data.ts` |
| Ringkasan harian 16:00 | **Tidak ada** di versi ini | — |
| Produksi | **Parsial**: kode ter-deploy (8 Des), tetapi env wajib belum lengkap menurut `handoffs/wa-bot-deploy.md` | — |

`PERLU KONFIRMASI: apakah CRON_SECRET, UPSTASH_*, WA_OPS_GROUP, WA_ADMIN_CHAT, WA_PROVIDER sudah diisi di Vercel sesudah 8 Des?`

### Versi Apps Script (B)

| Fitur | Status | Sumber |
|---|---|---|
| 21 job (20 slot + ringkasan 16:00), trigger tiap menit | Selesai | `apps-script/lydia/50_Gas.js` (`LYDIA_JOBS`, `lydiaTick`) |
| Susun laporan CG & CS (teks identik Lydia) | Selesai, teruji golden byte-per-byte | `apps-script/lydia/10_Laporan.js`, `01_Py.js` |
| Gerbang kelengkapan 9 cek + baris status | Selesai | `apps-script/lydia/20_Gerbang.js` |
| Pipeline trial/ops/ringkasan | Selesai | `apps-script/lydia/30_Pipeline.js` |
| ClickUp Critical Activity | Selesai | `apps-script/lydia/40_ClickUp.js` |
| Susun lebih awal, tahan kirim sampai jam slot (Fix #2) | Selesai di kode, **PENDING verifikasi** di Apps Script user | `50_Gas.js` (`SCM_MAJU_MENIT`, `SCM_KIRIM_DETIK`), `CHANGELOG_FIXES.md` Fix #2 |
| Uji kirim ke grup Uji | Terbukti 8 Des 17:06 WITA (Fix #1 LIVE) | `CHANGELOG_FIXES.md` Fix #1 |
| Port perbaikan Lydia 14 Des (outlook CS, stock negatif/dinaikkan/mendekati penuh, flag `SCM_CG_OPTA_COUNTS`) | Selesai, LIVE 14 Des (teks = Lydia pada data nyata) | `10_Laporan.js`, `20_Gerbang.js`, `CHANGELOG_FIXES.md` Fix #3 |
| Produksi ke Kemilau | **Belum**: Lydia masih mengirim | `handoffs/apps-script-wa.md` langkah 8 |

`PERLU KONFIRMASI: apakah SATU-FILE.gs terbaru (Fix #2) sudah ditempel dan trigger lydiaTick sudah dipasang?`

### Perbedaan perilaku A vs B (ringkas)

| Aspek | A (Vercel) | B (Apps Script) |
|---|---|---|
| Format teks | format bot sendiri (`src/reports/`) | identik Lydia |
| Slot Kemilau | kirim **teks yang sama** dengan Trial sesi itu | **tarik ulang data** dan menilai sendiri |
| Sesi 5 belum valid | ditahan + eskalasi admin, hari itu tidak dikirim | dikirim **apa adanya** + 1 baris catatan |
| Pemeriksaan | validasi teks + isu data | 9 cek kelengkapan + validator teks |
| Status/kendala | chat admin pribadi (`WA_ADMIN_CHAT`) | grup/kanal status (`SCM_GROUP_STATUS`) |
| Ringkasan 16:00 | tidak ada | ada, ke grup Uji (+ salinan ke status) |
| Job telat | slot jalan bila jam lewat ≤ 14 menit (`dueSlots`) | jalan bila ≤ 5 menit; ops telat > 10 mnt (sesi 1–4) / > 30 mnt (sesi 5) tidak ke Kemilau |

---

## 2. Peran pengguna & hak akses

Tidak ada login atau akun pengguna di kedua versi. "Peran" ditentukan oleh **siapa yang bisa memicu/mengubah** dan
**ke mana pesan dikirim**.

### Versi Vercel (A)

| Peran | Hak | Penjaga di kode |
|---|---|---|
| Pemicu (cron-job.org) | memanggil `/api/wa-cron` | header `Authorization: Bearer <CRON_SECRET>`, secret ≥ 16 karakter, dibandingkan `timingSafeEqual` (`api/wa-cron.ts` `authorized`). Gagal → HTTP 401 |
| Grup Trial (`WA_TRIAL_GROUP`) | menerima semua laporan Trial | `src/features/jadwal/flow.ts` |
| Grup Kemilau (`WA_OPS_GROUP`) | menerima laporan valid, maks 1×/hari/laporan | kunci `…:ops` di store (`flow.ts`) |
| Admin (`WA_ADMIN_CHAT`) | menerima status VALID/BELUM VALID, error, eskalasi | `flow.ts` fungsi `admin` |
| Pengelola | ubah env di Vercel, deploy | di luar kode. `PERLU KONFIRMASI: siapa saja anggota tim Vercel bipc1 dan collaborator GitHub saat serah-terima.` |

### Versi Apps Script (B)

| Peran | Hak | Penjaga |
|---|---|---|
| Editor project Apps Script | menjalankan fungsi manual, mengubah Script Properties | izin Google pada project. `PERLU KONFIRMASI: akun Google pemilik/editor project dan apakah sama dengan pemilik Sheet.` |
| Grup Uji (`SCM_GROUP_TRIAL`) | laporan trial, slot yang dilewati/terlambat, ringkasan 16:00 | `30_Pipeline.js` |
| Grup Utama (`SCM_GROUP_OPS`) | laporan final, maks 1 CG + 1 CS per hari | `sudahTerkirimUtama` di `30_Pipeline.js` |
| Kanal status (`SCM_GROUP_STATUS`) | semua status, kendala, salinan ringkasan | `notifyStatus` di `30_Pipeline.js` |
| Eksekusi | satu job per tick, dikunci `LockService` | `lydiaTick` di `50_Gas.js` |

---

## 3. Fitur & alur utama

### 3.1 Jadwal (sama untuk A dan B)

| Laporan | Sesi | Trial (grup Uji) | Kemilau (grup Utama) |
|---|---|---|---|
| CG | 1–5 | 07:45 · 08:45 · 09:45 · 10:45 · 11:45 | 08:00 · 09:00 · 10:00 · 11:00 · 12:00 |
| CS | 1–5 | 11:15 · 12:15 · 13:15 · 14:15 · 15:15 | 11:30 · 12:30 · 13:30 · 14:30 · 15:30 |
| Ringkasan | — | 16:00 (**hanya B**) | — |

Semua jam WITA (UTC+8).

#### Versi Vercel (A)
- Jadwal ada di `SCHEDULE` (`src/features/jadwal/schedule.ts`); `checkSchedule` menolak jam bentrok dan trial ≥ ops.
- Pemicu: cron-job.org tiap 15 menit `*/15 7-15 * * *` zona `Asia/Makassar` ke `?slot=auto`. `dueSlots` memilih
  slot yang jamnya sudah lewat 0–14 menit (`schedule.ts`).

#### Versi Apps Script (B)
- Jadwal ada di `LYDIA_JOBS` (`apps-script/lydia/50_Gas.js`), sama dengan `jobs_scm.json` Lydia.
- `lydiaTick` jalan tiap menit. Job jatuh tempo bila sekarang 0–5 menit sesudah **jam jalan = jam slot − `SCM_MAJU_MENIT`**
  (default 5) dan belum ditandai `scm_fired:<tanggal>:<id>`. Job yang terlewat tidak dikejar.
- Pesan Trial/Utama/ringkasan ditahan (`Utilities.sleep`) sampai jam slot − `SCM_KIRIM_DETIK` (default 0), maks 5 menit
  sejak job mulai. Status tidak ditahan, uji manual tidak ditahan (`lydiaTahanSampaiSlot_`).

### 3.2 Laporan CG (Coal Getting) — 7 blok

Blok: 1 CG Daily · 2 CG MTD · 3 CG YTD · 4 Hauling Daily · 5 Hauling BinSua MTD · 6 Barging Daily · 7 Barging MTD,
untuk site LMO, BMO 1&2, BMO3, SMO, GMO + Total.

#### Versi Vercel (A)
- **Pemicu**: slot CG (`buildOne('CG', …)` di `src/features/jadwal/build.ts`).
- **Input**: xlsx export Sheet (`src/integrations/sheet.ts`), plan R3MMP dari Metabase (`src/integrations/metabase.ts`).
- **Aturan**: cutoff = tanggal aktual terakhir di kolom E `OPTA_sync_log`, maksimal kemarin WITA (`pickCutoff`).
  Plan harian/MTD dari tab Plan; plan YTD CG dan plan barging dari Metabase R3MMP; BMO 1 + BMO 2 dijumlah dan
  keduanya wajib ada (`metabase.ts` `aggregate`). Data tidak ada = `n/a` + keterangan (`src/reports/cg/metrics.ts`).
- **Output**: teks `src/reports/cg/text.ts`.
- **Error**: Metabase gagal → masuk `issues` (laporan tetap disusun, tapi tidak valid). Token disamarkan `***` (`build.ts` `clean`).

#### Versi Apps Script (B)
- **Input**: Sheets API `UNFORMATTED_VALUE` pada `'Skenario 0'!A1:CT140` dan `'Plan'!A1:R110` (`10_Laporan.js`),
  `OPTA_sync_log`, Metabase (audit OPTA per hari, p3, plan R3MMP dengan cache 12 jam di Drive).
- **Aturan**: per nomor baris tetap (daftar baris: `handoffs/apps-script-wa.md`, `docs/lydia-bot/SPEK.md` §3 & §6).
  Angka "aktual" dipakai bila `OPTA_sync_log` punya (section, site) di tanggal itu; selain itu audit OPTA/p3/n/a dengan kode a/b/c.
- **Output**: satu `build()` teks penuh lalu `split_parts`: CG = BAGIAN 1 tanpa baris kosong (`10_Laporan.js`).
- **Error**: `generate` mencoba 2× (jeda 5 detik); gagal → pesan "gagal menyusun laporan" ke grup Uji + status (`30_Pipeline.js`).

### 3.3 Laporan CS (Coal Stock / Supply Chain) — 5 bagian

Bagian: 1 Outlook Coal Getting · 2 Outlook Barging/Shipment · 3 Outlook Stock · 4 Issue · 5 Critical Activity (ClickUp).

#### Versi Vercel (A)
- **Input**: xlsx (rumus dashboard via `src/vendor/dashboard/`), task ClickUp dari view `8ct2pd8-71958`
  (bisa diganti `CLICKUP_VIEW_ID`): hanya task parent yang belum done/closed (`src/integrations/clickup/view.ts`).
- **Aturan task**: ikon ⛔ (Late/overdue/due lewat), ⏳ (in progress), 🗓️ (lainnya); urut ikon lalu due date; maks 12 baris
  (`src/integrations/clickup/tasks.ts`). Field "Site Operation" dan "DIC".
- **Error**: ClickUp gagal → teks memuat "data ClickUp tidak bisa diambil" → tidak valid.

#### Versi Apps Script (B)
- CS = bagian 2–6 teks Lydia yang dinomori ulang 1–5 (`10_Laporan.js` `split_parts`).
- ClickUp mode `parent` (default): 11 task pinned + parent teratas dari task urgent lain yang belum selesai di satu space;
  mode `pinned` hanya task pinned (`40_ClickUp.js`, `SCM_CLICKUP_MODE`). Gagal/kosong → ambil per ID pinned, cache di Drive.
- `fetchClickupRobust` mencoba 3× (jeda 3 detik), hasil dipakai ulang 3 menit (`30_Pipeline.js`).
- **Aturan sejak Lydia 14 Des** (`10_Laporan.js` `build`):
  - Outlook CG: bila koreksi OPTA yang masuk outlook ≥ 0,5 kton, ditambah baris `_Koreksi OPTA ±x,x kton pada N hari (Sheet kurang BMO 1); Sheet/dashboard y,yy Mt._`;
    plan = total − YTD **belum dibulatkan**.
  - Outlook barging: angka penalti CPP negatif per site & total selalu 1 desimal bertanda (`k1s`).
  - Pit ROM akhir barging negatif: `▪ LMO *−4 kton* 🔻 (…)` tanpa persen kapasitas.
  - Stock negatif: selain CPP, Pit ROM yang negatif pada proyeksi (d > A) ditampilkan `▪ Pit ROM <site> mulai *tgl* (−x,x kton)`
    (nilai di akhir barging; tidak ikut dijumlah ke "→ barging").
  - "Stock perlu dinaikkan" **selalu** dicetak: CPP di akhir barging > 0 dan < `AMBANG_STOK_HARI` (5) hari barging plan R3MMP
    (BMO 1&2 = CPP + Suaran), lalu Pit ROM terendah (d ≥ A, tidak negatif) < plan CG harian R3MMP; kosong → `▪ Tidak ada`.
  - "Mendekati penuh (≥90%)": hanya proyeksi d > A, nilai dari tanggal "mulai"; CPP yang sudah di "perlu diturunkan" tidak diulang
    (Pit ROM site itu tetap).

### 3.4 Validasi / gerbang kelengkapan

#### Versi Vercel (A)
Laporan **valid** bila `issues` kosong (`build.ts`). Sumber isu:
- Isu data: Metabase/ClickUp gagal, peringatan parser sheet, isu `buildCg`.
- Validasi teks (`validate.ts`): judul "As of" = hari ini; baris `🔗 Dashboard:` dan `📁 _Sumber:` ada; ada waktu sync OPTA;
  setiap `n/a` berketerangan; data H-1 sudah masuk. CG: 7 blok lengkap, persen konsisten dengan angka (toleransi pembulatan),
  Total = jumlah site. CS: 5 bagian lengkap.

#### Versi Apps Script (B)
9 cek (`20_Gerbang.js`, penjelasan rinci `docs/lydia-bot/SPEK.md` §2):

| # | Cek | Fungsi |
|---|---|---|
| 1 | Tidak ada n/a kode 'c' (kode a & b wajar) | `cek1Na` |
| 2 | Tidak ada data OPTA terlewat/gagal sync | `cek2Sync` |
| 3 | Tidak ada plan/placeholder sebagai aktual | `cek3Plan` |
| 4 | Angka & periode sesuai sumber | `cek4Periode` |
| 5 | Perhitungan & rekonsiliasi lolos | `cek5Hitung` |
| 6 | ClickUp berhasil diperiksa (CS: > 0 task) | `cek6Clickup` |
| 7 | Sel kosong tidak terbaca sebagai nol | `cek7Nol` |
| 8 | Semua blok tersedia | `cek8Blok` |
| 9 | Aktual mencakup H-1 | `cek9H1` |

Sheet tidak terbaca → `complete=false` (fail closed). Validator teks gagal → susun ulang 1× (`runTrial`/`runOps`).

Sejak Lydia 10 Des: bila `cg_last` < H-1 tetapi CG harian **semua** site terbukti di OPTA (p3), cek 9 mencatat temuan
"… CG 5/5 site terbukti OPTA (p3) …". Script Property `SCM_CG_OPTA_COUNTS` = `0` (default, sama dengan Hermes): tetap gagal
dengan pesan "(CG n/n site sudah dari OPTA)"; = `1`: cek 9 lolos dan snapshot dianggap tersedia (`catatan_opta`).
`PERLU KONFIRMASI: apakah SCM_CG_OPTA_COUNTS pernah diaktifkan (=1) di Hermes?`

### 3.5 Alur Trial → Kemilau

#### Versi Vercel (A) — `src/features/jadwal/flow.ts` `runSlot`
1. Kunci `…:s<N>:<stage>:run` (setNX). Sudah ada → `already-ran`.
2. **Trial**: laporan Kemilau hari itu sudah terkirim → `skipped`. Susun laporan → kirim ke grup Trial (isi yang sama
   dengan Trial sebelumnya hari itu tidak dikirim ulang, kunci `trialhash`) → simpan rekaman → status ke admin.
3. **Ops**: ambil rekaman Trial sesi itu. Valid dan `WA_OPS_GROUP` terisi → kirim **teks yang sama** ke Kemilau, kunci `…:ops`.
   Tidak valid/tidak ada → admin diberi "DITAHAN", coba sesi berikutnya. Sesi 5 → "DITAHAN SAMPAI SESI TERAKHIR",
   hari itu tidak dikirim. Gagal kirim → kunci dilepas agar sesi berikutnya bisa mencoba.

#### Versi Apps Script (B) — `apps-script/lydia/30_Pipeline.js`
1. **Trial (`runTrial`)**: Utama sudah terkirim → status "sesi dilewati", berhenti. Susun → validasi → 9 cek →
   kirim teks + baris status ke grup Uji (idempoten via `sent_keys`) → arsip → status READY TO SEND / INCOMPLETE DATA.
2. **Ops (`runOps`)**: Utama sudah terkirim → dilewati. Tarik ulang data dan nilai ulang. Lalu:
   - telat > batas → ke grup Uji dengan catatan "⏱️ terlambat";
   - sesi 5 → ke Utama **apa adanya** (+ catatan awam bila belum lengkap);
   - sesi 1–4 lengkap → ke Utama; tidak lengkap → ke grup Uji dengan baris "dilewati".
   Terkirim ke Utama → `closed`, semua sesi berikutnya bagian itu berhenti. Gagal → status DELIVERY FAILED.
3. Error tak terduga di job → pesan "engine keluar rc=1" ke status (`lydiaJalankanJob_` di `50_Gas.js`).

### 3.6 Ringkasan harian 16:00

#### Versi Vercel (A)
Tidak ada.

#### Versi Apps Script (B)
`ringkasan` / `buildRingkasan` (`30_Pipeline.js`): rekap pengiriman CG dan CS hari itu + penahan teratas, ke grup Uji,
salinan ke status. Dipotong di 4096 karakter.

### 3.7 Fungsi manual / alat operator

#### Versi Vercel (A) — `scripts/wa-jadwal.ts`, `scripts/check-data.ts`
`preview cg|cs`, `simulasi` (20 slot, memori, tanpa kirim), `run <slot> [--force]`, `cek-opta`, `jadwal`, dan
`wa:check-data` (angka laporan = KPI dashboard). Rincian: [TSD.md §7](TSD.md#7-endpoint-job--cli).

#### Versi Apps Script (B) — `apps-script/lydia/50_Gas.js`
`pasangTrigger`, `hapusTrigger`, `lihatJadwal`, `lihatLaporanCG`/`lihatLaporanCS` (tidak mengirim, tidak mengubah state),
`cekKoneksi`, `ujiKirimCGTrial`/`ujiKirimCSTrial` (bisa mengirim), `jalankanJobSekarang(id)` (tidak bisa di-Run dari toolbar).

---

## 4. Batasan sistem, workaround, fitur belum selesai

### Versi Vercel (A)
- Sheet harus dibagikan "Anyone with the link" karena diambil lewat URL export xlsx tanpa login (`src/integrations/sheet.ts`).
- Di Vercel wajib Upstash. Tanpa Upstash, `getStore` melempar error → HTTP 500 (`store.ts`).
- `WA_PROVIDER` selain `fonnte` (termasuk salah ketik) = dry-run diam-diam (`sender.ts`).
- `DASHBOARD_URL` dan nama sumber ditulis di kode, bukan env (`sheet.ts`).
- `src/vendor/dashboard/` adalah salinan dari project dashboard. Bila Sheet/rumus dashboard berubah, salin ulang (README "Sinkron dengan dashboard").
- Tidak ada ringkasan 16:00. Format teks berbeda dari Lydia.
- Batas fungsi Vercel 60 detik (`vercel.json`).

### Versi Apps Script (B)
- **Perilaku "aneh" Lydia sengaja dipertahankan** agar identik: cek 7 membaca kolom sebelum tanggal A, tahun 2026 tetap,
  `BMO3 (BMO3: …)`, total MTD `479,0` (`20_Gerbang.js`, `handoffs/apps-script-wa.md` "Jangan lakukan").
- **Terikat tahun 2026**: judul, `book.at(…, '2026-12-31')`, cek 4, nama cache `opta_r3mmp_2026*.json`, `cekKoneksi`
  (`10_Laporan.js`, `20_Gerbang.js`, `50_Gas.js`). Lihat [TSD.md §10](TSD.md#10-known-issues--utang-teknis).
- Batas Apps Script: 6 menit per eksekusi (karena itu satu job per tick dan penahanan maks 5 menit); kuota trigger harian.
- Kirim gagal: pesan alasan berbeda dari Lydia (Fonnte vs bridge Hermes). Error ClickUp berbentuk objek bisa berbeda tipis
  (apps-script/README "Perbedaan yang diketahui").
- Fonnte paket Free pernah menolak baris status ("invalid message request on free package") (`CHANGELOG_FIXES.md` Fix #1).

### Keduanya
- Fonnte adalah gateway tidak resmi, jadi nomor bot berisiko diblokir. WhatsApp Cloud API resmi tidak bisa kirim ke grup.
- Lydia masih mengirim ke Trial Karina dan Kemilau. **A dan B tidak boleh diarahkan ke grup yang sama dengan Lydia
  atau satu sama lain** (`docs/PANDUAN-PEMEGANG-PROJECT.md` §5a).
- Data aktual bergantung pada Apps Script **OPTA Sync** (di luar repo) yang menulis Sheet dan `OPTA_sync_log`.

---

## 5. Daftar PERLU KONFIRMASI

1. Rumusan tujuan bisnis resmi dan pemakai laporan di grup Kemilau.
2. Penerus handover: developer, analis, atau belum ada?
3. Versi mana (A atau B) yang akan menggantikan Lydia ke Kemilau, dan apakah versi lainnya dimatikan atau dihapus?
4. Status env Vercel produksi sesudah 8 Des (lihat §1 A).
5. Status pemasangan versi B (SATU-FILE.gs Fix #2, trigger, Script Properties) dan hasil pengamatan jam kirim.
6. Kapan job Lydia di Hermes dimatikan, dan siapa yang memegang server Hermes?
7. Lokasi dan pemilik Apps Script **OPTA Sync** yang menulis `OPTA_sync_log`.
8. Akun Google pemilik/editor project Apps Script versi B.
9. Rencana tahun 2027: Sheet baru? Kode terikat "2026" di banyak tempat.
10. Nama custom field ClickUp (site, DIC) dan sumber plan CG Daily/MTD: tab Plan atau R3MMP (`docs/PANDUAN.md` "Masih perlu dikonfirmasi").
11. Nasib arsip Apps Script versi 1 dan duplikat `docs/lydia-bot/kode-20261207/` (`BERSIH_20261209.md` "tanya pemilik").

---

## Catatan Konteks & Keputusan

> Bagian ini milik pemilik project. **Jangan ditimpa atau dihapus** oleh agen. Tambahkan klarifikasi manual di bawah.
> Isi awal disalin dari keputusan yang tercatat di `handoffs/` per tanggalnya; ubah bila sudah tidak berlaku.

- 2026-12-08: dua versi dibuat terpisah dan keduanya harus jalan: A (Vercel TS + cron-job.org) dan B (Apps Script port Lydia). Satu repo, dua deploy.
- 2026-12-08: versi rumus Apps Script dihentikan. Sesi 5 dikirim apa adanya ke Kemilau, status ke grup status, semua "seperti Lydia" (berlaku untuk B).
- 2026-12-08: perilaku aneh Lydia baru boleh diperbaiki setelah B identik dan disetujui pemilik.
- 2026-12-09: `.env.example` dihapus; daftar env cukup di README/TSD dan `.env` lokal.
- Go-live hanya SATU versi ke Kemilau, sesudah job Lydia di Hermes dimatikan.

<!-- Tambahkan catatan/jawaban PERLU KONFIRMASI di bawah baris ini -->

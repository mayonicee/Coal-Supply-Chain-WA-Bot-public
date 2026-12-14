# TSD — Bot Laporan WhatsApp Coal Supply Chain (CG & CS)

Technical Specification Document · diperbarui **2026-12-14** · basis kode: commit `44f57c3` + perubahan belum di-commit (port Lydia 14 Des, branch `bersih-kode`)
Pasangan fungsional: [FSD.md](FSD.md). Panduan operasional akun & layanan: [PANDUAN-PEMEGANG-PROJECT.md](PANDUAN-PEMEGANG-PROJECT.md).
Spesifikasi Lydia (acuan versi B): [lydia-bot/SPEK.md](lydia-bot/SPEK.md).

**A** = versi Vercel (`api/`, `src/`, `scripts/`). **B** = versi Apps Script port Lydia (`apps-script/lydia/` → `apps-script/dist/lydia/`).
Apps Script versi 1 (`apps-script/versi-kode/`, `gas/`, `core/`, `test/`, `dist/versi-kode/`) = **USANG**, hanya arsip.

---

## 1. Tech stack & versi

### Versi Vercel (A) — `package.json`

| Komponen | Versi (manifest) | Terpasang lokal | Catatan |
|---|---|---|---|
| Node.js | tidak ada `engines` | v24.12.0 (laptop dev) | `PERLU KONFIRMASI: versi Node di project Vercel.` |
| TypeScript | `^5.7.2` | 5.9.3 | `tsc --noEmit` saja (tidak ada emit; Vercel mengompilasi `api/*.ts`) |
| tsx | `^4.23.15` | 4.23.15 | menjalankan scripts & tes |
| xlsx (SheetJS) | tarball CDN `0.20.3` | 0.20.3 | parser workbook |
| @types/node | `^22.10.5` | — | — |
| Test runner | `node:test` lewat `tsx --test` | — | `tests/*.test.ts` |
| Runtime | Vercel Serverless Function, `maxDuration` 60 detik | — | `vercel.json` |

### Versi Apps Script (B) — `apps-script/package.json`, `apps-script/dist/lydia/appsscript.json`

| Komponen | Versi | Catatan |
|---|---|---|
| Google Apps Script | runtime `V8`, zona `Asia/Makassar` | manifest dibuat `apps-script/build.mjs` |
| Layanan lanjutan | Google Sheets API `v4` (symbol `Sheets`) | wajib |
| OAuth scope | `spreadsheets.readonly`, `script.external_request`, `script.scriptapp`, `drive` | `drive` = akses Drive penuh |
| esbuild | `0.24.2` (dev) | dipakai build bundle versi 1 (arsip); `dist/lydia` hanya disalin + digabung |
| hyperformula | `2.7.1` (dev) | hanya untuk tes arsip versi 1 (`apps-script/test/gas-mock.mjs`) |
| Python 3 | tidak ada manifest; lokal 3.12.5 | wajib untuk `npm run test:lydia` (menjalankan kode Python asli Lydia) |

---

## 2. Peta folder penting

| Path | Versi | Tanggung jawab |
|---|---|---|
| `api/wa-cron.ts` | A | Satu-satunya HTTP endpoint (Vercel function). Tipis: auth, pilih slot, panggil flow |
| `src/features/jadwal/` | A | `schedule.ts` jadwal · `build.ts` susun 1 laporan · `validate.ts` cek teks · `flow.ts` alur Trial→Kemilau · `store.ts` anti dobel |
| `src/reports/` | A | Hitungan & template: `cg/metrics.ts`, `cg/text.ts`, `cs/text.ts`, `site/metrics.ts` |
| `src/integrations/` | A | I/O luar: `sheet.ts`, `metabase.ts`, `clickup/view.ts`, `clickup/tasks.ts`, `messaging/sender.ts` |
| `src/lib/format.ts` | A | Format angka/tanggal/WITA |
| `src/vendor/dashboard/` | A | **Salinan** parser dashboard (jangan diedit manual; lihat README "Sinkron dengan dashboard") |
| `scripts/` | A | CLI `npm run wa:*`; logika teruji di `scripts/lib/` |
| `tests/` | A | `node:test` + `tests/fixtures/` (xlsx contoh, task contoh) |
| `public/index.html` | A | `outputDirectory` Vercel (wajib ada) |
| `apps-script/lydia/` | B | Sumber: `01_Py` (perilaku Python) · `10_Laporan` · `20_Gerbang` · `30_Pipeline` · `40_ClickUp` · `50_Gas` (perekat Google). Urutan nomor penting |
| `apps-script/lydia/test/` | B | Tes diferensial vs Python Lydia (`semua.mjs`, `golden.mjs`, `kasus-14des.mjs`, `run-diff.mjs`, `sim-hari.mjs`, `clickup-diff.mjs`, `gas-e2e.mjs`, `harness_*.py`). Harness memuat kode asli dari `docs/lydia-bot/kode-20261214/kode/` (nama file polos; fallback dari pola lama `file-N__*.py`) |
| `apps-script/dist/lydia/` | B | **Hasil build** yang ditempel ke Apps Script (`SATU-FILE.gs`, `appsscript.json`). Jangan diedit langsung |
| `apps-script/build.mjs` | B (+arsip) | Membangun `dist/lydia` dan `dist/versi-kode` |
| `docs/lydia-bot/` | B | Kode asli Lydia, jadwal cron Hermes, data run nyata (dipakai harness tes). Acuan terbaru: `kode-20261214/` (ekstrak `fix-14des-final-20261214.zip`, sha256 cocok + 22/22 file sesuai `MANIFEST.json`; berisi `kode/`, `kode/tes/`, `before/`, diff FINAL, `CS_14des_SEBELUM/SESUDAH.txt`) |
| `handoffs/`, `CHANGELOG_FIXES.md` | — | Pekerjaan berjalan & riwayat perbaikan |

Arah impor A: `api → features → reports → integrations / lib → vendor`. Import antarfile wajib berakhiran `.js` (Node ESM).

---

## 3. Arsitektur & alur data

### Versi Vercel (A)

```mermaid
flowchart LR
  CJ["cron-job.org<br/>*/15 7-15 * * * Asia/Makassar"] -->|"GET /api/wa-cron?slot=auto<br/>Bearer CRON_SECRET"| API["api/wa-cron.ts"]
  API --> SCH["schedule.ts dueSlots"]
  API --> FLOW["flow.ts runSlot"]
  FLOW --> BUILD["build.ts buildOne"]
  BUILD -->|"export xlsx"| GS[("Google Sheet<br/>Simulasi supply chain harian 2026")]
  BUILD -->|"POST /api/dataset R3MMP"| MB[("Metabase OPTA db 15")]
  BUILD -->|"GET /view/{id}/task"| CU[("ClickUp")]
  BUILD --> VAL["validate.ts"]
  FLOW <-->|"SET NX / GET / DEL"| UP[("Upstash Redis")]
  FLOW --> SND["sender.ts"]
  SND -->|"POST api.fonnte.com/send"| FON["Fonnte"] --> WA["Grup Trial / Kemilau / chat admin"]
  OPTA["Apps Script OPTA Sync<br/>(di luar repo)"] -->|"tulis aktual + OPTA_sync_log"| GS
```

### Versi Apps Script (B)

```mermaid
flowchart LR
  TR["Trigger tiap 1 menit"] --> TICK["50_Gas.js lydiaTick<br/>LockService, 1 job/tick"]
  TICK -->|"tandai scm_fired"| SP[("Script Properties")]
  TICK --> PIPE["30_Pipeline.js runTrial / runOps / ringkasan"]
  PIPE --> LAP["10_Laporan.js buildPart"]
  PIPE --> GER["20_Gerbang.js 9 cek + validator"]
  PIPE --> CUP["40_ClickUp.js"]
  LAP -->|"Sheets.Spreadsheets.Values.get"| GS[("Google Sheet")]
  LAP -->|"UrlFetchApp /api/dataset"| MB[("Metabase OPTA db 15")]
  CUP -->|"UrlFetchApp"| CU[("ClickUp space")]
  PIPE <-->|"state/cache/arsip/log"| DR[("Drive folder SCM_FOLDER_ID")]
  PIPE -->|"lydiaKirim_ ditahan sampai jam slot"| FON["Fonnte"] --> WA["Grup Uji / Utama / Status"]
```

---

## 4. Menjalankan lokal dari nol

### Versi Vercel (A)

Prasyarat: Node.js (dev memakai v24), npm, Git Bash/terminal di folder repo.

```bash
npm install
# buat .env di root (lihat §5 A). WA_PROVIDER kosong = DRY-RUN; tanpa Upstash dipakai FileStore .jadwal-state/
npm run typecheck
npm test                                   # 30 tes (tests/*.test.ts)
npm run wa:jadwal -- jadwal                # cek jadwal + crontab
npm run wa:cg-preview                      # teks CG dari tests/fixtures/supply-chain.xlsx
npm run wa:cs-preview -- --live --clickup  # data live (butuh internet + env)
npm run wa:simulasi                        # 20 slot satu hari, memori, tanpa kirim
npm run wa:jadwal -- run cg-1-trial --live # 1 slot sungguhan; kirim hanya bila WA_PROVIDER=fonnte
```

- Tidak ada DB/migrasi/seed. State lokal = folder `.jadwal-state/` (di-.gitignore); hapus filenya untuk mengulang slot,
  atau pakai `--force`.
- `.env` dibaca oleh `scripts/lib/dotenv.ts` (hanya CLI). Vercel memakai env dari dashboard-nya.
- Verifikasi: `npm run build` (= typecheck + tes, juga dipakai Vercel sebagai `buildCommand`).

### Versi Apps Script (B)

Pengembangan (di laptop):

```bash
cd apps-script
npm install
npm run build                  # → dist/lydia/SATU-FILE.gs + appsscript.json (+ dist/versi-kode arsip)
npm run test:lydia             # golden · kasus-14des · sim-hari · clickup-diff · gas-e2e (butuh Python 3, tanpa internet)
npm run test:lydia -- <dir>    # + run-diff 30 kasus (dir dari lydia/test/gen-cases.mjs; butuh xlsx live di luar repo)
npm test                       # tes arsip versi 1 (18 tes)
```

Pemasangan di Google (langkah lengkap: `apps-script/README.md` "Pemasangan"):
1. Buat project di script.google.com, zona Makassar, tempel `dist/lydia/appsscript.json` sebagai manifest.
2. Tempel `dist/lydia/SATU-FILE.gs` ke `Code.gs`, simpan.
3. Isi Script Properties (§5 B).
4. Run `cekKoneksi` (beri izin) → harus ✅ Sheet, Metabase, ClickUp.
5. Run `lihatLaporanCG`/`lihatLaporanCS` (tanpa kirim) → `pasangTrigger` dengan `WA_PROVIDER` kosong (dry-run, log di Drive).

---

## 5. Environment variables

Nilai asli **tidak** dicantumkan. Contoh di bawah adalah format/placeholder aman.

### Versi Vercel (A) — Vercel → Settings → Environment Variables (lokal: `.env`)

| Nama | Wajib | Dipakai di | Fungsi | Contoh aman |
|---|---|---|---|---|
| `CRON_SECRET` | ✓ (Vercel) | `api/wa-cron.ts` | Bearer token pemicu, ≥ 16 karakter | `<acak-32-karakter>` |
| `UPSTASH_REDIS_REST_URL` | ✓ di Vercel | `src/features/jadwal/store.ts` | Redis anti dobel | `https://<nama>.upstash.io` |
| `UPSTASH_REDIS_REST_TOKEN` | ✓ di Vercel | `store.ts` | token Redis | `<token>` |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | alternatif | `store.ts` | nama dari Vercel Marketplace, pengganti dua di atas | — |
| `WA_PROVIDER` | – | `src/integrations/messaging/sender.ts` | `fonnte` = kirim; lain/kosong = dry-run | `fonnte` |
| `FONNTE_TOKEN` | bila `fonnte` | `sender.ts` | token device Fonnte | `<token>` |
| `WA_TRIAL_GROUP` | ✓ untuk kirim | `src/features/jadwal/flow.ts` | ID grup Trial | `1203…@g.us` |
| `WA_OPS_GROUP` | ✓ untuk Kemilau | `flow.ts` | ID grup Kemilau (isi grup uji selama uji) | `1203…@g.us` |
| `WA_ADMIN_CHAT` | – | `flow.ts` | nomor penerima status | `62…` |
| `METABASE_API_KEY` | ✓ untuk CG | `src/features/jadwal/build.ts` | API key Metabase | `<key>` |
| `METABASE_URL` | – | `build.ts` | default `https://metabase.beraucoal.co.id` | — |
| `METABASE_DB_ID` | – | `build.ts` → `metabase.ts` | default `15` (OLAP OPTA) | `15` |
| `ClickUp_API` / `CLICKUP_API` | ✓ untuk CS | `build.ts` | token ClickUp (yang pertama diutamakan) | `pk_…` |
| `CLICKUP_VIEW_ID` | – | `build.ts` → `clickup/view.ts` | default `8ct2pd8-71958` | — |
| `JADWAL_STATE_DIR` | – | `store.ts` | folder FileStore lokal, default `.jadwal-state` | — |
| `VERCEL` | otomatis | `store.ts` | diset Vercel; bila ada dan Upstash kosong → error | — |

### Versi Apps Script (B) — Project Settings → Script Properties (`apps-script/lydia/50_Gas.js` `lydiaCfg_`)

| Nama | Wajib | Fungsi | Contoh aman |
|---|---|---|---|
| `SCM_GROUP_TRIAL` | ✓ | ID grup Uji | `1203…@g.us` |
| `SCM_GROUP_OPS` | ✓ | ID grup Utama (isi grup Uji selama uji) | `1203…@g.us` |
| `SCM_GROUP_STATUS` | ✓ | ID kanal status | `1203…@g.us` |
| `CLICKUP_API` (atau `ClickUp_API`) | ✓ | token ClickUp | `pk_…` |
| `METABASE_API_KEY` **atau** `METABASE_USER` + `METABASE_PASS` | ✓ salah satu | kredensial Metabase (login session bila user/pass) | `<key>` |
| `METABASE_URL` | – | default `https://metabase.beraucoal.co.id` | — |
| `WA_PROVIDER` | – | kosong = dry-run (log Drive) · `fonnte` · **nilai lain = error kirim** | `fonnte` |
| `FONNTE_TOKEN` | bila `fonnte` | token device Fonnte | `<token>` |
| `SCM_CLICKUP_MODE` | – | `parent` (default) · `pinned` | `parent` |
| `SCM_VERIFY_OPTA` | – | `1` (default) · `0` | `1` |
| `SCM_CG_OPTA_COUNTS` | – | `0` (default) · `1`: CG terbukti OPTA (p3) dianggap tersedia walau `cg_last` Sheet tertinggal (snapshot `catatan_opta`, cek 9 lolos). Padanan env Hermes `SCM_CG_OPTA_COUNTS` (`scm_snapshot.py`, `scm_completeness.py`) | `0` |
| `SHEET_ID` | – | default = Sheet 2026 (`10_Laporan.js` `SHEET_ID`) | — |
| `SCM_MAJU_MENIT` | – | 0–30, default 5: job mulai N menit sebelum slot | `5` |
| `SCM_KIRIM_DETIK` | – | 0–120, default 0: lepas pesan N detik sebelum slot | `0` |
| `SCM_FOLDER_ID` | otomatis | folder Drive state/cache/arsip/log. **Jangan diisi manual** | — |
| `scm_fired:<YYYY-MM-DD>:<jobId>` | otomatis | penanda job sudah jalan; dihapus setelah 3 hari | — |

Database Metabase versi B di-hardcode `15` (`LYDIA_DB_OLAP_OPTA`). `METABASE_DB_ID` tidak dibaca.

---

## 6. Skema data / model inti

Tidak ada database relasional dan tidak ada migrasi. Data = Sheet (baca saja) + state kunci-nilai.

### Sumber bersama: Google Sheet "Simulasi supply chain harian 2026"
- ID di `src/vendor/dashboard/config.ts` (`SHEET_ID`) dan `apps-script/lydia/10_Laporan.js` (`SHEET_ID`).
- Tab yang dipakai: `Skenario 0` (aktual & kumulatif per baris site), `Plan` (blok R3MMP), `OPTA_sync_log`
  (`K1` = waktu sync `yyyy-MM-dd HH:mm:ss WITA`; kolom E = tanggal data tiap sel yang diisi OPTA).
- A membaca via parser dashboard (`src/vendor/dashboard/parseWorkbook.ts`, label baris).
  B membaca **nomor baris tetap** di `A1:CT140` / `A1:R110` (daftar baris: `docs/lydia-bot/SPEK.md` §6).

### Versi Vercel (A) — kunci store (`src/features/jadwal/flow.ts`, TTL 3 hari)

| Kunci | Isi |
|---|---|
| `wa:<YYYY-MM-DD>:<CG\|CS>:s<N>:<trial\|ops>:run` | penanda slot sudah jalan (setNX) |
| `wa:<tanggal>:<CG\|CS>:s<N>:trial` | JSON `TrialRecord {valid, text, hash, issues}` |
| `wa:<tanggal>:<CG\|CS>:trialhash:<hash>` | isi Trial sudah dikirim (hash SHA-256 8 byte tanpa jam "dihitung") |
| `wa:<tanggal>:<CG\|CS>:ops` | `sending sN` → `sent sN <stamp>`; ada = Kemilau sudah menerima hari ini |

Backend: `UpstashStore` (REST `SET … NX EX`), `FileStore` (file per kunci, `flag: 'wx'`), `MemoryStore` (tes) — `store.ts`.

### Versi Apps Script (B) — folder Drive "SCM Laporan WA (Apps Script) — state & arsip" (`50_Gas.js` `lydiaIo_`)

| Lokasi | Isi |
|---|---|
| `state/cg.json`, `state/cs.json` | state harian per bagian: `date`, `hist[]`, `trial_sent[]`, `ops_sent_session`, `closed`, `sent_keys{key:{state:intent\|sent\|failed}}`, `sessions{N:{status, complete, checks, snapshot_hash, arsip, text…}}`, `delivery_failed`, dll. Reset bila `date` ≠ hari ini (`30_Pipeline.js` `loadState`). `snapshot_hash` = sha256 snapshot `20_Gerbang.js`; sejak port 14 Des snapshot memuat kunci baru `opta_cg_terbukti` `{n,total}` dan `catatan_opta` (ikut di-hash, sama dengan `scm_snapshot.py` Lydia 10 Des) |
| `cache/opta_r3mmp_2026.json`, `cache/opta_r3mmp_2026_barg.json` | plan R3MMP, TTL 12 jam |
| `cache/clickup_all.json` | cache task ClickUp untuk cadangan |
| `arsip/<YYYY-MM-DD>/<part>_s<N>_<jenis>_<HHMMSS>_<n>.txt` | salinan setiap pesan terkirim |
| `log-<YYYY-MM-DD>.txt` | log eksekusi; saat dry-run berisi pesan yang *akan* dikirim |

---

## 7. Endpoint, job & CLI

### Versi Vercel (A)

| Nama | Sumber | Input | Output |
|---|---|---|---|
| `GET /api/wa-cron?slot=auto` | `api/wa-cron.ts` | header `Authorization: Bearer <CRON_SECRET>` | 200 `{mode, store, results:{"cg-1-trial":"valid"…}}` · 401 · 500 `{error}` |
| `GET /api/wa-cron?slot=<cg\|cs>-<1..5>-<trial\|ops>` | `api/wa-cron.ts`, `schedule.ts` `parseSlot` | sama | sama; slot salah → 400 |
| `npm run wa:jadwal -- preview cg\|cs [--live\|--file x.xlsx] [--cutoff D] [--opta f.json] [--tasks f.json\|--clickup]` | `scripts/wa-jadwal.ts` | file/live | teks + daftar masalah |
| `npm run wa:jadwal -- simulasi [--file] [--verbose]` | sama | — | 20 slot dengan MemoryStore + DryRun |
| `npm run wa:jadwal -- run <slot> [--live] [--force]` | sama | env | hasil `runSlot` (state `.jadwal-state/` atau Upstash) |
| `npm run wa:jadwal -- cek-opta [tahun]` | sama | env Metabase | plan R3MMP vs angka Hermes Des 2026 |
| `npm run wa:jadwal -- jadwal` | sama | — | daftar slot + crontab |
| `npm run wa:check-data [-- --live\|--file\|--cutoff\|--manual]` | `scripts/check-data.ts` | xlsx | tabel laporan vs KPI dashboard; exit 1 bila ada ❌ |
| Alias `wa:cg-preview`, `wa:cs-preview`, `wa:simulasi` | `package.json` | — | — |

Nilai `results`: `valid` · `invalid` · `sent` · `held` · `skipped` · `already-ran` · `error` (`flow.ts` `SlotResult`).

### Versi Apps Script (B) — fungsi di `apps-script/lydia/50_Gas.js`

| Fungsi | Pemicu | Efek |
|---|---|---|
| `lydiaTick` | trigger waktu tiap 1 menit | jalankan ≤ 1 job jatuh tempo |
| Job `CG-trial-s1..5`, `CG-ops-s1..5`, `CS-trial-s1..5`, `CS-ops-s1..5`, `ringkasan` | `LYDIA_JOBS` | `runTrial` / `runOps` / `ringkasan` (`30_Pipeline.js`), return code 0/1/2 |
| `pasangTrigger` / `hapusTrigger` | manual | pasang/hapus trigger `lydiaTick` |
| `lihatJadwal` | manual | cetak jam jalan → jam slot |
| `lihatLaporanCG` / `lihatLaporanCS` | manual | cetak teks; tidak kirim, tidak ubah state |
| `cekKoneksi` | manual | cek Sheet, Metabase, ClickUp, pengirim |
| `ujiKirimCGTrial` / `ujiKirimCSTrial` | manual | jalankan `CG-trial-s1` / `CS-trial-s1` sekarang (**bisa mengirim**) |
| `jalankanJobSekarang(id)` | manual via fungsi pembungkus | jalankan job apa pun sekarang |

---

## 8. Integrasi eksternal & titik gagal

| Layanan | A | B | Titik gagal → akibat |
|---|---|---|---|
| Google Sheet | export xlsx publik (`src/integrations/sheet.ts`) | Sheets API v4 dengan akun script | Tidak dibagikan publik → A: "Google Sheet tidak bisa diambil". Akun tanpa akses → B: `cekKoneksi` ❌. Struktur baris berubah → angka salah/n/a (B paling rentan: nomor baris tetap) |
| OPTA Sync (di luar repo) | — | — | Tidak jalan → `OPTA_sync_log` basi → A: "waktu sync tidak tersedia"/H-1 belum masuk; B: cek 2 & 9 gagal |
| Metabase OPTA (db 15) | R3MMP via `/api/dataset`, header `x-api-key` (`metabase.ts`) | R3MMP + audit + p3, API key atau session (`50_Gas.js` `lydiaMetabase_`) | Down/401 → A: isu → CG tidak valid; B: cache 12 jam, lalu cek gagal |
| ClickUp | view tasks, maks 20 halaman (`clickup/view.ts`) | seluruh space + pinned, cache Drive (`40_ClickUp.js`) | Token salah/limit → CS tidak valid (A) / cek 6 gagal (B) |
| Fonnte | `POST /send` (`sender.ts`) | sama (`50_Gas.js` `lydiaKirim_`) | Device putus/kuota habis/paket Free menolak → "Fonnte menolak (HTTP n)" ke admin/status |
| Upstash Redis | anti dobel (`store.ts`) | — | Kosong di Vercel → 500; HTTP error → slot error |
| cron-job.org | pemicu | — | Header salah → 401 semua slot; zona bukan Asia/Makassar → geser 8 jam |
| Trigger Apps Script | — | `lydiaTick` | Kuota harian/6 menit; trigger terhapus → tidak ada kiriman tanpa error |

---

## 9. Tes

| Perintah | Isi | Hasil terakhir tercatat |
|---|---|---|
| `npm test` (root) | `tests/jadwal.test.ts` (18), `report.test.ts` (7), `data-check.test.ts` (5) | 30/30 (`BERSIH_20261209.md`) |
| `cd apps-script && npm run test:lydia` | golden CG+CS (JS = Python asli byte-per-byte; selisih vs teks produksi 8 Des hanya daftar `PERUBAHAN_LYDIA`), kasus-14des 11, sim-hari 14 skenario, clickup-diff 7, gas-e2e 6 | LULUS 2026-12-14 (`CHANGELOG_FIXES.md` Fix #3) |
| `cd apps-script && npm test` | tes arsip versi 1 | 18/18 |

Tidak ada CI (`.github/` tidak ada). Vercel menjalankan `npm run build` (typecheck + tes) saat deploy.

---

## 10. Known issues & utang teknis

1. **Kode terikat tahun 2026 (B, sebagian A).** B: judul, `book.at(…, '2026-12-31')`, cek 4 (`20_Gerbang.js` ±baris 371, 549),
   nama cache, `cekKoneksi` `fetchCgP3(io, 2026, …)` (`50_Gas.js`), dan nama sheet. A: `SOURCE_NAME` (`sheet.ts`).
   Mulai 1 Jan 2027 perilakunya belum teruji. `PERLU KONFIRMASI: rencana Sheet & laporan 2027.`
2. **Dua implementasi + satu arsip** dengan aturan berbeda (FSD §1). Perubahan aturan harus diputuskan untuk tiap versi.
3. `README.md` menyebut `npm test` "59 tes", padahal sekarang 30 (sesudah Telegram dihapus 8 Des). Dokumen usang.
4. Auto-deploy Vercel dari GitHub terblokir bila pembuat commit bukan `akbarfadhilla` (tim Hobby). Deploy via CLI (`handoffs/wa-bot-deploy.md`).
5. Env produksi Vercel belum lengkap per 8 Des (`handoffs/wa-bot-deploy.md`).
6. Fix #2 (jam kirim B) **PENDING verifikasi** di Apps Script user.
7. Scope `drive` penuh di manifest B (bisa dipersempit, belum diuji).
8. `apps-script/lydia/test/gen-cases.mjs` mengimpor `xlsx`, padahal paket itu tidak ada di `apps-script/package.json` (jalan karena `node_modules` root).
9. Kandidat bersih-bersih menunggu keputusan pemilik: arsip versi 1 + devDep `hyperformula`, duplikat `docs/lydia-bot/kode-20261207/` (`BERSIH_20261209.md`).
10. Branch `bersih-kode` belum di-merge ke `main`.
11. Token ClickUp & Fonnte sempat tampil di screenshot chat 8 Des, jadi perlu diregenerasi sebelum produksi (`handoffs/wa-bot-deploy.md`).
12. Tidak ada penanda TODO/FIXME di kode. Utang tercatat di dokumen di atas.

---

## 11. Urutan kerja aman — 2 minggu pertama

**Minggu 1 — pahami tanpa mengubah**
1. Baca `README.md`, `apps-script/README.md`, `docs/PANDUAN-PEMEGANG-PROJECT.md`, lalu FSD/TSD ini; jalankan `adacode handoffs`.
2. `npm install && npm test` di root, lalu `cd apps-script && npm install && npm run test:lydia`. Semua harus lulus sebelum menyentuh apa pun.
3. `npm run wa:simulasi` dan `npm run wa:cg-preview` / `wa:cs-preview` untuk melihat teks.
4. Minta akses (bukan token lewat chat) ke Vercel, GitHub, cron-job.org, Upstash, Fonnte, project Apps Script, Sheet.
5. Konfirmasi ke pemilik daftar `PERLU KONFIRMASI` (FSD §5), terutama versi mana yang dipakai dan status Lydia.

**Minggu 2 — operasi terkendali**
6. Versi B: amati jam kirim sehari di grup Uji, lalu tandai Fix #2 LIVE bila tepat.
7. Versi A: lengkapi env (CRON_SECRET, Upstash, grup uji) lalu Test run cron-job.org (harus `"mode":"dry-run"`).
8. Siapkan rencana 2027 (known issue #1) bersama pemilik Sheet **sebelum** akhir Desember.
9. Jangan arahkan A/B ke Kemilau, jangan edit `apps-script/dist/` langsung, jangan "merapikan" perilaku Lydia di B,
   jangan commit `.env`/gambar root.

---

## Catatan Konteks & Keputusan

> Bagian ini milik pemilik project. **Jangan ditimpa atau dihapus** oleh agen. Tambahkan klarifikasi manual di bawah.
> Isi awal disalin dari `handoffs/` dan `CHANGELOG_FIXES.md` per tanggalnya; ubah bila sudah tidak berlaku.

- 2026-12-08: production Vercel = commit 7a17b4e (deploy CLI), proyek `karina-bot` di tim `bipc1`. `PERLU KONFIRMASI: masih sama?`
- 2026-12-08: Metabase bisa diakses dari internet umum (konfirmasi user), sehingga UrlFetchApp dari Apps Script ke Metabase OK.
- 2026-12-09: Fix #2: B menyusun 5 menit lebih awal dan menahan kirim sampai jam slot.
- Di luar repo: Apps Script OPTA Sync (penulis Sheet), server Hermes (Lydia), akun Vercel/cron-job.org/Upstash/Fonnte,
  nomor bot +212 dan HP-nya. Lihat `docs/PANDUAN-PEMEGANG-PROJECT.md` §1.

<!-- Tambahkan catatan/jawaban PERLU KONFIRMASI di bawah baris ini -->

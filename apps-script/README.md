# Laporan WA CG & CS — versi Google Apps Script (port Lydia Bot)

Kirim laporan **Coal Getting (CG)** dan **Coal Stock (CS)** ke WhatsApp otomatis dari Google Apps Script.
Ini terjemahan dari **Lydia Bot**, bot Python yang mengirim laporan di produksi (server Hermes). Rumus,
pemeriksaan, jadwal, dan teks pesannya sama dengan Lydia. Tidak butuh server sendiri.

```
 Trigger Apps Script (tiap 1 menit) → lydiaTick()
        │  ada job yang jamnya lewat ≤ 5 menit dan belum jalan hari ini?  tidak → selesai
        ▼ ya (satu job per menit)
 susun laporan ◄── Sheet "Simulasi supply chain harian 2026" (Skenario 0, Plan, OPTA_sync_log)
        │      ◄── Metabase  (audit OPTA per hari + plan R3MMP, cache 12 jam di Drive)
        │      ◄── ClickUp   (task bagian 5 CS)
        ▼
 9 pemeriksaan (gerbang) → Trial sesi N  → grup Uji (Trial Karina)
                          → Utama sesi N → grup Mining Operations Kemilau (maks 1×/hari per laporan)
                          → baris status → grup status internal
 16:00 ringkasan harian
        │
        ▼
 Pengirim: DRY-RUN (dicatat ke log di Drive) │ Fonnte (WhatsApp grup)
```

## Bukti hasilnya sama dengan Lydia

Lydia mengirim kode aslinya (`docs/lydia-bot/kode-20261208/`) dan data dari satu putaran produksi pada 8 Des
pukul 08:24 (`docs/lydia-bot/run-sama2-20261208/`). Tes menjalankan **kode Python asli Lydia** dan versi Apps
Script dengan input yang sama, lalu membandingkan hasilnya karakter demi karakter:

| Tes | Isi | Hasil |
|---|---|---|
| golden | teks CG (1695 karakter) & CS (2770 karakter) dari data produksi 8 Des | sama dengan pesan yang benar-benar dikirim Lydia |
| run-diff | 30 kasus laporan: tiap jam sesi, batas bulan/tahun, data hilang, Metabase/ClickUp error | 30/30 sama |
| sim-hari | 13 skenario satu hari penuh: data telat, kirim gagal, job telat, ganti hari | 13/13 sama |
| clickup-diff | 7 skenario ClickUp: cache, error, cadangan per task | 7/7 sama |
| gas-e2e | emulator Apps Script, trigger tiap menit 07:40–16:10, ke Fonnte palsu | 3/3: semua pesan sama |

## Isi folder

```
apps-script/
  dist/lydia/SATU-FILE.gs     ← SALIN INI ke editor Apps Script
  dist/lydia/appsscript.json  ← manifest (zona waktu, layanan Sheets API, izin)
  dist/lydia/*.js             (sama, dipecah per file; untuk clasp)
  lydia/        sumber port Lydia: 01_Py (perilaku Python) · 10_Laporan · 20_Gerbang (9 pemeriksaan + status)
                · 30_Pipeline (sesi trial/utama + ringkasan) · 40_ClickUp · 50_Gas (perekat Google + trigger)
  lydia/test/   tes pembanding dengan Python asli Lydia
  versi-kode/, gas/, core/, test/, dist/versi-kode/   versi 1 (acuan bot TS) — ARSIP, JANGAN DIPASANG
```

`dist/` adalah hasil `npm run build`. Jangan mengeditnya langsung: ubah sumbernya, lalu build ulang.

## Pemasangan (±15 menit)

1. Buka https://script.google.com → **New project**. Beri nama, mis. `Laporan WA CG CS (Lydia)`.
   Pakai akun yang bisa membuka sheet. Project ini terpisah dari script OPTA Sync.
2. **Project Settings** (ikon gerigi):
   - Time zone → `(GMT+08:00) Makassar`.
   - Centang *Show "appsscript.json" manifest file in editor*. Ganti isi file itu dengan
     `dist/lydia/appsscript.json`. File ini memuat zona waktu, izin, dan layanan Sheets API.
3. Bila langkah 2 tidak menyalin manifest: **Services (+)** → *Google Sheets API* → v4, ID `Sheets` → Add.
   Kode membaca sheet lewat layanan ini, seperti Lydia, supaya nilai sel mentah sama persis.
4. Hapus isi `Code.gs`, tempel seluruh isi `dist/lydia/SATU-FILE.gs`, lalu simpan (Ctrl+S).
   Bagi yang memakai clasp: `clasp push` dari folder `dist/lydia/`.
5. **Project Settings → Script Properties**. Nama property sama dengan `.env` Lydia:

   | Property | Isi | Wajib |
   |---|---|---|
   | `SCM_GROUP_TRIAL` | ID grup Uji (Trial Karina), format Fonnte `1203…@g.us` | ✓ |
   | `SCM_GROUP_OPS` | ID grup Utama (Mining Operations Kemilau). **Selama uji, isi ID grup Uji.** | ✓ |
   | `SCM_GROUP_STATUS` | ID grup/chat status internal | ✓ |
   | `CLICKUP_API` | token pribadi ClickUp | ✓ |
   | `METABASE_API_KEY` | API key Metabase, **atau** `METABASE_USER` + `METABASE_PASS` | ✓ |
   | `WA_PROVIDER` | kosong = **DRY-RUN** (tidak ada yang terkirim) · `fonnte` | – |
   | `FONNTE_TOKEN` | token device Fonnte | bila `fonnte` |
   | `METABASE_URL` | default `https://metabase.beraucoal.co.id` | – |
   | `SCM_CLICKUP_MODE` | `parent` (default) · `pinned` | – |
   | `SCM_VERIFY_OPTA` | `1` (default) · `0` | – |
   | `SHEET_ID` | default: sheet "Simulasi supply chain harian 2026" | – |
   | `SCM_MAJU_MENIT` | default `5`: job mulai 5 menit sebelum jam slot untuk menyusun laporan · `0` = mulai tepat di jam slot (seperti Lydia) | – |
   | `SCM_KIRIM_DETIK` | default `0`: pesan yang sudah jadi ditahan lalu dilepas ke Fonnte N detik sebelum jam slot (0 = tepat di jam slot) | – |
   | `SCM_FOLDER_ID` | **jangan diisi**; diisi otomatis (folder Drive untuk state, cache, arsip, log) | – |

   Rahasia tidak pernah ditulis di kode. Token yang muncul di pesan error disamarkan jadi `***`.
6. Pilih fungsi `cekKoneksi` di toolbar → **Run**. Saat pertama kali, Google meminta izin (sheet, Drive,
   internet, trigger): *Review permissions* → pilih akun → *Advanced* → *Go to … (unsafe)* → *Allow*.
   Log harus menampilkan ✅ untuk Sheet, Metabase, dan ClickUp.

## Uji bertahap — jangan langsung ke grup Kemilau

| Tahap | Pengaturan | Yang dicek |
|---|---|---|
| 1. Lihat isi | jalankan `lihatLaporanCG`, `lihatLaporanCS` | teks laporan tampil di log; **tidak mengirim**, state tidak berubah |
| 2. Dry-run terjadwal | `WA_PROVIDER` kosong, jalankan `pasangTrigger` | sehari penuh: file `log-YYYY-MM-DD.txt` di folder Drive *SCM Laporan WA (Apps Script) — state & arsip* berisi semua pesan yang *akan* dikirim, di jam yang benar. Bandingkan dengan pesan Lydia hari itu |
| 3. WhatsApp uji | `WA_PROVIDER=fonnte`; `SCM_GROUP_OPS` dan `SCM_GROUP_STATUS` = ID grup Uji | format di WA, Fonnte stabil |
| 4. Produksi | `SCM_GROUP_OPS` = ID grup Kemilau, `SCM_GROUP_STATUS` = grup status | **matikan job Lydia di Hermes dulu**, agar tidak dobel |

Pindah tahap cukup dengan mengubah Script Properties; kodenya tetap. Selama Lydia masih aktif, jangan
arahkan `SCM_GROUP_OPS` ke Kemilau, supaya Kemilau tidak menerima dua laporan.

Fungsi manual lain:
- `lihatJadwal` menampilkan 21 jadwal.
- `hapusTrigger` menghentikan semua pengiriman otomatis.
- `ujiKirimCGTrial` / `ujiKirimCSTrial` menjalankan job `CG-trial-s1` / `CS-trial-s1` sekarang juga (ke grup Uji +
  status), dengan aturan penuh, dan **bisa mengirim**. Bisa langsung dipilih & di-Run dari toolbar.
- `jalankanJobSekarang('CG-trial-s1')` untuk job lain. **Jangan Run langsung dari toolbar** (tidak bisa diberi
  argumen → error "butuh id job"); buat fungsi kecil di file terpisah
  `function uji(){ jalankanJobSekarang('CS-trial-s3'); }`, lalu Run.

## Jadwal (WITA) — sama dengan `jobs_scm.json` Lydia

| Laporan | Sesi | Uji (Trial Karina) | Utama (Mining Operations Kemilau) |
|---|---|---|---|
| CG | 1–5 | 07:45 · 08:45 · 09:45 · 10:45 · 11:45 | 08:00 · 09:00 · 10:00 · 11:00 · 12:00 |
| CS | 1–5 | 11:15 · 12:15 · 13:15 · 14:15 · 15:15 | 11:30 · 12:30 · 13:30 · 14:30 · 15:30 |
| Ringkasan harian | – | 16:00 | – |

- **Uji sesi N**: menyusun laporan, menjalankan 9 pemeriksaan, mengirim ke grup Uji, lalu baris status ke grup status.
- **Utama sesi N**: dikirim ke Kemilau bila laporan lolos pemeriksaan; bila belum lolos, ditahan dan dicoba di
  sesi berikutnya. **Sesi 5 dikirim apa adanya** (keputusan 8 Des, sama dengan Lydia). Maksimal 1 kali per hari
  per laporan.
- Job Utama yang terlambat lebih dari 10 menit (sesi 1–4) atau 30 menit (sesi 5) **tidak diteruskan ke Kemilau**;
  laporannya diberi catatan "⏱️ … terlambat", seperti di Lydia.
- **Susun lebih awal, kirim tepat waktu.** Job mulai 5 menit lebih awal (`SCM_MAJU_MENIT`; slot 08:00 mulai
  07:55) untuk menyusun laporan, lalu pesan Trial/Utama/ringkasan **ditahan** (`Utilities.sleep`) dan dilepas ke
  Fonnte **tepat di jam slot** (`SCM_KIRIM_DETIK`, default 0) → sampai di WA ±beberapa detik sesudah jam slot,
  tidak lebih awal walau laporan cepat jadi. Baris status menyusul sesudahnya. Penahanan dibatasi 5 menit sejak job
  mulai (Apps Script memutus eksekusi di 6 menit), jadi `SCM_MAJU_MENIT` > 5 membuat pesan kembali lebih awal.
  Uji manual (`ujiKirim…`, `jalankanJobSekarang`) tidak ditahan. Batas terlambat dan label jam tetap memakai jam
  slot; jam "dihitung" di footer = jam laporan disusun. `lihatJadwal` menampilkan jam mulai → jam slot.
- Trigger berjalan tiap menit. Job dijalankan bila jam jalannya sudah lewat ≤ 5 menit (grace Hermes). Job yang
  terlewat tidak dikejar. Satu job per eksekusi; tiap job ditandai sebelum jalan sehingga tidak dobel.
- Rincian aturan: `docs/lydia-bot/SPEK.md` dan kode asli di `docs/lydia-bot/kode-20261208/`.

Perilaku "aneh" Lydia **sengaja dipertahankan** agar hasilnya identik, mis. `cek_7` membaca kolom sebelum
tanggal A, tahun 2026 ditulis tetap, dan `BMO3 (BMO3: …)`. Memperbaikinya adalah keputusan terpisah,
diambil setelah versi ini berjalan.

## Perbedaan yang diketahui dengan Lydia

- **Pengirim**: Lydia memakai bridge WA di Hermes, versi ini memakai Fonnte. Bila kiriman gagal, teks
  alasannya berbeda (`Fonnte menolak (HTTP n): …`).
- **Metabase**: hasil query yang sama dipakai ulang dalam satu eksekusi (Apps Script dibatasi 6 menit).
  Hasilnya tetap sama; panggilan ke Metabase lebih sedikit.
- **ClickUp cadangan per task**: bila error berbentuk objek JSON, teks error bisa berbeda tipis dari
  `str(dict)` Python. Kasus ini belum pernah muncul di data nyata.
- **State & cache** disimpan di folder Drive, bukan di file server.

## WhatsApp: kenapa Fonnte

Laporan dikirim ke **grup**, sedangkan WhatsApp Cloud API resmi (Meta) tidak bisa mengirim ke grup.
Karena itu dipakai Fonnte, yaitu gateway tidak resmi: nomor ditautkan lewat scan QR seperti WhatsApp Web.
- Nomornya harus aktif di WhatsApp dan sudah menjadi anggota grup Uji, Kemilau, dan status.
- ID grup didapat dari dashboard Fonnte (menu *Group* → sinkronkan).
- Volume sekitar 25–45 pesan per hari, termasuk 21 baris status. Pastikan kuota paket Fonnte cukup.

## Batas Apps Script yang relevan

- Trigger waktu: akun Gmail biasa mendapat 90 menit eksekusi per hari, Workspace 6 jam. Satu job butuh
  beberapa detik sampai ±1 menit; tick tanpa job selesai dalam milidetik.
- Batas 6 menit per eksekusi: karena itu satu job per tick.
- `UrlFetchApp`: 20.000 panggilan per hari, jauh di atas kebutuhan.

## Untuk pengembang

```bash
cd apps-script
npm install
npm run build                 # → dist/lydia (+ dist/versi-kode arsip)
npm run test:lydia            # golden · sim-hari · clickup-diff · gas-e2e (butuh Python 3)
npm run test:lydia -- <dir>   # + run-diff 30 kasus (dir dari lydia/test/gen-cases.mjs <sheet.xlsx> <rawlog.json> <dir>)
npm test                      # tes versi-kode (arsip)
```

- Tes `lydia/test/` menjalankan kode Python asli Lydia (`harness_*.py`). Yang dipalsukan hanya batas luarnya:
  jam, kirim WA, Sheets, Metabase, dan ClickUp. Hasilnya dibandingkan dengan versi JS. Tes tidak membuat
  request internet.
- `01_Py.js` meniru perilaku Python yang berbeda dari JS, misalnya pembulatan half-even `f"{x:.1f}"`, nama
  exception, dan truthiness `{}`. Jangan ganti dengan `toFixed`.
- Urutan file penting (01 → 50) karena modul saling memakai saat dimuat. `build.mjs` menjaganya.

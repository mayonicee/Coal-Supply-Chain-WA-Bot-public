# GOALS
1. Analisis kenapa laporan WA "Monitoring Coal Supply Chain 2026 – All Site" tanggal 14 Des 2026 berbeda dengan dashboard https://monitoring-coal-supply-chain-26.vercel.app, lalu tentukan angka mana yang benar.
2. Perbaiki kode laporan (`scm_supply_chain_report.py`, fungsi `build()`) supaya angka dan isu di laporan sama dengan dashboard. Ada 6 masalah, dirinci di CONTEXT.
3. Kirim kembali kode perubahannya secara lengkap. Kode ini akan saya port ke versi Google Apps Script (`apps-script/lydia/10_Laporan.js`). Isi balasan:
   a. Analisis singkat per nomor (1–6): akar masalah dan keputusan Anda. Untuk no. 1, sertakan tabel koreksinya.
   b. Unified diff (`diff -u`) terhadap setiap file Python yang berubah, beserta nama file dan versi/tanggal kodenya. Fungsi atau konstanta baru disertakan utuh.
   c. Teks laporan sebelum dan sesudah perbaikan, untuk data 14 Des (cutoff 13 Des) yang sama.
   d. Daftar laporan atau fungsi lain yang ikut terdampak, kalau ada (mis. laporan CS atau ringkasan 16:00).

# CONTEXT
- Laporan yang dicek: 14 Des 2026, aktual s.d. 13 Des, sync 2026-12-14 11:25:15 WITA.
- Laporan dan dashboard memakai sumber yang sama: Google Sheet "Simulasi supply chain harian 2026", tab `Skenario 0`.
- Nomor baris di bawah merujuk ke salinan kode tanggal 8 Des 2026. Kalau kode Anda sudah berubah, cocokkan lewat nama bloknya.
- Bagian yang sudah cocok dengan dashboard:
  - CG LMO/BMO3/SMO/GMO dan YTD 30,92 Mt
  - barging/adjusted per site dan shipment 32,50 Mt
  - CPP dan Pit ROM per site, total opening/closing (994 → 741 kton, 898 → 837 kton)
  - "Stock perlu diturunkan" CPP BMO (91,0 > 90,0 kton mulai 27 Des, ≥90% sejak 23 Des)

## Masalah 1 — Outlook CG BMO 1&2 = 12,89 Mt, sedangkan Sheet dan dashboard 12,88 Mt
- Sel `Skenario 0` baris 16 (CG kumulatif BMO 1&2) per 31 Des = 12.877.275 t. Dashboard memakai angka ini.
- Di laporan: BMO 1&2 = 12,89, total 32,39 (Sheet 32.379.820 → 32,38), plan 1,47 (dashboard 1,46).
- Dugaan penyebab:
  - Blok BAGIAN 2 (±baris 1346–1385) menambahkan `cg_corr` dan `_ytd_fix_prev` (koreksi historis BMO 1&2), totalnya kira-kira +8 kton.
  - Plan dihitung sebagai `tot_cg − ytd_cg`, padahal `ytd_cg` sudah dibulatkan ke 2 desimal per site.
- Yang dibutuhkan:
  - Rincian setiap koreksi: tanggal, nilai di Sheet, nilai pengganti, sumbernya (query/parameter OPTA), dan totalnya.
  - Keputusan:
    - Kalau koreksinya benar, berarti Sheet yang salah. Sebutkan sel mana yang perlu diperbaiki (lewat OPTA Sync) supaya dashboard ikut benar.
    - Kalau koreksinya sudah tidak perlu, hapus koreksi itu dari outlook.
  - Plan dihitung dari nilai yang belum dibulatkan.

## Masalah 2 — Pit ROM negatif tidak masuk "Stock negatif"
- Pit ROM LMO (baris 77) minus sejak 14 Des: −6.240 t (23 Des), −3.596 t (29 Des), −4.982 t (31 Des).
- Dashboard menandainya sebagai isu kritis, tetapi laporan tidak menyebutnya.
- Penyebab: blok stock negatif (±baris 1520–1550) hanya memeriksa `CPP`.
- Perbaikan:
  - Periksa juga `PITROM` untuk site yang punya kapasitas Pit ROM, mulai tanggal > A.
  - Tulis sebagai baris terpisah, misalnya `▪ Pit ROM LMO mulai *14 Des* (−3,6 kton)`. Nilainya diambil dari hari akhir barging, sama dengan BAGIAN 3.
  - Pit ROM tidak ikut dalam "→ barging Des … kton".

## Masalah 3 — Format Pit ROM minus: `▪ LMO −4 kton · -1% kap. (29 Des)`
- Penyebab: blok Pit ROM (±baris 1457–1482) tidak menangani nilai negatif.
- Perbaikan: samakan dengan CPP negatif, yaitu `▪ LMO *−4 kton* 🔻 (29 Des)`, tanpa persen kapasitas.

## Masalah 4 — "Mendekati penuh (≥90%)" menampilkan CPP SMO 65%
- Isi pesan: `▪ CPP SMO 255,2 kton · 65% kap. mulai 13 Des`, padahal judul bloknya ≥90%.
- Data CPP SMO (baris 43):
  - 13 Des = 387.281 t (99,3%). Ini hari aktual, bukan proyeksi.
  - 27 Des = 255.220 t (65%).
- Penyebab (±baris 1626–1685):
  - `_awal` mencari mulai `d >= A`, sehingga hari aktual ikut dihitung.
  - Nilai yang ditampilkan diambil dari hari akhir barging, bukan dari tanggal `_awal`.
- Perbaikan:
  - Hanya periksa tanggal proyeksi (`d > A`).
  - Nilai dan persen diambil dari tanggal yang sama dengan "mulai …".
  - Kalau tidak ada proyeksi ≥90%, jangan tampilkan.

## Masalah 5 — "Stock perlu dinaikkan" selalu kosong
- Penyebab (±baris 1578 dan 1622–1624):
  - Blok ini hanya dicetak di cabang `else` dari `if over`.
  - Isinya selalu "Tidak ada", karena pemeriksaan stock rendah memang belum ada.
- Pakai aturan yang sama dengan dashboard:
  - **CPP rendah:** CPP pada hari akhir barging > 0 dan < 5 × rata-rata barging plan harian bulan terakhir. Yang dirata-rata hanya hari dengan barging > 0. Untuk BMO 1&2, CPP = CPP BMO + Suaran.
    - Hasil dashboard 14 Des: CPP GMO 21.762 t (±1 hari barging) dan CPP BMO 1&2 (±5 hari barging).
  - **Pit ROM hampir habis:** berlaku untuk site yang punya Pit ROM dan stoknya tidak negatif. Isu muncul bila nilai terendah dalam periode < total plan CG periode / jumlah hari plan.
    - Hasil dashboard 14 Des: Pit ROM SMO 4.274 t pada 13 Des.
- Blok "perlu dinaikkan" selalu dicetak, tidak bergantung pada blok "perlu diturunkan".

## Masalah 6 — Pembulatan tidak seragam (minor)
- Koreksi barging per site ditulis "(−6 kton)", sedangkan totalnya "(−6,5 kton)".
- Samakan; usulan: 1 desimal di keduanya.

# CONSTRAINTS
- Ubah hanya hal yang disebut di CONTEXT. Bagian yang sudah cocok dengan dashboard jangan diubah.
- Jangan ubah laporan CG/CS harian (BAGIAN 1 CG, blok MTD, ClickUp).
- Pertahankan format yang ada: emoji, urutan bagian, minus tipografis U+2212, label "CPP BMO" (tanpa Suaran).
- Masalah 1: jangan hapus atau ubah koreksi CG sebelum sumbernya dijelaskan dan diputuskan. Laporan tidak boleh diam-diam berbeda dari Sheet/dashboard; kalau berbeda, sebut alasannya.
- Setiap angka di laporan harus konsisten antarbagian: nilai, persen, dan tanggal pada satu baris merujuk ke hari yang sama.
- Kode harus bisa dibandingkan baris per baris untuk port ke Apps Script. Kirim unified diff, bukan ringkasan atau potongan kode yang tidak lengkap.
- Sertakan bukti: teks laporan sebelum dan sesudah dengan data 14 Des yang sama, bukan klaim "sudah diperbaiki".

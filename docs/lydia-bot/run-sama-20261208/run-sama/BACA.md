# Satu run yang sama — 2026-12-08

Semua berkas di sini berasal dari SATU proses yang sama (`run_sama2.py`),
dijalankan 08:13-08:14 WITA. Bukan dikumpulkan dari beberapa run berbeda.

## Berkas

```
2026-12-08_run-sama_teks_CG.txt          teks laporan CG yang dihasilkan (1.743 char)
2026-12-08_run-sama_teks_CS.txt          teks laporan CS yang dihasilkan (2.758 char)
2026-12-08_run-sama_rawlog_CG.json       payload mentah run CG (17 SQL + 1 ClickUp)
2026-12-08_run-sama_rawlog_CS.json       payload mentah run CS (17 SQL + 1 ClickUp)
2026-12-08_run-sama_cache_opta_r3mmp_2026.json        cache plan CG (R3MMP p5+p6)
2026-12-08_run-sama_cache_opta_r3mmp_2026_barg.json   cache plan Barging (R3MMP p9)
2026-12-08_run-sama_META.json            hash+mtime cache sebelum/sesudah, ringkasan
```

## Bukti cache ini benar-benar yang dipakai

`META.json` menyimpan sha256 dan mtime kedua berkas cache SEBELUM dan SESUDAH
run. Kalau run menarik plan baru dari Metabase, hash dan mtime akan berubah.
Keduanya identik -> run ini membaca cache yang sama, bukan menarik ulang.

Cache ditulis 2026-12-08 07:46 (oleh job CG S1 trial pagi ini) dan TTL-nya 12
jam (`CACHE_TTL_H = 12`), jadi masih segar saat run 08:13.

## Kenapa CG dan CS punya SQL yang sama

Generator CS memanggil penyusun CG untuk bagian YTD, jadi keduanya menarik
OPTA yang sama. Jumlah query 17 (bukan 15 seperti run 7 Des) karena hari ini
audit BMO 1&2 ikut berjalan lebih banyak bulan.

## Catatan

`platform` 17 query itu termasuk beberapa SQL identik yang dipanggil terpisah
(bulan berjalan vs bulan-bulan YTD). Itu pemanggilan nyata, bukan pencatatan
dobel: tiap entri punya `hasil` dari pemanggilannya sendiri.

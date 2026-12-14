# Koreksi CG BMO 1&2 yang masuk ke Outlook (data 14 Des 2026)

Sumber nilai pengganti: Metabase OLAP OPTA (db 15), tabel
`optadb_live.transaction_detail_data_actual`, parameter 5 (PIT->CPP) +
parameter 6 (ROM->CPP), site `BMO 1` + `BMO 2`, dedupe per transaksi/bulan.

| tanggal | Sheet (t) | OPTA p5+p6 (t) | delta (t) |
|---|---|---|---|
| 2026-09-29 | 39,139 | 39,106 | -34 |
| 2026-10-31 | 36,490 | 42,927 | +6,437 |
| 2026-11-01 | 42,285 | 43,697 | +1,412 |
| 2026-11-07 | 42,894 | 42,897 | +3 |
| 2026-11-14 | 41,894 | 45,219 | +3,326 |
| 2026-11-20 | 36,336 | 39,018 | +2,682 |
| 2026-11-21 | 40,742 | 41,941 | +1,199 |
| **total** | | | **+15,024** |

Pola: sel CG harian BMO 1&2 di hari-hari itu hanya memuat BMO 2.
Contoh 31 Okt: Sheet 36.490,00 = BMO 2 36.489,72 persis; BMO 1 6.437,18 hilang.
Jadi Sheet yang kurang, bukan koreksi yang berlebih.

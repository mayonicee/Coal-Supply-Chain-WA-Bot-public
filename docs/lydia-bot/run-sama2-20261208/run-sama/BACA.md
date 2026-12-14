# Run-sama #2 — 2026-12-08

Satu proses (`run_sama2b.py`). Semua berkas di bawah dihasilkan oleh proses
yang SAMA, bukan dikumpulkan dari beberapa run.

## Berkas

```
2026-12-08_run2_sheet.json     442,841 byte  5 pembacaan Sheet + teks CG/CS + K1 + waktu
2026-12-08_run2_teks_CG.txt    1,826 byte  teks laporan CG
2026-12-08_run2_teks_CS.txt    3,008 byte  teks laporan CS
2026-12-08_run2_rawlog_CG.json 1,212,441 byte  payload Metabase + ClickUp (CG)
2026-12-08_run2_rawlog_CS.json 1,212,441 byte  payload Metabase + ClickUp (CS)
2026-12-08_run2_META.json      1,835 byte  meta lengkap + hash cache
2026-12-08_run2_cache_*.json            salinan cache R3MMP yang dipakai
scm_sheetdump.py                        penangkap values().get (lapisan get_service)
run_sama2b.py                           skrip run ini
```

## Struktur sheet JSON

```json
{
  "meta": { ... },
  "diminta": [ 5 rentang ],
  "range":     { "<rentang>": <values apa adanya dari Google> },
  "range_padat": { "<rentang>": {"mulai":"A1","baris":140,"kolom":98,"nilai":[[...]]} },
  "opsi_render": { "<rentang>": {"valueRenderOption":"UNFORMATTED_VALUE"} },
  "ringkas":   { "<rentang>": {baris_dikembalikan, kolom_maks, baris_diminta, kolom_diminta} },
  "cache_r3mmp": {"sebelum":[...],"sesudah":[...]}
}
```

`range` = yang diminta user: {rentang: values}. `range_padat` ditambahkan
karena Google memangkas sel kosong di ujung — tanpa kisi penuh, meng-index
kolom CT akan melempar IndexError padahal kolomnya ada.

## Kesetiaan

`range` TIDAK dirapikan dan TIDAK dipangkas. Baris yang lebih pendek dibiarkan
pendek, sel kosong yang tidak dikirim Google dibiarkan tidak ada. Yang merapikan
hanya `range_padat`, dan itu diberi label sendiri.

## Bukti bahwa Sheet ini yang dipakai laporan

`meta.sync_k1` = 2026-12-08 08:20:07 WITA. Footer kedua teks mencetak
"sync 2026-12-08 08:20:07 WITA" — sama persis. Artinya teks CG/CS yang disertakan
dihasilkan dari pembacaan Sheet di berkas ini, bukan pembacaan lain.

Cache R3MMP: sha256 dan mtime SEBELUM == SESUDAH. Plan dibaca dari cache,
bukan ditarik ulang dari Metabase.

## Waktu

```
load_book mulai    2026-12-08 08:24:49 WITA
load_book selesai  2026-12-08 08:24:52 WITA
CG generate        2026-12-08 08:24:52 WITA (now_iso 2026-12-08T08:24:52.362660+08:00)
CS generate        2026-12-08 08:25:18 WITA (now_iso 2026-12-08T08:25:18.792708+08:00)
```

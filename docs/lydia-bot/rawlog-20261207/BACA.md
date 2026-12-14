# Hasil mentah laporan SCM — 2026-12-07

Dua set, satu untuk CG dan satu untuk CS. Keduanya ditangkap dengan menjalankan
jalur produksi yang sesungguhnya (`scm_pipeline.generate`), bukan query tiruan.

## Isi tiap berkas

```json
{
  "meta": {...},              // bagian, peran slot, tanggal laporan, jam jalan WITA
  "opta_sync_log_K1": "...",  // isi sel OPTA_sync_log!K1 APA ADANYA
  "metabase": [               // tiap SQL yang BENAR-BENAR dikirim + hasilnya
    {"db_id": 15, "sql": "...", "n_baris": 558, "hasil": [...], "error": null}
  ],
  "clickup": [                // payload ClickUp sebelum dipangkas jadi baris
    {"mode": null, "n_task": 14, "error": null, "rows": [...]}
  ]
}
```

## Penting

- `db_id` 15 = database Metabase **OLAP OPTA** (sama untuk semua query).
- `metabase` berisi 15 query, 13 di antaranya unik: `fetch_opta_series` dipanggil
  beberapa kali untuk bulan berjalan dan bulan-bulan YTD, jadi SQL identik bisa
  muncul lebih dari sekali. Itu memang pemanggilan terpisah, bukan duplikasi
  pencatatan — `hasil` tiap entri adalah jawaban dari pemanggilan itu.
- Nilai kredensial tidak pernah ditulis. Hanya SQL, hasil, dan metadata.
- Ukuran ~1,2 MB per set karena hasil OPTA setahun penuh (558 baris/query untuk
  p5+p6) disimpan apa adanya, tanpa dipangkas.

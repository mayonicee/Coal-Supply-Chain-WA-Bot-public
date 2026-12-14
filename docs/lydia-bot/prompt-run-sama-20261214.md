# GOALS
Buat paket run-sama CG + CS dengan kode fix 14 Des (scm_supply_chain_report.py sha256 260d5d18…). Paket ini untuk membuktikan bahwa Apps Script identik dengan Lydia pada data nyata.

# CONTEXT
- Port Apps Script sudah lulus semua tes diferensial. Yang belum: bukti dengan data nyata.
- Run 13:07 tidak bisa diulang (data sudah berubah). Butuh run baru yang input dan teksnya direkam bersamaan.
- Format sama dengan run-sama2 8 Des (run_sama2b.py): <tag>_sheet.json, _rawlog_CG.json, _rawlog_CS.json (SCM_RAWLOG), _cache_opta_r3mmp_2026.json, _cache_opta_r3mmp_2026_barg.json, _teks_CG.txt, _teks_CS.txt, _META.json. Tag: 2026-12-14_run1.

# LANGKAH
1. Cek sha256 kode di atas, lalu jalankan run_sama2b.py untuk CG dan CS dalam satu run.
2. Zip semua file. Upload ke Google Drive dengan akses "Anyone with the link" (Viewer).
3. Kirim di chat sebagai teks: link Drive, ukuran zip, sha256 zip, dan sha256 per file.

# CONSTRAINTS
- Jangan kirim ke WhatsApp. Jangan ubah cron, state, atau gate produksi.
- Tanpa kredensial apa pun di file (link bisa dibuka siapa saja). Yang di-share hanya zip ini.
- Data Metabase/ClickUp disimpan apa adanya, tanpa dipangkas.
- Hindari jam slot cron (xx:46, xx:01, xx:16, xx:31).
- Ada yang gagal? Laporkan apa adanya, jangan ditebak.

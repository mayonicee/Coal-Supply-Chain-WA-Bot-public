# Spesifikasi Lydia Bot (Hermes) — acuan laporan WA CG & CS

Sumber: jawaban Lydia Bot sendiri, 7 Des 2026, "terverifikasi dari kode dan arsip". Lydia Bot = sistem yang
SEKARANG mengirim laporan ke WA (produksi). Kode kita (bot TS + apps-script) harus mengikuti dokumen ini.
Contoh pesan asli: `contoh-*.txt` di folder ini. File Python yang dirujuk ada di server Hermes, bukan di repo ini.

## 1. Jadwal & aturan kirim (`scm_pipeline.py` SLOT_JAM)

| Sesi | CG Trial | CG Kemilau | CS Trial | CS Kemilau |
|---|---|---|---|---|
| 1 | 07:45 | 08:00 | 11:15 | 11:30 |
| 2 | 08:45 | 09:00 | 12:15 | 12:30 |
| 3 | 09:45 | 10:00 | 13:15 | 13:30 |
| 4 | 10:45 | 11:00 | 14:15 | 14:30 |
| 5 | 11:45 | 12:00 | 15:15 | 15:30 |

Ringkasan harian 16:00 ke Grup Uji (salinan ke kanal status).

- **Maks 1×/hari ke Kemilau per laporan** (sejak 7 Des 14:42): `sudah_terkirim_utama` dicek SEBELUM tarik data,
  di jalur trial maupun slot. Sudah terkirim → berhenti total (tidak ke Kemilau, tidak juga ke Grup Uji).
- **Slot Kemilau menarik ulang data dan menilai sendiri** (bukan mengirim ulang teks trial).
- Slot sesi 1–4 tidak lengkap → pesan ke Grup Uji + baris "⚠️ Slot Mining Operations HH:MM dilewati, …".
- **Slot sesi 5 → Kemilau APA ADANYA**; bila belum lengkap ditambah baris
  `ℹ️ Sebagian data belum masuk: BMO3 (sedang diverifikasi), GMO (belum dikirim site).` (lengkap → tanpa baris).
- Job slot terlambat > 10 menit (sesi 1–4) / > 30 menit (sesi 5) → ke Grup Uji, bukan Kemilau.
- CG dan CS punya penanda terpisah.

### Baris status di pesan grup (`_baris_status`)
Ditambahkan setelah teks laporan dengan `\n\n` (teks dasar sudah diakhiri `\n` → tampak DUA baris kosong).
```
trial + lengkap        ✅ Data lengkap: akan diteruskan ke Mining Operations pukul HH:MM
trial + tidak lengkap  ⚠️ Data belum lengkap: TIDAK diteruskan ke Mining Operations. Kurang: <daftar>
trial + sesi 5         ✅ Sesi terakhir: laporan akan dikirim apa adanya.
                       ℹ️ Sesi terakhir: laporan akan dikirim apa adanya (data belum lengkap — hanya catatan, bukan penahan kirim).
ops + tidak lengkap    ⚠️ Slot Mining Operations HH:MM dilewati, data belum lengkap. Kurang: <daftar>
ops + lengkap          (tanpa baris)
```
CATATAN: contoh asli CG S5 trial 11:46 berakhir `✅ Sesi terakhir: laporan dikirim apa adanya.` (tanpa "akan") —
beda dengan kode di atas; konfirmasi.
`<daftar>` (`_daftar_kurang`): `<site> (<alasan>) [blok <N>]` dipisah `"; "`; temuan `field=="plan"` dibuang;
temuan dengan sel → alasan + `; sel BS31 2026-12-06`; duplikat persis dibuang; kosong → `tidak dirinci`.
Alasan sudah memuat prefiks site → tercetak `BMO3 (BMO3: belum dikirim site ke OPTA) [blok 1]` (diketahui, dibiarkan).

### Pesan status admin (kanal `SCM_GROUP_STATUS`)
```
✅ *SCM CG — Sesi 2: READY TO SEND*
_9 dari 9 pemeriksaan LULUS._
Data s.d. *2026-12-06* · snapshot `H`
➡️ Slot 09:00 menarik ulang data dan menilai sendiri.

🟠 *SCM CG — Sesi 3: INCOMPLETE DATA*
_Laporan tetap dikirim ke Trial Karina sesuai jadwal._
*Pemeriksaan yang gagal (1/9):*
• 2. Tidak ada data OPTA terlewat / gagal sync: PIT ROM/GMO sync terakhir 2026-12-02 (basi 4 hari)
➡️ Slot 10:00 menilai ulang; kalau tetap tidak lengkap, pesannya balik ke Grup Uji.

📤 *SCM CG — CLOSED*
Terkirim ke Mining Operations Kemilau slot 12:00 (Sesi 5), data ditarik ulang saat kirim.
_Laporan bagian ini sudah FINAL hari ini. Sesi berikutnya berhenti sampai besok._

📤 *SCM CG — sesi 5 dikirim APA ADANYA ke Mining Operations* (slot 12:00)
_Data belum lengkap (1/9 cek gagal), tapi sesi terakhir jadi tetap dikirim dengan catatan awam._
_Laporan bagian ini FINAL hari ini; sesi berikutnya berhenti._

⏭️ *SCM CG — slot 12:00 dilewati*
_Grup Utama sudah menerima laporan hari ini (slot 12:00, sesi 5). Tidak ada kiriman kedua._

⏱️ *SCM CG — slot 09:00 TERLAMBAT 20 menit*
_Dikirim ke Grup Uji, bukan Mining Operations._

🟠 *SCM CG — slot 10:00 DILEWATI* (Sesi 3)
_Data belum lengkap; pesan dikirim ke Grup Uji._
Gagal 2/9: <3 temuan pertama>

🚨 *SCM CG — DELIVERY FAILED*
Gagal kirim slot 09:00 (Sesi 2) ke Mining Operations.
_<pesan error>_
```
Daftar gagal maks 8 (`res["ringkas"][:8]`), berawalan `• `. Varian lain yang pernah dikutip:
`⏭️ *SCM CG — sesi 4 dilewati*` / `_Grup Utama sudah menerima laporan hari ini (slot 12:00, sesi 5). Semua sesi berikutnya berhenti sampai besok._`

### Ringkasan harian 16:00
```
📋 *RINGKASAN HARIAN SCM — 7 Des*
_Rekap pengiriman hari ini (bukan laporan baru)._

*Coal Getting*
▪ *CG*: terkirim ke Mining Operations pukul 12:01 (sesi 5, data lengkap)
_Penahan teratas:_ BMO3 belum lengkap: 4 sesi

*Supply Chain*
▪ *CS*: terkirim ke Mining Operations pukul 13:31 (sesi 3, data lengkap)
_Penahan teratas:_ GMO belum lengkap: 1 sesi

_Detail tiap sesi: dashboard & arsip._
```
- Tidak terkirim → `▪ *CG*: TIDAK terkirim ke Mining Operations (dikirim ke Grup Uji: sesi 1, 2, 3)`
- `<cara>`: dikirim_apa_adanya / (sesi 5 & tidak lengkap) → `dikirim apa adanya (sesi terakhir)`; lengkap → `data lengkap`;
  lainnya → `dikirim tanpa catatan lengkap`. Jam: `ops_at`, cadangan dari riwayat kirim ke ops.
- Penahan teratas (maks 4): per sesi trial, tiap site yang disebut di temuan dihitung sekali per sesi;
  urut terbanyak lalu nama A–Z; `<site> belum lengkap: N sesi` dipisah ` · `.

## 2. Kelengkapan — 9 cek (`scm_completeness.py`)
Nama resmi (dicetak `<no>. <nama>: <detail>`):
1. Tidak ada n/a / NULL / data wajib kosong — gagal bila n/a kode 'c'. Kode 'a' & 'b' WAJAR (tidak gagal).
2. Tidak ada data OPTA terlewat / gagal sync — site PTR/RTC/PTC belum masuk TANPA CG tertutup OPTA; stock/PIT ROM sync > 2 hari; audit OPTA gagal / peta sync tak ada.
3. Tidak ada Plan/placeholder sebagai actual — sel harian identik angka plan tanpa bukti sync; nilai OPTA > 1.000.000 ton/hari/site.
4. Angka & periode sesuai sumber — baris "Aktual s.d." tak ada/tak terbaca; periode ≠ tanggal sesi; penanda "Plan R3MMP" / baris Sumber hilang.
5. Perhitungan & rekonsiliasi lolos — total ≠ jumlah komponen.
6. ClickUp Critical Activity berhasil diperiksa — gagal ambil, atau 0 task untuk CS.
7. Tidak ada nilai kosong berubah jadi nol.
8. Seluruh blok tersedia & terverifikasi — CG 7 blok bernomor; CS BAGIAN 1–5; baris "🔗 Dashboard:".
9. Aktual sudah mencakup H-1 dari tanggal pengiriman — cg_last < H-1 atau tak terbaca.
Sheet tak terbaca → fail closed (`complete=False`).

## 3. Sumber data per angka

### Tanggal
- `A` (tanggal sesi) = `resolve_A` = max(H-1 WITA, cg_last), harus ada kolomnya di sheet.
  (Gate `_snapshot_for` masih memakai `cg_last` langsung — inkonsistensi yang diakui Lydia.)
- `data s.d.` = max tanggal aktual yang benar-benar dipakai; ≠ A → `data s.d. 5 Des (terakhir terverifikasi)`.
- `vdate(site)` = hari terverifikasi per site (dari gate OPTA_sync_log) — MTD & YTD memakai ini. **Definisi persis belum diterima.**
- `sync` di footer = isi `OPTA_sync_log!K1` apa adanya (+ ` WITA`); K1 kosong → max kolom H (`H2:H2000`), jam 00:00 → tanggal saja tanpa zona.

### CG
- Plan Daily = (Plan!RTC + Plan!PTC) bulan itu ÷ hari kalender. Baris Plan (1-based, B=Jan…M=Des):
  RTC LMO 35, BMO 1&2 36, SMO 37, GMO 38, BMO3 39 · PTC LMO 58, BMO 1&2 59, SMO 60, GMO 61, BMO3 62.
- Plan MTD = plan harian × jumlah hari terverifikasi (vdate) per site → judul bisa `*2. Coal Getting MTD s.d. 5 Des*`
  + baris `_Hari terverifikasi per site: LMO 6 Des · … · GMO 3 Des_`.
- Plan YTD = OPTA R3MMP p5+p6: Σ plan bulanan Jan..m-1 + (bulanan ÷ hari kalender) × vdate.day. Bulan kosong → None (tidak ditambal).
- Aktual YTD = CG_CUM@vdate + koreksi audit BMO 1&2 sepanjang tahun.
- Aktual harian yang belum lolos gate OPTA_sync_log: (1) dibuktikan audit_cg / audit_cg_bmo → dipakai;
  (2) OPTA parameter 3 ada → dipakai, dicetak `(OPTA)`; (3) tidak ada bukti → `n/a` + alasan, tidak dihitung 0.
- Ada n/a → `▪ *Total: 34,1 dari site yang tersedia*` + baris `_n/a: BMO3: belum dikirim site ke OPTA · SMO: …_`.
- Catatan blok 3: `_Aktual & plan s.d. hari terverifikasi per site (maks 6 Des). Plan YTD = OPTA R3MMP Pit to CPP + ROM to CPP, prorata bulanan._`

### Barging
- Plan Daily = R3MMP p9 bulanan ÷ hari kalender; MTD dijumlah dari harian.
- Aktual = kolom tanggal sheet (BARG_DAY); bila sheet memuat plan → `audit_barging` mengganti dengan OPTA p9.
- Catatan: `_Terverifikasi OPTA (parameter 9)._` (Daily) · `_Dijumlah dari harian 1–6 Des, terverifikasi OPTA._` (MTD).
- audit_barging per sel (sv = sheet, ov = OPTA): ov > 1e6 → ditolak 'c'; ov == 0 → 'b' (+ alamat sel, "OPTA 0 (Terkirim) tapi sheet …");
  ov None → 'a'; |sv−ov| ≤ 1 → cocok; lainnya → FIXED pakai ov ("sheet … != OPTA … (sheet memuat plan / copy-down)").

### Kode n/a (`_kode_na`, scm_supply_chain_report.py:912)
Untuk tiap nama OPTA site (BMO 1&2 → 'BMO 1','BMO 2','BMO 1 & 2') × parameter (CG 3,5,6; barging 9):
ton > 1.000.000 → 'c' langsung; status 'Terkirim' dan n_row > n_null → ada_terkirim. Akhir: 'b' bila ada_terkirim, else 'a'.
- a: `<site>: belum dikirim site ke OPTA` · b: `<site>: ada di OPTA, menunggu sync Sheet` · c: `<site>: nilai OPTA tidak wajar (1.234.567), cek OPTA`
- `_has_data(rec)` = n_row > n_null (0 sah ≠ NULL).
- BMO 1&2 = jumlah dari nama yang NILAINYA ADA saja (BMO 1 ada, BMO 2 kosong → pakai BMO 1).

### CS
- Stockpile CPP: nilai @ hari barging terakhir site; % = nilai/CAP_CPP (0 des); BMO 1&2 = CPP BMO + Suaran,
  % = (v+su)/(CAP BMO + CAP Suaran); 🔺 di sub-baris bila CPP BMO > kapasitas; 🔻 negatif;
  Total = opening Σ CPP @A → closing Σ @barging terakhir, % = closing/Σ kapasitas.
- Kapasitas (ton, dibaca @31 Des): CPP LMO 480.000 · BMO 1&2 90.000 · SMO 390.000 · GMO 110.000 · BMO3 150.000 · Suaran 323.000;
  Pit ROM LMO 317.000 · BMO 1&2 2.326.000 · SMO 37.500 · GMO 105.000 · BMO3 0 (dilewati, jangan bagi nol).
- Stock negatif: tanggal pertama ≥ A dengan CPP < 0; nilai @ hari barging terakhir. Digabung SATU baris:
  `▪ CPP BMO3 mulai *21 Des* (−10,2 kton) & CPP GMO mulai *26 Des* (−13,9 kton) → barging Des −24 kton`
- Stock perlu diturunkan: syarat CPP[d] > CAP untuk d ≥ A.
  growth = (w[-1] − w[0]) / (len(w) − 1), w = CPP pada 8 tanggal s.d. d (d-7..d), None dibuang.
  h_now = rata-rata hauling BinSua BMO (Skenario 0 baris 102) bulan berjalan s.d. A, hanya nilai truthy.
  target = h_now + growth. Contoh 7 Des: window 58,63…91,63 kton → growth 4,71; h_now 43,54 → 48,25.
  `▪ CPP BMO 91,6 > kapasitas 90,0 kton mulai *19 Des* _(sudah ≥90% sejak 17 Des, 91,3% kap.)_ → naikkan hauling BinSua 43,54 → ≥ 48,25 kton/hari`
  Kurung ≥90% (`AMBANG_PENUH=90.0`) hanya bila tanggal ≥90% lebih awal. Site >100% tidak diulang di blok ≥90%.
  h_now tak ada → `… mulai *19 Des* → perlu tambahan 4,71 kton/hari keluar`. Label `CPP BMO` (bukan 1&2).
- Kejar plan (scm_supply_chain_report.py:1478-1512): dim = hari kalender; sisa = dim − A.day;
  per site pm = Plan RTC+PTC bulan ini, base = pm/dim, act = CG_CUM@A − CG_CUM@akhir bulan lalu,
  lag = base×A.day − act, req = (pm − act)/sisa; tb += base, tr += req.
  lag < 0 → `on track (+<−lag> kton)`; else `<site> <base> → *<req> kton/hari* (<±selisih>) · kurang <lag> kton`.
  (Memakai CG_CUM@A, sedangkan MTD memakai @vdate — inkonsistensi yang diakui Lydia.)

### ClickUp (`clickup_source.py`)
- Bukan view: semua list di SPACE `90188756270` (`/space/{S}/folder` + `/space/{S}/list` → `/list/{id}/task?archived=false&subtasks=true&include_closed=true&page=N`).
- Mode `parent` (default): 11 PINNED + parent top-level dari task urgent.
  PINNED: 86ewcv870, 86exk96p4, 86exrvkkk, 86exmk3cj, 86ewa9e3c, 86exd1868, 86expnupz, z9dbb3jdqr, 86exd0maq, 86ex1utdz, 86exmk5nm.
- Urgent: `priority.priority == 'urgent'`, status bukan done/closed/cancelled, bukan pinned → naik ke parent teratas
  (GET /task/{id} bila tak di cache), parent juga bukan done/closed/cancelled, dedupe.
- Ikon: ⛔ due < hari ini atau status 'late' (rank 0) · ⏳ 'on progress'/'in progress' (1) · 🗓️ lainnya (2).
  Urut (rank, due); due kosong paling akhir. Baris `⛔ <nama> · <site> · <DIC> · due 31 Mar`; site == DIC → sekali;
  site 'All' dihilangkan; tanpa due → `tanpa due`. Custom field 'Site Operation' & 'DIC' (dropdown via orderindex, 0 sah).
  BMO1/BMO2 → 'BMO 1&2'.

## 4. Format angka
Titik ribuan, koma desimal, minus `−` (U+2212).
```python
def d2(v): s = f"{v:.2f}".rstrip('0').rstrip('.'); return s.replace('.', ',')   # kton/hari blok kejar plan
def mt(v): return f"{v/1e6:.2f}".replace('.', ',')                               # Mt
def rnd(v): return int(v + 0.5) if v >= 0 else -int(-v + 0.5)
def k(v):   n = rnd(v/1000.0); s = f"{abs(n):,}".replace(',', '.'); return ('−'+s) if n < 0 else s   # kton bulat
def k_signed(v): n = v/1000.0; s = f"{abs(n):.0f}" if abs(n) >= 10 else f"{abs(n):.1f}".rstrip('0').rstrip('.'); return ('−' if n < 0 else '+') + s
def _n1(v): return f"{v/1000:.1f}".replace('.', ',')                              # kton 1 des (Daily)
def _pct(act, plan): return f"{act/plan*100:.0f}%" if (plan and act is not None) else "n/a"
def _shown(v, fmt): return float(str(fmt(v)).replace(".", "").replace(",", "."))  # nilai dari angka TERCETAK
```
- Persen dihitung dari angka tercetak (`_shown`). Total = Σ angka tercetak.
- Total: semua None → `▪ *Total: n/a*`; lengkap → `▪ *Total: A/P · X%*`; ada n/a → `▪ *Total: A dari site yang tersedia*`.
  `_num2txt`: Mt 2 desimal, kton SELALU 1 desimal (versi sekarang → MTD tercetak `479,0/430,0`).
  CATATAN: Python `f"{x:.0f}"` = pembulatan bankers' pada .5 persis — perhatikan saat port ke JS.
- Tanggal: `7 Des 2026` · `31 Mar` · footer `dihitung 07 Des 07:46 WITA` (hari 2 digit). Bulan: Jan Feb Mar Apr Mei Jun Jul Agu Sep Okt Nov Des.
- Urutan site semua blok: LMO, BMO 1&2, BMO3, SMO, GMO (≠ urutan baris sheet). Hauling: BUMA, MTL. Sub CPP: CPP BMO, Suaran.
- Footer: `📁 _Sumber: Google Sheet Simulasi supply chain harian 2026 (auto-fill OPTA) · data s.d. 6 Des · sync 2026-12-07 07:40:07 WITA · dihitung 07 Des 07:46 WITA_`

## 5. SQL Metabase (database 15 "OLAP OPTA")

### fetch_opta_series (audit_cg plist "3,5,6", audit_cg_bmo "3,5,6" tanpa peta site, audit_barging "9")
`{first}`=YYYY-MM-01, `{last}`=hari terakhir bulan.
```sql
WITH dedup AS (
  SELECT t.site_id, t.periode, s.name AS site, d.parameter_id, d.nilai,
         d.send_count, d.detail_id,
         ROW_NUMBER() OVER (PARTITION BY d.detail_id
           ORDER BY d.send_count DESC, d.updated_at DESC) rn
  FROM optadb_live.transaction_detail_data_actual d
  JOIN optadb_live.transaction_data_actual t ON t.transaction_id = d.transaction_id
  JOIN optadb_live.opta_m_sites s ON s.id = t.site_id
  WHERE t.periode BETWEEN '{first}' AND '{last}'
    AND d.parameter_id IN ({plist})
    AND s.name <> 'All Site'
)
SELECT site, parameter_id AS par, periode, SUM(COALESCE(nilai,0)) AS ton,
       SUM(CASE WHEN nilai IS NULL THEN 1 ELSE 0 END) AS n_null, COUNT(*) AS n_row
FROM dedup WHERE rn = 1
GROUP BY 1,2,3
ORDER BY 1,2,3
```

### fetch_cg_p3 (tanda "(OPTA)"; tiga syarat WHERE jangan dilonggarkan → 2–4× lipat)
```sql
WITH t_last AS (
  SELECT DISTINCT ON (t.transaction_id)
         t.transaction_id, t.site_id, t.periode, t.status, t.send_count
  FROM optadb_live.transaction_data_actual t
  WHERE t.type_id = 1
    AND t.periode = '{day}'
  ORDER BY t.transaction_id, t.send_count DESC, t.updated_at DESC
), d_last AS (
  SELECT DISTINCT ON (d.detail_id)
         d.detail_id, d.transaction_id, d.nilai
  FROM optadb_live.transaction_detail_data_actual d
  WHERE d.parameter_id = 3
  ORDER BY d.detail_id, d.updated_at DESC, d.send_count DESC
)
SELECT s.name AS site, SUM(COALESCE(d.nilai,0)) AS ton, COUNT(*) AS n_row
FROM d_last d
JOIN t_last t ON t.transaction_id = d.transaction_id
JOIN optadb_live.opta_m_sites s ON s.id = t.site_id
WHERE t.status = 'Terkirim'
  AND d.nilai IS NOT NULL
  AND s.name <> 'All Site'
GROUP BY 1
ORDER BY 1
```

### fetch_opta_status (kode a/b/c; sengaja tanpa filter status)
```sql
WITH t_last AS (
  SELECT DISTINCT ON (t.transaction_id)
         t.transaction_id, t.site_id, t.status
  FROM optadb_live.transaction_data_actual t
  WHERE t.type_id = 1
    AND t.periode = '{day}'
  ORDER BY t.transaction_id, t.send_count DESC, t.updated_at DESC
), d_last AS (
  SELECT DISTINCT ON (d.detail_id)
         d.detail_id, d.transaction_id, d.parameter_id, d.nilai
  FROM optadb_live.transaction_detail_data_actual d
  WHERE d.parameter_id IN ({plist})
  ORDER BY d.detail_id, d.updated_at DESC, d.send_count DESC
)
SELECT s.name AS site, d.parameter_id AS par, t.status AS status,
       SUM(COALESCE(d.nilai,0)) AS ton,
       COUNT(*) AS n_row,
       SUM(CASE WHEN d.nilai IS NULL THEN 1 ELSE 0 END) AS n_null
FROM d_last d
JOIN t_last t ON t.transaction_id = d.transaction_id
JOIN optadb_live.opta_m_sites s ON s.id = t.site_id
WHERE s.name <> 'All Site'
GROUP BY 1,2,3
ORDER BY 1,2
```

### p9 harian untuk plan barging (scm_supply_chain_report.py:486)
```sql
WITH ranked AS (
  SELECT t.site_id, t.periode, s.name AS site, d.nilai,
         ROW_NUMBER() OVER (PARTITION BY t.site_id, t.periode
           ORDER BY d.send_count DESC, d.updated_at DESC, d.detail_id DESC) rn
  FROM optadb_live.transaction_detail_data_actual d
  JOIN optadb_live.transaction_data_actual t ON t.transaction_id = d.transaction_id
  JOIN optadb_live.opta_m_sites s ON s.id = t.site_id
  WHERE t.periode = '{day}' AND d.parameter_id = 9 AND s.name <> 'All Site'
)
SELECT site, nilai FROM ranked WHERE rn = 1
```
R3MMP plan (p5+6, p9) = `R3MMP_SQL` / `R3MMP_BARG_SQL` yang sudah ada di `src/integrations/metabase.ts`.

## 6. Baris Skenario 0 yang dipakai Lydia (1-based)
CG harian 3–7 · CG kumulatif 15–19 · barging harian 27–31 · barging kumulatif 34–38 · CPP_TOT 40 · SUARAN 46 ·
kapasitas Pit ROM 85–89 · kapasitas CPP 93–98 · hauling BinSua BMO 102. Urutan baris sheet: LMO, BMO 1&2, SMO, GMO, BMO3.
(Kode kita membaca per label → aman terhadap pergeseran baris.)

## 7. Belum diketahui / perlu ditanyakan
- Definisi persis `vdate(site)` / `_tgl_dipakai` / `cg_last` (dari OPTA_sync_log? kolom apa?) dan "snapshot `H`".
- Logika audit_cg (kapan sel CG sheet diganti OPTA p5+p6 / p3) & koreksi audit BMO 1&2 YTD.
- Isi detail 9 cek (ambang pasti, mis. "stock/PIT ROM sync > 2 hari" dibaca dari mana).
- Teks "ℹ️ Sebagian data belum masuk: …" — pemetaan `(sedang diverifikasi)` vs `(belum dikirim site)`.
- Cara terbaik: minta file Python-nya langsung (scm_supply_chain_report.py, scm_completeness.py, scm_pipeline.py,
  clickup_source.py, scm_audit_fix.py, scm_opta_plan.py).

# Panduan pemegang project — Bot Laporan WA Coal Supply Chain

Untuk siapa pun yang memegang project ini berikutnya. Isinya: akun apa saja yang dipakai, cara membuat/mengubah
setiap layanan (Fonnte, Vercel, Upstash, cron-job.org, GitHub, Metabase, ClickUp), cara uji ke grup WA uji,
dan jawaban atas pertanyaan yang muncul selama pembuatan (FAQ). Kondisi per **8 Desember 2026**.

> Ringkas: bot di **Vercel** dipanggil **cron-job.org** tiap 15 menit, membaca Google Sheet + Metabase + ClickUp,
> menyusun laporan CG & CS, lalu mengirim lewat **Fonnte** (nomor WA bot +212…) ke grup WhatsApp.
> **Upstash** mencatat apa yang sudah dikirim supaya tidak dobel. Diagram lengkap: [README → Gambaran alur](../README.md#gambaran-alur).

---

## 1. Peta akun & layanan

| Layanan | Untuk apa | Lokasi / nama | Yang disimpan di sana |
|---|---|---|---|
| **GitHub** | Kode bot | repo private `akbarfadhilla/Coal-Supply-Chain-WA-Bot` (branch `main`) | kode, dokumen. **Tidak** ada token. |
| **Vercel** | Menjalankan bot | tim **bipc1** → project **`karina-bot`** → https://karina-bot.vercel.app (region `iad1`, AS) | semua env/rahasia bot |
| **cron-job.org** | Membangunkan bot tiap 15 menit | job **"Karina Bot"** | `CRON_SECRET` (di header) |
| **Upstash** | Catatan anti kirim dobel | Redis database Free (disarankan region `us-east-1`) | status kirim 3 hari terakhir |
| **Fonnte** | Pengirim WhatsApp | device `212614588019` (nama "Trial Karina") | token device |
| **Nomor WA bot** | Akun WhatsApp pengirim | +212 614 588 019 (nomor virtual Maroko) di HP khusus bot | akun WA + grup |
| **Google Sheet** | Sumber angka harian | "Simulasi supply chain harian 2026" | data (diisi Apps Script OPTA Sync) |
| **Apps Script OPTA Sync** | Metabase → Sheet | di Sheet → Extensions → Apps Script | Script Property `MB_API_KEY` |
| **Metabase** | Plan OPTA R3MMP | https://metabase.beraucoal.co.id (DB id 15) | API key (dibuat admin Metabase) |
| **ClickUp** | Task untuk laporan CS | view `8ct2pd8-71958` | token pribadi |

**Saat serah-terima:** daftarkan/pindahkan semua akun ke **email tim/kantor**, undang penerus ke Vercel tim bipc1 dan
repo GitHub, serahkan HP nomor bot + akses penyedia nomor virtual, dan simpan semua rahasia di password manager tim.
Token **tidak perlu** dikirim lewat chat — sudah tersimpan di Vercel.

## 2. Status per 8 Des 2026 (cek ulang sebelum dipakai)

- ✅ Kode jadwal **5 sesi** sudah live di Vercel (deploy 8 Des 13:46 WITA). Sudah di-push ke GitHub (8 Des sore).
- ✅ Versi Apps Script: uji `ujiKirimCGTrial` 8 Des 17:06 — laporan terkirim ke grup Uji. Baris status sempat ditolak
  Fonnte Free ("invalid message request on free package"), lalu berhasil pada percobaan berikutnya → penyaring paket
  Free tidak konsisten; pantau `[status-gagal]` di Execution log / Executions.
- ⚠️ Env Vercel yang **masih kurang**: `CRON_SECRET`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`,
  `WA_OPS_GROUP`, `WA_ADMIN_CHAT`, `WA_PROVIDER`. Tanpa `CRON_SECRET` semua panggilan cron ditolak (401);
  tanpa Upstash bot berhenti dengan error 500.
- ⚠️ cron-job.org "Karina Bot": URL harus `https://karina-bot.vercel.app/api/wa-cron?slot=auto` dan header
  `Authorization` belum diisi.
- ⚠️ **Lydia (server Hermes) masih mengirim laporan** ke grup Trial Karina dan Kemilau. Jangan isi grup Kemilau di bot
  ini sebelum job Lydia dimatikan (laporan akan dobel di grup kerja).
- Ada versi kedua bot berbasis Google Apps Script di [apps-script/](../apps-script/README.md) (tidak butuh Vercel,
  Upstash, cron-job.org). Status kerjanya: [handoffs/](../handoffs/).

---

## 3. Panduan per layanan

### 3.1 Vercel (menjalankan bot)

**Membuka:** vercel.com → pilih tim **bipc1** (pojok kiri atas) → project **karina-bot**.

| Mau apa | Caranya |
|---|---|
| Mengisi / mengubah env | **Settings → Environment Variables** → *Add* (Key + Value, centang **Production**) → Save. Mengubah: klik ⋯ di baris variabel → Edit. |
| Menerapkan env baru | **Deployments → ⋯ di deployment teratas → Redeploy.** Env **tidak berlaku** sebelum redeploy. |
| Melihat log / error | **Logs** (atau Deployments → klik deployment → *Runtime Logs*). Cari baris `[wa-cron]`. |
| Kode baru | Push ke GitHub `main` → Vercel deploy otomatis (Settings → Git: repo `akbarfadhilla/Coal-Supply-Chain-WA-Bot`). |
| Mematikan kirim sementara (darurat) | Kosongkan `WA_PROVIDER` → Redeploy. Bot tetap jalan tapi **tidak mengirim apa pun** (dry-run). |

Isi env: lihat [tabel env](#4-daftar-env-bot-isi-di-vercel). Nilai diisi **tanpa tanda kutip**.

### 3.2 cron-job.org (pemicu jadwal)

**Membuat job:** console.cron-job.org → **Create cronjob**.

| Isian | Nilai |
|---|---|
| Title | `Karina Bot` |
| URL | `https://karina-bot.vercel.app/api/wa-cron?slot=auto` ← harus lengkap sampai `?slot=auto` |
| Execution schedule | **Custom** → *Crontab expression* `*/15 7-15 * * *` (Hours 7–15, Minutes 0/15/30/45) |
| Time zone | **Asia/Makassar** (wajib; kalau UTC jadwal bergeser 8 jam) |
| Tab **Advanced → Headers** | Key `Authorization`, Value `Bearer <CRON_SECRET>` (lihat [3.3](#33-cron_secret-dibuat-sendiri)) |
| Request method | GET |
| Save responses in job history | **On** (untuk melihat jawaban bot) |
| Notifications | aktifkan email bila job gagal |

**Mengecek:** buka job → **Test run**. Jawaban yang benar: HTTP **200**, isi `{"mode":"dry-run",…}` (atau `"fonnte"`
bila sudah kirim sungguhan). Arti error: lihat [Troubleshooting](#7-troubleshooting).

**Bila jam sesi diubah** (di `src/features/jadwal/schedule.ts`): jalankan `npm run wa:jadwal -- jadwal` → baris
terakhir mencetak crontab yang cocok → ubah job di cron-job.org.

### 3.3 `CRON_SECRET` (dibuat sendiri)

Bukan dari layanan mana pun — semacam password acak supaya hanya cron-job.org yang boleh membangunkan bot.

1. Buat (terminal apa saja): `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"` → 48 karakter.
2. **Vercel** → env `CRON_SECRET` = **nilainya saja** (tanpa `Bearer`) → Redeploy.
3. **cron-job.org** → header `Authorization` = **`Bearer` + satu spasi + nilainya** (mis. `Bearer 3f9a…e07b`).
4. Bocor? Buat nilai baru, ganti di kedua tempat, Redeploy.

`Bearer` adalah kata tetap standar internet (RFC 6750) — diketik persis `Bearer`, bukan didapat dari mana-mana.
Kode bot ([api/wa-cron.ts](../api/wa-cron.ts)) menolak header yang tidak diawali `Bearer ` atau rahasia < 16 karakter.

### 3.4 Upstash (catatan anti kirim dobel)

1. console.upstash.com → menu **Redis** → **+ Create Database**.
2. Name `karina-bot` · Primary Region **AWS US East (N. Virginia) us-east-1** (dekat server Vercel `iad1`) ·
   Read Regions kosong · Plan **Free** · Eviction Off → Create.
3. Halaman database → bagian **REST API** → tab **`.env`** → salin `UPSTASH_REDIS_REST_URL` dan
   `UPSTASH_REDIS_REST_TOKEN` → isi di Vercel (tanpa tanda kutip) → Redeploy.

Alternatif: Vercel → karina-bot → **Storage → Create Database → Upstash** (env `KV_REST_API_URL`/`KV_REST_API_TOKEN`
terisi otomatis; bot mengenali nama itu juga).

### 3.5 Fonnte (pengirim WhatsApp)

**Membuka:** fonnte.com → login → menu **Device**.

| Mau apa | Caranya |
|---|---|
| Token device (`FONNTE_TOKEN`) | Baris device `212614588019` → tombol **Token**. Pakai token **device**, bukan token akun. |
| Membuat token baru (bila bocor) | Tombol **Token** → buat ulang → ganti `FONNTE_TOKEN` di Vercel (dan `.env` lokal) → Redeploy. |
| Pengaturan device (tombol **Edit**) | **autoread, Personal, Group (autoreply) = Off**; Inbox Off; webhook kosong → **Update**. Bot hanya mengirim. |
| Device terputus (status bukan `connect`) | Tombol **Reconnect** → scan QR dari WhatsApp di HP bot (Perangkat tertaut). |
| Perpanjang paket | Tombol **Order** di baris device. Paket saat dibuat: Free, aktif s.d. **2 Jan 2027** — pasang pengingat ±2 minggu sebelumnya. Syarat perpanjangan paket Free ditentukan Fonnte (cek halaman Order / CS Fonnte). |

**Mengambil ID grup WhatsApp** (`WA_TRIAL_GROUP`, `WA_OPS_GROUP`). Menu **Group / Add Group** di Fonnte adalah grup
**kontak** untuk broadcast — **bukan** grup WhatsApp, jangan dipakai (kolom *Contact* di sana tidak perlu diisi).
Syarat: nomor bot sudah jadi anggota grup WA-nya. Lalu di **Git Bash**:

```bash
read -s -p "Token Fonnte: " FT; echo          # tempel token (klik kanan → Paste / Shift+Insert); layar memang kosong
echo ${#FT}                                   # cek: harus 20 (panjang token), bukan 0
curl -sS -X POST https://api.fonnte.com/fetch-group -H "Authorization: $FT"; echo          # → "status":true
curl -sS -X POST https://api.fonnte.com/get-whatsapp-group -H "Authorization: $FT"; echo   # → daftar grup
```

Salin `id` grup (`1203…@g.us`). Perhatikan **`-X` huruf besar** (`-x` kecil = proxy → hasil kosong tanpa pesan) dan
tanda kutip harus berpasangan (kalau muncul prompt `>`, tekan Ctrl+C lalu ulangi).

### 3.6 Nomor WA bot (+212, nomor virtual)

- Pakai **HP khusus bot**; buka WhatsApp minimal beberapa hari sekali. Perangkat tertaut (Fonnte) diputus WhatsApp bila
  HP utama lama tidak aktif.
- Aktifkan **Verifikasi dua langkah** (Settings → Account → Two-step verification) + **email**.
- **Perpanjang langganan nomor virtual** selama bot dipakai. Nomor hangus = akun WA bot hilang permanen (verifikasi
  ulang butuh SMS ke nomor itu).
- Nomor baru: "hangatkan" 1–2 minggu (profil, chat dua arah, minta kontak menyimpan nomornya), masukkan ke grup oleh
  admin grup (bukan lewat link). Volume bot kecil (beberapa pesan/hari) — jangan dipakai blast.
- Fonnte = gateway **tidak resmi** → selalu ada risiko nomor diblokir. API resmi Meta tidak bisa kirim ke grup.

### 3.7 GitHub (kode)

- Repo: `akbarfadhilla/Coal-Supply-Chain-WA-Bot` (private). Menambah orang: repo → **Settings → Collaborators**.
- Dari laptop: folder bot sudah punya remote `origin` → `git push origin main` (minta login akbarfadhilla).
- Push ke `main` = deploy otomatis ke Vercel production. **Jangan pernah** commit `.env`, gambar/screenshot,
  atau `.env.example` yang berisi nilai asli (`.env.example` harus berisi nama variabel saja).

### 3.8 Metabase & ClickUp

| Rahasia | Cara mendapatkan |
|---|---|
| `METABASE_API_KEY` | Metabase → ⚙ **Admin settings → Settings → Authentication → API Keys → Create API key** (butuh admin; minta ke admin Metabase). Key yang sama dipakai Apps Script OPTA Sync (`MB_API_KEY`). |
| `METABASE_DB_ID` | Sudah `15`. Cek: Admin → Databases → klik OLAP OPTA → angka di URL `…/admin/databases/15`. |
| `ClickUp_API` | ClickUp → avatar (kiri bawah) → **Settings → Apps → API Token** → Generate / Regenerate (`pk_…`). |
| `CLICKUP_VIEW_ID` | Sudah `8ct2pd8-71958`. Bila view berganti: buka view → bagian akhir URL `…/v/l/8ct2pd8-71958`. |

### 3.9 Apps Script

- **OPTA Sync** (mengisi Sheet dari Metabase): Sheet → Extensions → Apps Script → ⚙ Project Settings → Script
  Properties → `MB_API_KEY`. Env bot **tidak** ditaruh di sini — bot jalan di Vercel.
- **Bot versi Apps Script** (alternatif tanpa Vercel/Upstash/cron-job.org): ikuti
  [apps-script/README.md → Pemasangan](../apps-script/README.md). Nama Script Properties-nya berbeda dari env Vercel.
  Cara menguji & cara menjalankannya berdampingan dengan versi Vercel: [5a](#5a-dua-versi-bersamaan-tanpa-tabrakan-vercel-apps-script-lydia),
  [5b](#5b-cara-menguji-versi-apps-script).

---

## 4. Daftar env bot (isi di Vercel)

| Env | Wajib | Isi | Dari mana |
|---|---|---|---|
| `CRON_SECRET` | ✓ | acak ≥ 16 karakter, **tanpa** `Bearer` | dibuat sendiri ([3.3](#33-cron_secret-dibuat-sendiri)) |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | ✓ | URL `https://….upstash.io` + token | Upstash ([3.4](#34-upstash-catatan-anti-kirim-dobel)) |
| `WA_PROVIDER` | – | kosong = **dry-run** · `fonnte` = kirim ke WhatsApp | lihat [bagian 5](#5-uji-ke-grup-wa-uji-lalu-go-live) |
| `FONNTE_TOKEN` | bila `fonnte` | token device (20 karakter) | Fonnte ([3.5](#35-fonnte-pengirim-whatsapp)) |
| `WA_TRIAL_GROUP` | ✓ | ID grup uji `1203…@g.us` | API Fonnte ([3.5](#35-fonnte-pengirim-whatsapp)) |
| `WA_OPS_GROUP` | ✓ | ID grup Kemilau — **selama uji: ID grup uji** | API Fonnte |
| `WA_ADMIN_CHAT` | ✓ | nomor pribadi penerima status/eskalasi `62…` (bukan nomor bot) | — |
| `METABASE_API_KEY` | ✓ | API key | admin Metabase ([3.8](#38-metabase--clickup)) |
| `METABASE_URL`, `METABASE_DB_ID` | – | default `https://metabase.beraucoal.co.id`, `15` | — |
| `ClickUp_API` | ✓ | `pk_…` | ClickUp ([3.8](#38-metabase--clickup)) |
| `CLICKUP_VIEW_ID` | – | default `8ct2pd8-71958` | — |

Format penulisan: satu `=` saja (`FONNTE_TOKEN=abc`, **bukan** `FONNTE_TOKEN==abc`), tanpa tanda kutip, tanpa spasi.
Nomor tulis lengkap dengan kode negara (`62…`, `212…`), jangan diawali `0`.

## 5. Uji ke grup WA uji, lalu go-live

**`WA_PROVIDER` hanya mengenal dua keadaan: kosong (dry-run) atau `fonnte` (kirim WhatsApp).** "Kirim ke WA uji"
artinya **`WA_PROVIDER=fonnte`** dengan **kedua** tujuan grup berisi ID **grup uji** — bukan `WA_PROVIDER=wa`.
Nilai lain apa pun (`wa`, `whatsapp`, `telegram`, salah ketik) diperlakukan sebagai **dry-run tanpa peringatan**:
bot terlihat jalan, tetapi tidak ada pesan yang keluar. Cek di jawaban cron: `"mode":"fonnte"` = kirim sungguhan,
`"mode":"dry-run"` = tidak kirim.

| Tahap | `WA_PROVIDER` | `WA_TRIAL_GROUP` | `WA_OPS_GROUP` | Hasil |
|---|---|---|---|---|
| 1. Dry-run | *(kosong)* | grup uji | grup uji | tidak ada pesan; cron menjawab `"mode":"dry-run"` |
| 2. **WA uji** | `fonnte` | grup uji | **grup uji** | laporan Trial **dan** "Kemilau" sama-sama masuk ke grup uji; status ke `WA_ADMIN_CHAT` |
| 3. Go-live | `fonnte` | grup uji | **grup Kemilau** | Trial ke grup uji, laporan valid ke grup Kemilau |

Setiap kali mengubah env → **Redeploy**. Tahap 3 hanya setelah tahap 2 stabil 2–3 hari **dan** job Lydia di Hermes
dimatikan (kalau tidak, grup kerja menerima laporan dobel). Grup uji sebaiknya **bukan** grup yang juga dikirimi Lydia.

**Uji cepat satu laporan dari laptop** (folder bot, `.env` terisi sama dengan tahap 2):

```bash
npm run wa:cg-preview -- --live                    # lihat teks + daftar masalah, tidak kirim
npm run wa:jadwal -- run cg-1-trial --live --force # kirim 1 laporan CG ke grup uji (bila WA_PROVIDER=fonnte)
```

`--force` diperlukan bila slot itu hari ini sudah pernah dijalankan (kalau tidak, hasilnya `already-ran`).

**Mundur (rollback):** kosongkan `WA_PROVIDER` → Redeploy. Seketika tidak ada pesan keluar.

## 5a. Dua versi bersamaan tanpa tabrakan (Vercel, Apps Script, Lydia)

Ketiganya mengirim di jam yang sama (07:45, 08:00, …) dan versi Vercel & Apps Script memakai **device Fonnte yang
sama**. Itu aman, asal **tiap pengirim punya grup tujuan sendiri** — satu grup tidak boleh dikirimi dua pengirim.

| Pengirim | Grup Trial | Grup "Kemilau" | Status / admin |
|---|---|---|---|
| **Lydia (Hermes)** — masih jalan | Trial Karina | Mining Operations Kemilau | (jangan diubah) |
| **Versi Vercel** | grup *Uji Bot Karina Supply Chain Vercel* | **grup yang sama** | nomor pribadi (`WA_ADMIN_CHAT`) |
| **Versi Apps Script** | grup *Uji Bot Karina Apps Script* | **grup yang sama** | grup yang sama |

- Vercel: `WA_TRIAL_GROUP` = `WA_OPS_GROUP` = ID grup uji Vercel → Redeploy.
- Apps Script: `SCM_GROUP_TRIAL` = `SCM_GROUP_OPS` = `SCM_GROUP_STATUS` = ID grup uji Apps Script.
- Grup uji dibuat di **aplikasi WhatsApp** (bukan menu Group di Fonnte), nomor bot ditambahkan langsung sebagai
  anggota, kirim satu pesan di grup, lalu ambil ID-nya lewat `fetch-group` → `get-whatsapp-group` ([3.5](#35-fonnte-pengirim-whatsapp)).
- **Jangan** arahkan bot mana pun ke Trial Karina atau Kemilau selama Lydia masih jalan.
- Fonnte mengantrekan pesan yang datang bersamaan (telat beberapa detik). Dua bot ≈ 40–60 pesan/hari → pantau
  kuota paket di dashboard Fonnte.

**Go-live — hanya SATU yang hidup:**

1. Matikan job Lydia di Hermes.
2. Arahkan versi terpilih ke Kemilau (Vercel: `WA_OPS_GROUP` → Redeploy · Apps Script: `SCM_GROUP_OPS`).
3. Matikan **total** versi yang tidak dipakai:
   - Vercel: kosongkan `WA_PROVIDER` → Redeploy **dan** cron-job.org → job "Karina Bot" → toggle *Enabled* off.
   - Apps Script: Run `hapusTrigger` → cek menu **Triggers** (ikon jam) kosong.

Beda kedua versi untuk bahan memilih: Apps Script = port Lydia (teks sama persis dengan Lydia, sesi 5 tetap dikirim
ke Kemilau apa adanya, ringkasan 16:00). Vercel = format bot sendiri (sesi 5 yang belum valid ditahan + eskalasi ke
admin, tanpa ringkasan 16:00).

## 5b. Cara menguji versi Apps Script

Pemasangan (sekali): [apps-script/README.md → Pemasangan](../apps-script/README.md) — project baru di
script.google.com, zona waktu Makassar, manifest `dist/lydia/appsscript.json`, tempel **`dist/lydia/SATU-FILE.gs`**
(bukan `dist/versi-kode`, itu arsip), isi Script Properties.

Semua uji dijalankan dari editor Apps Script: pilih nama fungsi di dropdown toolbar → **Run** → lihat
**Execution log** di bawah. Riwayat lengkap: menu **Executions** (ikon ≡ ▶) di kiri.

| Langkah | `WA_PROVIDER` | Jalankan | Hasil yang benar |
|---|---|---|---|
| 1. Koneksi | kosong | `cekKoneksi` | ✅ Sheet, ✅ Metabase, ✅ ClickUp, `🧪 Pengirim: DRY-RUN`, grup Uji/Utama/Status **terisi** |
| 2. Isi laporan | kosong | `lihatLaporanCG`, `lihatLaporanCS` | teks laporan tampil di log; tidak mengirim, state tidak berubah |
| 3. Jadwal | kosong | `lihatJadwal` | 21 job (CG & CS × trial/ops × 5 sesi + `ringkasan` 16:00) |
| 4. Dry-run sehari | kosong | `pasangTrigger` (sekali) | besoknya: folder Drive *SCM Laporan WA (Apps Script) — state & arsip* → `log-YYYY-MM-DD.txt` berisi semua pesan yang *akan* dikirim, di jam yang benar. Bandingkan dengan pesan Lydia di Trial Karina hari itu |
| 5. Satu pesan ke WA | `fonnte` | **`ujiKirimCGTrial`** / **`ujiKirimCSTrial`** | 1 laporan masuk ke grup Uji (`SCM_GROUP_TRIAL`) + baris status; grup Utama tidak disentuh |
| 6. WA uji terjadwal | `fonnte` | trigger tetap terpasang | 2–3 hari: semua sesi masuk ke grup uji Apps Script di jam yang benar, tidak dobel |

**Langkah 5 — kirim satu laporan sekarang juga.** Pilih **`ujiKirimCGTrial`** atau **`ujiKirimCSTrial`** di dropdown
→ Run (kode versi 8 Des sore ke atas). Setara dengan job `CG-trial-s1` / `CS-trial-s1`; mengikuti aturan penuh dan
**benar-benar mengirim** bila `WA_PROVIDER=fonnte`.

> ⚠️ **Jangan Run `jalankanJobSekarang` langsung dari toolbar.** Tombol Run tidak bisa memberi argumen, jadi `id`
> kosong → `Error: id job tidak dikenal: undefined` (kode lama) atau pesan "butuh id job…" (kode baru). Terjadi saat
> uji pertama 8 Des. Untuk job lain, buat fungsi kecil di **file terpisah** (File **+** → Script → `Uji`) supaya tidak
> tertimpa saat `SATU-FILE.gs` diperbarui, lalu Run fungsi itu:
>
> ```js
> function uji() { jalankanJobSekarang('CS-trial-s3'); }   // ganti id sesuai kebutuhan
> ```

ID job: `CG-trial-s1` … `CG-trial-s5`, `CG-ops-s1` … `CG-ops-s5`, `CS-trial-s1` … `CS-ops-s5`, `ringkasan`
(lihat `lihatJadwal`). Pakai id `…-trial-…` untuk uji; id `…-ops-…` mengirim ke `SCM_GROUP_OPS` dan mencatat
"sudah terkirim ke Utama hari ini" (maks 1×/hari per laporan).

**Memperbarui kode di Apps Script** (setelah ada perubahan di repo): buka file `Code.gs` → Ctrl+A → hapus → tempel
ulang seluruh isi `apps-script/dist/lydia/SATU-FILE.gs` → Ctrl+S. Script Properties, trigger, dan file `Uji` tetap.

**Jam sampai pesan (Apps Script).** Riwayat 9 Des: job tepat di jam slot → pesan telat ±3 menit (menyusun laporan
+ Fonnte); dimajukan 3 menit → masih telat; dimajukan 5 menit → slot 10:45 malah sampai **10:43** (lama menyusun
tidak tetap). Solusi sekarang: **susun lebih awal, tahan, kirim tepat di jam slot.**

| Script Property | Default | Arti |
|---|---|---|
| `SCM_MAJU_MENIT` | 5 | job mulai N menit sebelum slot untuk menyusun laporan (slot 10:45 mulai 10:40) |
| `SCM_KIRIM_DETIK` | 0 | pesan dilepas ke Fonnte N detik sebelum slot (0 = tepat 10:45:00 → sampai ±10:45:0x) |

- Pesan **telat** (lewat jam slot)? Laporan butuh > 5 menit → cek Executions (lama eksekusi). Jangan naikkan
  `SCM_MAJU_MENIT` di atas 5: penahanan dibatasi 5 menit per eksekusi (batas Apps Script 6 menit), jadi pesan malah
  kembali lebih awal.
- Pesan sampai beberapa detik telat dan ingin pas di :00 → `SCM_KIRIM_DETIK` = 5–10.
- Ingin perilaku persis Lydia (mulai & kirim di jam slot) → `SCM_MAJU_MENIT` = 0.
- Uji manual (`ujiKirimCGTrial`, `jalankanJobSekarang`) **tidak** ditahan — langsung kirim.

Perkiraan volume (emulator, data produksi 8 Des): ±42 pesan Fonnte/hari untuk versi Apps Script (Trial 19, status 21,
Utama 2) — status per job selalu terkirim, jadi arahkan `SCM_GROUP_STATUS` ke grup uji, bukan ke chat orang.

**Mengubah Script Properties tidak perlu deploy ulang** — berlaku di eksekusi berikutnya.
**Berhenti:** Run `hapusTrigger`. **Pasang ulang:** `pasangTrigger` (aman dijalankan dua kali, tetap satu trigger).

| Gejala di log | Arti / perbaikan |
|---|---|
| `[status-gagal] Fonnte menolak (HTTP 200): invalid message request on free package` | Laporan **terkirim**; yang ditolak hanya baris status. Fonnte paket **Free** memblokir pesan dengan "konten tertentu" (daftar tidak dipublikasikan; docs.fonnte.com → *Free plan additional limitation*). Terjadi 8 Des pada status `✅ … snapshot \`…\``. Perbaikan tetap: **upgrade paket Fonnte** (Order). Diagnosis: kirim variasi teks lewat `curl` (lihat FAQ) |
| `id job tidak dikenal: undefined` / `butuh id job` | `jalankanJobSekarang` di-Run dari toolbar tanpa argumen → pakai `ujiKirimCGTrial` / `ujiKirimCSTrial` atau fungsi `uji` |
| `Script Properties SCM_GROUP_… belum diisi — job tidak dijalankan` | isi ketiga `SCM_GROUP_*` |
| `❌ Sheet` | akun Apps Script tidak bisa membuka Sheet, atau layanan **Sheets API** belum ditambahkan (Services **+** → Google Sheets API) |
| `❌ Metabase` | `METABASE_API_KEY` kosong/salah |
| `❌ ClickUp` / `⚠️ ClickUp` | `CLICKUP_API` kosong/salah (nama `ClickUp_API` seperti di Vercel juga diterima) |
| `Fonnte menolak (HTTP …)` | token salah, device terputus, kuota habis |
| Pesan tidak masuk, log berisi `DRY-RUN → …` | `WA_PROVIDER` kosong/bukan persis `fonnte` (`cekKoneksi` menampilkan apa pun yang diketik, mis. `📤 Pengirim: wa`, tetapi hanya `fonnte` yang mengirim) |
| Minta izin lagi / "Authorization required" | Run `cekKoneksi` sekali dan klik Allow (terjadi bila kode baru butuh izin baru) |

## 6. Menjalankan di laptop

- Terminal: terminal bawaan Cursor/VS Code, Git Bash, atau PowerShell — **dari folder bot**.
- Sekali saja: `npm install`, lalu buat file `.env` berisi env yang didaftar di README bagian "Di mana env & rahasia disimpan".
- Setelah nama script wajib ada **` -- `** (spasi, dua strip, spasi); sub-perintah tanpa strip:
  `npm run wa:jadwal -- simulasi` ✓ · `npm run wa:jadwal --simulasi` ✗ (npm menampilkan `Unknown cli config`).
- `npm test` = semua tes · `npm run wa:jadwal -- jadwal` = daftar slot + crontab.
- `.env` lokal hanya untuk uji; produksi memakai env Vercel.

## 7. Troubleshooting

| Gejala | Penyebab | Perbaikan |
|---|---|---|
| cron-job.org: **401** `unauthorized` | `CRON_SECRET` kosong/< 16 karakter di Vercel, header tanpa `Bearer `, nilai beda, atau belum Redeploy | Samakan nilai di Vercel & header (`Bearer <nilai>`), Redeploy |
| **404** | URL tanpa `/api/wa-cron?slot=auto` | Perbaiki URL job |
| **500** `Penyimpanan anti-duplikasi belum diatur` | Env Upstash kosong | Isi `UPSTASH_REDIS_REST_URL/TOKEN`, Redeploy |
| 200 tapi `"mode":"dry-run"`, WA tidak masuk | `WA_PROVIDER` kosong / bukan `fonnte` | Isi `fonnte`, Redeploy |
| 200, `"results":{}` | Jam itu memang tidak ada slot | Normal |
| `already-ran` | Slot hari ini sudah dijalankan | Normal; untuk uji ulang dari laptop pakai `--force` |
| `Fonnte menolak (HTTP …): …` | Token salah (mis. `==`), device terputus, kuota/paket habis | Cek token, Reconnect device, cek paket |
| Admin: `WA_OPS_GROUP belum diisi` | Env kosong | Isi ID grup (uji dulu) |
| `METABASE_URL / METABASE_API_KEY belum diisi`, plan n/a | API key Metabase kosong | Isi `METABASE_API_KEY` |
| Laporan **BELUM VALID** | Data H-1 belum masuk, ada n/a, dll. | Normal di pagi hari; dicoba lagi sesi berikutnya, eskalasi di sesi 5 |

---

## 8. FAQ — pertanyaan & concern selama pembuatan

**Env ditaruh di Script Properties Apps Script?** Tidak. Bot berjalan di Vercel → env di Vercel. Apps Script hanya
menyimpan `MB_API_KEY` untuk OPTA Sync (dan Script Properties sendiri bila memakai bot versi Apps Script).

**Harapannya semua online, bukan di laptop. Bisa?** Bisa: kode di GitHub, bot di Vercel, jadwal di cron-job.org,
catatan di Upstash, pengirim di Fonnte. Laptop hanya untuk uji/ubah kode. Lihat [peta akun](#1-peta-akun--layanan).

**Terminal mana untuk menjalankan perintah?** Mana saja (Cursor/VS Code, Git Bash, PowerShell) asal posisinya di
folder bot. Perintah `read`/`curl` di panduan Fonnte ditulis untuk Git Bash.

**Pesan tidak terkirim padahal bilang VALID.** Hampir selalu `WA_PROVIDER` kosong (output berakhir `mode dry-run`),
token ditulis dengan `==`, atau slot sudah jalan (`already-ran`, pakai `--force`). Lihat [Troubleshooting](#7-troubleshooting).

**Kenapa butuh database (Upstash)? Kan tinggal kirim dari kode.** Vercel tidak punya ingatan: tiap panggilan cron
menyalakan bot dari nol. Padahal aturannya butuh ingatan antar-panggilan — kirim ke Kemilau hanya kalau Trial 15
menit sebelumnya VALID (dengan teks yang sama persis), sesi berikutnya dilewati kalau sudah terkirim, panggilan ganda
cron tidak boleh membuat pesan dobel. Tanpa catatan itu grup Kemilau bisa menerima laporan sampai 5× sehari.

**Upstash Free cuma 250 MB, aman jangka panjang?** Aman. Bot hanya menyimpan penanda kecil + teks laporan, otomatis
terhapus setelah 3 hari: maksimal ±100 KB (±2.500× di bawah batas), bandwidth beberapa MB/bulan dari 10 GB.

**Region Upstash kenapa AS, bukan Singapura?** Yang mengakses Redis adalah server Vercel (`iad1`, AS), bukan HP;
makin dekat makin cepat.

**`CRON_SECRET` dapat dari mana? `Bearer` harus? Di env pakai `Bearer`?** Dibuat sendiri. `Bearer` wajib, tetapi
**hanya di header cron-job.org**; di Vercel/`.env` diisi nilainya saja. Lihat [3.3](#33-cron_secret-dibuat-sendiri).

**Crontab-nya apa?** `*/15 7-15 * * *`, zona Asia/Makassar. Jadwal 5 sesi: CG 07:45–12:00, CS 11:15–15:30
(20 slot). Diuji: 36 ketukan/hari → 20/20 slot jalan tepat sekali, tetap jalan bila cron telat ≤ 14 menit.

**`WA_PROVIDER` diubah jadi `wa` untuk WA uji?** Jangan — `wa` dianggap dry-run. Pakai `fonnte` + grup uji di kedua
tujuan. Lihat [bagian 5](#5-uji-ke-grup-wa-uji-lalu-go-live).

**Memakai nomor virtual Maroko yang baru 6 hari, bagaimana?** Bisa untuk Fonnte (negara nomor tidak berpengaruh),
tetapi rawan blokir dan rawan hilang akses. Lihat [3.6](#36-nomor-wa-bot-212-nomor-virtual).
Nomor itu tidak bisa sekaligus dipakai untuk WhatsApp Cloud API resmi Meta.

**Masa aktif Fonnte sampai 2 Jan 2027, supaya aktif terus?** Perpanjang lewat tombol **Order** sebelum tanggal itu
(pasang pengingat). Untuk pemakaian kantor jangka panjang pertimbangkan paket berbayar dengan akun tim; paket Free
juga mungkin menambahkan teks promosi di akhir pesan — cek pesan uji.

**Fonnte: "invalid message request on free package" — kenapa laporan masuk tapi status ditolak?** Paket Free
Fonnte menyaring isi pesan (anti-penyalahgunaan) tanpa daftar kata yang dipublikasikan. Laporan 1717 karakter lolos,
baris status yang berisi `snapshot \`kode-acak\`` ditolak (8 Des). Untuk produksi: **upgrade paket** — selain
penyaring ini, paket Free juga tanpa notifikasi device terputus. Untuk mencari pemicunya (Git Bash, `$FT` = token,
`$T` = ID grup status):

```bash
curl -sS -X POST https://api.fonnte.com/send -H "Authorization: $FT" --form-string "target=$T" --form-string "message=tes status polos"; echo
curl -sS -X POST https://api.fonnte.com/send -H "Authorization: $FT" --form-string "target=$T" --form-string 'message=snapshot `a1b2c3d4`'; echo
```

`"status":true` = lolos; `"reason":"invalid message request on free package"` = kena saring. Teks status jangan
diubah sendiri di kode — versi Apps Script sengaja identik dengan Lydia.

**Token Fonnte untuk `read -s` diambil dari mana?** Fonnte → Device → tombol **Token** pada device bot.

**Di Fonnte "Add Group", kolom Contact diisi apa?** Tidak perlu — itu grup kontak broadcast, bukan grup WhatsApp.
ID grup WhatsApp diambil lewat API ([3.5](#35-fonnte-pengirim-whatsapp)).

**Ada dua versi bot (Vercel & Apps Script), dan Lydia juga masih kirim?** Benar. Keduanya dibuat terpisah atas
keputusan 8 Des. Selama uji, arahkan ke grup uji yang berbeda dan jangan isi grup Kemilau di versi mana pun sebelum
Lydia dimatikan; pada akhirnya pilih **satu** versi untuk Kemilau.

## 9. Keamanan

- Jangan screenshot/tempel `.env`, token Fonnte, token ClickUp, API key Metabase, `CRON_SECRET`, atau token Upstash
  ke chat. Kalau terlanjur: buat token baru (Fonnte → Token, ClickUp → Regenerate, `CRON_SECRET` baru) dan ganti
  di Vercel. Token Fonnte & ClickUp sempat tampil di screenshot pada 8 Des → **buat ulang sebelum produksi**.
- `.env` dan gambar di root folder sudah dikecualikan dari git; `.env.example` hanya boleh berisi nama variabel.
- Screenshot daftar anggota grup berisi nomor HP orang lain — jangan disimpan di folder project.

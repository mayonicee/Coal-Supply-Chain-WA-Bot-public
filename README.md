# Coal Supply Chain — WA Bot (terpisah dari dashboard)

Project ini berisi **hanya** kode bot/laporan WhatsApp. Disalin dari project
`Monitoring Coal Supply Chain-1st version` (folder itu **tidak diubah**). Dashboard tetap di project lama,
bot hidup di sini dan bisa di-deploy sebagai project Vercel sendiri.

| | |
|---|---|
| **Tujuan** | Laporan WhatsApp terjadwal Coal Getting (CG) & Coal Shipment (CS) ke grup operasional PT Berau Coal |
| **Stack** | TypeScript (Node ESM) · Vercel Functions · Google Apps Script · Fonnte (WA gateway) · Upstash Redis · cron-job.org |
| **Sumber data** | Google Sheet supply chain · Metabase OPTA (Plan R3MMP) · ClickUp |
| **Dokumentasi** | [Panduan pemegang project](docs/PANDUAN-PEMEGANG-PROJECT.md) · [FSD](docs/FSD.md) · [Riwayat fix](CHANGELOG_FIXES.md) |
| **Tes** | `npm test` (node:test) · `npm run test:lydia` di `apps-script/` |

Semua angka dihitung **kode** dari sumber data, tidak dikarang AI. Kalau data kurang, laporan **ditahan**
dan hanya admin yang diberi tahu.

> **Pemegang project baru? Mulai dari [docs/PANDUAN-PEMEGANG-PROJECT.md](docs/PANDUAN-PEMEGANG-PROJECT.md)** —
> peta akun (GitHub, Vercel, cron-job.org, Upstash, Fonnte, Metabase, ClickUp), cara membuat/mengubah tiap layanan,
> uji ke grup WA uji → go-live → rollback, troubleshooting, dan FAQ semua pertanyaan selama pembuatan.
> Catatan penting: `WA_PROVIDER` hanya `fonnte` (kirim) atau kosong (dry-run); nilai lain seperti `wa` = dry-run diam-diam.

## Gambaran alur

```
                 ┌──────────────── DATA ────────────────┐
 Site lapangan → OPTA → Metabase ──► Apps Script (OPTA Sync, tiap 15 mnt di jam kerja)
                          │                 │ menulis angka aktual
                          │                 ▼
                          │           Google Sheet  ◄──── juga dibaca Dashboard (Vercel #1)
                          │                 │
                          │ plan R3MMP      │ xlsx           ClickUp (task CS)
                          ▼                 ▼                  │
 cron-job.org ──tiap 15 mnt──► Vercel #2 (bot ini): /api/wa-cron?slot=auto  ◄──┘
 (header CRON_SECRET)               │
                                    ├─ 1. ambil data Sheet + Metabase + ClickUp
                                    ├─ 2. susun teks CG / CS (angka dihitung kode, bukan AI)
                                    ├─ 3. validasi: data H-1 ada? ada n/a? total cocok?
                                    ├─ 4. cek Upstash Redis: slot ini sudah dikirim? → jangan dobel
                                    └─ 5. kirim lewat Fonnte (nomor bot +212…)
                                              │
              ┌───────────────────────────────┼──────────────────────────┐
              ▼                               ▼                          ▼
     Grup Trial Karina             Grup Mining Ops Kemilau        Chat admin (62…)
     (selalu, untuk dicek)        (HANYA bila Trial VALID)      (status VALID/BELUM,
      CG 07:45…11:45               CG 08:00…12:00                 error, eskalasi)
      CS 11:15…15:15               CS 11:30…15:30
```

Ringkasnya: jam Trial → laporan **selalu** ke grup Trial + status ke admin. 15 menit kemudian → bila sesi Trial
tadi VALID, teks **yang sama persis** dikirim ke Kemilau (maks. 1× per laporan per hari). Belum valid → ditahan,
dicoba sesi berikutnya; sesi 5 (terakhir) masih gagal → eskalasi ke admin. Detail: [Rules singkat](#rules-singkat).

## Peta isi — di mana rules, cron, format?

| Yang dicari | File | Ubah di sini bila… |
|---|---|---|
| **Jadwal (cron)** jam kirim CG & CS | [src/features/jadwal/schedule.ts](src/features/jadwal/schedule.ts) | jam kirim berubah |
| **Rules alur** Trial → valid → Kemilau, tahan, eskalasi | [src/features/jadwal/flow.ts](src/features/jadwal/flow.ts) | aturan kirim/tahan berubah |
| **Rules validasi** (kapan laporan dianggap belum valid) | [src/features/jadwal/validate.ts](src/features/jadwal/validate.ts) + `issues` di [src/features/jadwal/build.ts](src/features/jadwal/build.ts) | syarat "boleh kirim" berubah |
| **Format pesan CG** (7 blok) | [src/reports/cg/text.ts](src/reports/cg/text.ts) | tampilan laporan CG |
| **Format pesan CS** (5 bagian) | [src/reports/cs/text.ts](src/reports/cs/text.ts) | tampilan laporan CS |
| Format angka/tanggal (kton, Mt, %, WITA) | [src/lib/format.ts](src/lib/format.ts) | — |
| **Pengirim** (WhatsApp/Fonnte, dry-run) | [src/integrations/messaging/sender.ts](src/integrations/messaging/sender.ts) | ganti penyedia WA |
| Anti kirim ganda (kunci per slot) | [src/features/jadwal/store.ts](src/features/jadwal/store.ts) | — |
| Endpoint yang dipanggil cron | [api/wa-cron.ts](api/wa-cron.ts) | — |
| Sumber data | Google Sheet ([src/integrations/sheet.ts](src/integrations/sheet.ts)), Metabase OPTA ([src/integrations/metabase.ts](src/integrations/metabase.ts)), ClickUp ([src/integrations/clickup/view.ts](src/integrations/clickup/view.ts)) | — |
| Parser workbook (salinan dari dashboard) | [src/vendor/dashboard/](src/vendor/dashboard/) | lihat "Sinkron dengan dashboard" |

## Struktur folder

```
api/                 Vercel function (WAJIB tetap di root): wa-cron.ts — tipis, hanya HTTP
src/
  features/jadwal/   laporan terjadwal: build, flow, schedule, store, validate
  reports/           hitungan + template laporan (juga dipakai apps-script): site/metrics.ts, cg/, cs/
  integrations/      I/O ke luar: sheet.ts, metabase.ts, clickup/, messaging/sender.ts (Fonnte, dry-run)
  lib/format.ts      format angka/tanggal/WITA
  vendor/dashboard/  SALINAN dari dashboard — jangan diedit manual
scripts/             CLI `npm run wa:*` (logika teruji di scripts/lib/)
tests/               node:test + fixtures/ (path fixtures dipakai langsung oleh scripts)
```

Arah impor: `api → features → reports → integrations / lib → vendor`, jangan sebaliknya.
Import antar file wajib berakhiran `.js` (Node ESM di Vercel).

## Jadwal (WITA)

| Laporan | Sesi | Trial Karina (uji) | Mining Operations Kemilau |
|---|---|---|---|
| CG | 1 / 2 / 3 / 4 / 5 | 07:45 / 08:45 / 09:45 / 10:45 / 11:45 | 08:00 / 09:00 / 10:00 / 11:00 / 12:00 |
| CS | 1 / 2 / 3 / 4 / 5 | 11:15 / 12:15 / 13:15 / 14:15 / 15:15 | 11:30 / 12:30 / 13:30 / 14:30 / 15:30 |

Jam diatur di [src/features/jadwal/schedule.ts](src/features/jadwal/schedule.ts) (20 slot). Cek: `npm run wa:jadwal -- jadwal`
(mencetak daftar slot **dan** crontab yang cocok).

Satu job di **cron-job.org** cukup:

| Isian | Nilai |
|---|---|
| URL | `https://<domain>/api/wa-cron?slot=auto` |
| Crontab expression | `*/15 7-15 * * *` (tiap 15 menit, 07:00–15:45; mencakup slot 07:45 s.d. 15:30) |
| Time zone | `Asia/Makassar` (wajib; UTC = bergeser 8 jam) |
| Header | `Authorization` = `Bearer <CRON_SECRET>` |

Teruji (simulasi 8 Des): 36 ketukan/hari → 20/20 slot jalan tepat sekali; tetap jalan bila ketukan telat ≤ 14 menit.
Ketukan tanpa slot langsung selesai; ketukan ganda aman (kunci Upstash). Jika jam sesi diubah, sesuaikan jam crontab.

## Rules singkat

1. Jam Trial → laporan disusun, dicek, **selalu** dikirim ke grup Trial. Status VALID / BELUM VALID ke chat admin.
2. Jam Kemilau → **hanya bila** Trial sesi itu VALID, teks **yang sama persis** dikirim ke grup Kemilau. Sesi berikutnya dilewati.
3. Belum valid → ditahan, dicoba sesi berikutnya. Sesi 5 (terakhir) masih gagal → eskalasi ke admin, hari itu tidak dikirim.
4. CG dan CS berdiri sendiri. Grup hanya menerima teks laporan; error/status hanya ke admin.
5. Maksimal 1× per laporan per hari ke Kemilau (dikunci di Upstash Redis).

Laporan **belum valid** bila: data H-1 belum masuk · ada n/a · plan = actual (sel actual masih rumus) ·
Metabase/ClickUp gagal · waktu sync OPTA tidak ada · persen/total tidak cocok · blok/bagian/baris Dashboard/Sumber hilang.

## Menjalankan

```bash
npm install
# buat file .env berisi env di bagian "Di mana env & rahasia disimpan"; WA_PROVIDER kosong = DRY-RUN
npm test                      # 59 tes
npm run wa:jadwal -- jadwal   # daftar slot cron
npm run wa:cg-preview         # lihat teks CG + daftar masalah (file contoh)
npm run wa:cg-preview -- --live
npm run wa:cs-preview -- --live --clickup
npm run wa:simulasi           # simulasi 1 hari penuh (20 slot), tanpa kirim
npm run wa:jadwal -- run cg-1-trial --live   # jalankan 1 slot sungguhan (kirim hanya bila WA_PROVIDER=fonnte)
```

Jalankan di terminal mana pun (terminal Cursor/VS Code, Git Bash, PowerShell) **dari folder project ini**, dan
setelah file `.env` dibuat. Perhatikan **`--` (spasi, dua strip, spasi)** sesudah nama script: semua yang ada
di belakangnya diteruskan ke script. Sub-perintah ditulis **tanpa** strip:

| Benar | Salah (npm menelan argumennya, script tidak menerima apa-apa) |
|---|---|
| `npm run wa:jadwal -- simulasi` | `npm run wa:jadwal --simulasi` |
| `npm run wa:jadwal -- run cg-1-trial --live` | `npm run wa:jadwal --run cg-1-trial --live` |

Tanda salah tulis: npm menampilkan `Unknown cli config "--…"`.

## Saklar kirim: `WA_PROVIDER`

| Nilai | Akibat |
|---|---|
| *(kosong)* | **DRY-RUN** — tidak ada pesan keluar. Aman selama nomor WA belum aktif. |
| `fonnte` | Kirim sungguhan ke WhatsApp lewat Fonnte. |

Nilai lain (termasuk `telegram` yang dulu dipakai masa uji) = DRY-RUN. Pindah dari dry-run → WhatsApp **cukup ganti env**, tanpa ubah kode.

## Go-live dengan nomor virtual (Maroko, +212)

1. **Aktifkan WhatsApp** di nomor itu: pasang *WhatsApp Business* di HP khusus bot, daftar dengan +212…,
   ambil OTP dari dashboard penyedia nomor virtual (coba opsi "Telepon saya" bila SMS tidak masuk).
   Banyak nomor VoIP ditolak WhatsApp. Kalau terus gagal, minta nomor pengganti ke penyedia.
2. **Hangatkan nomor** 3–7 hari: isi profil (nama "Karina Chat Bot", foto), chat biasa dengan beberapa
   kontak internal, minta mereka menyimpan nomornya. Nomor baru yang langsung kirim pesan otomatis rawan diblokir.
3. **Fonnte**: daftar di fonnte.com → Add device → scan QR dari WhatsApp (Perangkat tertaut).
   Salin **Token** device → `FONNTE_TOKEN`.
4. Admin grup memasukkan nomor bot ke grup **Trial Karina** dan **Mining Operations Kemilau**.
   Ambil ID grup WhatsApp lewat API Fonnte. Menu **Group** di dashboard Fonnte adalah grup *kontak* untuk broadcast,
   **bukan** grup WhatsApp, jadi jangan dipakai. Jalankan di Git Bash (token diketik tersembunyi, tidak tercetak):
   ```bash
   read -s -p "Token Fonnte: " FT; echo
   curl -sS -X POST https://api.fonnte.com/fetch-group -H "Authorization: $FT"; echo
   curl -sS -X POST https://api.fonnte.com/get-whatsapp-group -H "Authorization: $FT"; echo
   ```
   `-X` huruf besar (`-x` kecil = proxy, hasilnya kosong). Salin `id` grup (`1203…@g.us`) → `WA_TRIAL_GROUP`, `WA_OPS_GROUP`.
   Nomor chat admin (62…, nomor pribadi penerima status, **bukan** nomor bot) → `WA_ADMIN_CHAT`.
   Pengaturan device Fonnte: **autoread, Personal, Group (autoreply) = Off**; bot hanya mengirim.
5. Isi env lain di Vercel (lihat bagian "Di mana env & rahasia disimpan"): `METABASE_API_KEY`, `ClickUp_API`, `CRON_SECRET`,
   `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`.
6. `WA_PROVIDER=fonnte`, tetapi **`WA_OPS_GROUP` diisi ID grup Trial dulu**. Pantau 1–2 hari.
7. Sudah benar → ganti `WA_OPS_GROUP` ke ID grup Kemilau. Mulai saat itu laporan terkirim otomatis.

Catatan: Fonnte adalah gateway **tidak resmi** (memakai WhatsApp seperti WhatsApp Web), sehingga ada risiko nomor
diblokir. API resmi Meta (WhatsApp Cloud API) **tidak bisa kirim ke grup**, karena itu laporan grup memakai Fonnte.

## Di mana env & rahasia disimpan (semua online)

Bot berjalan di **Vercel**, jadi env bot disimpan di **Vercel → Settings → Environment Variables**, **bukan** di
Script Properties Apps Script. File `.env` di laptop hanya untuk uji lokal; sesudah online tidak wajib ada.

| Komponen | Di mana | Rahasia / env yang disimpan di sana |
|---|---|---|
| Kode bot | **GitHub** (repo private) | — (`.env` tidak ikut di-commit) |
| Bot berjalan | **Vercel** project bot (terpisah dari dashboard) | **semua env bot**: `WA_PROVIDER`, `FONNTE_TOKEN`, `WA_TRIAL_GROUP`, `WA_OPS_GROUP`, `WA_ADMIN_CHAT`, `METABASE_API_KEY`, `ClickUp_API`, `CRON_SECRET`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` |
| Dashboard | **Vercel** project dashboard | `ClickUp_API` saja |
| OPTA Sync | **Apps Script** (di Google Sheet) | Script Properties: `MB_API_KEY` saja |
| Pemicu jadwal | **cron-job.org** | `CRON_SECRET` di header `Authorization: Bearer …` |
| Anti kirim dobel | **Upstash** Redis (Free) | — (URL + token disimpan di Vercel) |
| Pengirim WA | **Fonnte** + HP berisi nomor bot (+212…) | — |

Nilai env di Vercel baru berlaku sesudah **Redeploy**. `DASHBOARD_URL` (tautan di pesan) bukan env, melainkan
ditulis di [src/integrations/sheet.ts](src/integrations/sheet.ts).

**Agar serah-terima mudah:**
- Daftarkan semua akun (GitHub, Vercel, Upstash, cron-job.org, Fonnte) dengan **email tim/kantor**, bukan email pribadi.
- **HP nomor bot** dan **akses ke penyedia nomor virtual** dipegang tim. Nomor virtual yang kedaluwarsa = akun WA
  bot hilang permanen (verifikasi ulang butuh SMS ke nomor itu). Aktifkan *Verifikasi dua langkah* + email di WA.
- **Masa aktif yang perlu diperpanjang** (catat tanggalnya): paket device Fonnte (lihat kolom Package di Fonnte),
  langganan nomor virtual. Buka WA di HP bot minimal beberapa hari sekali; perangkat tertaut (Fonnte)
  diputus WhatsApp bila HP utama lama tidak aktif.
- Saat serah-terima: undang penerus ke Vercel Team / repo GitHub dan serahkan daftar akun di atas.
  Token tidak perlu dikirim lewat chat karena sudah tersimpan di Vercel.

## Deploy (Vercel, project baru)

1. Push folder ini ke repo Git sendiri → Vercel → *Add New Project* → import repo.
2. Isi Environment Variables. Deploy.
3. Uji: `curl -H "Authorization: Bearer <CRON_SECRET>" "https://<domain>/api/wa-cron?slot=cg-1-trial"`
   → selama `WA_PROVIDER` kosong hasilnya JSON `"mode":"dry-run"`.
4. Buat job cron-job.org (lihat Jadwal di atas). Uji tanpa laptop: buka job → **Test run**; selama
   `WA_PROVIDER` kosong responsnya `"mode":"dry-run"`.
5. Isi `WA_PROVIDER=fonnte` (dengan `WA_OPS_GROUP` = ID grup Trial) → Redeploy → pantau 1–2 hari →
   ganti `WA_OPS_GROUP` ke grup Kemilau → Redeploy.

## Sinkron dengan dashboard

`src/vendor/dashboard/` adalah **salinan** parser workbook dashboard, supaya angka WA = angka dashboard.
Bila struktur Google Sheet atau rumus di dashboard berubah, salin ulang **seluruh isi** folder `shared/` di project
dashboard (termasuk subfolder `shared/model/`) ke `src/vendor/dashboard/`, lalu jalankan `npm test`:

```bash
cp -r "../Monitoring Coal Supply Chain-1st version/shared/." src/vendor/dashboard/
```

`model.ts` di sana hanya "pintu" yang meng-export ulang isi `model/*.ts`. Jangan dihapus: kode bot mengimpor `vendor/dashboard/model.js`.

Panduan laporan terjadwal: [docs/PANDUAN.md](docs/PANDUAN.md)
(perintah `npm run` di dalamnya sama, tetapi file contoh sekarang ada di `tests/fixtures/supply-chain.xlsx`).

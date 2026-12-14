# Variabel environment yang dipakai pipeline

Nama saja. Nilai tidak disertakan — semuanya di `/root/.hermes/.env` (mode 600).
Wrapper `scm_part_cron.sh` memuat berkas itu (`set -a; . .env; set +a`) sebelum
memanggil engine, jadi semua variabel di bawah tersedia tanpa ditulis di kode.

## Dipatok wrapper per job (bukan di .env)

```
SCM_PART     CG | CS
SCM_ROLE     trial | ops
SCM_SESSION  1..5
SCM_OFFSET   8 (CG) / 11 (CS) — hanya dipakai bila SCM_SESSION kosong
SCM_LOCK_WAIT 420 detik (opsional)
```

## Wajib ada di .env

```
SCM_GROUP_TRIAL       JID grup Uji (Trial Karina)
SCM_GROUP_OPS         JID grup Utama (Mining Operations Kemilau)
SCM_GROUP_STATUS      JID kanal status internal
CLICKUP_API           token ClickUp
METABASE_URL          base URL Metabase
METABASE_USER         user Metabase
METABASE_PASS         password Metabase
METABASE_API_KEY      alternatif bila tidak pakai user/pass
GOOGLE_APPLICATION_CREDENTIALS  file service account (atau bawaan gcreds)
```

## Opsional

```
SCM_STATE_DIR              default /root/.hermes/state/scm_gate
SCM_RAWLOG                 aktifkan penangkap rawlog (mis. /root/.hermes/state/scm_raw)
SCM_RAWLOG_SIMPAN_HARI     retensi rawlog, default 7
SCM_SENT_LOG               catat tiap kiriman ke satu berkas
SCM_CLICKUP_MODE           parent (default) | pinned
SCM_VERIFY_OPTA            "1" untuk verifikasi OPTA
SCM_TEST_HOUR              hanya untuk uji
SCM_PASSWORD / SCM_PUBLIC_URL / SCM_APP_NAME   dashboard web
```

## Argumen CLI

Tidak ada. `scm_pipeline.py` dipanggil tanpa argumen — bagian, peran, dan sesi
datang dari environment. Alasan: scheduler Hermes `no_agent` tidak meneruskan
argumen per-job, jadi tiap kombinasi punya skrip wrapper sendiri.

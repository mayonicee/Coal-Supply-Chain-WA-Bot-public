#!/usr/bin/env bash
# SCM CS / ops / sesi 5 — dibuat otomatis, jangan diedit tangan.
# Bagian, peran, dan nomor sesi DIPATOK di sini karena scheduler cron tidak
# meneruskan argumen maupun env per-job.
export SCM_PART=CS
export SCM_ROLE=ops
export SCM_SESSION=5
exec /root/.hermes/scripts/scm_part_cron.sh

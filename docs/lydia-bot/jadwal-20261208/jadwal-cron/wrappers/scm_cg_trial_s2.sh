#!/usr/bin/env bash
# SCM CG / trial / sesi 2 — dibuat otomatis, jangan diedit tangan.
# Bagian, peran, dan nomor sesi DIPATOK di sini karena scheduler cron tidak
# meneruskan argumen maupun env per-job.
export SCM_PART=CG
export SCM_ROLE=trial
export SCM_SESSION=2
exec /root/.hermes/scripts/scm_part_cron.sh

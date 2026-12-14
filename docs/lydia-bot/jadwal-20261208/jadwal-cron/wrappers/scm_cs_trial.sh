#!/usr/bin/env bash
# Wrapper tipis CS/trial: set peran lalu serahkan ke scm_part_cron.sh.
# Scheduler tidak meneruskan argumen & tidak menyediakan env per-job, jadi
# peran HARUS di-hardcode di sini — satu skrip per kombinasi bagian x peran.
export SCM_PART=CS
export SCM_ROLE=trial
exec /root/.hermes/scripts/scm_part_cron.sh

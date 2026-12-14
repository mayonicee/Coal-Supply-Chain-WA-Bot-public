#!/usr/bin/env bash
# Wrapper cron SCM per-peran (CG/CS x trial/ops).
# Semua parameter datang dari environment job, jadi TIDAK perlu argumen CLI
# (scheduler tidak meneruskan argumen skrip).
#
#   SCM_PART = CG | CS
#   SCM_ROLE = trial | ops
#   SCM_OFFSET = jam offset untuk menurunkan nomor sesi (WITA)
#                CG trial 8 / CG ops 8 / CS trial 11 / CS ops 11
#
# Kontrak no_agent: stdout = pesan yang dikirim ke grup.
# Skrip ini SELALU mencetak sesuatu bila ada masalah — laporan terjadwal tidak
# boleh sunyi saat gagal. Tapi kalau pengiriman sudah dilakukan oleh Python
# (ke Trial/ops/status), stdout dibiarkan kosong supaya TIDAK terkirim ganda.
set -uo pipefail

VENV_PY=/root/.hermes/scraper-venv/bin/python
ENGINE=/root/.hermes/scripts/scm_pipeline.py
LOCK=/tmp/scm_pipeline.lock
LOCK_WAIT="${SCM_LOCK_WAIT:-420}"   # detik; beri ruang untuk 2 grup + retry

: "${SCM_PART:?SCM_PART belum diset}"
: "${SCM_ROLE:?SCM_ROLE belum diset}"
export SCM_PART SCM_ROLE

# Kredensial & identitas grup dibaca dari .env (600). Sejak 8 Des 2026 JID grup
# TIDAK lagi ditulis di kode, jadi tanpa baris ini engine akan gagal keras
# dengan pesan "SCM_GROUP_TRIAL tidak diset".
if [ -f /root/.hermes/.env ]; then
  set -a
  # shellcheck disable=SC1091
  . /root/.hermes/.env
  set +a
fi
# Nomor sesi dipatok oleh wrapper (1..5). Kalau tidak diberikan (pemanggilan
# manual lama), engine menurunkannya dari jam — perilaku lama tetap jalan.
if [ -n "${SCM_SESSION:-}" ]; then
  export SCM_SESSION
fi
export SCM_OFFSET="${SCM_OFFSET:-8}"

if [ ! -x "$VENV_PY" ]; then
  echo "⚠️ SCM $SCM_PART/$SCM_ROLE: venv tidak ada di $VENV_PY"
  exit 0
fi

exec 9>"$LOCK"
if ! flock -w "$LOCK_WAIT" 9; then
  echo "⚠️ *SCM $SCM_PART/$SCM_ROLE — gagal dapat giliran*"
  echo ""
  echo "Lock $LOCK dipegang proses lain > ${LOCK_WAIT}s."
  echo "_Tick ini tidak diproses._"
  exit 0
fi

OUT=$("$VENV_PY" "$ENGINE" 2>&1)
RC=$?

if [ $RC -ne 0 ]; then
  # Engine sudah berusaha melapor ke Karina Chat Bot. Cetak ringkas ke stdout
  # agar tetap terlihat di riwayat run cron (bukan ke grup laporan).
  echo "⚠️ *SCM $SCM_PART/$SCM_ROLE — engine keluar rc=$RC*"
  echo ""
  echo "${OUT:-<tanpa output>}" | tail -6
  exit 0
fi

# Sukses: engine sudah mengirim sendiri. Jangan cetak apa pun (anti dobel).
exit 0

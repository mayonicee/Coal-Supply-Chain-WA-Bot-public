#!/bin/bash
# Ringkasan harian SCM ke Grup Uji — dijalankan cron 16:00 WITA.
# Membaca state (bukan menarik data baru) dan tidak mengubah kriteria "lengkap".
set -uo pipefail
cd /root/.hermes/scripts || exit 1
VENV=/root/.hermes/scraper-venv/bin/python
[ -x "$VENV" ] || { echo "venv python tidak ada: $VENV" >&2; exit 1; }
# .env memuat kredensial (tidak pernah dicetak)
if [ -f /root/.hermes/.env ]; then set -a; . /root/.hermes/.env; set +a; fi
exec "$VENV" /root/.hermes/scripts/scm_ringkasan_harian.py

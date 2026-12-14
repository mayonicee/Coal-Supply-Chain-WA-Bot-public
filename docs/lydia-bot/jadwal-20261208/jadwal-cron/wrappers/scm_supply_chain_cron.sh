#!/usr/bin/env bash
# Wrapper cron: jalankan generator supply chain dengan venv yang punya
# googleapiclient. Dipakai mode no_agent -> stdout = pesan yang dikirim.
#
# PERBAIKAN 28 Nov 2026 — tick KEMILAU 08:00 keluar "silent" (0 byte) padahal
# skripnya sehat. Penyebab: lock global /tmp/scm_supply_chain.lock dipakai
# BERSAMA oleh semua job yang memakai skrip ini, dan dua job berbagi jadwal
# 0 8 * * * (Karina Chat Bot + Mine Operation KEMILAU) fire di detik yang sama.
# Yang kalah rebutan lock kena `flock -n` -> `exit 0` TANPA stdout -> kontrak
# no_agent membacanya sebagai "tidak ada kabar" = grup tidak dapat laporan,
# padahal tidak ada error. Perbaikan:
#   1. `flock -w` (tunggu antre, bukan langsung menyerah) — generator cuma ~40 s.
#   2. Kalau tetap gagal/keluar kosong -> RETRY sekali.
#   3. Kalau masih gagal -> CETAK pesan error (berswara), jangan diam.
#      Laporan terjadwal wajib berswara saat gagal; "sunyi" hanya benar untuk watchdog.
set -uo pipefail

VENV_PY=/root/.hermes/scraper-venv/bin/python
GEN=/root/.hermes/scripts/scm_supply_chain_report.py
LOCK=/tmp/scm_supply_chain.lock
LOCK_WAIT="${SCM_LOCK_WAIT:-300}"   # detik menunggu giliran lock

# Mode Bagian 4: 'parent' (default: 11 pinned + parent urgent, tanpa subtask)
# atau 'pinned' (hanya 11 task persis contoh)
export SCM_CLICKUP_MODE="${SCM_CLICKUP_MODE:-parent}"

if [ ! -x "$VENV_PY" ]; then
  echo "⚠️ Monitoring Supply Chain: venv tidak ada di $VENV_PY"
  exit 0
fi

# Antre giliran, jangan menyerah diam-diam.
exec 9>"$LOCK"
if ! flock -w "$LOCK_WAIT" 9; then
  echo "⚠️ *Monitoring Supply Chain — gagal dapat giliran generate*"
  echo ""
  echo "Lock $LOCK masih dipegang job lain lebih dari ${LOCK_WAIT}s."
  echo "_Laporan tick ini tidak terkirim. Cek proses generator yang menggantung._"
  exit 0
fi

OUT=""
RC=1
for attempt in 1 2; do
  OUT=$("$VENV_PY" "$GEN" 2>&1)
  RC=$?
  [ $RC -eq 0 ] && [ -n "$OUT" ] && break
  [ "$attempt" -eq 1 ] && sleep 5
done

if [ $RC -ne 0 ] || [ -z "$OUT" ]; then
  echo "⚠️ *Monitoring Supply Chain — gagal generate* (_percobaan ulang sudah dilakukan_)"
  echo ""
  echo "_Error:_"
  echo "${OUT:-<tidak ada output sama sekali>}" | tail -8
  exit 0
fi

# jangan kirim kalau isinya cuma peringatan
if echo "$OUT" | grep -q "gagal baca Google Sheet"; then
  echo "⚠️ *Monitoring Supply Chain — sumber data tidak terbaca*"
  echo ""
  echo "$OUT" | tail -5
  exit 0
fi

printf '%s\n' "$OUT"

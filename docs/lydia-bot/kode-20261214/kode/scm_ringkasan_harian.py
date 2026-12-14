"""Ringkasan harian ke Grup Uji setelah slot terakhir (15:30 WITA).

Aturan user 8 Des 2026 poin 4: setelah 15:30, kirim ringkasan ke Grup Uji berisi
  - CG: terkirim ke Grup Utama di sesi berapa, lengkap atau "apa adanya" (sesi 5)
  - CS: sama
  - penahan teratas per site (mis. "BMO3 belum kirim: 4 slot")

Dijalankan cron terpisah (16:00 WITA). Membaca state yang sudah ada, TIDAK
menarik data baru dan TIDAK mengubah kriteria "lengkap".
"""
import sys
import json
import os

sys.path.insert(0, "/root/.hermes/scripts")

import scm_pipeline as P
import scm_supply_chain_report as R

# Dua grup yang dilaporkan. Nama pendek supaya ringkasan tetap <= 4096 char.
BAGIAN = (("CG", "Coal Getting"), ("CS", "Supply Chain"))


def _jam_kirim(st, sesi):
    """Jam kirim ke Grup Utama untuk `sesi`.

    Sumber utama `sessions[sesi].ops_at`, tapi metadata sesi bisa tidak lengkap
    (state yang ditulis versi kode lebih lama, atau sesi 5 yang ditutup lewat
    jalur lain). Kalau kosong, cari di `hist` entri dengan `tujuan == "ops"`.
    Tanpa cadangan ini ringkasan mencetak "pukul ?" — terbaca seperti bug
    padahal kirimannya ada.
    """
    s = (st.get("sessions") or {}).get(str(sesi)) or {}
    jam = s.get("ops_at")
    if jam:
        return jam, s
    for h in reversed(st.get("hist") or []):
        if h.get("ops") == sesi and h.get("tujuan") == "ops" and h.get("t"):
            return h["t"], s
    return None, s


def _ringkas_bagian(part, st):
    """Satu baris status akhir untuk satu bagian."""
    sesi = st.get("ops_sent_session")
    if not sesi:
        # Utama tidak menerima apa pun hari ini.
        _dicoba = st.get("trial_sent") or []
        _ses = f"sesi {', '.join(str(x) for x in _dicoba)}" if _dicoba else "tidak ada"
        return (f"▪ *{part}*: TIDAK terkirim ke Mining Operations "
                f"(dikirim ke Grup Uji: {_ses})")

    jam, s = _jam_kirim(st, sesi)
    jam = jam or "jam tidak tercatat"
    lengkap = s.get("complete")
    if s.get("dikirim_apa_adanya") or (sesi == P.SESI_TERAKHIR and not lengkap):
        _cara = "dikirim apa adanya (sesi terakhir)"
    elif lengkap:
        _cara = "data lengkap"
    else:
        _cara = "dikirim tanpa catatan lengkap"
    return (f"▪ *{part}*: terkirim ke Mining Operations pukul {jam} "
            f"(sesi {sesi}, {_cara})")


def _penahan(st, maks=4):
    """Site yang paling sering menahan kiriman hari ini.

    Dihitung dari `sessions` (penilaian tiap sesi trial), bukan dari teks
    pesan: satu site dihitung sekali per sesi walau muncul di beberapa blok.
    """
    hitung = {}
    for _k, s in (st.get("sessions") or {}).items():
        terlihat = set()
        for r in (s.get("ringkas") or []):
            r = str(r)
            for site in R.SITES:
                if site in r and site not in terlihat:
                    hitung[site] = hitung.get(site, 0) + 1
                    terlihat.add(site)
    if not hitung:
        return []
    urut = sorted(hitung.items(), key=lambda kv: (-kv[1], kv[0]))[:maks]
    return [f"{site} belum lengkap: {n} sesi" for site, n in urut]


def build_ringkasan():
    baris = [f"📋 *RINGKASAN HARIAN SCM — {R.hd(P.today_str())}*",
             "_Rekap pengiriman hari ini (bukan laporan baru)._", ""]
    for part, nama in BAGIAN:
        st = P.load_state(part)
        baris.append(f"*{nama}*")
        baris.append(_ringkas_bagian(part, st))
        pen = _penahan(st)
        if pen:
            baris.append("_Penahan teratas:_ " + " · ".join(pen))
        baris.append("")
    baris.append("_Detail tiap sesi: dashboard & arsip._")
    return "\n".join(baris).strip()


def main():
    teks = build_ringkasan()
    if len(teks) > P.MAX_UNIT:
        teks = teks[:P.MAX_UNIT - 20].rstrip() + "\n\n_(dipotong)_"
    ok, info = P.send_wa(P.TRIAL, teks)
    P.notify_status(teks if ok else f"🚨 gagal kirim ringkasan harian: {info}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
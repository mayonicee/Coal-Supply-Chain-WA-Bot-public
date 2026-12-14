#!/usr/bin/env python3
"""Pipeline Monitoring Coal Supply Chain 2026 — CG & CS terpisah.

ALUR (keputusan user 30 Nov 2026)
  Trial Karina  : generate -> VALIDASI -> kirim ke Trial Karina (selalu, bila
                  teks terbentuk) -> catat status -> DM status ke Karina Chat Bot.
  Ops (Kemilau) : HANYA mengirim bila ada output yang LOLOS validasi untuk
                  tanggal ini, dan mengirim TEKS YANG SAMA PERSIS dengan yang
                  sudah divalidasi di Trial Karina.

Sesi 1..3 dijalankan oleh jadwal berbeda; nomor sesi diturunkan dari jam lokal
(WITA, UTC+8) memakai offset per-peran, lalu di-clamp 1..3. Bila beberapa slot
terlewat sekaligus (mesin mati), hasil clamp bisa sama — itu ditangani dedup:
satu sesi hanya boleh mengirim sekali per tanggal per bagian.

CG dan CS punya state sendiri-sendiri: CS tetap jalan walau CG gagal, dan
sebaliknya ("tidak saling memengaruhi").

Tidak ada pesan tambahan ke Trial Karina / Kemilau. Semua status, kendala,
error, dan konfirmasi dikirim ke Karina Chat Bot.
"""
from __future__ import annotations

import datetime
import fcntl
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

STATE_DIR = os.environ.get("SCM_STATE_DIR", "/root/.hermes/state/scm_gate")
BRIDGE = "http://127.0.0.1:3000"

# --- seam uji (off secara default) -------------------------------------------
# SCM_SENT_LOG=/path  -> jangan kirim sungguhan, catat ke file (uji end-to-end
#                        lewat wrapper asli tanpa menyentuh grup produksi).
# SCM_TEST_HOUR=8     -> paksa jam WITA, untuk menguji penurunan nomor sesi.
#                     SENGAJA hanya dihormati bila SCM_SENT_LOG juga diset —
#                     supaya jam produksi tidak mungkin dipalsukan tanpa
#                     sekaligus mematikan pengiriman sungguhan.
SENT_LOG = os.environ.get("SCM_SENT_LOG") or None
_RAW_TEST_HOUR = os.environ.get("SCM_TEST_HOUR")
TEST_HOUR = _RAW_TEST_HOUR if SENT_LOG else None

# Identitas grup dibaca dari .env, BUKAN ditulis di kode. Alasannya bukan hanya
# kebersihan: JID grup memuat nomor telepon, jadi menaruhnya di source membuat
# setiap ekspor/salinan kode membocorkan nomor pribadi. Nilai cadangan di bawah
# sengaja string kosong supaya salah-konfigurasi gagal keras, bukan diam-diam
# mengirim ke grup yang salah.
def _jid(env_key, label):
    v = (os.environ.get(env_key) or "").strip()
    if not v:
        raise RuntimeError(
            f"{env_key} tidak diset. Isi JID grup {label} di /root/.hermes/.env "
            f"(format: {env_key}=<angka>@g.us). Tidak ada nilai bawaan supaya "
            f"laporan tidak pernah terkirim ke grup yang salah.")
    return v


TRIAL = _jid("SCM_GROUP_TRIAL", "Uji (Trial Karina)")
OPS = _jid("SCM_GROUP_OPS", "Utama (Mining Operations Kemilau)")
STATUS = _jid("SCM_GROUP_STATUS", "kanal status internal")

MAX_UNIT = 4096                          # batas 1 pesan WhatsApp

# ---------------------------------------------------------------- jadwal slot
# Kontrak user 7 Des 2026: 5 sesi x 2 peran, semua jam WITA.
#   CG trial 07:45 08:45 09:45 10:45 11:45  -> ops +15 menit
#   CS trial 11:15 12:15 13:15 14:15 15:15  -> ops +15 menit
# Dipakai untuk menurunkan nomor sesi DAN untuk menulis jam di baris status
# ("akan diteruskan pukul 08:00"). Satu sumber angka, jangan ditulis ulang.
SLOT_JAM = {
    ("CG", "trial"): [(7, 45), (8, 45), (9, 45), (10, 45), (11, 45)],
    ("CG", "ops"):   [(8, 0), (9, 0), (10, 0), (11, 0), (12, 0)],
    ("CS", "trial"): [(11, 15), (12, 15), (13, 15), (14, 15), (15, 15)],
    ("CS", "ops"):   [(11, 30), (12, 30), (13, 30), (14, 30), (15, 30)],
}

# Peran mana yang membawa baris status untuk tim uji.
#   trial -> SELALU kirim ke Grup Uji, selalu ada baris status
#   ops   -> hanya kirim bila lengkap; kalau tidak lengkap pesannya BALIK ke
#            Grup Uji dengan baris "slot dilewati"
ROLE_TRIAL = "trial"
ROLE_OPS = "ops"

# ------------------------------------------------------------------ ATURAN FINAL
# (kontrak user 8 Des 2026, menggantikan semua aturan sesi sebelumnya)
#
# GRUP UTAMA menerima MAKSIMAL SATU pesan CG dan SATU pesan CS per hari.
# Begitu Grup Utama sudah menerima pesan sebuah bagian, SEMUA sesi berikutnya
# untuk bagian itu berhenti (tidak ke Grup Uji, tidak ke Grup Utama) sampai
# penanda direset pukul 00:00 WITA. CG dan CS berjalan terpisah.
#
# Sesi 1-4:
#   trial (xx:45 / xx:15) -> SELALU kirim ke Grup Uji + baris status.
#   slot  (xx:00 / xx:30) -> tarik ulang & nilai ulang:
#         lengkap      -> kirim ke GRUP UTAMA, tandai "sudah terkirim".
#         tidak lengkap-> kirim "slot dilewati" ke GRUP UJI, Utama tidak dikirimi.
#
# Sesi 5 (hanya bila Grup Utama BELUM menerima hari itu):
#   trial (CG 11:45 / CS 15:15) -> kirim ke Grup Uji seperti biasa + status.
#   slot  (CG 12:00 / CS 15:30) -> tarik ulang, kirim ke GRUP UTAMA APA ADANYA
#         (lengkap atau tidak). Ini satu-satunya kiriman slot itu; Grup Uji tidak
#         dikirimi lagi. Bila belum lengkap, tambahkan SATU baris catatan awam.
#
# Penanda "sudah terkirim" disimpan di file state (`ops_sent_session` + `closed`
# + `sent_keys`) sehingga bot yang restart tidak mengirim ulang.
SESI_TERAKHIR = 5

# Job yang jalan lebih dari ini setelah jadwalnya TIDAK boleh mengirim ke Grup
# Utama untuk sesi 1-4 (data 15 menit telat tetap berguna untuk Grup Uji, tapi
# tidak untuk laporan resmi). Sesi 5 diberi kelonggaran lebih longgar.
TERLAMBAT_SESI_1_4 = 10      # menit
TERLAMBAT_SESI_5 = 30        # menit


def menit_terlambat(part, role, session, now=None):
    """Berapa menit job ini jalan setelah jadwal slotnya (0 bila tepat/wajar).

    Kenapa perlu: scheduler bisa memicu job terlambat (antrian, resume batch,
    restart gateway). Laporan yang susunannya berasal dari data 40 menit lalu
    tidak boleh masuk ke Grup Utama, karena pembaca mengira itu angka saat ini.
    """
    now = now or now_wita()
    jam = _jam_slot(part, role, session)
    if not jam:
        return 0
    jadwal = now.replace(hour=jam[0], minute=jam[1], second=0, microsecond=0)
    return max(0, int((now - jadwal).total_seconds() // 60))


def sudah_terkirim_utama(st):
    """True bila Grup Utama SUDAH menerima pesan bagian ini hari ini.

    Sumber kebenaran: penanda `ops_sent_session` (diisi saat kiriman ke Utama
    sukses). `closed` ikut diperiksa untuk kompatibilitas state lama, tapi yang
    menentukan adalah `ops_sent_session`, karena `closed` pernah dipakai untuk
    arti lain di versi sebelumnya.
    """
    return bool(st.get("ops_sent_session")) or bool(st.get("closed"))


def _jam_slot(part, role, session):
    """(jam, menit) slot untuk sesi ke-`session`, atau None bila di luar peta."""
    arr = SLOT_JAM.get((part, role)) or []
    if 1 <= session <= len(arr):
        return arr[session - 1]
    return None


def _hhmm(hm):
    return f"{hm[0]:02d}:{hm[1]:02d}" if hm else "—"



# ------------------------------------------------------------------ util waktu
def now_wita():
    base = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8)))
    if TEST_HOUR:
        base = base.replace(hour=int(TEST_HOUR), minute=0, second=0, microsecond=0)
    return base


def today_str():
    return now_wita().date().isoformat()


# ------------------------------------------------------- approval manusia
def _approve_path(part):
    return os.path.join(STATE_DIR, f"approve_{part.lower()}.json")


def save_approval(part, session, oleh="user", catatan=""):
    """Catat approval user untuk mengirim laporan `part` ke Kemilau.

    Approval berlaku HANYA untuk tanggal hari ini (WITA). Sengaja tidak
    pernah berlaku otomatis untuk hari berikutnya: setiap hari laporan baru
    harus disetujui lagi. Itu inti permintaan "tahan sampai aku approve".
    """
    os.makedirs(STATE_DIR, exist_ok=True)
    d = {"part": part, "tanggal": today_str(), "sesi": session,
         "oleh": oleh, "catatan": catatan,
         "t": now_wita().strftime("%Y-%m-%d %H:%M:%S")}
    with open(_approve_path(part), "w", encoding="utf-8") as f:
        json.dump(d, f, indent=2, ensure_ascii=False)
    try:
        os.chmod(_approve_path(part), 0o600)
    except OSError:
        pass
    return d


def load_approval(part):
    """Approval hari ini, atau None. Fail closed bila file rusak/tak ada."""
    try:
        with open(_approve_path(part), encoding="utf-8") as f:
            d = json.load(f)
    except Exception:
        return None
    if not isinstance(d, dict):
        return None
    if d.get("tanggal") != today_str():
        return None
    return d


def _approved_today(part):
    return load_approval(part) is not None


def revoke_approval(part):
    try:
        os.remove(_approve_path(part))
        return True
    except FileNotFoundError:
        return False


# ------------------------------------------------------------------ state
def _state_path(part):
    return os.path.join(STATE_DIR, f"{part.lower()}.json")


def load_state(part):
    os.makedirs(STATE_DIR, exist_ok=True)
    p = _state_path(part)
    try:
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
    except Exception:
        d = {}
    if d.get("date") != today_str():
        # Hari baru: reset penanda harian. Riwayat TIDAK dibawa ke hari
        # berikutnya — dulu baris hist hari lalu disalin apa adanya, sehingga
        # entri tanggal berbeda tercampur tanpa penanda tanggal. Akibatnya
        # audit harian melihat "slot 08:00 muncul 4x" dan sulit membedakan
        # kiriman ganda sungguhan dari sisa hari sebelumnya. Riwayat lengkap
        # tetap utuh di folder arsip/<tanggal>/.
        d = {"date": today_str(), "hist": []}
    d.setdefault("trial_sent", [])        # daftar nomor sesi yang sudah kirim ke Trial
    d.setdefault("valid_session", None)   # sesi yang lolos validasi
    d.setdefault("valid_text", None)      # teks yang divalidasi (dikirim apa adanya ke ops)
    d.setdefault("ops_sent_session", None)
    d.setdefault("blocked_reported", False)
    d.setdefault("closed", False)          # True = sudah terkirim ke ops, stop sesi
    # --- field v2 (kontrak otomatis, tanpa approval manusia) ---
    d.setdefault("ready_session", None)
    d.setdefault("ready_text", None)
    d.setdefault("ready_hash", None)
    d.setdefault("sessions", {})          # per-sesi: snapshot, status, arsip
    d.setdefault("sent_keys", {})         # idempotency key -> state
    d.setdefault("delivery_failed", None)
    d.setdefault("final_incomplete_reported", False)
    d.setdefault("final_blocked_reported", False)
    # field lama DIPERTAHANKAN (jangan dihapus): approved_*/valid_* adalah
    # riwayat; workflow v2 tidak lagi membacanya sebagai gerbang.
    d.setdefault("approved_by", None)
    d.setdefault("approved_at", None)
    return d


def save_state(part, d):
    os.makedirs(STATE_DIR, exist_ok=True)
    p = _state_path(part)
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
    os.replace(tmp, p)


class locked_state:
    """Kunci state per bagian supaya tick yang berbarengan tidak saling menimpa."""

    def __init__(self, part):
        self.part = part

    def __enter__(self):
        os.makedirs(STATE_DIR, exist_ok=True)
        self.lf = open(os.path.join(STATE_DIR, f"{self.part.lower()}.lock"), "w")
        fcntl.flock(self.lf, fcntl.LOCK_EX)
        self.d = load_state(self.part)
        return self.d

    def __exit__(self, *a):
        save_state(self.part, self.d)
        fcntl.flock(self.lf, fcntl.LOCK_UN)
        self.lf.close()
        return False


# ------------------------------------------------------------------ kirim WA
def _bridge_token():
    """Token bridge dibaca saat runtime; tidak pernah ditulis ke disk/source."""
    tok = os.environ.get("HERMES_WHATSAPP_BRIDGE_TOKEN")
    if tok:
        return tok
    try:
        out = subprocess.run(["ss", "-ltnp"], capture_output=True, text=True,
                             timeout=15).stdout
        for line in out.splitlines():
            if ":3000" not in line:
                continue
            m = re.search(r"pid=(\d+)", line)
            if not m:
                continue
            env = open(f"/proc/{m.group(1)}/environ", "rb").read().split(b"\0")
            for kv in env:
                if kv.startswith(b"HERMES_WHATSAPP_BRIDGE_TOKEN="):
                    return kv.split(b"=", 1)[1].decode()
    except Exception:
        pass
    return None


def send_wa(chat_id, text):
    if SENT_LOG:
        who = {TRIAL: "TRIAL", OPS: "OPS", STATUS: "STATUS"}.get(chat_id, chat_id)
        with open(SENT_LOG, "a", encoding="utf-8") as f:
            f.write(f"{who}|{len(text)}\n")
        return True, '{"uji":1}'
    tok = _bridge_token()
    if not tok:
        return False, "token bridge tidak terbaca"
    body = json.dumps({"chatId": chat_id, "message": text}).encode()
    req = urllib.request.Request(
        BRIDGE + "/send", data=body, method="POST",
        headers={"Content-Type": "application/json",
                 "Authorization": "Bearer " + tok})
    try:
        res = json.load(urllib.request.urlopen(req, timeout=180))
        return bool(res.get("success")), json.dumps(res.get("messageIds") or res)
    except Exception as e:
        return False, f"{type(e).__name__}: {e}"


def notify_status(text):
    """Semua status/kendala -> Karina Chat Bot, bukan ke grup laporan."""
    ok, info = send_wa(STATUS, text)
    if not ok:
        print(f"[status-gagal] {info}", file=sys.stderr)
    return ok


# ------------------------------------------------------------------ validasi
def _units(s):
    return len(s.encode("utf-16-le")) // 2


def _num(s):
    """Parse angka gaya Indonesia: '1.091' -> 1091, '10,5' -> 10.5, '6,21' -> 6.21."""
    s = s.strip().replace("*", "").replace("−", "-").replace("+", "")
    if not s or s.lower() in ("n/a", "-"):
        return None
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    else:
        s = s.replace(".", "")
    try:
        return float(s)
    except ValueError:
        return None


ROW_RE = re.compile(
    r"^▪\s*(?P<lab>[^:]+?):?\s*(?P<act>[-\d.,]+|n/a)\s*/\s*(?P<plan>[-\d.,]+|n/a)"
    r"(?:\s*·\s*(?P<pct>[-\d.,]+%|n/a))?")

CG_BLOCKS = ["1. Coal Getting Daily", "2. Coal Getting MTD", "3. Coal Getting YTD",
             "4. Coal Hauling Daily", "5. Coal Hauling BinSua MTD",
             "6. Coal Barging Daily", "7. Coal Barging MTD"]
# CS dikirim sebagai laporan terpisah -> penomoran 1..5 (bukan 2..6).
CS_BLOCKS = ["BAGIAN 1 · OUTLOOK COAL GETTING", "BAGIAN 2 · OUTLOOK BARGING/SHIPMENT",
             "BAGIAN 3 · OUTLOOK STOCK", "BAGIAN 4 · ISSUE",
             "BAGIAN 5 · CRITICAL ACTIVITY"]

NA_NOTE = ("_n/a", "belum disynk", "n/a =", "belum tersedia", "tidak tersedia",
           "tidak terbaca", "tanpa pit rom")


def _common_checks(text, errors):
    if _units(text) > MAX_UNIT:
        errors.append(f"panjang {_units(text)} unit > {MAX_UNIT} (lebih dari 1 pesan)")
    if "📊 *Monitoring Coal Supply Chain 2026" not in text:
        errors.append("judul laporan tidak ada")
    if "🗓️ _Aktual s.d." not in text:
        errors.append("baris tanggal 'Aktual s.d.' tidak ada")
    if "🔗 Dashboard:" not in text:
        errors.append("baris Dashboard tidak ada")
    if "📁 _Sumber:" not in text:
        errors.append("baris Sumber tidak ada")
    if "R3MMP" not in text:
        errors.append("penanda sumber plan R3MMP tidak ada")
    low = text.lower()
    if "n/a" in low and not any(k in low for k in NA_NOTE):
        errors.append("ada nilai n/a tanpa keterangan")


def _check_rows(text, errors, part):
    """Cek setiap baris 'act/plan · pct': persen harus cocok dengan pembagian.

    Toleransi HARUS memperhitungkan pembulatan tampilan: act & plan dicetak
    dengan presisi terbatas (1 desimal untuk kton harian, 0 desimal untuk MTD),
    jadi pct sah bisa menyimpang beberapa persen. Contoh nyata: act 27,15 dan
    plan 7,34 dicetak "27,2/7,3 · 370%" — hitung ulang dari angka cetak
    memberi 373%, padahal 370% yang benar. Karena itu toleransi dihitung
    adaptif dari setengah unit tampilan terkecil, bukan angka mati.
    """
    bad = 0
    rows = 0
    for raw in text.splitlines():
        line = raw.strip()
        if not line.startswith("▪"):
            continue
        m = ROW_RE.match(line.replace("*", ""))
        if not m:
            continue
        rows += 1
        act_s, plan_s = m["act"].strip(), m["plan"].strip()
        act, plan = _num(act_s), _num(plan_s)
        pct_s = (m["pct"] or "").strip()
        if not pct_s or pct_s.lower() == "n/a":
            continue
        pct = _num(pct_s.replace("%", ""))
        if act is None or plan is None or pct is None or plan == 0 or act == 0:
            continue
        calc = act / plan * 100.0
        # setengah unit terkecil dari presisi yang tercetak
        dec_a = len(act_s.split(",")[1]) if "," in act_s else 0
        dec_p = len(plan_s.split(",")[1]) if "," in plan_s else 0
        ha = 0.5 * 10 ** (-dec_a)
        hp = 0.5 * 10 ** (-dec_p)
        # Toleransi harus mengikuti perambatan galat pembulatan TAMPILAN:
        # angka yang tercetak bisa jauh lebih kasar dari nilai aslinya
        # (mis. 7,2/3,5 = 205% tercetak "7/4" -> hitung 175%). Selisih itu
        # artefak pembulatan, bukan salah hitung. Rumus: pct*(ha/act+hp/plan).
        tol = calc * (ha / max(abs(act), 1e-9) + hp / max(abs(plan), 1e-9))
        tol = max(tol, 1.5)
        if abs(calc - pct) > tol:
            bad += 1
            if bad <= 3:
                errors.append(f"achievement tidak cocok: '{line[:60]}' "
                              f"tertulis {pct:.0f}%, hitung {calc:.0f}% "
                              f"(toleransi ±{tol:.0f}%)")
        if pct > 1000:
            errors.append(f"achievement tidak wajar {pct:.0f}%: '{line[:50]}' "
                          f"(curiga plan salah baris)")
    if rows == 0:
        errors.append("tidak ada baris data '▪' sama sekali")
    return rows


def validate_cg(text):
    errors = []
    if not text or not text.strip():
        return False, ["output kosong"]
    _common_checks(text, errors)
    for b in CG_BLOCKS:
        if b not in text:
            errors.append(f"blok hilang: {b}")
    n_total = text.count("*Total")
    if n_total < len(CG_BLOCKS):
        errors.append(f"baris Total hanya {n_total}, harus {len(CG_BLOCKS)}")
    _check_rows(text, errors, "CG")
    # YTD harus menyebut dasarnya Pit to CPP + ROM to CPP (metode terverifikasi)
    if "3. Coal Getting YTD" in text:
        seg = text.split("3. Coal Getting YTD", 1)[1].split("4. Coal Hauling", 1)[0]
        if "R3MMP" not in seg:
            errors.append("blok YTD tidak menyebut sumber plan R3MMP")
    return (not errors), errors


def validate_cs(text):
    errors = []
    if not text or not text.strip():
        return False, ["output kosong"]
    _common_checks(text, errors)
    for b in CS_BLOCKS:
        if b not in text:
            errors.append(f"bagian hilang: {b}")
    for need in ("*Total", "▪"):
        if need not in text:
            errors.append(f"isi laporan tidak ada ('{need}')")
    # Bagian 1,2,3 (Outlook CG / Barging / Stock) wajib punya baris Total
    for sec, nxt in (("BAGIAN 1", "BAGIAN 2"), ("BAGIAN 2", "BAGIAN 3"),
                     ("BAGIAN 3", "BAGIAN 4")):
        if sec in text:
            seg = text.split(sec, 1)[1].split(nxt, 1)[0]
            if "Total" not in seg:
                errors.append(f"{sec} tidak punya baris Total")
    # CS tidak boleh memakai penomoran gabungan lama
    if "BAGIAN 6" in text:
        errors.append("CS masih memakai penomoran gabungan (BAGIAN 6)")
    _check_rows(text, errors, "CS")
    return (not errors), errors


VALIDATORS = {"CG": validate_cg, "CS": validate_cs}


# ------------------------------------------------------------------ generator
def generate(part, attempts=2, tasks=None, clickup_err=None):
    """Generate teks bagian; coba ulang kalau generator error/kosong.

    ClickUp diambil lewat fetch_clickup_robust() (retry + cache TTL), sama
    seperti gate, supaya Bagian 6 dan penilaian kelengkapan memakai data yang
    SAMA — bukan dua pengambilan terpisah yang bisa berbeda hasil.
    """
    import scm_supply_chain_report as R
    last = ""
    for i in range(attempts):
        try:
            book = R.load_book()
            _t, _e = (tasks, clickup_err) if tasks is not None \
                else fetch_clickup_robust()
            txt = R.build_part(book, _t or [], now_wita(), part, clickup_err=_e)
            if txt and txt.strip():
                return txt, None
            last = "output kosong"
        except Exception as e:
            last = f"{type(e).__name__}: {e}"
        if i + 1 < attempts:
            import time
            time.sleep(5)
    return None, last


def na_findings(part):
    """Temuan n/a untuk bagian ini, dibaca dari modul laporan setelah build.

    Aturan user (30 Nov 2026): setiap n/a = data belum lengkap. n/a TIDAK boleh
    dianggap 0 dan tidak boleh diabaikan. Ada n/a -> status INCOMPLETE DATA dan
    laporan TIDAK boleh dikirim ke Mining Operations Kemilau.
    """
    import scm_supply_chain_report as R
    finds = list(getattr(R, "LAST_NA_FINDINGS", []) or [])
    # Semua temuan n/a berlaku untuk kedua bagian: CG memuat blok 1..7,
    # CS memuat Outlook/Stock. Jangan disaring agar n/a tidak lolos diam-diam.
    return finds


def na_report(part, findings):
    """Ringkas n/a per blok + sumber, supaya bisa diperiksa."""
    if not findings:
        return ""
    per = {}
    for f in findings:
        per.setdefault(f["blok"], {}).setdefault(f["sumber"], set()).add(
            f"{f['site']} ({f['field']})")
    out = []
    for blok in sorted(per):
        out.append(f"▪ *{blok}*")
        for sumber, items in per[blok].items():
            out.append(f"   {', '.join(sorted(items))}")
            out.append(f"   _sumber: {sumber}_")
    return "\n".join(out)


# ------------------------------------------------------------------ peran
#
# KONTRAK v2 (instruksi user 30 Nov 2026) — APPROVAL MANUSIA DIHAPUS.
#
# Gerbang pengiriman sekarang adalah KELENGKAPAN DATA, bukan reviewer:
#
#   Trial : SETIAP sesi selalu mengirim ke Trial Karina sesuai jadwal, apa pun
#           status datanya. Status = INCOMPLETE DATA / READY TO SEND.
#   Ops   : hanya mengirim bila data sesi itu LENGKAP dan pengiriman Trial sesi
#           tersebut BERHASIL. Tidak menunggu approval/response manusia.
#           Sukses -> CLOSED -> sesi berikutnya berhenti.
#           Gagal  -> DELIVERY FAILED -> TIDAK closed.
#
# Status yang dipakai (user §8):
#   INCOMPLETE DATA · READY TO SEND · CLOSED · DELIVERY FAILED
# `WAITING FOR VALIDATION` dan `VALID` TIDAK dipakai lagi sebagai gerbang.
#
# Idempotency: setiap kiriman memakai kunci
#   scm-<part>-<tanggal>-<role>-s<sesi>
# dan dicatat di state SEBELUM kirim (intent) lalu ditandai hasilnya. Kalau
# status tidak pasti (mis. proses mati setelah kirim), kunci mencegah kirim
# ulang otomatis; pemeriksaan bukti dilakukan manual lewat scm_approve status.

STATUS_INCOMPLETE = "INCOMPLETE DATA"
STATUS_READY = "READY TO SEND"
STATUS_CLOSED = "CLOSED"
STATUS_FAILED = "DELIVERY FAILED"


def _daftar_kurang(part, res, finds):
    """Daftar ringkas apa yang belum ada, untuk baris status di Grup Uji.

    Diambil dari temuan n/a SITE-level lebih dulu (paling berguna bagi tim uji:
    "SMO belum kirim"), karena ringkasan gate bisa berbunyi "cek 2 gagal" yang
    tidak memberi tahu SITE mana. Kalau tidak ada n/a sama sekali, jatuh ke
    ringkasan gate.
    """
    out = []
    for f in finds or []:
        site = f.get("site")
        blok = (f.get("blok") or "").split(".")[0]
        alasan = f.get("alasan") or ""
        if f.get("field") == "plan":
            continue                      # plan kosong bukan urusan data site
        # Grup Uji butuh jejak yang bisa ditelusuri: tanggal dan alamat sel.
        # Grup Utama tidak pernah memakai fungsi ini (lihat _catatan_awam).
        _sel = f.get("sel")
        if _sel and _sel not in alasan:
            _hari = f.get("day")
            _ket = f" {_hari}" if _hari else ""
            alasan = f"{alasan}; sel {_sel}{_ket}".rstrip()
        _t = f"{site} ({alasan})" if site else alasan
        if blok:
            _t = f"{_t} [blok {blok}]"
        if _t not in out:
            out.append(_t)
    if not out:
        for x in (res or {}).get("ringkas") or []:
            x = str(x).strip()
            if x and x not in out:
                out.append(x)
    return out[:6]


_NAMA_BULAN = ("Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
              "Jul", "Agu", "Sep", "Okt", "Nov", "Des")


def _bln(mm):
    """'12' -> 'Des'. Dipakai catatan awam: 'terakhir 2 Des', bukan '2026-12-02'."""
    try:
        i = int(mm)
        return _NAMA_BULAN[i - 1] if 1 <= i <= 12 else str(mm)
    except Exception:
        return str(mm)


def _alamat_sel(part, finds):
    """Peta site -> referensi sel Sheet, untuk ditempel di baris "Kurang".

    User 8 Des 2026 meminta perbedaan Sheet vs OPTA ditulis lengkap dengan
    alamat selnya ("BMO3 barging 6 Des: OPTA 0 != Sheet 1.881 (sel BL67)")
    supaya orang bisa membuka Sheet dan memeriksa sendiri, bukan menebak.
    """
    out = {}
    try:
        import scm_audit_fix as F
        import scm_supply_chain_report as R
    except Exception:
        return out
    for f in finds or []:
        sel = f.get("sel") or f.get("cell")
        if sel and f.get("site"):
            out.setdefault(f["site"], sel)
    return out


def _catatan_awam(part, res, finds, rinci=False):
    """Satu baris catatan penutup, dua tingkat kedalaman.

    rinci=False -> untuk GRUP UTAMA: bahasa awam, TANPA alamat sel dan TANPA
        angka pembanding. Pembaca di sini pengawas produksi; angka Sheet vs
        sumber hanya membingungkan mereka dan bisa disalahartikan sebagai
        angka resmi. Contoh:
          "ℹ️ Sebagian data belum masuk: BMO3 (sedang diverifikasi),
           GMO (belum dikirim site)."
    rinci=True -> untuk GRUP UJI: boleh menyebut alamat sel dan kedua angka,
        karena tim uji yang menelusuri ke Sheet butuh ("BMO3 barging 6 Des:
        OPTA 0 != Sheet 1.881 (sel BS31)").

    Format angka SELALU Indonesia (titik ribuan, koma desimal).
    """
    potong = []
    for f in finds or []:
        if f.get("field") == "plan":
            continue
        site = f.get("site")
        alasan = (f.get("alasan") or "").strip()
        if not site or not alasan:
            continue
        alasan = re.sub(r"\s*\[blok[^\]]*\]", "", alasan)
        alasan = re.sub(r"^cek\s*\d+[^:]*:\s*", "", alasan, flags=re.I)
        _low = alasan.lower()
        if "opta 0" in _low and "sheet" in _low:
            # Selisih sumber vs Sheet: dua angka + alamat sel.
            _m = re.search(r"sheet\s*([\d,\.]+)", alasan)
            _sel = f.get("sel")
            _angka = _m.group(1) if _m else None
            _hari = f.get("day")
            _ket = ""
            if _hari:
                try:
                    _d = _hari[8:10].lstrip("0")
                    _ket = f" {_d} {_bln(_hari[5:7])}"
                except Exception:
                    _ket = ""
            if rinci:
                _t = f"{site}{_ket}: sumber 0 != Sheet {_angka}"
                _t += f" (sel {_sel})" if _sel else ""
            else:
                _t = f"{site} (sedang diverifikasi)"
        elif "belum dikirim site" in _low or "belum dikirim ke opta" in _low:
            _t = (f"{site} (belum dikirim site)" if rinci
                  else f"{site} (data site belum masuk)")
        elif "sync terakhir" in _low:
            _m2 = re.search(r"sync terakhir (\d{4})-(\d{2})-(\d{2})", alasan)
            if _m2:
                _tgl = f"terakhir {int(_m2.group(3))} {_bln(_m2.group(2))}"
                _t = f"{site} ({_tgl})"
            else:
                _t = f"{site} (data belum diperbarui)"
        elif "tidak wajar" in _low:
            _t = (f"{site} (angka sumber tidak wajar, perlu cek manual)" if rinci
                  else f"{site} (sedang diverifikasi)")
        elif "menunggu sync" in _low:
            _t = f"{site} (menunggu data masuk)"
        else:
            if rinci:
                _sisa = re.sub(r"\b(blok|kode|cek)\b\s*[0-9a-z]*", "",
                               alasan, flags=re.I).strip(" ;,.:")
                _t = f"{site} ({_sisa or 'data belum masuk'})"
            else:
                _t = f"{site} (data belum masuk)"
        if _t not in potong:
            potong.append(_t)
    if not potong:
        n = (res or {}).get("n_gagal")
        tot = (res or {}).get("n_total")
        if n and rinci:
            return (f"ℹ️ Sebagian data belum masuk: {n} dari {tot} "
                    f"pemeriksaan belum lolos, laporan dikirim apa adanya.")
        return "ℹ️ Sebagian data belum masuk; laporan dikirim apa adanya."
    if len(potong) > 4:
        potong = potong[:4] + [f"dan {len(potong) - 4} lainnya"]
    return "ℹ️ Sebagian data belum masuk: " + ", ".join(potong) + "."


def _baris_status(part, role, session, complete, res, finds):
    """Satu baris status di kaki pesan Grup Uji (atau None untuk Grup Utama).

    Tiga bentuk, sesuai kontrak:
      trial + lengkap    -> "✅ Data lengkap: akan diteruskan ke Mining
                            Operations pukul HH:MM"
      trial + tidak      -> "⚠️ Data belum lengkap: TIDAK diteruskan ...
                            Kurang: <daftar>"
      ops   + tidak      -> "⚠️ Slot Mining Operations HH:MM dilewati, data
                            belum lengkap. Kurang: <daftar>"
      ops   + lengkap    -> None (Grup Utama tidak boleh melihat catatan uji)
    """
    jam_ops = _hhmm(_jam_slot(part, ROLE_OPS, session))
    kurang = _daftar_kurang(part, res, finds)

    if role == ROLE_OPS:
        if complete:
            return None
        _k = "; ".join(kurang) if kurang else "tidak dirinci"
        return (f"⚠️ Slot Mining Operations {jam_ops} dilewati, data belum "
                f"lengkap. Kurang: {_k}")

    if complete:
        return (f"✅ Data lengkap: akan diteruskan ke Mining Operations "
                f"pukul {jam_ops}")
    _k = "; ".join(kurang) if kurang else "tidak dirinci"
    return (f"⚠️ Data belum lengkap: TIDAK diteruskan ke Mining Operations. "
            f"Kurang: {_k}")


def _dengan_status(text, baris):
    """Tempelkan baris status di akhir pesan, tetap di bawah batas 1 pesan.

    Kalau pesan + baris melebihi MAX_UNIT, potong pesan dasarnya (bukan baris
    status) supaya pembaca selalu melihat statusnya. Baris status adalah bagian
    yang paling menentukan tindakan tim uji, jadi tidak boleh jadi yang hilang.
    """
    if not baris:
        return text
    if len(text) + 2 + len(baris) <= MAX_UNIT:
        return f"{text}\n\n{baris}"
    _sisa = MAX_UNIT - len(baris) - 4
    return f"{text[:_sisa].rstrip()}\n\n{baris}"



def _idem_key(part, date_str, role, session):
    return f"scm-{part.lower()}-{date_str}-{role}-s{session}"


def _archive_v2(part, session, kind, text, date_str):
    """Arsip per sesi, terpisah per bagian + sesi + peran. Tidak menimpa."""
    d = os.path.join(STATE_DIR, "arsip", date_str)
    os.makedirs(d, exist_ok=True)
    n = 1
    while True:
        p = os.path.join(d, f"{part.lower()}_s{session}_{kind}_"
                            f"{now_wita().strftime('%H%M%S')}_{n}.txt")
        if not os.path.exists(p):
            break
        n += 1
    with open(p, "w", encoding="utf-8") as f:
        f.write(text)
    return p


# Cache ClickUp per proses. Satu sesi cron hanya perlu satu pengambilan (~30
# detik); penilaian ulang di run_ops dan generate() memakai hasil yang sama.
_CU_CACHE = {"t": 0.0, "tasks": None, "err": None}
_CU_TTL = 180.0


def _mulai_rawlog(part, peran, session):
    """Aktifkan penangkap hasil mentah bila SCM_RAWLOG diset.

    Return path tujuan atau None (penangkap tidak aktif). Default MATI: tanpa
    SCM_RAWLOG, produksi berjalan persis seperti sebelumnya dan tidak menulis
    berkas tambahan.

    Kenapa di sini dan bukan di dalam generator: yang perlu disimpan adalah
    "apa yang benar-benar dipakai laporan INI", dan satu laporan = satu
    pemanggilan generate() di satu slot. Menaruhnya di run_trial/run_ops
    membuat satu berkas = satu kiriman, tanpa perlu menebak dari jam.
    """
    if not os.environ.get("SCM_RAWLOG"):
        return None
    try:
        import scm_rawlog as _RL
        import scm_opta_plan as _O
        import scm_supply_chain_report as _R
        _RL.pasang(_R, _O)
        _tgl = today_str()
        _dir = os.environ.get("SCM_RAWLOG") or "/root/.hermes/state/scm_raw"
        _path = os.path.join(_dir, f"{_tgl}_{part.lower()}_{peran}_s{session}.json")
        _RL.mulai(_path)
        _RL._meta = {"part": part, "peran": peran, "session": session,
                     "tanggal_laporan": _tgl,
                     "jam_jalan_wita": now_wita().strftime("%Y-%m-%d %H:%M:%S")}
        _bersih_rawlog(_dir)
        return _path
    except Exception as e:
        print(f"# rawlog tidak aktif: {e}", file=sys.stderr)
        return None


def _bersih_rawlog(direktori, simpan_hari=None):
    """Buang berkas rawlog lebih tua dari N hari (default 7).

    Satu set bisa 1,2 MB; 20 slot/hari = ~24 MB/hari. Tanpa retensi disk VPS
    penuh dalam sebulan, dan yang paling parah: kegagalan tulis rawlog tidak
    terlihat sampai cron gagal. Hapus hanya berkas *.json yang namanya berpola
    tanggal kita sendiri, supaya tidak menyentuh apa pun yang bukan miliknya.
    """
    try:
        import time as _t
        _n = int(os.environ.get("SCM_RAWLOG_SIMPAN_HARI") or simpan_hari or 7)
        _batas = _t.time() - _n * 86400
        _pola = re.compile(r"^\d{4}-\d{2}-\d{2}_.+\.json$")
        for _f in os.listdir(direktori):
            if not _pola.match(_f):
                continue
            _p = os.path.join(direktori, _f)
            try:
                if os.path.isfile(_p) and os.path.getmtime(_p) < _batas:
                    os.remove(_p)
            except Exception:
                continue
    except Exception:
        pass


def _simpan_rawlog(path):
    """Tutup penangkap dan tulis berkasnya. Tidak pernah melempar exception."""
    if not path:
        return
    try:
        import scm_rawlog as _RL
        import scm_supply_chain_report as _R
        _RL.catat_k1(getattr(_R, "_LAST_K1", None))
        _h = _RL.simpan(getattr(_RL, "_meta", {}))
        if _h:
            print(f"# rawlog {_h['n_sql']} SQL + {_h['n_clickup']} ClickUp"
                  f" -> {_h['path']}", file=sys.stderr)
    except Exception as e:
        print(f"# rawlog gagal simpan: {e}", file=sys.stderr)


def fetch_clickup_robust(attempts=3, delay=3.0, use_cache=True):
    """Ambil ClickUp dengan retry; kembalikan (rows, err).

    Kontrak:
      - `err` None  -> berhasil. `rows` minimal 1 task VALID (bukan _err).
      - `err` isi   -> gagal setelah retry. `rows` = [] (JANGAN dibiarkan
                       berisi baris _err, karena jumlah baris _err membuat gate
                       mengira ada data dan cek 6 lolos palsu).
      - `rows` benar-benar kosong (0 task dari API yang sehat) -> err None,
        rows [] -> gate bisa membedakan "API sehat tapi tidak ada task".

    Hasil disimpan `_CU_TTL` detik supaya generator dan gate memakai data yang
    SAMA tanpa memanggil API dua kali (~30 detik per panggilan).
    """
    import time
    import scm_supply_chain_report as R
    if use_cache and _CU_CACHE["tasks"] is not None or (
            use_cache and _CU_CACHE["err"]):
        if (time.time() - _CU_CACHE["t"]) < _CU_TTL:
            return _CU_CACHE["tasks"] or [], _CU_CACHE["err"]
    last = None
    for i in range(attempts):
        try:
            rows = R.fetch_clickup() or []
            valid = [r for r in rows if not r.get("_err")]
            if valid:
                _CU_CACHE.update(t=time.time(), tasks=valid, err=None)
                return valid, None
            # Semua baris _err: kumpulkan alasannya, coba lagi.
            last = ("; ".join(str(r["_err"]) for r in rows[:3]) if rows
                    else "0 task dari API")
        except Exception as e:
            last = f"{type(e).__name__}: {e}"
        if i + 1 < attempts:
            time.sleep(delay)
    out = (last or "tidak ada task setelah beberapa percobaan")
    _CU_CACHE.update(t=time.time(), tasks=[], err=out)
    return [], out


def _snapshot_for(part, text=None, tasks=None, cerr=None):
    """Bangun snapshot data + temuan n/a + jumlah ClickUp.

    `tasks`/`cerr` boleh diteruskan pemanggil supaya ClickUp diambil SEKALI dan
    hasil yang sama dipakai generator maupun gate. Kalau tidak diberikan,
    ambil sendiri dengan retry.
    """
    import scm_completeness as C
    import scm_snapshot as S
    import scm_supply_chain_report as R

    book = R.load_book()
    # ClickUp: sama-sama lewat fetch_clickup_robust() (cache TTL), jadi gate dan
    # generator membaca data yang SAMA. Kalau belum ada, ambil dengan retry.
    if tasks is None and cerr is None:
        tasks, cerr = fetch_clickup_robust()
    # A WAJIB memakai definisi yang SAMA dengan generator (R.resolve_A), bukan
    # cg_last. Dulu gate memakai cg_last sementara generator memakai H-1, jadi
    # cek 4 membandingkan dua tanggal berbeda dan SELALU gagal saat sheet
    # tertinggal — alarm palsu yang membuat alarm sungguhan ikut diabaikan.
    try:
        A = R.resolve_A(book).isoformat()
    except Exception:
        A = getattr(book, "cg_last", None) or today_str()
    snap = S.snapshot(book, A, clickup_rows=tasks, clickup_err=cerr, part=part)
    return book, A, snap, (len(tasks) if tasks else 0), cerr


def run_trial(part, session):
    """Jam Grup Uji: SELALU kirim ke Trial Karina, kecuali harian sudah tutup.

    Aturan final 8 Des 2026:
      - Bila Grup Utama SUDAH menerima pesan bagian ini hari ini -> BERHENTI
        total (tidak ke Grup Uji juga), karena laporan hari itu sudah final.
      - Sesi 1-4: selalu kirim + baris status ✅/⚠️.
      - Sesi 5: selalu kirim + baris status; slot-nya nanti mengirim apa adanya.
    """
    # --- gerbang harian: sudah final hari ini? -----------------------------
    # Diperiksa SEBELUM menarik data supaya tidak membakar kuota Sheet/OPTA
    # untuk laporan yang tidak akan dikirim ke mana pun.
    with locked_state(part) as _st:
        if sudah_terkirim_utama(_st):
            _ke = _st.get("ops_sent_session")
            _jam = _hhmm(_jam_slot(part, ROLE_OPS, _ke)) if _ke else "?"
            # JANGAN membuka locked_state lagi di dalam blok ini: flock
            # eksklusif pada file yang sama di proses yang sama akan
            # menggantung selamanya. Tulis langsung ke dict yang sudah dikunci.
            _st["hist"].append({"t": now_wita().strftime("%H:%M"),
                                "date": today_str(), "part": part,
                                "s": session, "skip": "utama_sudah_terkirim",
                                "oleh_slot_sesi": _ke})
            _pesan = (f"⏭️ *SCM {part} — sesi {session} dilewati*\n"
                      f"_Grup Utama sudah menerima laporan hari ini (slot "
                      f"{_jam}, sesi {_ke}). Semua sesi berikutnya berhenti "
                      f"sampai besok._")
        else:
            _pesan = None
    if _pesan:
        notify_status(_pesan)
        return 0

    # ClickUp diambil SEKALI di sini (dengan retry + cache TTL). `generate()`
    # dan `_snapshot_for()` sama-sama memakai fetch_clickup_robust(), jadi
    # keduanya menerima data yang SAMA (panggilan kedua kena cache, bukan API).
    # Penangkap hasil mentah DIPASANG SEBELUM pengambilan pertama. Kalau
    # dipasang sesudah, ClickUp sudah masuk cache dan `fetch_clickup` tidak
    # dipanggil lagi -> payload-nya hilang dari berkas tanpa error apa pun.
    _raw = _mulai_rawlog(part, "trial", session)
    fetch_clickup_robust()
    text, err = generate(part)
    _simpan_rawlog(_raw)
    if text is None:
        # Penarikan data gagal -> WAJIB ada pemberitahuan ke Grup Uji.
        _msg = (f"⚠️ *SCM {part} — sesi "
                f"{_hhmm(_jam_slot(part, ROLE_TRIAL, session))} gagal menyusun "
                f"laporan*\n_Error:_ {err}\n"
                f"Slot Mining Operations "
                f"{_hhmm(_jam_slot(part, ROLE_OPS, session))} tidak akan dikirimi.")
        send_wa(TRIAL, _msg)
        notify_status(_msg)
        return 1

    # validasi teknis (bentuk pesan) — perbaiki sekali kalau gagal
    ok, errors = VALIDATORS[part](text)
    if not ok:
        text2, err2 = generate(part, attempts=1)
        if text2:
            ok2, errors2 = VALIDATORS[part](text2)
            if ok2:
                text, ok, errors = text2, True, []

    # --- kelengkapan data (dasar baris status & gerbang ke Kemilau) ---
    try:
        book, A, snap, cup, cerr = _snapshot_for(part, text)
        finds = na_findings(part)
        res = __import__("scm_completeness").asses(
            part, text, finds, snap, book, A, cup, cerr,
            today=now_wita())
    except Exception as e:
        # gagal menilai = TIDAK lengkap (fail closed)
        snap, res, A = {"tersedia": False, "alasan": str(e)}, {
            "complete": False, "n_gagal": 1, "n_total": 1, "n_lolos": 0,
            "ringkas": [f"penilaian kelengkapan gagal: {e}"],
            "checks": []}, None
        finds = []

    # Sesi 5 memakai baris penutup netral: laporan memang akan dikirim apa
    # adanya di slotnya, jadi tidak ada gunanya menjanjikan/menahan.
    if session == SESI_TERAKHIR:
        _baris = ("✅ Sesi terakhir: laporan akan dikirim apa adanya."
                  if res["complete"] else
                  "ℹ️ Sesi terakhir: laporan akan dikirim apa adanya "
                  "(data belum lengkap — hanya catatan, bukan penahan kirim).")
    else:
        _baris = _baris_status(part, ROLE_TRIAL, session, res["complete"],
                               res, finds)
    _teks_uji = _dengan_status(text, _baris)

    key = _idem_key(part, today_str(), "trial", session)
    with locked_state(part) as st:
        # Balapan: sesi lain bisa menutup harian saat kita sedang menarik data.
        # Periksa ULANG di dalam kunci sebelum menulis.
        if sudah_terkirim_utama(st):
            return 0
        if session in st.get("trial_sent", []):
            return 0
        if key in st.get("sent_keys", {}):
            return 0
        st.setdefault("sent_keys", {})[key] = {"state": "intent",
                                               "t": now_wita().strftime("%H:%M")}
        sent_ok, info = send_wa(TRIAL, _teks_uji)
        if not sent_ok:
            st["sent_keys"][key] = {"state": "failed", "err": info,
                                    "t": now_wita().strftime("%H:%M")}
            notify_status(f"🚨 *SCM {part} — gagal kirim ke Trial Karina* "
                          f"(Sesi {session})\n_{info}_\n"
                          f"➡️ Slot Mining Operations sesi ini dilewati.")
            return 1
        st["sent_keys"][key] = {"state": "sent", "mid": info,
                                "t": now_wita().strftime("%H:%M")}
        st["trial_sent"].append(session)
        arsip = _archive_v2(part, session, "trial", _teks_uji, today_str())

        status = STATUS_READY if res["complete"] else STATUS_INCOMPLETE
        # snapshot disimpan per sesi -> bisa diaudit & dibandingkan antar sesi
        st["sessions"] = st.get("sessions", {})
        st["sessions"][str(session)] = {
            "session_id": f"{part}-{today_str()}-s{session}",
            "trial_at": now_wita().strftime("%H:%M"),
            "trial_mid": info,
            "status": status,
            "complete": res["complete"],
            "n_gagal": res["n_gagal"],
            "ringkas": res["ringkas"][:8],
            "checks": res["checks"],
            "snapshot_hash": snap.get("hash"),
            "snapshot_alasan": snap.get("alasan"),
            "snapshot_tertinggal": snap.get("site_tertinggal"),
            "ditutup_koreksi": snap.get("ditutup_koreksi"),
            "proyeksi_basis_lama": snap.get("proyeksi_basis_lama"),
            "cpP_statis": snap.get("cpP_statis"),
            "arsip": arsip,
            "hash": hashlib.sha256(_teks_uji.encode()).hexdigest(),
            "text": text,                 # teks DASAR (tanpa baris status)
        }
        # Tidak ada "ready_text" yang diwariskan ke sesi ops: setiap slot
        # menarik ulang data dan menyusun ulang pesan sendiri.
        st.pop("ready_session", None)
        st.pop("ready_text", None)
        st.pop("ready_hash", None)
        st["hist"].append({"t": now_wita().strftime("%H:%M"),
                           "date": today_str(), "part": part,
                           "s": session, "teknis_ok": ok, "n_err": len(errors),
                           "n_na": len(finds), "status": status,
                           "n_gagal": res["n_gagal"], "arsip": arsip})

    # --- laporan status ke kanal internal (bukan ke Trial/Kemilau) ---
    if res["complete"]:
        notify_status(
            f"✅ *SCM {part} — Sesi {session}: {STATUS_READY}*\n"
            f"_{res['n_lolos']} dari {res['n_total']} pemeriksaan LULUS._\n"
            f"Data s.d. *{A}* · snapshot `{snap.get('hash')}`\n"
            f"➡️ Slot {_hhmm(_jam_slot(part, ROLE_OPS, session))} menarik ulang "
            f"data dan menilai sendiri.")
    else:
        baris = "\n".join(f"• {x}" for x in res["ringkas"][:8])
        notify_status(
            f"🟠 *SCM {part} — Sesi {session}: {STATUS_INCOMPLETE}*\n"
            f"_Laporan tetap dikirim ke Trial Karina sesuai jadwal._\n"
            f"*Pemeriksaan yang gagal ({res['n_gagal']}/{res['n_total']}):*\n{baris}\n"
            f"➡️ Slot {_hhmm(_jam_slot(part, ROLE_OPS, session))} menilai ulang; "
            f"kalau tetap tidak lengkap, pesannya balik ke Grup Uji.")
    return 0


def run_ops(part, session):
    """Jam Grup Utama: tarik ULANG data, susun ULANG, nilai ULANG.

    Aturan final 8 Des 2026 (maks 1 pesan CG + 1 pesan CS per hari di Utama):
      sudah terkirim hari ini -> BERHENTI (tidak ke Utama, tidak ke Uji)
      terlambat > batas       -> jangan ke Utama; beri tahu Grup Uji
      lengkap                 -> Utama, lalu tandai "sudah terkirim"
      tidak lengkap, sesi 5   -> Utama APA ADANYA + 1 baris catatan awam
      tidak lengkap, sesi 1-4 -> "slot dilewati" ke Grup Uji
    Selalu paling banyak satu kiriman per slot, ke satu grup.
    """
    jam_ops = _hhmm(_jam_slot(part, ROLE_OPS, session))

    # --- gerbang harian + keterlambatan, SEBELUM menarik data --------------
    with locked_state(part) as _st:
        if sudah_terkirim_utama(_st):
            _ke = _st.get("ops_sent_session")
            _jam_ke = _hhmm(_jam_slot(part, ROLE_OPS, _ke)) if _ke else "?"
            # Tulis di dict yang sudah dikunci; jangan membuka lock kedua
            # (flock pada file sama = deadlock).
            _st["hist"].append({"t": now_wita().strftime("%H:%M"),
                                "date": today_str(), "part": part,
                                "ops": session,
                                "skip": "utama_sudah_terkirim",
                                "oleh_slot_sesi": _ke})
            _pesan_skip = (
                f"⏭️ *SCM {part} — slot {jam_ops} dilewati*\n"
                f"_Grup Utama sudah menerima laporan hari ini (slot {_jam_ke}, "
                f"sesi {_ke}). Tidak ada kiriman kedua._")
        else:
            _pesan_skip = None
    if _pesan_skip:
        notify_status(_pesan_skip)
        return 0

    _telat = menit_terlambat(part, ROLE_OPS, session)
    _batas = TERLAMBAT_SESI_5 if session == SESI_TERAKHIR else TERLAMBAT_SESI_1_4
    # Job terlambat tetap boleh menyusun pesan untuk Grup Uji (data 20 menit
    # lalu masih berguna sebagai informasi), tapi TIDAK untuk Grup Utama.
    _boleh_utama = _telat <= _batas

    _raw = _mulai_rawlog(part, "ops", session)
    fetch_clickup_robust()
    text, err = generate(part)
    _simpan_rawlog(_raw)
    if text is None:
        _msg = (f"⚠️ *SCM {part} — slot Mining Operations {jam_ops} gagal*\n"
                f"_Data tidak bisa ditarik: {err}_\n"
                f"Slot ini dilewati; tidak ada pesan ke Mining Operations.")
        with locked_state(part) as st:
            st["hist"].append({"t": now_wita().strftime("%H:%M"),
                               "date": today_str(), "part": part,
                               "ops": session, "gagal_tarik": str(err)})
        send_wa(TRIAL, _msg)
        notify_status(_msg)
        return 1

    ok, errors = VALIDATORS[part](text)
    if not ok:
        text2, _ = generate(part, attempts=1)
        if text2 and VALIDATORS[part](text2)[0]:
            text = text2

    try:
        book, A, snap, cup, cerr = _snapshot_for(part, text)
        finds = na_findings(part)
        res = __import__("scm_completeness").asses(
            part, text, finds, snap, book, A, cup, cerr,
            today=now_wita())
    except Exception as e:
        res = {"complete": False, "n_gagal": 1, "n_total": 1, "n_lolos": 0,
               "ringkas": [f"gagal menilai kelengkapan: {type(e).__name__}: {e}"],
               "checks": []}
        finds = []

    # ---------------------------------------------------------------- cabang
    if not _boleh_utama:
        # Terlambat: satu kiriman ke Grup Uji, Utama tidak disentuh.
        _teks = _dengan_status(
            text,
            f"⏱️ Job slot {jam_ops} terlambat {_telat} menit "
            f"(batas {_batas}): tidak diteruskan ke Mining Operations.")
        _tujuan, _kind = TRIAL, "ops_terlambat"
        _tandai_utama = False
    elif session == SESI_TERAKHIR:
        # Sesi terakhir: apa adanya ke Utama. Bila belum lengkap, SATU baris
        # catatan bahasa awam (tanpa kode cek / nomor blok internal).
        _catatan = (None if res.get("complete")
                    else _catatan_awam(part, res, finds))
        _teks = _dengan_status(text, _catatan)
        _tujuan, _kind = OPS, "ops"
        _tandai_utama = True
    elif res.get("complete"):
        _teks = text                      # Grup Utama: tanpa catatan internal
        _tujuan, _kind = OPS, "ops"
        _tandai_utama = True
    else:
        _teks = _dengan_status(
            text,
            _baris_status(part, ROLE_OPS, session, False, res, finds))
        _tujuan, _kind = TRIAL, "ops_dilewati"
        _tandai_utama = False

    key = _idem_key(part, today_str(), "ops", session)
    with locked_state(part) as st:
        # Periksa ULANG di dalam kunci: sesi lain bisa menutup harian saat kita
        # menarik data. Ini yang mencegah dua pesan ke Utama pada hari sama.
        if _tandai_utama and sudah_terkirim_utama(st):
            return 0
        _kst = (st.get("sent_keys") or {}).get(key)
        if _kst is not None and _kst.get("state") != "failed":
            return 0

        st.setdefault("sent_keys", {})[key] = {
            "state": "intent", "t": now_wita().strftime("%H:%M")}
        kirim_ok, info = send_wa(_tujuan, _teks)
        if not kirim_ok:
            st["sent_keys"][key] = {"state": "failed", "err": info,
                                    "t": now_wita().strftime("%H:%M")}
            st["delivery_failed"] = {"session": session, "err": info,
                                     "t": now_wita().strftime("%H:%M")}
            st["hist"].append({"t": now_wita().strftime("%H:%M"),
                               "date": today_str(), "part": part,
                               "ops": session, "fail": info})
            notify_status(
                f"🚨 *SCM {part} — {STATUS_FAILED}*\n"
                f"Gagal kirim slot {jam_ops} (Sesi {session}) ke "
                f"{'Mining Operations' if _tujuan == OPS else 'Grup Uji'}.\n"
                f"_{info}_")
            return 1

        st["sent_keys"][key] = {"state": "sent", "mid": info,
                                "t": now_wita().strftime("%H:%M")}
        arsip = _archive_v2(part, session, _kind, _teks, today_str())
        st["hist"].append({"t": now_wita().strftime("%H:%M"),
                           "date": today_str(), "part": part,
                           "ops": session, "mid": info,
                           "tujuan": "ops" if _tujuan == OPS else "trial",
                           "lengkap": bool(res.get("complete")),
                           "terlambat_menit": _telat,
                           "n_gagal": res.get("n_gagal"), "arsip": arsip})
        if _tandai_utama:
            # Penanda harian: dikunci di file state, tahan restart.
            st["ops_sent_session"] = session
            st["closed"] = True
            st["closed_at"] = now_wita().strftime("%Y-%m-%d %H:%M:%S")
            st.pop("delivery_failed", None)
            st["sessions"] = st.get("sessions", {})
            sess = st["sessions"].get(str(session)) or {}
            sess["ops_at"] = now_wita().strftime("%H:%M")
            sess["ops_mid"] = info
            sess["ops_arsip"] = arsip
            sess["status"] = STATUS_CLOSED
            sess["complete"] = bool(res.get("complete"))
            if session == SESI_TERAKHIR and not res.get("complete"):
                sess["dikirim_apa_adanya"] = True
            st["sessions"][str(session)] = sess

    # --- kabar internal ----------------------------------------------------
    if _tandai_utama:
        if res.get("complete"):
            notify_status(
                f"📤 *SCM {part} — {STATUS_CLOSED}*\n"
                f"Terkirim ke Mining Operations Kemilau slot {jam_ops} "
                f"(Sesi {session}), data ditarik ulang saat kirim.\n"
                f"_Laporan bagian ini sudah FINAL hari ini. Sesi berikutnya "
                f"berhenti sampai besok._")
        else:
            notify_status(
                f"📤 *SCM {part} — sesi 5 dikirim APA ADANYA ke Mining "
                f"Operations* (slot {jam_ops})\n"
                f"_Data belum lengkap ({res.get('n_gagal')}/"
                f"{res.get('n_total')} cek gagal), tapi sesi terakhir jadi tetap "
                f"dikirim dengan catatan awam._\n"
                f"_Laporan bagian ini FINAL hari ini; sesi berikutnya berhenti._")
    if _tujuan == TRIAL:
        if not _boleh_utama:
            notify_status(
                f"⏱️ *SCM {part} — slot {jam_ops} TERLAMBAT {_telat} menit*\n"
                f"_Dikirim ke Grup Uji, bukan Mining Operations._")
        else:
            notify_status(
                f"🟠 *SCM {part} — slot {jam_ops} DILEWATI* (Sesi {session})\n"
                f"_Data belum lengkap; pesan dikirim ke Grup Uji._\n"
                f"Gagal {res.get('n_gagal')}/{res.get('n_total')}: "
                f"{'; '.join(res.get('ringkas', [])[:3])}")
    return 0


def session_of_role(part, role):
    """Nomor sesi dari jam lokal WITA, memakai peta slot 5 sesi (SLOT_JAM).

    Ambil slot TERAKHIR yang jamnya <= sekarang, sehingga job yang jalan
    terlambat (mis. 08:47 untuk slot 08:45) tetap dihitung Sesi 2 — bukan
    terlempar ke sesi lain. Jangan pakai "jam - offset": slot CG trial mulai
    jam 7 sehingga selisihnya bisa negatif.
    """
    slots = SLOT_JAM.get((part, role)) or [(7, 45)]
    now = now_wita()
    n = 1
    for i, (h, mi) in enumerate(slots, 1):
        if (now.hour, now.minute) >= (h, mi):
            n = i
    return n


def main():
    part = (os.environ.get("SCM_PART") or "").upper()
    role = (os.environ.get("SCM_ROLE") or "").lower()
    if part not in VALIDATORS or role not in ("trial", "ops"):
        print(f"SCM_PART/SCM_ROLE tidak valid ({part}/{role})", file=sys.stderr)
        return 2
    # Nomor sesi: dipatok wrapper supaya job yang terlambat tidak bergeser ke
    # sesi lain. Kalau tidak diset, turunkan dari jam (perilaku lama).
    _ses = (os.environ.get("SCM_SESSION") or "").strip()
    if _ses.isdigit() and 1 <= int(_ses) <= 5:
        session = int(_ses)
    else:
        session = session_of_role(part, role)
    return run_trial(part, session) if role == "trial" else run_ops(part, session)


if __name__ == "__main__":
    sys.exit(main())
#!/usr/bin/env python3
"""gcreds.py — satu pintu kredensial Google untuk semua skrip ARIA.

MASALAH YANG DISELESAIKAN
------------------------
Token OAuth ARIA (client 691773793087-…) mati tiap ~7 hari karena OAuth app
di Google Cloud masih berstatus *Testing*. Skrip yang memanggil
`Credentials.from_authorized_user_file()` langsung melempar RefreshError,
cron jadi senyap, dan data (mis. log berita ke Google Sheet) tertahan.

MODUL INI
---------
* refresh token sendiri (stdlib murni, tanpa dependency) + retry/backoff
  untuk gangguan sementara (5xx, 429, timeout);
* membedakan **MATI** (invalid_grant → perlu authorize ulang) dari
  **SEMENTARA** (jaringan/kuota → coba lagi nanti);
* menulis access token baru kembali ke google_token.json sehingga
  googleapiclient/google-auth yang dipakai skrip lain ikut terpakai;
* menyimpan state di ~/.hermes/state/gcreds_state.json (dipakai watchdog
  untuk dedupe alert, bukan spam tiap 5 menit);
* backend otomatis: service account (google_sa.json) > token user OAuth.

Dipakai oleh: gcred_watch.py, berau-sheet-log.py, gdrive_submission_notify.py.
"""
from __future__ import annotations

import json
import os
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request

HOME = os.path.expanduser("~")
TOKEN_PATH = os.environ.get("GCREDS_TOKEN_PATH") or os.path.join(HOME, ".hermes", "google_token.json")
SA_PATH = os.path.join(HOME, ".hermes", "google_sa.json")
CLIENT_SECRET_PATH = os.path.join(HOME, ".hermes", "google_client_secret.json")
SETUP_PY = os.path.join(HOME, ".hermes", "skills", "productivity",
                        "google-workspace", "scripts", "setup.py")
STATE_PATH = os.path.join(HOME, ".hermes", "state", "gcreds_state.json")
QUEUE_PATH = os.path.join(HOME, ".hermes", "state", "sheet_queue.jsonl")
PENDING_GLOB_DIR = os.path.join(HOME, ".hermes", "scripts")

DEAD_HINTS = ("invalid_grant", "expired or revoked", "invalid_client",
              "unauthorized_client", "Token has been expired")


class CredsDead(Exception):
    """Kredensial tidak bisa dipulihkan sendiri — perlu authorize ulang."""


class CredsTransient(Exception):
    """Gangguan sementara (jaringan/kuota) — aman dicoba lagi."""


# ------------------------------------------------------------------ util
def _now() -> float:
    return time.time()


def _read_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:                       # noqa: BLE001
        return default


def _write_json(path, data, mode=0o600):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.chmod(tmp, mode)
    os.replace(tmp, path)


# ------------------------------------------------------------------ state
def load_state() -> dict:
    return _read_json(STATE_PATH, {}) or {}


def save_state(**kw) -> dict:
    st = load_state()
    st.update(kw)
    _write_json(STATE_PATH, st)
    return st


def mark_ok(expires_in=None) -> dict:
    st = load_state()
    if st.get("kind") in ("dead", "transient"):
        st["recovered_at"] = _now()
    st.update({"kind": "ok", "detail": "", "last_ok": _now(),
               "consecutive_fails": 0, "expires_in": expires_in})
    st.pop("fail_since", None)
    st.pop("auth_url", None)          # link authorize lama tidak perlu lagi
    st.pop("auth_url_ts", None)
    _write_json(STATE_PATH, st)
    return st


def mark_fail(kind: str, detail: str) -> dict:
    st = load_state()
    st["consecutive_fails"] = int(st.get("consecutive_fails") or 0) + 1
    st.setdefault("fail_since", _now())
    st.update({"kind": kind, "detail": detail[:400], "last_fail": _now()})
    _write_json(STATE_PATH, st)
    return st


# ------------------------------------------------------------------ backend
def backend() -> str:
    if os.path.exists(SA_PATH):
        return "sa"
    if os.path.exists(TOKEN_PATH):
        return "user"
    return "none"


def load_token(path: str | None = None) -> dict:
    d = _read_json(path or TOKEN_PATH)
    if not d:
        raise CredsDead("file token tidak ada / rusak: %s" % (path or TOKEN_PATH))
    if not d.get("refresh_token"):
        raise CredsDead("token tidak punya refresh_token (perlu authorize ulang)")
    return d


def refresh_token(path: str | None = None, retries: int = 3,
                  backoff: float = 2.0, write_back: bool = True) -> dict:
    """Tukar refresh_token → access_token. Raises CredsDead / CredsTransient."""
    p = path or TOKEN_PATH
    tok = load_token(p)
    payload = urllib.parse.urlencode({
        "client_id": tok.get("client_id"),
        "client_secret": tok.get("client_secret"),
        "refresh_token": tok["refresh_token"],
        "grant_type": "refresh_token",
    }).encode()
    last = None
    for attempt in range(1, retries + 1):
        req = urllib.request.Request(tok.get("token_uri") or
                                     "https://oauth2.googleapis.com/token",
                                     data=payload,
                                     headers={"Content-Type": "application/x-www-form-urlencoded"})
        try:
            res = json.load(urllib.request.urlopen(req, timeout=30))
            if write_back:
                tok["token"] = res.get("access_token")
                if res.get("expires_in"):
                    tok["expiry"] = time.strftime(
                        "%Y-%m-%dT%H:%M:%SZ",
                        time.gmtime(_now() + int(res["expires_in"]) - 60))
                _write_json(p, tok)
            return res
        except urllib.error.HTTPError as e:
            body = ""
            try:
                body = e.read().decode()[:300]
            except Exception:               # noqa: BLE001
                pass
            blob = (body or "") + " " + str(e)
            if any(h.lower() in blob.lower() for h in DEAD_HINTS):
                raise CredsDead("invalid_grant: %s" % body.strip()[:200]) from None
            if e.code in (429, 500, 502, 503, 504):
                last = CredsTransient("HTTP %s: %s" % (e.code, body.strip()[:120]))
            else:
                raise CredsDead("HTTP %s: %s" % (e.code, body.strip()[:200])) from None
        except Exception as e:              # noqa: BLE001  (timeout / DNS)
            last = CredsTransient("%s: %s" % (type(e).__name__, e))
        if attempt < retries:
            time.sleep(backoff ** attempt)
    raise last or CredsTransient("gagal tanpa detail")


def health(refresh: bool = True) -> dict:
    """Status kredensial dalam satu dict. Tidak pernah melempar exception."""
    be = backend()
    out = {"backend": be, "ok": False, "kind": "missing", "detail": "",
           "age_days": None, "expires_in": None}
    if be == "sa":
        try:                                # SA: cukup cek file valid JSON + ada key
            d = _read_json(SA_PATH, {}) or {}
            if not (d.get("client_email") and d.get("private_key")):
                raise ValueError("field client_email/private_key tidak ada")
            out.update(ok=True, kind="ok", detail="service account (tidak kedaluwarsa)")
        except Exception as e:              # noqa: BLE001
            out.update(kind="dead", detail="google_sa.json rusak: %s" % e)
        return out
    if be == "none":
        out["detail"] = "tidak ada google_token.json maupun google_sa.json"
        return out

    try:
        st = os.stat(TOKEN_PATH)
        out["age_days"] = round((_now() - st.st_mtime) / 86400, 1)
    except OSError:
        pass
    if not refresh:
        out.update(ok=True, kind="ok", detail="(tidak diuji)")
        return out
    try:
        res = refresh_token()
        out.update(ok=True, kind="ok", detail="refresh OK",
                   expires_in=res.get("expires_in"))
    except CredsDead as e:
        out.update(kind="dead", detail=str(e))
    except CredsTransient as e:
        out.update(kind="transient", detail=str(e))
    return out


def get_credentials(scopes=None):
    """Kembalikan objek kredensial google-auth (butuh library google)."""
    be = backend()
    if be == "sa":
        from google.oauth2 import service_account
        return service_account.Credentials.from_service_account_file(
            SA_PATH, scopes=scopes)
    try:
        from google.oauth2.credentials import Credentials
    except Exception as e:                  # noqa: BLE001
        raise CredsDead("library google-auth tidak ada: %s" % e) from None
    info = load_token()
    try:
        return Credentials.from_authorized_user_info(info, scopes=scopes)
    except Exception:                       # noqa: BLE001  (refresh_token rusak / scope baru)
        raise CredsDead("kredensial user tidak bisa dipakai ulang")


def get_service(api: str, version: str, scopes=None):
    from googleapiclient.discovery import build
    return build(api, version, credentials=get_credentials(scopes),
                 cache_discovery=False)


# ------------------------------------------------------------------ auth
def auth_url(max_age: float = 12 * 3600) -> str | None:
    """URL authorize baru (untuk dikirim ke user saat token mati).

    Di-cache di state supaya link yang sudah dikirim ke WhatsApp tetap valid:
    setiap `setup.py --auth-url` membuat sesi PKCE baru dan MEMBATALKAN link
    sebelumnya, jadi jangan bikin link baru tiap kali watchdog jalan.
    """
    st = load_state()
    if st.get("auth_url") and (_now() - float(st.get("auth_url_ts") or 0)) < max_age:
        return st["auth_url"]
    url = None
    try:
        r = subprocess.run([os.sys.executable, SETUP_PY, "--auth-url"],
                           capture_output=True, text=True, timeout=60)
        for line in (r.stdout or "").splitlines():
            line = line.strip()
            if line.startswith("http"):
                url = line
                break
    except Exception:                       # noqa: BLE001
        pass
    if url:
        save_state(auth_url=url, auth_url_ts=_now())
    return url


def pending_files() -> list[str]:
    """Antrean baris yang belum masuk Sheet (format baru + format lama)."""
    out = []
    try:
        for name in sorted(os.listdir(PENDING_GLOB_DIR)):
            if name.startswith("berau_sheet_pending_") and not name.endswith(".done"):
                out.append(os.path.join(PENDING_GLOB_DIR, name))
    except OSError:
        pass
    if os.path.exists(QUEUE_PATH):
        out.append(QUEUE_PATH)
    return out


def queue_rows(spreadsheet_id: str, tab: str, rows: list[list]) -> str:
    """Simpan baris yang gagal ditulis supaya tidak hilang."""
    if not rows:
        return ""
    entry = {"ts": time.strftime("%Y-%m-%d %H:%M:%S"), "spreadsheet_id": spreadsheet_id,
             "tab": tab, "rows": rows}
    os.makedirs(os.path.dirname(QUEUE_PATH), exist_ok=True)
    with open(QUEUE_PATH, "a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    return QUEUE_PATH


if __name__ == "__main__":
    print(json.dumps(health(), ensure_ascii=False, indent=2))

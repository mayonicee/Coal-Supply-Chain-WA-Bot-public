"""Muat kredensial dari /root/.hermes/.env ke os.environ.

Kenapa modul sendiri, bukan `python-dotenv`:
  - cron menjalankan skrip dari CWD yang berbeda-beda, jadi lokasi .env harus
    absolut (diturunkan dari __file__), bukan relatif terhadap CWD;
  - kebutuhannya cuma KEY=VALUE sederhana, tanpa interpolasi;
  - nilai yang SUDAH ada di environment tidak ditimpa, supaya override per
    proses (mis. saat tes) tetap menang.

Aturan: JANGAN pernah mencetak nilai key. `require()` hanya menyebut NAMA
variabel dan path file, tidak pernah isinya.
"""
import os

ENV_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                        ".env")


def load_env(path=None):
    """Baca .env dan isi os.environ (tanpa menimpa yang sudah ada).

    Return daftar nama variabel yang berhasil dimuat (bukan nilainya).
    Tidak pernah melempar — file tidak ada bukan error di sini; pemanggil yang
    butuh variabel tertentu wajib memakai require().
    """
    p = path or ENV_PATH
    dimuat = []
    try:
        with open(p, "r", encoding="utf-8", errors="ignore") as f:
            for baris in f:
                s = baris.strip()
                if not s or s.startswith("#") or "=" not in s:
                    continue
                k, v = s.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if not k:
                    continue
                if k not in os.environ:
                    os.environ[k] = v
                dimuat.append(k)
    except FileNotFoundError:
        return []
    except Exception:
        return dimuat
    return dimuat


def require(nama):
    """Ambil variabel WAJIB; gagal keras dengan pesan jelas bila kosong.

    Raise RuntimeError yang menyebut NAMA variabel + path .env, TANPA nilainya.
    Jangan pernah mengganti nilai kosong dengan default: itu yang dulu membuat
    ClickUp diam-diam menghasilkan "0 task" dan laporan tampak normal.
    """
    load_env()
    v = os.environ.get(nama)
    if not v or not v.strip():
        raise RuntimeError(
            f"{nama} tidak diset. Isi di {ENV_PATH} (format: {nama}=<nilai>) "
            f"atau ekspor sebagai environment variable. "
            f"Laporan TIDAK dibuat dengan {nama} kosong."
        )
    return v.strip()

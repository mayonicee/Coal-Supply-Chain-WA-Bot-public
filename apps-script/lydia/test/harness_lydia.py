#!/usr/bin/env python3
"""Jalankan kode ASLI Lydia Bot (docs/lydia-bot/kode-20261214/kode) dengan input palsu yang terkendali.

Dipakai tes diferensial: input JSON yang SAMA diberikan ke kode Python asli (lewat skrip ini) dan ke
port Apps Script (JS). Keluaran keduanya harus identik byte-per-byte.

Pemakaian:  python -I harness_lydia.py <input.json> [<kode_dir>]   → JSON ke stdout

input.json:
  now        "2026-12-07T12:01:00+08:00"
  ranges     {"'Skenario 0'!A1:CT140": [[...]], "'Plan'!A1:R110": ..., "'OPTA_sync_log'!K1": ...,
              "'OPTA_sync_log'!H2:H2000": ..., "'OPTA_sync_log'!A2:H2000": ...}   (bentuk values.get UNFORMATTED)
  metabase   {kunci: [baris] | {"__error__": "pesan"}}  kunci = mb_key(sql), lihat di bawah
  metabase_off  true → kredensial Metabase dianggap tidak ada
  tasks      [{id,name,status,due:'YYYY-MM-DD'|null,site,dic}] ; clickup_err: str|null
  verify_opta  true (default) / false
"""
import datetime
import importlib.util
import json
import os
import re
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
KODE = (sys.argv[2] if len(sys.argv) > 2 else
        os.path.join(HERE, '..', '..', '..', 'docs', 'lydia-bot', 'kode-20261214', 'kode'))

inp = json.load(open(sys.argv[1], encoding='utf-8'))
os.environ['SCM_VERIFY_OPTA'] = '1' if inp.get('verify_opta', True) else '0'


def mb_key(sql):
    """Kunci data palsu dari teks SQL (logika SAMA dengan sisi JS: test/mb-key.mjs)."""
    if 'transaction_data_planning' in sql:
        return 'r3mmp_barg' if 'parameter_id = 9' in sql else 'r3mmp_cg'
    if 'WITH dedup' in sql:
        first, last = re.findall(r"'(\d{4}-\d{2}-\d{2})'", sql)[:2]
        plist = re.search(r'parameter_id IN \(([^)]*)\)', sql).group(1)
        return f'series|{first}|{plist}'
    day = re.search(r"periode = '([^']+)'", sql).group(1)
    if 'WITH ranked' in sql:
        return f'bargday|{day}'
    if 'parameter_id = 3' in sql:
        return f'p3|{day}'
    plist = re.search(r'parameter_id IN \(([^)]*)\)', sql).group(1)
    return f'status|{day}|{plist}'


def mb_answer(sql):
    v = inp.get('metabase', {}).get(mb_key(sql), [])
    if isinstance(v, dict) and '__error__' in v:
        raise RuntimeError(v['__error__'])
    return [dict(r) for r in v]


# ---- stub modul yang butuh server Hermes
scm_env = types.ModuleType('scm_env')
scm_env.require = lambda k: 'stub-' + k
sys.modules['scm_env'] = scm_env


class _Exec:
    def __init__(self, v):
        self.v = v

    def execute(self):
        return self.v


class _Values:
    def get(self, spreadsheetId=None, range=None, valueRenderOption=None):
        vals = inp['ranges'].get(range)
        return _Exec({} if vals is None else {'values': vals})


class _Sheets:
    def values(self):
        return _Values()

    def get(self, spreadsheetId=None, fields=None):
        return _Exec({'properties': {'timeZone': 'Asia/Makassar'}})


class _Svc:
    def spreadsheets(self):
        return _Sheets()


gcreds = types.ModuleType('gcreds')
gcreds.get_service = lambda *a, **k: _Svc()
sys.modules['gcreds'] = gcreds


def _load(name, fname):
    path = os.path.join(KODE, fname)
    if not os.path.exists(path):  # paket Lydia 14 Des: nama file tanpa awalan 'file-N__'
        path = os.path.join(KODE, name + '.py')
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


O = _load('scm_opta_plan', 'file-6__scm_opta_plan.py')
O.CREDS_FILE = '/root/.hermes/state/metabase_creds.json'  # di Windows os.path.join memakai '\'; Lydia jalan di Linux
O._write_cache = lambda *a, **k: None
if inp.get('r3mmp_cache'):
    # Pakai _read_cache ASLI (konversi kunci bulan "8" → 8, cek umur) dengan folder sementara.
    import tempfile
    O.STATE_DIR = tempfile.mkdtemp(prefix='r3mmp_')
    for kind, isi in inp['r3mmp_cache'].items():
        if isi is not None:
            with open(O._cache_path(2026, kind), 'w', encoding='utf-8') as f:
                json.dump(isi, f)
else:
    O._read_cache = lambda *a, **k: None
O._find_r3mmp = lambda *a, **k: None
if inp.get('metabase_off'):
    O._creds = lambda: (None, 'kredensial Metabase belum ada (env METABASE_API_KEY / METABASE_USER+PASS, '
                              f'atau {O.CREDS_FILE})')
else:
    O._creds = lambda: ({'url': 'https://mb.test', 'api_key': 'k'}, '')
O.Metabase.dataset = lambda self, sql: mb_answer(sql)
O.Metabase.dataset_full = lambda self, sql: mb_answer(sql)
AF = _load('scm_audit_fix', 'file-5__scm_audit_fix.py')
R = _load('scm_supply_chain_report', 'file-1__scm_supply_chain_report.py')

now = datetime.datetime.fromisoformat(inp['now'])
tasks = []
for t in inp.get('tasks') or []:
    t = dict(t)
    t['due'] = datetime.date.fromisoformat(t['due']) if t.get('due') else None
    tasks.append(t)

out = {}
try:
    book = R.load_book(force=True)
    out['A'] = R.resolve_A(book, now).isoformat()
    out['cg_last'] = book.cg_last
    full = R.build(book, tasks, now, clickup_err=inp.get('clickup_err'))
    out['full'] = full
    parts = R.split_parts(full)
    out['cg'] = parts['CG']
    out['cs'] = R.renumber_cs(parts['CS'])
    out['finds'] = R.LAST_NA_FINDINGS
except Exception as e:  # dicatat supaya port JS juga harus melempar di kasus yang sama
    out['error'] = f'{type(e).__name__}: {e}'
sys.stdout.buffer.write(json.dumps(out, ensure_ascii=False, default=str).encode('utf-8'))

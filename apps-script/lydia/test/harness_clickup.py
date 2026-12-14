#!/usr/bin/env python3
"""Jalankan clickup_source.load() & R.fetch_clickup() ASLI Lydia dengan API ClickUp palsu.

Pemakaian: python -I harness_clickup.py <input.json> [<kode_dir>]
input: {http: {url: json | {"__error__": pesan}}, cache: {id: task} | null, mode: "parent"|"pinned"}
keluar: {load, fetch, cache_after} (due = 'YYYY-MM-DD')
"""
import importlib.util
import io
import json
import os
import sys
import tempfile
import types
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
KODE = (sys.argv[2] if len(sys.argv) > 2 else
        os.path.join(HERE, '..', '..', '..', 'docs', 'lydia-bot', 'kode-20261214', 'kode'))
INP = json.load(open(sys.argv[1], encoding='utf-8'))
os.environ['SCM_CLICKUP_MODE'] = INP.get('mode') or 'parent'


def _urlopen(req, timeout=None):
    url = req.full_url if hasattr(req, 'full_url') else str(req)
    v = INP['http'].get(url)
    if v is None:
        raise RuntimeError(f'HTTP Error 404: Not Found ({url})')
    if isinstance(v, dict) and '__error__' in v:
        raise RuntimeError(v['__error__'])
    return io.BytesIO(json.dumps(v).encode())


urllib.request.urlopen = _urlopen
scm_env = types.ModuleType('scm_env')
scm_env.require = lambda k: 'stub-' + k
sys.modules['scm_env'] = scm_env
gcreds = types.ModuleType('gcreds')
sys.modules['gcreds'] = gcreds
for name in ('scm_opta_plan', 'scm_audit_fix'):
    sys.modules[name] = types.ModuleType(name)
sys.modules['scm_opta_plan'].load_plan = sys.modules['scm_opta_plan'].load_barging_plan = lambda *a, **k: (None, '')


def _load(name, fname):
    path = os.path.join(KODE, fname)
    if not os.path.exists(path):  # paket Lydia 14 Des: nama file tanpa awalan 'file-N__'
        path = os.path.join(KODE, name + '.py')
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


CU = _load('clickup_source', 'file-4__clickup_source.py')
CU.CACHE = os.path.join(tempfile.mkdtemp(prefix='cu_'), 'clickup_all.json')
if INP.get('cache') is not None:
    json.dump(INP['cache'], open(CU.CACHE, 'w'))
sys.modules['scm_opta_plan'].OPTA_SITE_MAP = {}
R = _load('scm_supply_chain_report', 'file-1__scm_supply_chain_report.py')
sys.stderr = io.StringIO()  # fetch_clickup mencetak ke stderr; tidak relevan untuk perbandingan

out = {}
try:
    out['load'] = CU.load(INP.get('mode') or 'parent')
except Exception as e:
    out['load_error'] = f'{type(e).__name__}: {e}'
try:
    out['fetch'] = R.fetch_clickup()
except Exception as e:
    out['fetch_error'] = f'{type(e).__name__}: {e}'
out['cache_after'] = json.load(open(CU.CACHE)) if os.path.exists(CU.CACHE) else None
sys.stdout.buffer.write(json.dumps(out, ensure_ascii=False, default=str).encode('utf-8'))

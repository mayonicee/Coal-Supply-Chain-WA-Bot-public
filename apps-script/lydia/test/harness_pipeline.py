#!/usr/bin/env python3
"""Simulasi satu hari (atau lebih) pipeline ASLI Lydia Bot — run_trial / run_ops / ringkasan 16:00.

Yang dipalsukan HANYA batas luar: jam (now_wita), kirim WA (dicatat), ClickUp (R.fetch_clickup),
Sheets & Metabase (dari input), flock (Windows tidak punya fcntl), time.sleep. Semua logika
pipeline, snapshot, completeness, laporan, audit = kode Python asli dari docs/lydia-bot/kode-20261214/kode.

Pemakaian: python -I harness_pipeline.py <skenario.json> [<kode_dir>]  → JSON ke stdout

skenario.json:
  base   {ranges, metabase, r3mmp_cache, tasks}            data dasar (bentuk sama dengan harness_lydia)
  steps  [{now, run: trial|ops|ringkasan, part, session,
           ranges?, metabase?   (digabung ke base untuk langkah ini),
           tasks?, clickup_raise?: "pesan", send_fail?: ["OPS"|"TRIAL"|"STATUS"]}]
Keluaran: {steps: [{sends: [[tujuan, teks]], rc, error?}], states: {CG, CS}}
"""
import copy
import datetime
import importlib.util
import json
import os
import re
import shutil
import sys
import tempfile
import time
import types

HERE = os.path.dirname(os.path.abspath(__file__))
KODE = (sys.argv[2] if len(sys.argv) > 2 else
        os.path.join(HERE, '..', '..', '..', 'docs', 'lydia-bot', 'kode-20261214', 'kode'))
SK = json.load(open(sys.argv[1], encoding='utf-8'))
BASE = SK['base']
TMP = tempfile.mkdtemp(prefix='scm_sim_')
os.environ.update({'SCM_GROUP_TRIAL': 'TRIAL', 'SCM_GROUP_OPS': 'OPS', 'SCM_GROUP_STATUS': 'STATUS',
                   'SCM_STATE_DIR': os.path.join(TMP, 'gate'), 'SCM_VERIFY_OPTA': '1'})
for k in ('SCM_SENT_LOG', 'SCM_TEST_HOUR', 'SCM_RAWLOG', 'SCM_CG_OPTA_COUNTS'):
    os.environ.pop(k, None)
if SK.get('cg_opta_counts'):  # flag Lydia 10 Des (scm_snapshot/scm_completeness), dibaca saat impor
    os.environ['SCM_CG_OPTA_COUNTS'] = '1'
time.sleep = lambda s: None

CUR = {}  # data langkah yang sedang berjalan


def mb_key(sql):
    if 'transaction_data_planning' in sql:
        return 'r3mmp_barg' if 'parameter_id = 9' in sql else 'r3mmp_cg'
    if 'WITH dedup' in sql:
        first = re.search(r"'(\d{4}-\d{2}-\d{2})'", sql).group(1)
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
    v = CUR['metabase'].get(mb_key(sql), [])
    if isinstance(v, dict) and '__error__' in v:
        raise RuntimeError(v['__error__'])
    return [dict(r) for r in v]


# ---- stub modul server Hermes
fcntl = types.ModuleType('fcntl')
fcntl.LOCK_EX, fcntl.LOCK_UN = 2, 8
fcntl.flock = lambda *a, **k: None
sys.modules['fcntl'] = fcntl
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
        key = range if valueRenderOption in (None, 'UNFORMATTED_VALUE') else f'{range}|{valueRenderOption}'
        vals = CUR['ranges'].get(key)
        if isinstance(vals, dict) and '__error__' in vals:
            raise RuntimeError(vals['__error__'])
        return _Exec({} if vals is None else {'values': copy.deepcopy(vals)})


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
O.CREDS_FILE = '/root/.hermes/state/metabase_creds.json'
O.STATE_DIR = os.path.join(TMP, 'opta')
os.makedirs(O.STATE_DIR, exist_ok=True)
O._write_cache = lambda *a, **k: None
O._find_r3mmp = lambda *a, **k: None
O._creds = lambda: ({'url': 'https://mb.test', 'api_key': 'k'}, '')
O.Metabase.dataset = lambda self, sql: mb_answer(sql)
O.Metabase.dataset_full = lambda self, sql: mb_answer(sql)
for kind, isi in (BASE.get('r3mmp_cache') or {}).items():
    if isi is not None:
        with open(O._cache_path(2026, kind), 'w', encoding='utf-8') as f:
            json.dump(isi, f)
AF = _load('scm_audit_fix', 'file-5__scm_audit_fix.py')
R = _load('scm_supply_chain_report', 'file-1__scm_supply_chain_report.py')
S = _load('scm_snapshot', 'file-9__scm_snapshot.py')
C = _load('scm_completeness', 'file-2__scm_completeness.py')
P = _load('scm_pipeline', 'file-3__scm_pipeline.py')
RH = _load('scm_ringkasan_harian', 'file-10__scm_ringkasan_harian.py')

# ---- jam palsu: semua pembaca jam dinding diarahkan ke jam langkah
P.now_wita = lambda: CUR['now']
S._h1_expected = lambda: (CUR['now'].date() - datetime.timedelta(days=1)).isoformat()
_resolve = R.resolve_A
R.resolve_A = lambda book, now=None: _resolve(book, now or CUR['now'])


def _fetch_clickup():
    if CUR.get('clickup_raise'):
        raise RuntimeError(CUR['clickup_raise'])
    out = []
    for t in CUR['tasks']:
        t = dict(t)
        t['due'] = datetime.date.fromisoformat(t['due']) if t.get('due') else None
        out.append(t)
    return out


R.fetch_clickup = _fetch_clickup


def _send(chat_id, text):
    CUR['sends'].append([chat_id, text])
    if chat_id in (CUR.get('send_fail') or []):
        return False, CUR.get('fail_info') or 'HTTPError: HTTP Error 500: Internal Server Error'
    return True, '{"uji":1}'


P.send_wa = _send

out = {'steps': []}
for st in SK['steps']:
    mb = dict(BASE.get('metabase') or {})
    mb.update(st.get('metabase') or {})
    rg = dict(BASE.get('ranges') or {})
    rg.update(st.get('ranges') or {})
    CUR.clear()
    CUR.update(now=datetime.datetime.fromisoformat(st['now']), metabase=mb, ranges=rg,
               tasks=st['tasks'] if 'tasks' in st else BASE.get('tasks') or [],
               clickup_raise=st.get('clickup_raise'), send_fail=st.get('send_fail'),
               fail_info=st.get('fail_info'), sends=[])
    # proses baru per langkah (Lydia: satu job = satu proses python)
    R._BOOK_CACHE.update(t=0.0, book=None)
    P._CU_CACHE.update(t=0.0, tasks=None, err=None)
    R.LAST_NA_FINDINGS = []
    rec = {}
    try:
        if st['run'] == 'trial':
            rec['rc'] = P.run_trial(st['part'], st['session'])
        elif st['run'] == 'ops':
            rec['rc'] = P.run_ops(st['part'], st['session'])
        else:
            rec['rc'] = RH.main()
    except Exception as e:
        rec['error'] = f'{type(e).__name__}: {e}'
    rec['sends'] = CUR['sends']
    out['steps'].append(rec)

out['states'] = {}
for part in ('CG', 'CS'):
    p = os.path.join(os.environ['SCM_STATE_DIR'], f'{part.lower()}.json')
    out['states'][part] = json.load(open(p, encoding='utf-8')) if os.path.exists(p) else None
shutil.rmtree(TMP, ignore_errors=True)
sys.stdout.buffer.write(json.dumps(out, ensure_ascii=False, default=str).encode('utf-8'))

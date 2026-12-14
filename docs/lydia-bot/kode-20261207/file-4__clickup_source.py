#!/usr/bin/env python3
"""Ambil data ClickUp untuk Bagian 4 laporan supply chain.

Mode:
  pinned         -> hanya 11 task pinned (persis contoh Andre)
  pinned+urgent  -> 11 pinned + task urgent lain yang belum selesai

Satu kali fetch seluruh space, lalu filter lokal (hemat rate limit).
"""
import json, urllib.request, datetime, zoneinfo, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scm_env

# Key WAJIB dari environment/.env. Tidak ada nilai cadangan di kode: key yang
# tertanam membuat laporan jalan diam-diam walau kredensial sudah dicabut.
KEY = scm_env.require("CLICKUP_API")
SPACE = "90188756270"
WITA = zoneinfo.ZoneInfo("Asia/Makassar")
CACHE = '/root/.hermes/state/clickup_all.json'

PINNED = ["86ewcv870", "86exk96p4", "86exrvkkk", "86exmk3cj", "86ewa9e3c",
          "86exd1868", "86expnupz", "z9dbb3jdqr", "86exd0maq", "86ex1utdz", "86exmk5nm"]


def _get(u):
    r = urllib.request.Request(u, headers={"Authorization": KEY})
    return json.load(urllib.request.urlopen(r, timeout=45))


def fetch_all():
    lists = {}
    try:
        for f in _get(f"https://api.clickup.com/api/v2/space/{SPACE}/folder?archived=false").get('folders', []):
            for l in f.get('lists', []):
                lists[l['id']] = l['name']
        for l in _get(f"https://api.clickup.com/api/v2/space/{SPACE}/list?archived=false").get('lists', []):
            lists[l['id']] = l['name']
    except Exception:
        try:
            return json.load(open(CACHE))
        except Exception:
            return {}

    allt = {}
    for lid, nm in lists.items():
        page = 0
        while True:
            try:
                d = _get(f"https://api.clickup.com/api/v2/list/{lid}/task"
                         f"?archived=false&subtasks=true&include_closed=true&page={page}")
            except Exception:
                break
            ts = d.get('tasks', [])
            for t in ts:
                t['_list'] = nm
                allt[t['id']] = t
            if len(ts) < 100:
                break
            page += 1
            if page > 5:
                break
    if allt:
        try:
            json.dump(allt, open(CACHE, 'w'))
        except Exception:
            pass
    else:
        try:
            return json.load(open(CACHE))
        except Exception:
            pass
    return allt


def _cf(t, names):
    """Baca custom field; dropdown pakai orderindex 0-based (0 itu VALID).

    JANGAN pakai pengecekan falsy: nilai 0 berarti opsi pertama (mis. DIC
    'BMO 1', Site Operation 'LMO'). Hanya None/''/[] yang dianggap kosong.
    """
    if isinstance(names, str):
        names = {names}
    for c in t.get('custom_fields', []):
        if c.get('name') not in names:
            continue
        v = c.get('value')
        if v is None or v == '' or v == []:
            continue
        if isinstance(v, bool):
            if not v:
                continue
            return v
        if isinstance(v, dict):
            if v.get('percent_complete') == 0 and not (v.get('options')):
                continue
            if v.get('options'):
                return '+'.join(o.get('name', '') for o in v['options'])
            continue
        if isinstance(v, (int, float)):
            for o in (c.get('type_config', {}).get('options') or []):
                try:
                    if int(o.get('orderindex')) == int(v):
                        return o.get('name')
                except Exception:
                    pass
            return v
        return v
    return None


def _due(t):
    d = t.get('due_date')
    if not d:
        return None
    return datetime.datetime.fromtimestamp(int(d) / 1000, WITA).date()


def _row(t):
    site = _cf(t, 'Site Operation')
    if site in ('BMO1', 'BMO2'):
        site = 'BMO 1&2'
    if site == 'All':
        site = None
    return {
        'id': t['id'],
        'name': t['name'],
        'status': t['status']['status'],
        'due': _due(t),
        'site': site,
        'dic': _cf(t, 'DIC'),
        'pri': (t.get('priority') or {}).get('priority'),
        'list': t.get('_list'),
    }


def load(mode='parent'):
    """Ambil baris Bagian 4.

    mode 'pinned' -> hanya 11 task pinned (persis contoh Andre).
    mode 'parent' -> 11 pinned + PARENT (top-level) dari task urgent lain.
                     Subtask TIDAK pernah ditampilkan sendiri: ia digantikan
                     parent-nya, lalu di-dedupe terhadap 11 pinned. Jadi bentuk
                     daftar selalu rata seperti contoh awal.
    """
    allt = fetch_all()
    out = []

    def add(tid):
        t = allt.get(tid)
        if not t:
            try:
                t = _get(f"https://api.clickup.com/api/v2/task/{tid}")
            except Exception:
                return
        out.append(_row(t))

    for tid in PINNED:
        add(tid)

    if mode != 'pinned':
        have = {r['id'] for r in out}
        parents = {}
        for t in allt.values():
            if t.get('priority') and t['priority'].get('priority') != 'urgent':
                continue
            if not t.get('priority'):
                continue
            if t['status']['status'] in ('done', 'closed', 'cancelled'):
                continue
            if t['id'] in have:
                continue
            # naik ke top-level parent (rantai parent bisa lebih dari 1 tingkat)
            cur = t
            seen = set()
            while cur.get('parent') and cur['id'] not in seen:
                seen.add(cur['id'])
                p = allt.get(cur['parent'])
                if not p:
                    p = None
                    try:
                        p = _get(f"https://api.clickup.com/api/v2/task/{cur['parent']}")
                    except Exception:
                        break
                if not p:
                    break
                cur = p
            if not cur or cur['id'] in have:
                continue
            if cur['status']['status'] in ('done', 'closed', 'cancelled'):
                continue
            parents[cur['id']] = cur
        for pid in sorted(parents, key=lambda k: (_due(parents[k]) or datetime.date(2099, 1, 1))):
            out.append(_row(parents[pid]))
    return out

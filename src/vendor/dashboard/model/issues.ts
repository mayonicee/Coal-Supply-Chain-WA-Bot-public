// Isu otomatis per site (AI Insight) + warna status/DIC untuk tabel Remarks.
import type { Site } from './base.js';
import { dayLab, dlab, N, SEGS } from './context.js';
import { fmt, pct, sum } from './numbers.js';
import { lastBargeIdx, type Eval } from './simulate.js';

export const ST: Record<string, { bg: string; fg: string }> = {
  'On Progress': { bg: 'var(--warn-bg)', fg: 'var(--progress-fg)' },
  Done: { bg: 'var(--green-bg)', fg: 'var(--green-fg)' },
  Delay: { bg: 'var(--red-bg)', fg: 'var(--red)' },
};
export const DICC: Record<string, string> = { PQSC: 'var(--blue)', Operation: 'var(--brown)', Planning: 'var(--purple)', License: 'var(--teal)', GMOCM: 'var(--burnt)' };

export interface Issue {
  site: string;
  sev: 'crit' | 'warn' | 'manual';
  activity: string;
  dic: string;
  remarks: string;
  status: string;
  sites?: Site[];
}
export interface IssueRow extends Issue {
  no: string;
  sevColor: string;
  dicColor: string;
  stBg: string;
  stFg: string;
}

export function buildIssues(e: Eval): Issue[] {
  const { s, S, d, q } = e,
    out: Issue[] = [];
  const add = (sev: Issue['sev'], activity: string, dic: string, remarks: string) => out.push({ site: s, sev, activity, dic, remarks, status: 'On Progress' });
  const cppNeg = d.cpp.findIndex((v) => v < 0);
  if (cppNeg >= 0) add('crit', `Stock CPP ${s} mulai minus ${dlab(cppNeg)} (terendah ${fmt(Math.min(...d.cpp))} t)`, 'PQSC', 'Perlu dilakukan sinkronisasi antara target coal dan supply barging');
  const over = d.cpp.map((v, k) => ({ v, k })).filter((o) => S.cppCap > 0 && o.v > S.cppCap);
  if (over.length) {
    const pk = over.reduce((a, b) => (b.v > a.v ? b : a));
    add('crit', `Stock CPP ${s} melebihi kapasitas ${fmt(S.cppCap)} t selama ${over.length} hari (${dlab(over[0].k)} – ${dlab(over[over.length - 1].k)}), puncak ${pct(pk.v, S.cppCap)}`, 'PQSC', 'Percepat barging sampai stock CPP ≤ kapasitas');
  }
  if (d.ptr) {
    const romNeg = d.rom.findIndex((v) => v < 0);
    if (romNeg >= 0) add('crit', `Stock Pit ROM ${s} mulai minus ${dlab(romNeg)} (akhir ${fmt(d.rom[N])} t) — coal getting/RTC melebihi PTR`, 'Operation', `Sinkronkan target coal getting dengan PTR (selisih ±${fmt(-d.rom[N] / N)} t/hari)`);
    else {
      const low = Math.min(...d.rom),
        lk = d.rom.indexOf(low);
      if (low < q.cg / N) add('warn', `Stock Pit ROM ${s} hampir habis: ${fmt(low)} t pada ${dlab(lk)}`, 'Operation', 'Pastikan PTR harian sesuai plan agar coal getting tidak terhenti');
    }
    if (S.romCap > 0 && d.rom.some((v) => v > S.romCap)) add('crit', `Stock Pit ROM ${s} melebihi kapasitas ${fmt(S.romCap)} t`, 'Operation', 'Percepat RTC / hauling ke CPP');
  }
  if (S.cppSuaran) {
    const sn = S.cppSuaran.findIndex((v) => v < 0);
    if (sn >= 0) add('crit', `Stock Suaran mulai minus ${dlab(sn)} (terendah ${fmt(Math.min(...S.cppSuaran))} t) — barging dari Suaran melebihi hauling BinSua`, 'PQSC', 'Perlu dilakukan sinkronisasi antara hauling BinSua dan supply barging di Suaran');
  }
  if (q.cg < q.bg) add('warn', `Coal getting plan ${s} (${fmt(q.cg)} t) lebih kecil dari coal barging plan (${fmt(q.bg)} t)`, 'Planning', 'Review keseimbangan target coal getting dan barging pada Plan R3MMP');
  const lb = lastBargeIdx(d.bg),
    cppL = d.cpp[lb + 1];
  const lastSeg = SEGS[SEGS.length - 1];
  const lastBg = d.bg.slice(lastSeg.a, lastSeg.b).filter((v) => v > 0);
  const avg = lastBg.length ? sum(lastBg) / lastBg.length : 0;
  if (cppL > 0 && avg > 0 && cppL / avg < 5)
    add('warn', `Stock CPP ${s} di hari terakhir barging (${dayLab(lb)}) hanya ±${(cppL / avg).toLocaleString('id-ID', { maximumFractionDigits: 1 })} hari barging`, 'Planning', 'Jaga buffer stock CPP: tahan sebagian barging atau naikkan coal getting');
  return out;
}

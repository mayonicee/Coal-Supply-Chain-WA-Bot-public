// Simulasi adjusted barging per site & evaluasi ringkas (total plan, stock akhir, hari terakhir barging).
import type { Site } from './base.js';
import { N } from './context.js';
import type { DesignData, SiteData } from './data.js';
import type { Issue } from './issues.js';
import { sum } from './numbers.js';

export interface Sim {
  cg: number[];
  bg: number[];
  adj: number[];
  adjCpp: number[];
  inflow: number[];
  cpp: number[];
  rom: number[];
  ptr: number[] | null;
}

/** Adjusted barging: barging harian dibatasi = stock CPP kemarin (min. 0) + coal masuk CPP hari itu. */
export function simulate(D: DesignData, s: Site): Sim {
  const S = D.sites[s];
  const adj: number[] = [],
    adjCpp = [S.cpp[0]],
    inflow: number[] = [];
  let avail = S.cpp[0];
  for (let i = 0; i < N; i++) {
    const inf = S.cpp[i + 1] - S.cpp[i] + S.bg[i];
    inflow.push(inf);
    const supply = Math.max(0, avail) + inf;
    const x = Math.max(0, Math.min(S.bg[i], supply));
    adj.push(x);
    avail = supply - x;
    adjCpp.push(avail);
  }
  return { cg: S.cg, bg: S.bg, adj, adjCpp, inflow, cpp: S.cpp, rom: S.rom, ptr: S.ptr };
}

export interface Eval {
  s: Site;
  S: SiteData;
  d: Sim;
  q: { cg: number; bg: number; adj: number };
  full: { cg: number; bg: number; adj: number };
  cppEnd: number;
  romEnd: number;
  lb: number;
  issues: Issue[];
}

export function evaluate(D: DesignData, s: Site): Eval {
  const S = D.sites[s],
    d = simulate(D, s);
  const q = { cg: sum(d.cg), bg: sum(d.bg), adj: sum(d.adj) };
  const full = { cg: S.ytdCg + q.cg, bg: S.ytdBg + q.bg, adj: S.ytdBg + q.adj };
  return { s, S, d, q, full, cppEnd: d.cpp[N], romEnd: d.rom[N], lb: lastBargeIdx(d.bg), issues: [] };
}

export function lastBargeIdx(bg: number[]) {
  for (let i = bg.length - 1; i >= 0; i--) if (bg[i] > 0) return i;
  return bg.length - 1;
}

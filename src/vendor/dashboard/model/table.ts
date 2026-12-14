// Tabel penjabaran produksi (aktual bulanan/harian + plan harian) & tabel adjusted barging.
import { INK, K, MON, MONL, RED, SITES, type Site } from './base.js';
import { ACT_DATES, dayLab, dlab, lab, N, SEGS, YTD_BASE, type Seg } from './context.js';
import { fmt, sum } from './numbers.js';
import type { Eval, Sim } from './simulate.js';

export interface Cell {
  v: string;
  c: string;
}
export interface TableRow {
  label: string;
  bg: string;
  fg: string;
  w: string;
  cells: Cell[];
}

export type ProdCol =
  | { label: string; kind: 'flow'; d: number[] | null; ytd: number | null; m: number[] | null | undefined; redK?: (k: number) => boolean; a?: number[] | null }
  | { label: string; kind: 'stock'; s: number[]; cap: number; as?: number[] | null };

export function prodTable(cols: ProdCol[], months: string[]) {
  const rows: TableRow[] = [];
  const GREY = K.grey;
  const fc = (v: number | null | undefined, red?: boolean): Cell => (v === null || v === undefined ? { v: '—', c: GREY } : { v: fmt(v), c: v < -0.5 || red ? RED : INK });
  const sc = (v: number | null | undefined, cap: number): Cell => (v === null || v === undefined ? { v: '—', c: GREY } : { v: fmt(v), c: v < -0.5 || (cap > 0 && v > cap) ? RED : INK });
  const sty = { ytd: [K.rowYtd, '700'], head: [K.headBg, '700'], total: [K.rowTotal, '700'], grand: [K.rowGrand, '800'], day: ['transparent', '400'] } as const;
  const push = (label: string, kind: keyof typeof sty, cells?: Cell[]) =>
    rows.push({ label, bg: sty[kind][0], w: sty[kind][1], fg: kind === 'head' ? K.headFg : INK, cells: cells || cols.map(() => ({ v: '', c: 'transparent' })) });
  // Aktual harian yang jatuh di bulan yang sudah ada di daftar bulanan digabung ke bulan itu; sisanya ditampilkan harian
  const ymOf = (dt: Date) => `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
  const mset = months || [];
  const inMonth = ACT_DATES.map((dt) => mset.indexOf(ymOf(dt)));
  const daily = ACT_DATES.map((_, i) => i).filter((i) => inMonth[i] < 0);
  if (mset.length) {
    const asOfD = YTD_BASE;
    push('Aktual 2026 · per bulan', 'head');
    mset.forEach((ym, k) => {
      const [y, m] = ym.split('-').map(Number);
      const extra = ACT_DATES.map((_, i) => i).filter((i) => inMonth[i] === k);
      let lastDay: number | null = y === asOfD.getUTCFullYear() && m - 1 === asOfD.getUTCMonth() ? asOfD.getUTCDate() : null;
      if (extra.length) lastDay = ACT_DATES[extra[extra.length - 1]].getUTCDate();
      const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const label = lastDay && lastDay < dim ? `1–${lastDay} ${MON[m - 1]} ${y}` : `${MONL[m - 1]} ${y}`;
      push(
        label,
        'day',
        cols.map((c) => {
          if (c.kind === 'flow') {
            if (!c.m) return fc(null);
            return fc((c.m[k] ?? 0) + extra.reduce((x, i) => x + ((c.a && c.a[i]) || 0), 0));
          }
          return sc(extra.length && c.as ? c.as[extra[extra.length - 1]] : null, c.cap);
        }),
      );
    });
  }
  if (daily.length) {
    const d0 = ACT_DATES[daily[0]],
      d1 = ACT_DATES[daily[daily.length - 1]];
    const rng = d0.getUTCMonth() === d1.getUTCMonth() ? `${d0.getUTCDate()}–${d1.getUTCDate()} ${MON[d1.getUTCMonth()]}` : `${lab(d0)} – ${lab(d1)}`;
    push(`Aktual harian · ${rng} ${d1.getUTCFullYear()}`, 'head');
    daily.forEach((i) => {
      const dt = ACT_DATES[i];
      push(`${lab(dt)} ${dt.getUTCFullYear()}`, 'day', cols.map((c) => (c.kind === 'flow' ? fc(c.a ? c.a[i] : null) : sc(c.as ? c.as[i] : null, c.cap))));
    });
  }
  push(`Total aktual YTD s.d. ${dlab(0)} 2026`, 'ytd', cols.map((c) => (c.kind === 'flow' ? fc(c.ytd ?? null) : sc(c.s[0], c.cap))));
  SEGS.forEach((g) => {
    push(`Plan R3MMP · ${MONL[g.m]} ${g.y}`, 'head');
    for (let i = g.a; i < g.b; i++) push(`${dayLab(i)} ${g.y}`, 'day', cols.map((c) => (c.kind === 'flow' ? fc(c.d ? c.d[i] : null, c.redK && c.redK(i + 1)) : sc(c.s[i + 1], c.cap))));
    push(`Total ${g.label}`, 'total', cols.map((c) => (c.kind === 'flow' ? fc(c.d ? sum(c.d.slice(g.a, g.b)) : null, c.redK && c.redK(g.b)) : sc(c.s[g.b], c.cap))));
  });
  push('Total 2026 (YTD aktual + plan)', 'grand', cols.map((c) => (c.kind === 'flow' ? fc(c.d ? (c.ytd || 0) + sum(c.d) : null) : sc(c.s[N], c.cap))));
  return { rows, head: cols.map((c) => c.label), cols: cols.length };
}

export const ADJ_HEAD = ['Coal masuk CPP', 'Plan barging', 'Adjusted barging', 'Koreksi', 'Hari terpotong', 'Stock CPP akhir (plan)', 'Stock CPP akhir (adjusted)'];
function adjCells(inflow: number, bg: number, adj: number, days: number, cppEnd: number, adjEnd: number): Cell[] {
  const n = (v: number, red?: boolean) => ({ v: fmt(v), c: red ? RED : INK });
  const cut = adj - bg;
  return [n(inflow), n(bg), n(adj, cut < -0.5), n(cut, cut < -0.5), { v: String(days), c: days ? RED : INK }, n(cppEnd, cppEnd < -0.5), n(adjEnd, adjEnd < -0.5)];
}
const blankCells = () => ADJ_HEAD.map(() => ({ v: '', c: 'transparent' }));
export function adjSite(d: Sim): TableRow[] {
  const rows: TableRow[] = [];
  const cutDays = (a: number, b: number) => {
    let c = 0;
    for (let i = a; i < b; i++) if (d.adj[i] < d.bg[i] - 0.5) c++;
    return c;
  };
  rows.push({ label: `Stock CPP awal (${dlab(0)})`, bg: K.rowYtd, fg: INK, w: '700', cells: [{ v: fmt(d.cpp[0]), c: INK }, ...blankCells().slice(1)] });
  SEGS.forEach((g) =>
    rows.push({ label: g.label, bg: 'transparent', fg: INK, w: '400', cells: adjCells(sum(d.inflow.slice(g.a, g.b)), sum(d.bg.slice(g.a, g.b)), sum(d.adj.slice(g.a, g.b)), cutDays(g.a, g.b), d.cpp[g.b], d.adjCpp[g.b]) }),
  );
  rows.push({ label: 'Total plan', bg: K.rowGrand, fg: INK, w: '800', cells: adjCells(sum(d.inflow), sum(d.bg), sum(d.adj), cutDays(0, N), d.cpp[N], d.adjCpp[N]) });
  return rows;
}
export function adjAll(E: Record<Site, Eval>): TableRow[] {
  const rows: TableRow[] = [];
  const cd = (d: Sim, a: number, b: number) => {
    let c = 0;
    for (let i = a; i < b; i++) if (d.adj[i] < d.bg[i] - 0.5) c++;
    return c;
  };
  const segCells = (d: Sim, g: Seg) => adjCells(sum(d.inflow.slice(g.a, g.b)), sum(d.bg.slice(g.a, g.b)), sum(d.adj.slice(g.a, g.b)), cd(d, g.a, g.b), d.cpp[g.b], d.adjCpp[g.b]);
  SITES.forEach((s) => {
    const d = E[s].d;
    rows.push({ label: `${s} · per bulan`, bg: K.headBg, w: '700', fg: K.headFg, cells: blankCells() });
    rows.push({ label: `Stock CPP awal (${dlab(0)})`, bg: K.rowYtd, fg: INK, w: '600', cells: [{ v: fmt(d.cpp[0]), c: INK }, ...blankCells().slice(1)] });
    SEGS.forEach((g) => rows.push({ label: g.label, bg: 'transparent', fg: INK, w: '400', cells: segCells(d, g) }));
    rows.push({ label: `Total ${s}`, bg: K.rowTotal, fg: INK, w: '700', cells: adjCells(sum(d.inflow), sum(d.bg), sum(d.adj), cd(d, 0, N), d.cpp[N], d.adjCpp[N]) });
  });
  const T = (f: (d: Sim) => number) => SITES.reduce((a, s) => a + f(E[s].d), 0);
  rows.push({ label: 'All Site · per bulan', bg: K.headBg, w: '700', fg: K.headFg, cells: blankCells() });
  SEGS.forEach((g) =>
    rows.push({
      label: g.label,
      bg: 'transparent',
      fg: INK,
      w: '400',
      cells: adjCells(T((d) => sum(d.inflow.slice(g.a, g.b))), T((d) => sum(d.bg.slice(g.a, g.b))), T((d) => sum(d.adj.slice(g.a, g.b))), T((d) => cd(d, g.a, g.b)), T((d) => d.cpp[g.b]), T((d) => d.adjCpp[g.b])),
    }),
  );
  rows.push({ label: 'Total All Site', bg: K.rowGrand, fg: INK, w: '800', cells: adjCells(T((d) => sum(d.inflow)), T((d) => sum(d.bg)), T((d) => sum(d.adj)), T((d) => cd(d, 0, N)), T((d) => d.cpp[N]), T((d) => d.adjCpp[N])) });
  return rows;
}

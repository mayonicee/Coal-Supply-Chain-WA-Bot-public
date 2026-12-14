// View model satu tab dashboard (buildView) + evaluasi per site untuk bot WA (evaluateSites).
// Keduanya memakai urutan yang sama: applyActual → setContext → evaluate → buildIssues.
import { K, RED, SITES, type Site, type Tab } from './base.js';
import { DATES, dayLab, dlab, N, setContext } from './context.js';
import { applyActual, type DesignData, type FlowKey, type StockKey } from './data.js';
import { buildIssues, DICC, ST, type Issue, type IssueRow } from './issues.js';
import { kpis, type KpiGroup } from './kpi.js';
import { fmt } from './numbers.js';
import { evaluate, type Eval } from './simulate.js';
import { stockChart, type StockChartModel } from './stockChart.js';
import { adjAll, adjSite, prodTable, type ProdCol, type TableRow } from './table.js';

const SITE_LABEL = { BMO: 'BMO 1&2' };
/** Ganti nama tampilan site (kunci data tetap 'BMO') di semua teks yang tampil. */
function relabel<T>(o: T): T {
  if (typeof o === 'string') return o.replace(/\bBMO\b(?![0-9]| 1&2)/g, SITE_LABEL.BMO) as T;
  if (Array.isArray(o)) return o.map(relabel) as T;
  if (o && typeof o === 'object' && Object.getPrototypeOf(o) === Object.prototype) {
    const r: Record<string, unknown> = {};
    for (const k in o) r[k] = k === 'siteKey' || k === 'key' ? (o as Record<string, unknown>)[k] : relabel((o as Record<string, unknown>)[k]);
    return r as T;
  }
  return o;
}
export function siteLabel(s: Site | 'ALL') {
  return s === 'ALL' ? 'All Site' : s === 'BMO' ? SITE_LABEL.BMO : s;
}

export interface View {
  name: string;
  scope: string;
  kpis: KpiGroup[];
  ops: IssueRow[];
  ai: IssueRow[];
  opsCount: string;
  aiCount: string;
  prod: TableRow[];
  prodHead: string[];
  prodCols: number;
  prodNote: string;
  adjRows: TableRow[];
  stocks: StockChartModel[];
}

export interface ViewModel {
  v: View;
  updated: string;
  fileName: string;
  asOf: string;
  period: string;
  sobText: string;
  /** ISO tanggal plan (sesudah cutoff). */
  planDates: string[];
}

export function buildView(D0: DesignData, cutoff: string, tab: Tab, floating: number): ViewModel {
  const D = applyActual(D0, cutoff);
  setContext(D);
  const E = {} as Record<Site, Eval>;
  SITES.forEach((s) => {
    E[s] = evaluate(D, s);
    E[s].issues = buildIssues(E[s]);
  });
  const period = `${dayLab(0)} – ${dayLab(N - 1)} ${DATES[N - 1].getUTCFullYear()}`;
  const asOf = dlab(0);
  const siteOf = (txt: string) => {
    const u = String(txt || '').toUpperCase();
    return SITES.filter((s) => (s === 'BMO' ? /BMO(?!3)/.test(u) : u.includes(s)));
  };
  const manual: Issue[] = (D.remarks || []).map((r) => ({ site: r.site || '—', sev: 'manual', activity: r.activity, dic: r.dic || '—', status: r.status || '—', remarks: r.remarks, sites: siteOf(r.site) }));
  const deco = (list: Issue[]): IssueRow[] =>
    list.map((x, i) => ({
      ...x,
      no: String(i + 1),
      sevColor: x.sev === 'crit' ? RED : x.sev === 'manual' ? K.blue : K.amber,
      dicColor: DICC[x.dic] || K.text2,
      stBg: (ST[x.status] || { bg: 'var(--neutral-bg)' }).bg,
      stFg: (ST[x.status] || { fg: K.text2 }).fg,
    }));
  const opsFor = (f: Site | null) => deco(manual.filter((m) => !f || m.sites!.includes(f) || !m.sites!.length));
  const actSum = (key: FlowKey | StockKey, list?: readonly Site[]) =>
    D.act ? D.actDates!.map((_, i) => (list || SITES).reduce((x, s) => x + ((D.act![s][key] || [])[i] || 0), 0)) : null;
  const add = (f: (s: Site) => number[]) => Array.from({ length: f(SITES[0]).length }, (_, i) => SITES.reduce((a, s) => a + f(s)[i], 0));

  let v: Omit<View, 'opsCount' | 'aiCount'>;
  if (tab === 'ALL') {
    const cg = add((s) => E[s].d.cg),
      bg = add((s) => E[s].d.bg);
    const cpp = add((s) => E[s].d.cpp),
      rom = add((s) => E[s].d.rom);
    const tot = (f: (e: Eval) => number) => SITES.reduce((a, s) => a + f(E[s]), 0);
    const full = { cg: tot((e) => e.full.cg), bg: tot((e) => e.full.bg), adj: tot((e) => e.full.adj) };
    const q = { cg: tot((e) => e.q.cg), bg: tot((e) => e.q.bg), adj: tot((e) => e.q.adj) };
    const cppCap = tot((e) => e.S.cppCap),
      romCap = tot((e) => e.S.romCap);
    const cppL = tot((e) => e.d.cpp[e.lb + 1]),
      romL = tot((e) => e.d.rom[e.lb + 1]);
    const lbDates = [...new Set(SITES.map((s) => dayLab(E[s].lb)))];
    const RS = SITES.filter((s) => E[s].d.ptr);
    const sm = (f: (s: Site) => number[]) => Array.from({ length: N }, (_, i) => RS.reduce((a, s) => a + f(s)[i], 0));
    const ai: Issue[] = [];
    SITES.forEach((s) => E[s].issues.forEach((x) => ai.push(x)));
    const ptrAll = RS.length ? sm((s) => E[s].d.ptr!) : null;
    const cgM = SITES.every((s) => E[s].S.cgM) ? D.months.map((_, k) => SITES.reduce((a, s) => a + (E[s].S.cgM![k] || 0), 0)) : null;
    const bgM = SITES.every((s) => E[s].S.bgM) ? D.months.map((_, k) => SITES.reduce((a, s) => a + (E[s].S.bgM![k] || 0), 0)) : null;
    const pt = prodTable(
      [
        { label: 'Coal getting', kind: 'flow', d: cg, ytd: tot((e) => e.S.ytdCg), m: cgM, redK: (k) => rom[k] < 0, a: actSum('cg') },
        { label: 'Coal barging', kind: 'flow', d: bg, ytd: tot((e) => e.S.ytdBg), m: bgM, redK: (k) => cpp[k] < 0, a: actSum('bg') },
        { label: 'Coal PTR', kind: 'flow', d: ptrAll, ytd: null, m: null, a: actSum('ptr', SITES.filter((s) => D.act && D.act[s].ptr && D.act[s].ptr!.some((x) => x > 0))) },
        { label: 'Stock CPP', kind: 'stock', s: cpp, cap: cppCap, as: actSum('cpp') },
        { label: 'Stock Pit ROM', kind: 'stock', s: rom, cap: romCap, as: actSum('rom') },
      ],
      D.months,
    );
    v = {
      name: 'All Site',
      scope: 'LMO + BMO + SMO + GMO + BMO3 · total 2026 (aktual YTD + Plan R3MMP)',
      kpis: kpis({
        rates: { cg, bg },
        full,
        q,
        ytdAsOf: asOf,
        floating,
        isAll: true,
        cpp: cppL,
        cppCap,
        rom: romL,
        romCap,
        cpp0: cpp[0],
        rom0: rom[0],
        stockLabel: lbDates.length === 1 ? `hari terakhir barging (${lbDates[0]})` : 'hari terakhir barging',
        stockSub:
          lbDates.length === 1
            ? `Total stock semua site pada hari terakhir barging (${lbDates[0]} ${DATES[N - 1].getUTCFullYear()})`
            : 'Jumlah stock tiap site pada hari terakhir barging masing-masing: ' + SITES.map((s) => `${s} ${dayLab(E[s].lb)}`).join(', '),
        bmo: null,
      }),
      stocks: [stockChart('Stock CPP · All Site vs kapasitas', cpp, cppCap, K.teal, 'ALL', 'cpp'), stockChart('Stock Pit ROM · All Site vs kapasitas', rom, romCap, K.brown, 'ALL', 'rom')],
      ops: opsFor(null),
      ai: deco(ai),
      prod: pt.rows,
      prodHead: pt.head,
      prodCols: pt.cols,
      adjRows: adjAll(E),
      prodNote: `All Site: Coal PTR = total site skema PTR–RTC (${RS.join(', ')}); Stock = total semua site (CPP BMO termasuk Suaran).`,
    };
  } else {
    const e = E[tab],
      S = e.S,
      d = e.d;
    const isB = tab === 'BMO' && !!S.cppBmo && !!S.cppSuaran;
    const A = (D.act && D.act[tab]) || {};
    const cols: ProdCol[] = [{ label: 'Coal getting', kind: 'flow', d: d.cg, ytd: S.ytdCg, m: S.cgM, redK: (k) => !!d.ptr && d.rom[k] < 0, a: A.cg }];
    if (isB && S.haul) {
      cols.push({ label: 'Hauling BinSua', kind: 'flow', d: S.haul, ytd: S.haulYtd ?? null, m: null, a: A.haul });
      if (S.haulBuma) cols.push({ label: 'Hauling BUMA', kind: 'flow', d: S.haulBuma, ytd: S.haulBumaYtd ?? null, m: null, a: A.haulBuma });
      if (S.haulMtl) cols.push({ label: 'Hauling MTL', kind: 'flow', d: S.haulMtl, ytd: S.haulMtlYtd ?? null, m: null, a: A.haulMtl });
    }
    cols.push({ label: 'Coal barging', kind: 'flow', d: d.bg, ytd: S.ytdBg, m: S.bgM, redK: (k) => (isB ? S.cppSuaran![k] < 0 : d.cpp[k] < 0), a: A.bg });
    cols.push({ label: 'Coal PTR', kind: 'flow', d: d.ptr, ytd: null, m: null, a: A.ptr && A.ptr.some((x) => x > 0) ? A.ptr : null });
    if (isB) {
      cols.push({ label: 'Stock CPP BMO', kind: 'stock', s: S.cppBmo!, cap: S.capBmo || 0, as: A.cppBmo });
      cols.push({ label: 'Stock Suaran', kind: 'stock', s: S.cppSuaran!, cap: S.capSuaran || 0, as: A.cppSuaran });
    } else cols.push({ label: 'Stock CPP', kind: 'stock', s: d.cpp, cap: S.cppCap, as: A.cpp });
    cols.push({ label: 'Stock Pit ROM', kind: 'stock', s: d.rom, cap: S.romCap, as: A.rom });
    const pt = prodTable(cols, D.months);
    const stocks = isB
      ? [
          stockChart('Stock CPP BMO vs kapasitas', S.cppBmo!, S.capBmo || 0, K.teal, tab, 'cppBmo'),
          stockChart('Stock Suaran vs kapasitas', S.cppSuaran!, S.capSuaran || 0, K.teal2, tab, 'cppSuaran'),
          stockChart(`Stock Pit ROM · ${tab} vs kapasitas`, d.rom, S.romCap, K.brown, tab, 'rom'),
        ]
      : [stockChart(`Stock CPP · ${tab} vs kapasitas`, d.cpp, S.cppCap, K.teal, tab, 'cpp'), stockChart(`Stock Pit ROM · ${tab} vs kapasitas`, d.rom, S.romCap, K.brown, tab, 'rom')];
    v = {
      name: tab,
      scope: `${d.ptr ? 'Skema PTR–RTC' : 'Skema PTC'}${tab === 'BMO' ? ' · hauling BinSua ke Suaran' : ''} · total 2026 (aktual YTD + Plan R3MMP)`,
      kpis: kpis({
        rates: { cg: d.cg, bg: d.bg },
        full: e.full,
        q: e.q,
        ytdAsOf: asOf,
        floating,
        isAll: false,
        site: tab,
        cpp: d.cpp[e.lb + 1],
        cppCap: S.cppCap,
        rom: d.rom[e.lb + 1],
        romCap: S.romCap,
        cpp0: d.cpp[0],
        rom0: d.rom[0],
        bmo: isB
          ? { haul: S.haul, haulYtd: S.haulYtd || 0, haulBuma: S.haulBuma, haulMtl: S.haulMtl, haulBumaYtd: S.haulBumaYtd || 0, haulMtlYtd: S.haulMtlYtd || 0, cppBmo: S.cppBmo, cppSuaran: S.cppSuaran, capBmo: S.capBmo, capSuaran: S.capSuaran, k: e.lb + 1 }
          : null,
        stockLabel: `hari terakhir barging (${dayLab(e.lb)})`,
        stockSub: `Posisi stock pada hari terakhir barging ${tab}: ${dayLab(e.lb)} ${DATES[e.lb].getUTCFullYear()}`,
      }),
      stocks,
      ops: opsFor(tab),
      ai: deco(e.issues),
      prod: pt.rows,
      prodHead: pt.head,
      prodCols: pt.cols,
      adjRows: adjSite(d),
      prodNote:
        (d.ptr ? `Coal PTR = produksi pit ke Pit ROM ${tab}.` : `${tab} memakai skema PTC (tanpa PTR); Coal PTR ditampilkan “—”.`) +
        (isB ? ' Hauling BinSua = hauling Binungan → Suaran (BUMA + MTL). Coal barging merah saat stock Suaran minus. Adjusted barging BMO memakai gabungan stock CPP BMO + Suaran.' : ''),
    };
  }
  const view: View = { ...v, opsCount: `${v.ops.length} isu`, aiCount: `${v.ai.length} isu · ${v.ai.filter((x) => x.sev === 'crit').length} kritis` };
  const sob = D.sob ? SITES.filter((s) => D.sob![s]).map((s) => `${s} ${fmt(D.sob![s])} t`).join(', ') : '';
  const iso = (d: Date) => d.toISOString().slice(0, 10);

  return relabel({
    v: view,
    updated: D.updated,
    fileName: D.file,
    asOf,
    period,
    sobText: sob ? `Stock CPP awal (${asOf}) sudah dikurangi stock on barge (${sob}).` : '',
    planDates: DATES.map(iso),
  });
}

// ---------------------------------------------------------------- dipakai bot WhatsApp (project terpisah "Coal Supply Chain WA Bot", lewat salinan shared/)

/**
 * Hasil simulasi per site untuk cutoff tertentu, dengan langkah yang sama persis seperti `buildView`
 * (applyActual → setContext → evaluate → buildIssues). Bot WA memakai ini supaya angkanya identik
 * dengan dashboard tanpa menulis ulang rumus.
 */
export function evaluateSites(D0: DesignData, cutoff: string): { D: DesignData; E: Record<Site, Eval> } {
  const D = applyActual(D0, cutoff);
  setContext(D);
  const E = {} as Record<Site, Eval>;
  SITES.forEach((s) => {
    E[s] = evaluate(D, s);
    E[s].issues = buildIssues(E[s]);
  });
  return { D, E };
}

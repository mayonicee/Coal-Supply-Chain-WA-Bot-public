// Kartu KPI (Original Plan · Stock Status · Adjusted Plan).
import { FLOAT_STOCK } from '../config.js';
import { INK, K, MON, RED, SITES, type Site } from './base.js';
import { SEGS } from './context.js';
import { fmt, pct, sum } from './numbers.js';
import type { Eval } from './simulate.js';

export interface Card {
  label: string;
  value: string;
  unit: string;
  dot: string;
  color: string;
  sub: string;
  sub2: string;
  sub3: string;
  rate: string;
  span: number;
}
export interface KpiGroup {
  title: string;
  sub: string;
  accent: string;
  cards: Card[];
}

export interface KpiIn {
  rates: { cg: number[]; bg: number[] } | null;
  full: Eval['full'];
  q: Eval['q'];
  ytdAsOf: string;
  floating: number;
  isAll: boolean;
  site?: Site;
  cpp: number;
  cppCap: number;
  rom: number;
  romCap: number;
  cpp0: number;
  rom0: number;
  stockLabel: string;
  stockSub: string;
  bmo: null | {
    haul?: number[];
    haulYtd: number;
    haulBuma?: number[];
    haulMtl?: number[];
    haulBumaYtd: number;
    haulMtlYtd: number;
    cppBmo?: number[];
    cppSuaran?: number[];
    capBmo?: number;
    capSuaran?: number;
    k: number;
  };
}

export function kpis(o: KpiIn): KpiGroup[] {
  // Baris 1: CG, (Hauling BinSua), barging, shipment · Baris 2: Pit ROM, CPP (BMO & Suaran terpisah di tab BMO), floating stock · Baris 3: CG, adjusted barging, adjusted shipment
  const cut = o.q.adj - o.q.bg;
  const ytdTxt = (ytd: number, plan: number) => `YTD s.d. ${o.ytdAsOf}: ${fmt(ytd)} t · Plan R3MMP: ${fmt(plan)} t`;
  const vessel = o.isAll ? o.floating : 0;
  const card = (label: string, value: number, dot: string, color: string, sub: string, sub2?: string, sub3?: string): Card => ({
    label,
    value: fmt(value),
    unit: 't',
    dot,
    color,
    sub,
    sub2: sub2 || '',
    sub3: sub3 || '',
    rate: '',
    span: 12,
  });
  const stockCard = (label: string, val: number, cap: number, init: number, dot: string) =>
    card(label, val, dot, val < 0 || (cap > 0 && val > cap) ? RED : INK, cap > 0 ? `${val < 0 ? 'Defisit' : pct(val, cap)} dari kapasitas ${fmt(cap)} t · awal (${o.ytdAsOf}) ${fmt(init)} t` : 'Tanpa kapasitas (skema PTC)', o.stockSub);
  const rateTxt = (arr: number[]) => {
    if (!arr || !arr.length) return '';
    const rt = (xs: number[]) => {
      const w = xs.filter((v) => v > 0);
      return w.length ? sum(w) / w.length : 0;
    };
    const per = SEGS.map((g) => `${MON[g.m]} ${fmt(rt(arr.slice(g.a, g.b)))}`).join(' · ');
    return `Rate Plan R3MMP: ${fmt(rt(arr))} t/hari (${per})`;
  };
  const withRate = (c: Card, arr?: number[]) => {
    if (o.rates && arr) c.rate = rateTxt(arr);
    return c;
  };
  const cgCard = (sub2: string) => card('Coal getting 2026', o.full.cg, K.blue, INK, ytdTxt(o.full.cg - o.q.cg, o.q.cg), sub2);
  const r1 = [withRate(cgCard(''), o.rates?.cg)];
  const b = o.bmo;
  if (b && b.haul)
    r1.push(
      withRate(
        card(
          'Coal hauling BinSua 2026',
          b.haulYtd + sum(b.haul),
          K.teal,
          INK,
          ytdTxt(b.haulYtd, sum(b.haul)),
          b.haulBuma ? `BUMA ${fmt(b.haulBumaYtd + sum(b.haulBuma))} t (YTD ${fmt(b.haulBumaYtd)} + Plan ${fmt(sum(b.haulBuma))})` : 'Hauling Binungan → Suaran',
          b.haulMtl ? `MTL ${fmt(b.haulMtlYtd + sum(b.haulMtl))} t (YTD ${fmt(b.haulMtlYtd)} + Plan ${fmt(sum(b.haulMtl))})` : '',
        ),
        b.haul,
      ),
    );
  r1.push(withRate(card('Coal barging 2026', o.full.bg, K.orange, INK, ytdTxt(o.full.bg - o.q.bg, o.q.bg)), o.rates?.bg));
  if (o.isAll) r1.push(card('Coal shipment 2026', o.full.bg + vessel, K.slate, INK, `Coal barging ${fmt(o.full.bg)} t + floating stock ${fmt(o.floating)} t`));
  const r2 = [stockCard(`Stock Pit ROM · ${o.stockLabel}`, o.rom, o.romCap, o.rom0, K.brown)];
  if (b && b.cppBmo && b.cppSuaran) {
    r2.push(stockCard(`Stock CPP BMO · ${o.stockLabel}`, b.cppBmo[b.k], b.capBmo || 0, b.cppBmo[0], K.teal));
    r2.push(stockCard(`Stock Suaran · ${o.stockLabel}`, b.cppSuaran[b.k], b.capSuaran || 0, b.cppSuaran[0], K.teal2));
  } else r2.push(stockCard(`Stock CPP · ${o.stockLabel}`, o.cpp, o.cppCap, o.cpp0, K.teal));
  const fv = o.isAll ? sum(Object.values(FLOAT_STOCK.sites)) : FLOAT_STOCK.sites[o.site!] || 0;
  const fTotal = sum(Object.values(FLOAT_STOCK.sites));
  r2.push(
    card(
      `Floating stock · as of ${FLOAT_STOCK.asOf}`,
      fv,
      K.muted,
      INK,
      o.isAll ? SITES.map((x) => `${x} ${fmt(FLOAT_STOCK.sites[x] || 0)}`).join(' · ') : `${fmt(fv)} t dari total All Site ${fmt(fTotal)} t`,
      'Input manual',
    ),
  );
  const r3 = [
    cgCard('Basis coal masuk CPP untuk perhitungan adjusted barging'),
    card(
      'Adjusted barging 2026',
      o.full.adj,
      K.purple,
      cut < -0.5 ? RED : INK,
      `YTD s.d. ${o.ytdAsOf}: ${fmt(o.full.bg - o.q.bg)} t · Plan R3MMP: ${fmt(o.q.adj)} t`,
      cut < -0.5 ? `Terkoreksi ${fmt(cut)} t dari coal barging (CG + stock CPP < barging)` : 'Sama dengan coal barging — CG + stock CPP mencukupi',
    ),
  ];
  if (o.isAll) r3.push(card('Adjusted shipment 2026', o.full.adj + fTotal, K.slate, cut < -0.5 ? RED : INK, `Adjusted barging ${fmt(o.full.adj)} t + floating stock ${FLOAT_STOCK.asOf} ${fmt(fTotal)} t`));
  const sp = (row: Card[]) => row.map((c) => ({ ...c, span: 12 / row.length }));
  return [
    { title: 'Original Plan', sub: 'Aktual YTD + Plan R3MMP sesuai file', accent: K.blue, cards: sp(r1) },
    { title: 'Stock Status', sub: `Posisi stock ${o.stockLabel} · floating stock as of ${FLOAT_STOCK.asOf}`, accent: K.teal, cards: sp(r2) },
    { title: 'Adjusted Plan', sub: 'Barging dibatasi oleh coal getting + stock CPP yang tersedia', accent: K.purple, cards: sp(r3) },
  ];
}

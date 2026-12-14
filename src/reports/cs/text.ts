// Template pesan CS (Coal Supply Chain) · format 5 bagian (keputusan 2 Des 2026).
// Angka 100% dari buildReport() di ../metrics.ts (rumus dashboard), jadi sama dengan dashboard
// dan dengan laporan "laporan" lama. File ini hanya menyusun ulang urutan & kalimat.
import { taskLines, type WaTask } from '../../integrations/clickup/tasks.js';
import { DAY, dm, dmy, isoToDate, kt, kt1, monShort, mt, pct, witaIso } from '../../lib/format.js';
import { WA_SITES, type Flag, type Report, type StockInfo } from '../site/metrics.js';

export interface CsTextInput {
  report: Report;
  /** null = ClickUp gagal diambil. */
  tasks: WaTask[] | null;
  now: number;
  syncStamp: string | null;
  dashboardUrl: string;
  sourceName: string;
}

const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
const NEG_EPS = 500; // < 0,5 kton dianggap 0
const two = (t: number) => (t / 1e3).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Selisih kton/hari: ≥ 100 kton bulat (`+204`), di bawahnya 2 desimal (`+11,76`). */
const delta = (t: number) => (t < 0 ? '−' : '+') + (Math.abs(t) >= 1e5 ? Math.round(Math.abs(t) / 1e3).toLocaleString('id-ID') : two(Math.abs(t)));
const capPct = (v: number, cap: number) => (cap > 0 ? `${v < 0 ? '-' : ''}${pct(Math.abs(v), cap)}` : 'n/a');

function stockLine(label: string, s: StockInfo, when: string, boldNeg: boolean): string {
  const v = s.close.value;
  if (v < 0 && boldNeg) return `▪ ${label} *${kt(v)} kton* 🔻 (${when})`;
  return `▪ ${label} ${kt(v)} kton · ${capPct(v, s.cap)} kap. (${when})`;
}

function flagNeg(f: Flag): string {
  return `${f.label} mulai *${dm(f.start)}* (${kt1(f.value)} kton)`;
}

export function csText(i: CsTextInput): string {
  const r = i.report,
    S = WA_SITES.map((s) => r.sites[s]);
  const today = isoToDate(witaIso(i.now));
  const lag = Math.round((isoToDate(witaIso(i.now, -1)).getTime() - r.cutoff.getTime()) / DAY);
  const year = today.getUTCFullYear();
  const L: string[] = [
    `📊 *Monitoring Coal Supply Chain ${year} – All Site (As of ${dmy(today)})*`,
    `🗓️ _Aktual s.d. ${dm(r.cutoff)}${lag > 0 ? ` ⚠️ data H-1 belum masuk (${lag} hari)` : ''} · Plan R3MMP ${dm(r.asOf)}–${dm(r.planEnd)}_`,
    '',
  ];

  // BAGIAN 1 · Outlook CG
  L.push(`⛏️ *BAGIAN 1 · OUTLOOK COAL GETTING ${year}*`);
  S.forEach((x) => L.push(`▪ ${x.label} ${mt(x.cg.full)} Mt`));
  L.push(`*Total ${mt(sum(S.map((x) => x.cg.full)))} Mt* _(YTD ${mt(sum(S.map((x) => x.cg.ytd)))} + plan ${mt(sum(S.map((x) => x.cg.plan)))} Mt)_`, '');

  // BAGIAN 2 · Outlook barging/shipment (barging adjusted / shipment = + floating stock)
  L.push(`🚢 *BAGIAN 2 · OUTLOOK BARGING/SHIPMENT ${year}*`);
  S.forEach((x) =>
    L.push(`▪ ${x.label} ${mt(x.barging.adjusted)} / ${mt(x.barging.shipment)} Mt${x.barging.cut < -NEG_EPS ? ` _(${kt(x.barging.cut)} kton)_` : ''}`),
  );
  const cutAll = sum(S.map((x) => x.barging.cut));
  L.push(
    `*Total ${mt(sum(S.map((x) => x.barging.adjusted)))} / ${mt(sum(S.map((x) => x.barging.shipment)))} Mt*${cutAll < -NEG_EPS ? ` _(${kt(cutAll)} kton)_` : ''}`,
    `_+ floating stock ${mt(r.floatingTotal)} Mt (shipment)_`,
    '',
  );

  // BAGIAN 3 · Outlook stock
  L.push('📦 *BAGIAN 3 · OUTLOOK STOCK*', '🏭 *1. Stockpile CPP (akhir barging)*');
  S.forEach((x) => {
    L.push(stockLine(x.label, x.cpp, dm(x.cpp.close.date), true));
    if (x.split) {
      const b = x.split.bmo.close.value,
        su = x.split.suaran.close.value;
      L.push(`   ↳ CPP BMO ${kt(b)} kton · ${capPct(b, x.split.bmo.cap)} · Suaran ${kt(su)} kton · ${capPct(su, x.split.suaran.cap)}`);
    }
  });
  const cO = sum(S.map((x) => x.cpp.open.value)),
    cC = sum(S.map((x) => x.cpp.close.value)),
    cCap = sum(S.map((x) => x.cpp.cap));
  L.push(`*Total: opening ${kt(cO)} kton (${dm(r.cutoff)}) → closing ${kt(cC)} kton* · ${capPct(cC, cCap)} kap.`, '');
  L.push('⛰️ *2. Pit ROM (akhir barging)*');
  S.forEach((x) => L.push(x.rom ? stockLine(x.label, x.rom, x.rom.flat ? 'tetap' : dm(x.rom.close.date), false) : `▪ ${x.label} tanpa Pit ROM`));
  const R = S.filter((x) => x.rom).map((x) => x.rom!);
  const rC = sum(R.map((x) => x.close.value));
  L.push(`*Total: opening ${kt(sum(R.map((x) => x.open.value)))} kton (${dm(r.cutoff)}) → closing ${kt(rC)} kton* · ${capPct(rC, sum(R.map((x) => x.cap)))} kap.`, '');

  // BAGIAN 4 · Issue
  L.push('⚠️ *BAGIAN 4 · ISSUE*');
  const M = S.filter((x) => x.mtd);
  if (M.length) {
    const m0 = M[0].mtd!;
    L.push(`📈 *CG harian untuk kejar plan ${monShort(m0.month)}* (sisa ${m0.remainingDays} hari)`);
    const behind = M.filter((x) => x.mtd!.gap < -NEG_EPS),
      ok = M.filter((x) => x.mtd!.gap >= -NEG_EPS);
    behind.forEach((x) => {
      const t = x.mtd!;
      L.push(`▪ ${x.label} ${two(t.planRate)} → *${two(t.required)} kton/hari* (${delta(t.required - t.planRate)}) · kurang ${kt(-t.gap)} kton`);
    });
    ok.forEach((x) => L.push(`▪ ${x.label} on track (+${kt(x.mtd!.gap)} kton)`));
    const pr = sum(M.map((x) => x.mtd!.planRate)),
      rq = sum(M.map((x) => x.mtd!.required));
    L.push(`*Total: ${two(pr)} → ${two(rq)} kton/hari (${delta(rq - pr)})*`);
  }
  const neg = S.flatMap((x) => x.negative);
  if (neg.length) {
    L.push('🔻 *Stock negatif*');
    neg.forEach((f) => L.push(`▪ ${flagNeg(f)}`));
    if (cutAll < -NEG_EPS) L.push(`▪ Dampak: barging terkoreksi ${kt(cutAll)} kton`);
  }
  const over = S.flatMap((x) => x.over);
  if (over.length) {
    L.push('⬇️ *Stock perlu diturunkan*');
    over.forEach((f) => L.push(`▪ ${f.label} > kapasitas mulai *${dm(f.start)}*${f.action ? ' → ' + f.action : ''}`));
  }
  const low = S.flatMap((x) => x.low);
  if (low.length) L.push('⬆️ *Stock perlu dinaikkan*', ...low.map((t) => `▪ ${t}`));
  L.push('');

  // BAGIAN 5 · ClickUp
  L.push('📋 *BAGIAN 5 · CRITICAL ACTIVITY (CLICKUP)*', '_⛔ overdue · ⏳ in progress · 🗓️ to do_');
  if (!i.tasks) L.push('_n/a: data ClickUp tidak bisa diambil saat ini_');
  else L.push(...(i.tasks.length ? taskLines(i.tasks, i.now, 25) : ['▪ Tidak ada task terbuka']));
  L.push('', `🔗 Dashboard: ${i.dashboardUrl}`, `📁 _Sumber: ${i.sourceName} · ${i.syncStamp ? `sync ${i.syncStamp}` : 'waktu sync tidak tersedia'}_`);
  return L.join('\n');
}

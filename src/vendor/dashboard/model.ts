// Port logika desain (docs/design/Main.dc.html) ke TypeScript: simulasi adjusted barging, KPI,
// isu otomatis (AI Insight), tabel penjabaran. Angka & teks harus identik dengan desain
// (dikunci tests/model.test.ts).
//
// File ini hanya PINTU: isinya ada di shared/model/*.ts. Jangan dihapus atau diganti model/index.ts:
// dashboard dan project "Coal Supply Chain WA Bot" mengimpor `shared/model.js`, dan Node tidak
// menerjemahkan `model.js` ke `model/index.ts`. Yang diekspor di sini = API publik; sisanya internal.
//
//   base.ts        site, bulan, warna desain, level isu
//   numbers.ts     fmt, pct, short, sum, axis
//   data.ts        DesignData, toDesignData, applyActual (cutoff), fullStockSeries, capOf
//   context.ts     state periode (N, DATES, SEGS, …) yang diisi setContext — lihat catatan di file itu
//   simulate.ts    simulasi adjusted barging & evaluasi per site
//   issues.ts      isu otomatis (AI Insight)
//   kpi.ts         kartu KPI
//   table.ts       tabel penjabaran produksi & adjusted barging
//   stockChart.ts  remarks chart stock
//   view.ts        buildView (dashboard) & evaluateSites (bot WA)
export { K, SITES, type Level, type Site, type Tab } from './model/base.js';
export { axis, fmt, short } from './model/numbers.js';
export { applyActual, capOf, fmtStamp, fullStockSeries, toDesignData, type DesignData, type FlowKey, type RemarkIn, type SiteData, type StockKey } from './model/data.js';
export type { Eval, Sim } from './model/simulate.js';
export type { Issue, IssueRow } from './model/issues.js';
export type { Card, KpiGroup } from './model/kpi.js';
export { ADJ_HEAD, type Cell, type TableRow } from './model/table.js';
export type { StockChartModel } from './model/stockChart.js';
export { buildView, evaluateSites, siteLabel, type View, type ViewModel } from './model/view.js';

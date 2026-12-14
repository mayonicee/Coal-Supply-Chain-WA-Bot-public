// Plan OPTA R3MMP dari Metabase (database OLAP OPTA) untuk laporan CG:
//   - Plan YTD Coal Getting (blok 3) = parameter 5 "Volume Pit to CPP" + 6 "Volume ROM to CPP"
//   - Plan Coal Barging Daily/MTD (blok 6–7) = parameter 9 "Coal Barging"
// SQL di bawah = SALINAN PERSIS R3MMP_SQL & R3MMP_BARG_SQL dari scm_opta_plan.py (Hermes), 2 Des 2026.
// Tab Plan di sheet TIDAK dipakai untuk barging karena belum memuat revisi R3MMP terbaru.
// Dijalankan sebagai query native lewat /api/dataset (tidak perlu Saved Question).
// BMO 1 dan BMO 2 DIJUMLAHKAN menjadi BMO 1&2; kalau datanya terpisah, keduanya wajib ada.
import type { CgSite, MonthlyPlan } from '../reports/cg/metrics.js';

export interface MetabaseCfg {
  url: string;
  apiKey: string;
  /** id database OLAP OPTA di Metabase (default 15). */
  dbId?: string;
}

export interface OptaPlan {
  /** Plan CG bulanan (Pit to CPP + ROM to CPP), untuk YTD. */
  cg: MonthlyPlan | null;
  /** Plan barging bulanan. */
  barging: MonthlyPlan | null;
  /** Kenapa cg/barging null. */
  errors: { cg?: string; barging?: string };
}

/** Nama site OPTA → site laporan. 'BMO_1'/'BMO_2' = komponen yang nanti dijumlahkan. */
export function optaSite(raw: string): CgSite | 'BMO_1' | 'BMO_2' | null {
  const k = String(raw).toUpperCase().replace(/[\s\-_]/g, '');
  if (k === 'LMO' || k === 'SMO' || k === 'GMO' || k === 'BMO3') return k;
  if (k === 'BMO' || k === 'BMO1&2' || k === 'BMO1+2' || k === 'BMO12') return 'BMO';
  if (k === 'BMO1') return 'BMO_1';
  if (k === 'BMO2') return 'BMO_2';
  return null;
}

const BULAN = ['januari', 'februari', 'maret', 'april', 'mei', 'juni', 'juli', 'agustus', 'september', 'oktober', 'november', 'desember'];

/** periode_bulan OPTA → 0–11. OPTA berisi nama bulan Indonesia ("Desember"); angka 1–12 & tanggal juga diterima. */
export function monthOf(v: unknown, year: number): number | null {
  const t = String(v ?? '').trim();
  const byName = BULAN.indexOf(t.toLowerCase());
  if (byName >= 0) return byName;
  if (typeof v === 'number' || /^\d{1,2}$/.test(t)) {
    const n = Number(t);
    return n >= 1 && n <= 12 ? n - 1 : null;
  }
  const m = t.match(/^(\d{4})-(\d{2})/);
  return m && Number(m[1]) === year ? Number(m[2]) - 1 : null;
}

/** Jumlahkan baris (bulan, site, nilai) yang lolos `keep` → plan bulanan per site. */
function aggregate(rows: Record<string, unknown>[], year: number, cols: [string, string, string], keep: (r: Record<string, unknown>) => boolean, label: string): MonthlyPlan {
  const [cM, cS, cV] = cols;
  const out: MonthlyPlan = {};
  const bmoParts = new Map<number, Set<string>>();
  for (const r of rows) {
    if (!keep(r)) continue;
    const m = monthOf(r[cM], year);
    let site = optaSite(String(r[cS] ?? ''));
    const v = Number(r[cV]);
    if (m == null || !site || !Number.isFinite(v)) continue;
    if (site === 'BMO_1' || site === 'BMO_2') {
      if (!bmoParts.has(m)) bmoParts.set(m, new Set());
      bmoParts.get(m)!.add(site);
      site = 'BMO';
    }
    const o = (out[site] ??= {});
    o[m] = (o[m] ?? 0) + v;
  }
  const bad = [...bmoParts].filter(([, s]) => s.size !== 2).map(([m]) => m + 1);
  if (bad.length) throw new Error(`OPTA R3MMP ${label}: BMO 1 dan BMO 2 tidak lengkap untuk bulan ${bad.join(', ')} (keduanya wajib ada agar BMO 1&2 benar)`);
  if (!Object.keys(out).length) throw new Error(`OPTA R3MMP ${label}: query tidak mengembalikan data`);
  return out;
}

const ranked = (paramFilter: string, note: string) => `WITH ranked AS (
  SELECT t.transaction_id, t.site_id, s.name AS site,
         d.parameter_id, d.periode_bulan, d.nilai,
         ROW_NUMBER() OVER (
           PARTITION BY t.transaction_id, d.parameter_id, d.periode_bulan
           ORDER BY d.send_count DESC, d.updated_at DESC, d.detail_id DESC) rn
  FROM optadb_live.transaction_detail_data_planning d
  JOIN optadb_live.transaction_data_planning t
         ON t.transaction_id = d.transaction_id
  JOIN optadb_live.opta_m_sites s ON s.id = t.site_id
  WHERE t.type_id = 7                       -- R3MMP
    AND d.periode_tahun = {year}
    AND ${paramFilter}
    AND t.site_id <> 1                      -- ${note}
)
SELECT site, periode_bulan AS bln, SUM(nilai) AS ton
FROM ranked WHERE rn = 1
GROUP BY 1, 2`;

/** R3MMP_SQL (Hermes): plan Coal Getting = Pit to CPP (5) + ROM to CPP (6). */
export const R3MMP_SQL = ranked('d.parameter_id IN (5, 6)            -- Pit to CPP + ROM to CPP', 'All Site = total, jangan dijumlah');
/** R3MMP_BARG_SQL (Hermes): plan Coal Barging (9). */
export const R3MMP_BARG_SQL = ranked('d.parameter_id = 9                  -- Coal Barging', 'All Site = total');

/** Hasil SQL (kolom site, bln, ton) → plan bulanan per site. */
export function sqlRowsToMonthly(rows: Record<string, unknown>[], year: number, label: string): MonthlyPlan {
  return aggregate(rows, year, ['bln', 'site', 'ton'], () => true, label);
}

/** Jalankan SQL native di Metabase → baris objek (nama kolom huruf kecil). */
export async function runNative(cfg: MetabaseCfg, sql: string): Promise<Record<string, unknown>[]> {
  const r = await fetch(`${cfg.url.replace(/\/$/, '')}/api/dataset`, {
    method: 'POST',
    headers: { 'x-api-key': cfg.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ database: Number(cfg.dbId || 15), type: 'native', native: { query: sql } }),
  });
  if (!r.ok) throw new Error(`Metabase HTTP ${r.status}`);
  const j = (await r.json()) as { data?: { cols?: { name: string }[]; rows?: unknown[][] }; error?: string };
  if (j.error) throw new Error(`Metabase: ${String(j.error).slice(0, 150)}`);
  const cols = (j.data?.cols ?? []).map((c) => c.name.toLowerCase());
  return (j.data?.rows ?? []).map((row) => Object.fromEntries(cols.map((c, i) => [c, row[i]])));
}

export async function fetchOptaPlan(cfg: MetabaseCfg, year: number): Promise<OptaPlan> {
  const out: OptaPlan = { cg: null, barging: null, errors: {} };
  if (!cfg.url || !cfg.apiKey) {
    out.errors.cg = out.errors.barging = 'METABASE_URL / METABASE_API_KEY belum diisi';
    return out;
  }
  const sql = (q: string) => q.split('{year}').join(String(Math.trunc(year)));
  const [cg, barg] = await Promise.allSettled([runNative(cfg, sql(R3MMP_SQL)), runNative(cfg, sql(R3MMP_BARG_SQL))]);
  const take = (r: PromiseSettledResult<Record<string, unknown>[]>, k: 'cg' | 'barging') => {
    try {
      if (r.status === 'rejected') throw r.reason;
      out[k] = sqlRowsToMonthly(r.value, year, k === 'cg' ? 'CG' : 'barging');
    } catch (e) {
      out.errors[k] = (e as Error).message;
    }
  };
  take(cg, 'cg');
  take(barg, 'barging');
  return out;
}

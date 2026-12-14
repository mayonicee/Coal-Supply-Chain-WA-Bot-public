// Menyusun SATU laporan (CG atau CS) + daftar masalah validasi. Tidak mengirim apa pun.
// Sumber data bisa diganti (dependency injection) supaya bisa dites tanpa internet.
import { buildCg } from '../../reports/cg/metrics.js';
import { cgText } from '../../reports/cg/text.js';
import type { WaTask } from '../../integrations/clickup/tasks.js';
import { fetchViewParents } from '../../integrations/clickup/view.js';
import { csText } from '../../reports/cs/text.js';
import { witaIso } from '../../lib/format.js';
import { DASHBOARD_URL, SOURCE_NAME, fetchSheetXlsx, loadWorkbook, pickCutoff } from '../../integrations/sheet.js';
import { fetchOptaPlan, type OptaPlan } from '../../integrations/metabase.js';
import { buildReport } from '../../reports/site/metrics.js';
import { validateText } from './validate.js';
import type { Report } from './schedule.js';

export interface Built {
  text: string;
  /** Kosong = valid untuk group Mining Operations Kemilau. */
  issues: string[];
  cutoff: string;
}

export interface Sources {
  xlsx(): Promise<ArrayBuffer>;
  /** Plan OPTA R3MMP: CG (YTD) + barging. */
  optaPlan(year: number): Promise<OptaPlan>;
  tasks(): Promise<WaTask[]>;
}

export function liveSources(env: Record<string, string | undefined>): Sources {
  return {
    xlsx: fetchSheetXlsx,
    optaPlan: (year) =>
      fetchOptaPlan(
        { url: env.METABASE_URL || 'https://metabase.beraucoal.co.id', apiKey: env.METABASE_API_KEY || '', dbId: env.METABASE_DB_ID || undefined },
        year,
      ),
    tasks: () => {
      const token = (env.ClickUp_API || env.CLICKUP_API || '').trim();
      if (!token) return Promise.reject(new Error('ClickUp_API kosong'));
      return fetchViewParents(token, env.CLICKUP_VIEW_ID || undefined);
    },
  };
}

/** Pesan error tanpa rahasia. */
const clean = (e: unknown, env: Record<string, string | undefined>) => {
  let s = String((e as Error)?.message ?? e);
  for (const k of ['METABASE_API_KEY', 'ClickUp_API', 'CLICKUP_API', 'FONNTE_TOKEN']) if (env[k]) s = s.split(env[k]!).join('***');
  return s.slice(0, 200);
};

export async function buildOne(kind: Report, now: number, src: Sources, env: Record<string, string | undefined> = {}, cutoffOverride?: string): Promise<Built> {
  const loaded = loadWorkbook(await src.xlsx(), now);
  const cutoff = cutoffOverride || pickCutoff(witaIso(now, -1), loaded.lastActual);
  const common = { now, syncStamp: loaded.syncStamp, dashboardUrl: DASHBOARD_URL, sourceName: SOURCE_NAME };
  const issues: string[] = [];
  let text: string;
  if (kind === 'CG') {
    let opta: OptaPlan | null = null;
    try {
      opta = await src.optaPlan(Number(cutoff.slice(0, 4)));
      if (opta.errors.cg) issues.push(`Metabase plan CG: ${clean(opta.errors.cg, env)}`);
      if (opta.errors.barging) issues.push(`Metabase plan barging: ${clean(opta.errors.barging, env)}`);
    } catch (e) {
      issues.push(`Metabase: ${clean(e, env)}`);
    }
    const cg = buildCg(loaded.wb, cutoff, opta);
    issues.push(...cg.issues);
    text = cgText({ report: cg, ...common });
  } else {
    let tasks: WaTask[] | null = null;
    try {
      tasks = await src.tasks();
    } catch (e) {
      issues.push(`ClickUp: ${clean(e, env)}`);
    }
    text = csText({ report: buildReport(loaded.wb, loaded.D, cutoff), tasks, ...common });
  }
  if (loaded.wb.warnings.length) issues.push(`Parser sheet: ${loaded.wb.warnings.length} peringatan`);
  for (const p of validateText(kind, text, now, DASHBOARD_URL)) if (!issues.includes(p)) issues.push(p);
  return { text, issues: [...new Set(issues)], cutoff };
}

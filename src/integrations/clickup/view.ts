// Bagian 5 laporan CS: task PARENT (bukan subtask) di view ClickUp
// https://app.clickup.com/9018890664/v/db/8ct2pd8-71958 yang belum selesai.
// Token di env ClickUp_API (sama dengan dashboard). Hasilnya berbentuk WaTask supaya ikon & urutan
// memakai taskLines() yang sudah ada di tasks.ts.
import type { WaTask } from './tasks.js';

export const DEFAULT_VIEW_ID = '8ct2pd8-71958';
const API = 'https://api.clickup.com/api/v2';

interface CuField {
  name: string;
  type: string;
  value?: unknown;
  type_config?: { options?: { id: string; name?: string; label?: string; orderindex?: number }[] };
}
export interface CuTask {
  name: string;
  parent?: string | null;
  status: { status: string; type: string };
  due_date?: string | null;
  custom_fields?: CuField[];
}

/** Nilai custom field: drop_down → nama opsi, labels → nama-nama opsi. */
export function field(t: CuTask, name: string): string {
  const f = (t.custom_fields || []).find((x) => x.name === name && x.value != null && x.value !== '');
  if (!f) return '';
  const opts = f.type_config?.options || [];
  if (f.type === 'drop_down') return opts.find((o) => o.orderindex === f.value || o.id === f.value)?.name || '';
  if (f.type === 'labels') {
    const ids = ([] as unknown[]).concat(f.value);
    return opts.filter((o) => ids.includes(o.id)).map((o) => o.label || o.name).join(', ');
  }
  return String(f.value).trim();
}

/** Parent saja + belum done/closed → WaTask. */
export function toParentTasks(tasks: CuTask[]): WaTask[] {
  return tasks
    .filter((t) => !t.parent)
    .filter((t) => !['done', 'closed'].includes(t.status.type) && !['done', 'complete', 'completed', 'closed'].includes(t.status.status.toLowerCase()))
    .map((t) => ({ name: t.name, status: t.status.status, site: field(t, 'Site Operation'), dic: field(t, 'DIC'), due: t.due_date ? Number(t.due_date) : null }));
}

export async function fetchViewParents(token: string, viewId = DEFAULT_VIEW_ID): Promise<WaTask[]> {
  const all: CuTask[] = [];
  for (let page = 0; page < 20; page++) {
    const r = await fetch(`${API}/view/${encodeURIComponent(viewId)}/task?page=${page}`, { headers: { Authorization: token } });
    if (!r.ok) throw new Error(`ClickUp HTTP ${r.status}`);
    const j = (await r.json()) as { tasks?: CuTask[]; last_page?: boolean };
    all.push(...(j.tasks || []));
    if (j.last_page !== false || !(j.tasks || []).length) break;
  }
  return toParentTasks(all);
}

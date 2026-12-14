// LANGKAH 1 dari 3: file xlsx -> data siap hitung (pakai parser dashboard yang sama).
import * as XLSX from 'xlsx';
import { SHEET_ID } from '../vendor/dashboard/config.js';
import { toDesignData } from '../vendor/dashboard/model.js';
import { parseWorkbook } from '../vendor/dashboard/parseWorkbook.js';
import type { Workbook } from '../vendor/dashboard/types.js';
import type { DesignData } from '../vendor/dashboard/model.js';
import { dm } from '../lib/format.js';

export const SOURCE_NAME = 'Simulasi supply chain harian 2026.xlsx';
export const DASHBOARD_URL = 'https://monitoring-coal-supply-chain-26.vercel.app';
const EXPORT_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=xlsx`;

export interface Loaded {
  wb: Workbook;
  D: DesignData;
  /** `26 Nov 08:22 WITA` dari OPTA_sync_log!K1 (ditulis Apps Script), atau null. */
  syncStamp: string | null;
  /**
   * Tanggal aktual terakhir (ISO) yang sudah diisi OPTA = tanggal terbesar di kolom E OPTA_sync_log.
   * Data OPTA telat 1–3 hari, jadi ini bisa lebih awal dari "kemarin". null bila log tidak ada.
   */
  lastActual: string | null;
}

/** Ambil export xlsx Google Sheet (sama dengan api/xlsx.js). Hanya jalan di server/Node. */
export async function fetchSheetXlsx(): Promise<ArrayBuffer> {
  const r = await fetch(EXPORT_URL, { redirect: 'follow' });
  const type = r.headers.get('content-type') || '';
  if (!r.ok || type.includes('text/html')) throw new Error(`Google Sheet tidak bisa diambil (HTTP ${r.status}). Pastikan di-share "Anyone with the link".`);
  return r.arrayBuffer();
}

export function loadWorkbook(buf: ArrayBuffer, loadedAt: number): Loaded {
  const wb = parseWorkbook(buf);
  const D = toDesignData(wb, SOURCE_NAME, loadedAt);
  const log = readSyncLog(buf);
  return { wb, D, syncStamp: log.stamp, lastActual: log.lastActual };
}

/**
 * Sheet OPTA_sync_log (ditulis Apps Script):
 * - K1 = `yyyy-MM-dd HH:mm:ss WITA` waktu sync terakhir
 * - kolom E (mulai baris 2) = tanggal data tiap sel yang diisi dari OPTA
 */
export function readSyncLog(buf: ArrayBuffer): { stamp: string | null; lastActual: string | null } {
  try {
    const x = XLSX.read(buf, { type: 'array', sheets: ['OPTA_sync_log'] });
    const sh = x.Sheets['OPTA_sync_log'];
    if (!sh) return { stamp: null, lastActual: null };
    const v = sh['K1']?.v;
    const m = typeof v === 'string' && v.match(/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/);
    const stamp = m ? `${dm(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])))} ${m[4]}:${m[5]} WITA` : null;
    let lastActual: string | null = null;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sh, { header: 1, raw: false });
    for (const row of rows.slice(1)) {
      const d = String(row?.[4] ?? '').trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && (!lastActual || d > lastActual)) lastActual = d;
    }
    return { stamp, lastActual };
  } catch {
    return { stamp: null, lastActual: null };
  }
}

/**
 * Cutoff default bot: tanggal aktual terakhir dari OPTA, tapi tidak lebih dari kemarin (WITA).
 * Tanpa log (mis. file lama) → kemarin, sama seperti dashboard.
 */
export function pickCutoff(yesterday: string, lastActual: string | null): string {
  return lastActual && lastActual < yesterday ? lastActual : yesterday;
}

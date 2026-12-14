// Cutoff default pengecek = cutoff default laporan (pickCutoff() di src/integrations/sheet.ts):
// tanggal aktual terakhir dari OPTA_sync_log, maksimal kemarin (WITA). Jadi pengecek & bot selalu sama.
import { witaIso } from '../../src/lib/format.js';
import { pickCutoff } from '../../src/integrations/sheet.js';

export interface CutoffChoice {
  cutoff: string;
  /** Asal cutoff, untuk ditampilkan di baris pertama output. */
  source: string;
}

export function resolveCutoff(optCutoff: string | undefined, now: number, lastActual: string | null): CutoffChoice {
  if (optCutoff) return { cutoff: optCutoff, source: 'opsi --cutoff' };
  const yesterday = witaIso(now, -1);
  const cutoff = pickCutoff(yesterday, lastActual);
  if (!lastActual) return { cutoff, source: 'kemarin WITA; OPTA_sync_log tidak ada' };
  return cutoff === lastActual && lastActual < yesterday
    ? { cutoff, source: 'dari OPTA_sync_log' }
    : { cutoff, source: `kemarin WITA; OPTA_sync_log s.d. ${lastActual}` };
}

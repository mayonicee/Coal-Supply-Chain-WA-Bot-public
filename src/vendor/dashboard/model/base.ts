// Konstanta dasar model: daftar site, nama bulan, warna desain, level isu.
export const SITES = ['LMO', 'BMO', 'SMO', 'GMO', 'BMO3'] as const;
export type Site = (typeof SITES)[number];
export type Tab = 'ALL' | Site;

export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const MONL = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const DAY = 864e5;

/** Warna desain sebagai CSS variable (nilai light = hex asli desain, lihat index.css). */
export const K = {
  ink: 'var(--ink)',
  text2: 'var(--text2)',
  muted: 'var(--muted)',
  grey: 'var(--grey)',
  red: 'var(--red)',
  headBg: 'var(--head-bg)',
  headFg: 'var(--head-fg)',
  rowYtd: 'var(--row-ytd)',
  rowTotal: 'var(--row-total)',
  rowGrand: 'var(--row-grand)',
  blue: 'var(--blue)',
  teal: 'var(--teal)',
  teal2: 'var(--teal2)',
  orange: 'var(--orange)',
  brown: 'var(--brown)',
  purple: 'var(--purple)',
  slate: 'var(--slate)',
  amber: 'var(--amber)',
};

export interface Level {
  tag: string;
  fg: string;
  bg: string;
}
export const LV: Record<'crit' | 'warn' | 'info' | 'ok', Level> = {
  crit: { tag: 'KRITIS', fg: 'var(--red)', bg: 'var(--red-bg)' },
  warn: { tag: 'PERHATIAN', fg: 'var(--warn-fg)', bg: 'var(--warn-bg)' },
  info: { tag: 'INFO', fg: 'var(--blue)', bg: 'var(--info-bg)' },
  ok: { tag: 'AMAN', fg: 'var(--green)', bg: 'var(--green-bg)' },
};
export const RED = K.red,
  INK = K.ink;

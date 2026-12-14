/** Nilai harian/bulanan. null = sel kosong (jangan dianggap 0 supaya garis chart putus). */
export type Series = (number | null)[];

/** Site kanonik untuk filter. `BMO 1&2` digabung ke `BMO`. BUMA/MTL = kontraktor hauling. */
export type SiteKey = 'LMO' | 'BMO' | 'SMO' | 'GMO' | 'BMO3' | 'Suaran' | 'BUMA' | 'MTL';

export const FILTER_SITES = ['LMO', 'BMO', 'SMO', 'GMO', 'BMO3', 'Suaran'] as const;
export type FilterSite = (typeof FILTER_SITES)[number] | 'All';

export type DailySectionId =
  | 'cg'
  | 'hauling'
  | 'cgCum'
  | 'haulingCum'
  | 'barging'
  | 'bargingCum'
  | 'cppStock'
  | 'ptr'
  | 'rtc'
  | 'ptc'
  | 'ptcRtc'
  | 'pitRom'
  | 'capPitRom'
  | 'capCpp';

export interface SiteRow {
  /** Label bersih apa adanya dari Excel, mis. `BMO 1&2`. */
  label: string;
  site: SiteKey | null;
  /** Nomor baris Excel (1-based) untuk pesan error/debug. */
  excelRow: number;
  /** Kolom B (`YTD Sep` / nilai awal). */
  ytd: number | null;
  values: Series;
  total: number | null;
}

export interface DailySection {
  id: DailySectionId;
  label: string;
  excelRow: number;
  /** Nilai pada baris section itu sendiri (total section), kalau ada. */
  ytd: number | null;
  values: Series;
  hasOwnValues: boolean;
  total: number | null;
  rows: SiteRow[];
}

export interface DailyData {
  /** Serial Excel tiap kolom tanggal. */
  serials: number[];
  /** `YYYY-MM-DD` sejajar dengan `serials`. */
  dates: string[];
  sections: Partial<Record<DailySectionId, DailySection>>;
}

export type PlanSectionId =
  | 'cgActual'
  | 'bargingActual'
  | 'ptr'
  | 'proratePtr'
  | 'rtc'
  | 'prorateRtc'
  | 'hauling'
  | 'prorateHauling'
  | 'ptc'
  | 'proratePtc'
  | 'barging'
  | 'prorateBarging'
  | 'stockOnBarge';

export interface PlanMonth {
  /** 0 = Jan ... 11 = Dec */
  month: number;
  label: string;
  /** Header berupa serial tanggal (Jan–Sep = bulan aktual); Oct–Dec berupa teks. */
  actual: boolean;
  year: number | null;
}

export interface PlanSection {
  id: PlanSectionId;
  label: string;
  excelRow: number;
  /** Blok di bawah header `R3MMP`. */
  r3mmp: boolean;
  values: Series;
  hasOwnValues: boolean;
  total: number | null;
  rows: SiteRow[];
}

export interface PlanData {
  months: PlanMonth[];
  sections: Partial<Record<PlanSectionId, PlanSection>>;
}

export type RemarkStatus = 'done' | 'progress' | 'delay' | 'other';

export interface Remark {
  site: string;
  siteKey: SiteKey | null;
  no: number | string | null;
  activity: string;
  dic: string;
  status: string;
  statusKey: RemarkStatus;
  remarks: string;
  excelRow: number;
}

export interface ParseIssue {
  sheet: string;
  row?: number;
  message: string;
}

export interface Workbook {
  daily: DailyData;
  plan: PlanData | null;
  remarks: Remark[];
  /** Masalah yang tidak fatal (section hilang, label tak dikenal, dll). */
  warnings: ParseIssue[];
}

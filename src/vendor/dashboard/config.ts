// Konstanta yang di desain asli ditulis manual (bukan dari Excel). Ubah di sini bila berubah.

/**
 * Google Sheet "Simulasi supply chain harian 2026" (hasil konversi xlsx, diisi OPTA Sync — lihat apps-script/).
 * Harus di-share "Anyone with the link" (Viewer). Dashboard mengambil export xlsx-nya.
 * Bila ID berubah, ganti juga SHEET_ID di api/xlsx.js.
 */
export const SHEET_ID = '1FcbzjAWYETLT72RGZY4OZfhnRVrt-NWdAoL852jDUJQ';
/**
 * Path same-origin ke export Sheet (proxy Vite saat dev, function api/xlsx.js di Vercel).
 * Fetch langsung dari browser ditolak (Sec-Fetch-Site cross-site / tanpa CORS), lihat Fix #1.
 */
export const DRIVE_URL = '/api/xlsx';

/** Task URGENT ClickUp (function api/clickup.js; token di env ClickUp_API, hanya di server). */
export const CLICKUP_URL = '/api/clickup';

/** Cadangan bila Drive tidak terjangkau. */
export const FALLBACK_XLSX_URL = '/data/supply-chain.xlsx';

/** Interval sinkron otomatis dari Drive. */
export const AUTO_REFRESH_MS = 15 * 60 * 1000;

/** Floating stock (input manual, menggantikan "Stock on Barge" sheet Plan). */
export const FLOAT_STOCK = {
  asOf: 'End Sep 2026',
  sites: { LMO: 27930, BMO: 124721, SMO: 26576, GMO: 73861, BMO3: 30982 } as Record<string, number>,
};

/** Floating stock untuk kartu "Coal shipment 2026" (prop `floatingStock` di desain, default 132.000 t). */
export const FLOATING_STOCK_SHIPMENT = 132000;

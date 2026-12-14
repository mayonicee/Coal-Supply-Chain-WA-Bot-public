// Pengganti library `xlsx` saat kode bot dijalankan di Google Apps Script.
//
// Parser dashboard (src/vendor/dashboard/parseWorkbook.ts) dan readSyncLog (src/integrations/sheet.ts)
// hanya memakai 3 hal dari xlsx: read(), utils.sheet_to_json(header:1) dan utils.encode_col().
// Di Apps Script, isi sel dibaca langsung dengan getValues()/getDisplayValues(), lalu dimasukkan ke
// sini dengan setWorkbook(). Jadi rumus bot TIDAK ditulis ulang: kode yang sama persis ikut dibundel.

export type Cell = string | number | boolean | Date | null;

export interface ShimSheet {
  /** Seperti sheet_to_json({ header: 1, raw: true, defval: null }): angka mentah, tanggal = serial, kosong = null. */
  values: Cell[][];
  /** Seperti sheet_to_json({ header: 1, raw: false }): teks yang tampil di sel. */
  display?: string[][];
}
export interface ShimWorkbook {
  SheetNames: string[];
  Sheets: Record<string, ShimSheet>;
}

let current: ShimWorkbook | null = null;

const decodeCol = (s: string) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/**
 * Muat isi spreadsheet (dipanggil Apps Script sebelum parseWorkbook/loadWorkbook).
 * Tiap sheet juga bisa dibaca per sel seperti objek xlsx (`sheet['K1'].v`), dipakai readSyncLog.
 */
export function setWorkbook(wb: ShimWorkbook): void {
  const Sheets: Record<string, ShimSheet> = {};
  for (const name of wb.SheetNames)
    Sheets[name] = new Proxy(wb.Sheets[name], {
      get(t, prop) {
        if (typeof prop === 'string') {
          const m = /^([A-Z]+)(\d+)$/.exec(prop);
          if (m) {
            const v = t.values[Number(m[2]) - 1]?.[decodeCol(m[1])];
            return v == null ? undefined : { v };
          }
        }
        return (t as unknown as Record<string | symbol, unknown>)[prop];
      },
    });
  current = { SheetNames: wb.SheetNames, Sheets };
}

export function read(_data?: unknown, opts?: { sheets?: string[] }): ShimWorkbook {
  if (!current) throw new Error('Isi spreadsheet belum dimuat (setWorkbook belum dipanggil)');
  if (!opts?.sheets) return current;
  const names = current.SheetNames.filter((n) => opts.sheets!.includes(n));
  return { SheetNames: names, Sheets: Object.fromEntries(names.map((n) => [n, current!.Sheets[n]])) };
}

function encode_col(c: number): string {
  let s = '';
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function sheet_to_json(sh: ShimSheet | undefined, opts?: { raw?: boolean }): Cell[][] {
  if (!sh) return [];
  if (opts && opts.raw === false) return (sh.display ?? sh.values.map((r) => r.map((v) => (v == null ? '' : String(v))))).map((r) => r.slice());
  return sh.values.map((r) => r.slice());
}

export const utils = { sheet_to_json, encode_col };
export default { read, utils };

// Kunci data Metabase palsu dari teks SQL. Logika SAMA dengan mb_key() di harness_lydia.py.
export function mbKey(sql) {
  if (sql.includes('transaction_data_planning')) return sql.includes('parameter_id = 9') ? 'r3mmp_barg' : 'r3mmp_cg';
  if (sql.includes('WITH dedup')) {
    const first = sql.match(/'(\d{4}-\d{2}-\d{2})'/)[1];
    const plist = sql.match(/parameter_id IN \(([^)]*)\)/)[1];
    return `series|${first}|${plist}`;
  }
  const day = sql.match(/periode = '([^']+)'/)[1];
  if (sql.includes('WITH ranked')) return `bargday|${day}`;
  if (sql.includes('parameter_id = 3')) return `p3|${day}`;
  return `status|${day}|${sql.match(/parameter_id IN \(([^)]*)\)/)[1]}`;
}

/** Jawaban palsu: salinan baris, atau lempar error bila nilainya {__error__}. */
export function mbAnswer(metabase, sql) {
  const v = (metabase || {})[mbKey(sql)] ?? [];
  if (!Array.isArray(v) && v && '__error__' in v) throw Object.assign(new Error(v.__error__), { name: 'RuntimeError' });
  return v.map((r) => ({ ...r }));
}

// Format angka & skala sumbu versi desain (dipakai teks KPI, isu, tabel, dan bot WA).

export function fmt(n: number) {
  const r = Math.round(n);
  return (r < 0 ? '−' : '') + Math.abs(r).toLocaleString('id-ID');
}
export function pct(a: number, b: number) {
  return a < 0 ? 'defisit' : Math.round((a / b) * 100) + '%';
}
/** Label sumbu desain: `450 kt`, `1,2 Mt`. */
export function short(v: number) {
  const a = Math.abs(v),
    sg = v < 0 ? '−' : '';
  if (a >= 1e6) return sg + (a / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' Mt';
  if (a >= 1e3) return sg + Math.round(a / 1e3).toLocaleString('id-ID') + ' kt';
  return sg + Math.round(a);
}
export function sum(a: number[]) {
  return a.reduce((s, v) => s + v, 0);
}
/** Skala sumbu "rapi" (port `axis()` desain). */
export function axis(lo: number, hi: number, maxTicks = 6) {
  if (hi <= lo) hi = lo + 1;
  const raw = (hi - lo) / maxTicks,
    mag = Math.pow(10, Math.floor(Math.log10(raw)));
  let step = mag * 10;
  for (const m of [1, 2, 2.5, 5, 10]) {
    const st = m * mag;
    if (Math.ceil(hi / st - 1e-9) - Math.floor(lo / st + 1e-9) <= maxTicks) {
      step = st;
      break;
    }
  }
  const out = { lo: Math.floor(lo / step + 1e-9) * step, hi: Math.ceil(hi / step - 1e-9) * step, step, ticks: [] as number[] };
  for (let v = out.lo; v <= out.hi + step / 2; v += step) out.ticks.push(Math.abs(v) < 1e-6 ? 0 : v);
  return out;
}

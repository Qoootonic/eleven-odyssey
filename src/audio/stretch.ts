/** 声の高さを変えずに、話す速さだけを変える（WSOLA）。rate が大きいほど速い */
export function stretch(x: Float32Array, sr: number, rate: number): Float32Array<ArrayBuffer> {
  const n = Math.round(sr * 0.03), hop = n >> 1, reach = Math.round(sr * 0.009), len = Math.max(1, Math.round(x.length / rate)), out = new Float32Array(len + n);
  if (Math.abs(rate - 1) < 0.01 || x.length < n * 2) return new Float32Array(x);
  const w = Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  let from = 0;
  for (let o = 0; o < len; o += hop) {
    let at = Math.round(o * rate);
    if (o > 0) { // 前の続きに、いちばん自然につながる場所を探す
      const next = from + hop; let best = -Infinity, pick = at;
      const score = (p: number, step: number) => { let c = 0, e = 1e-9; for (let i = 0; i < hop; i += step) { const a = x[p + i] ?? 0, b = x[next + i] ?? 0; c += a * b; e += a * a; } return c / Math.sqrt(e); };
      for (let p = Math.max(0, at - reach); p <= at + reach; p += 6) { const s = score(p, 11); if (s > best) { best = s; pick = p; } }
      best = -Infinity; const mid = pick;
      for (let p = Math.max(0, mid - 5); p <= mid + 5; p++) { const s = score(p, 5); if (s > best) { best = s; pick = p; } }
      at = pick;
    }
    for (let i = 0; i < n && o + i < out.length; i++) out[o + i] += (x[at + i] ?? 0) * (o === 0 && i < hop ? 1 : w[i]);
    from = at;
  }
  return out.slice(0, len);
}

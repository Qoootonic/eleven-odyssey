/**
 * どの端末でも最後の1桁まで同じ答えになる三角関数など。
 * ブラウザの Math.sin などは機種によってわずかに違い、オンライン対戦で2台の試合がずれる原因になるので、
 * 結果が規格で決まっている四則演算と平方根だけで計算する。
 */
const P1 = 1.5707963267341256, P2 = 6.077100506506192e-11; // π/2 を2つに分けて桁落ちを防ぐ
const ks = (x: number) => { const z = x * x; return x + x * z * (-1.66666666666666324348e-1 + z * (8.33333333332248946124e-3 + z * (-1.98412698298579493134e-4 + z * (2.75573137070700676789e-6 + z * (-2.50507602534068634195e-8 + z * 1.58969099521155010221e-10))))); };
const kc = (x: number) => { const z = x * x; return 1 - z / 2 + z * z * (4.16666666666666019037e-2 + z * (-1.38888888888741095749e-3 + z * (2.48015872894767294178e-5 + z * (-2.75573143513906633035e-7 + z * (2.08757232129817482790e-9 + z * -1.13596475577881948265e-11))))); };
export function sin(x: number): number {
  const k = Math.round(x / (Math.PI / 2)), r = x - k * P1 - k * P2, q = k & 3;
  return q === 0 ? ks(r) : q === 1 ? kc(r) : q === 2 ? -ks(r) : -kc(r);
}
export function cos(x: number): number {
  const k = Math.round(x / (Math.PI / 2)), r = x - k * P1 - k * P2, q = k & 3;
  return q === 0 ? kc(r) : q === 1 ? -ks(r) : q === 2 ? -kc(r) : ks(r);
}
/** 0〜1 の範囲。半角の公式で小さくしてから級数で求める */
function at(v: number): number {
  let x = v;
  for (let i = 0; i < 3; i++) x = x / (1 + Math.sqrt(1 + x * x));
  const z = x * x;
  let s = 0;
  for (let n = 17; n >= 1; n -= 2) s = 1 / n - z * s;
  return 8 * x * s;
}
export function atan2(y: number, x: number): number {
  const a = Math.abs(x), b = Math.abs(y);
  if (a === 0 && b === 0) return x < 0 || Object.is(x, -0) ? (Object.is(y, -0) ? -Math.PI : Math.PI) : y;
  let r = a >= b ? at(b / a) : Math.PI / 2 - at(a / b);
  if (x < 0) r = Math.PI - r;
  return y < 0 || Object.is(y, -0) ? -r : r;
}
const L1 = 0.693147180369123816490, L2 = 1.90821492927058770002e-10;
export function exp(x: number): number {
  if (x < -700) return 0;
  const k = Math.round(x / Math.LN2), r = x - k * L1 - k * L2;
  let s = 1;
  for (let n = 14; n >= 1; n--) s = 1 + (r * s) / n;
  for (let i = Math.abs(k); i > 0; i--) s = k > 0 ? s * 2 : s / 2;
  return s;
}
function ln(v: number): number {
  let x = v, k = 0;
  while (x > Math.SQRT2) { x /= 2; k++; }
  while (x < Math.SQRT1_2) { x *= 2; k--; }
  const f = (x - 1) / (x + 1), z = f * f;
  let s = 0;
  for (let n = 21; n >= 1; n -= 2) s = 1 / n + z * s;
  return 2 * f * s + k * Math.LN2;
}
/** a は0以上 */
export const pow = (a: number, b: number) => (a <= 0 ? 0 : exp(b * ln(a)));
export const sq = (a: number) => a * a;

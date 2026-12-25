import { sq } from './dmath.ts';
import type { Pos } from './types.ts';
/** d: 0=最終ライン 1=最前線, w: -1〜1 攻める向きに対して 左(-)右(+) */
export interface Slot { pos: Pos; d: number; w: number; label: string }
const s = (pos: Pos, label: string, d: number, w: number): Slot => ({ pos, label, d, w });
const gk = s('GK', 'GK', 0, 0);
const back4 = [s('DF', 'LB', 0.1, -0.8), s('DF', 'CB', 0, -0.27), s('DF', 'CB', 0, 0.27), s('DF', 'RB', 0.1, 0.8)];

export const FORMATIONS: Record<string, Slot[]> = {
  '4-4-2': [gk, ...back4,
    s('MF', 'LM', 0.55, -0.85), s('MF', 'CM', 0.42, -0.25), s('MF', 'CM', 0.42, 0.25), s('MF', 'RM', 0.55, 0.85),
    s('FW', 'ST', 0.95, -0.22), s('FW', 'ST', 1, 0.22)],
  '4-3-3': [gk, ...back4,
    s('MF', 'DM', 0.33, 0), s('MF', 'CM', 0.52, -0.38), s('MF', 'CM', 0.52, 0.38),
    s('FW', 'LW', 0.9, -0.85), s('FW', 'ST', 1, 0), s('FW', 'RW', 0.9, 0.85)],
  '4-2-3-1': [gk, ...back4,
    s('MF', 'DM', 0.36, -0.24), s('MF', 'DM', 0.36, 0.24),
    s('MF', 'LW', 0.78, -0.85), s('MF', 'AM', 0.72, 0), s('MF', 'RW', 0.78, 0.85), s('FW', 'ST', 1, 0)],
  '3-4-2-1': [gk, s('DF', 'CB', 0, -0.48), s('DF', 'CB', -0.03, 0), s('DF', 'CB', 0, 0.48),
    s('MF', 'LM', 0.5, -0.9), s('MF', 'DM', 0.36, -0.22), s('MF', 'DM', 0.36, 0.22), s('MF', 'RM', 0.5, 0.9),
    s('MF', 'AM', 0.78, -0.4), s('MF', 'AM', 0.78, 0.4), s('FW', 'ST', 1, 0)],
  '4-1-4-1': [gk, ...back4,
    s('MF', 'DM', 0.3, 0), s('MF', 'LM', 0.62, -0.85), s('MF', 'CM', 0.56, -0.28), s('MF', 'CM', 0.56, 0.28), s('MF', 'RM', 0.62, 0.85), s('FW', 'ST', 1, 0)],
  '3-5-2': [gk, s('DF', 'CB', 0, -0.48), s('DF', 'CB', -0.03, 0), s('DF', 'CB', 0, 0.48),
    s('MF', 'LM', 0.48, -0.9), s('MF', 'DM', 0.34, 0), s('MF', 'CM', 0.55, -0.32), s('MF', 'CM', 0.55, 0.32), s('MF', 'RM', 0.48, 0.9),
    s('FW', 'ST', 0.96, -0.24), s('FW', 'ST', 1, 0.24)],
  '5-3-2': [gk, s('DF', 'LB', 0.16, -0.88), s('DF', 'CB', 0, -0.42), s('DF', 'CB', -0.03, 0), s('DF', 'CB', 0, 0.42), s('DF', 'RB', 0.16, 0.88),
    s('MF', 'CM', 0.46, -0.42), s('MF', 'DM', 0.38, 0), s('MF', 'CM', 0.46, 0.42), s('FW', 'ST', 0.95, -0.24), s('FW', 'ST', 1, 0.24)],
  '5-4-1': [gk, s('DF', 'LB', 0.14, -0.88), s('DF', 'CB', 0, -0.42), s('DF', 'CB', -0.03, 0), s('DF', 'CB', 0, 0.42), s('DF', 'RB', 0.14, 0.88),
    s('MF', 'LM', 0.55, -0.8), s('MF', 'CM', 0.4, -0.25), s('MF', 'CM', 0.4, 0.25), s('MF', 'RM', 0.55, 0.8), s('FW', 'ST', 1, 0)],
};

const LINE: Record<Pos, number> = { GK: 0, DF: 1, MF: 2, FW: 3 };
/** 本来と違う位置での力の出具合 */
export const fitness = (pos: Pos, slot: Pos) => (pos === slot ? 1 : pos === 'GK' || slot === 'GK' ? 0.75 : Math.abs(LINE[pos] - LINE[slot]) > 1 ? 0.91 : 0.96);

/** 陣形を変えたとき、いまの位置と本来のポジションに近い枠へ選手を割り振る。戻り値[i] は i 番目の選手の新しい枠 */
export function reassign(from: Slot[], to: Slot[], pos: Pos[]): number[] {
  const cost = (i: number, j: number) => sq(from[i].d - to[j].d) * 3 + sq(from[i].w - to[j].w) + (1 - fitness(pos[i], to[j].pos)) * 9;
  const r = from.map((_, i) => i);
  for (let again = true; again;) {
    again = false;
    for (let i = 1; i < r.length; i++) for (let k = i + 1; k < r.length; k++) {
      if (cost(i, r[k]) + cost(k, r[i]) < cost(i, r[i]) + cost(k, r[k]) - 1e-9) { [r[i], r[k]] = [r[k], r[i]]; again = true; }
    }
  }
  return r;
}

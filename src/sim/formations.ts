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
};

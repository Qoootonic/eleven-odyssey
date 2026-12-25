import type { Kit, PlayerData, Pos, TeamData } from '../sim/types.ts';
import { Rng } from '../sim/util.ts';

/** 架空のクラブ。名前も選手もこのゲームのために作ったもの */
const BASE: [string, string, string, string, string, number, string, NonNullable<NonNullable<TeamData['tactics']>['style']>][] = [
  // 名前、略称、シャツ、パンツ、番号の色、強さ、陣形、攻め方
  ['凪浜マリナス', 'NGH', '#1f6fd6', '#ffffff', '#ffffff', 68, '4-3-3', 'side'],
  ['緋山フレイム', 'HYM', '#d42b2b', '#2a1414', '#ffffff', 71, '4-4-2', 'counter'],
  ['翠森ヴェルデン', 'MDM', '#1f9a55', '#f4f4f4', '#ffffff', 66, '4-2-3-1', 'balance'],
  ['雷原ボルタス', 'RIG', '#f3c81e', '#1c2340', '#1c2340', 73, '3-4-2-1', 'center'],
  ['月影ノクターン', 'TKG', '#3a2a7a', '#d9d4f2', '#ffffff', 69, '4-2-3-1', 'center'],
  ['白峰アルペン', 'SRM', '#f4f6fa', '#4aa3d8', '#1c3a66', 67, '4-4-2', 'side'],
  ['橙崎サンライズ', 'TOZ', '#f07a1c', '#ffffff', '#ffffff', 65, '4-3-3', 'counter'],
  ['黒鉄アイアンズ', 'KRG', '#23262e', '#d8b13a', '#ffffff', 74, '3-4-2-1', 'balance'],
];
export const SEI = ['朝凪', '音羽', '鏡石', '霧島', '九重', '小夜', '鷺沼', '白波', '千早', '月岡', '時任', '七瀬', '羽衣', '氷室', '風早', '真澄', '御影', '八雲', '夕霧', '若桐', '有栖', '葛城', '桐生', '天城', '桜庭', '神楽', '椿原', '玖珂', '綾瀬', '不知火'];
export const MEI = ['蒼真', '光牙', '迅', '朔', '嵐', '颯斗', '昴', '碧', '零士', '灯', '虎徹', '凱', '律', '夏目', '暁', '隼'];
const POS: Pos[] = ['GK', 'GK', 'DF', 'DF', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'MF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW', 'FW', 'FW'];
const NO = [1, 21, 2, 3, 4, 5, 15, 22, 6, 7, 8, 10, 14, 16, 20, 9, 11, 13, 18, 19];
/** 選手名簿の背番号とポジション */
export const SQUAD = NO.map((n, i): [number, Pos] => [n, POS[i]]);
/** 陣形の枠（GK・DF・MF・FW）に合う先発 */
export const LINEUPS: Record<string, number[]> = { '4-4-2': [1, 3, 4, 5, 2, 7, 6, 8, 10, 9, 11], '4-3-3': [1, 3, 4, 5, 2, 6, 8, 10, 11, 9, 13], '4-2-3-1': [1, 3, 4, 5, 2, 6, 8, 7, 10, 14, 9], '3-4-2-1': [1, 3, 4, 5, 7, 6, 8, 14, 10, 16, 9] };

/** 架空のクラブの元になる値：名前、略称、シャツ、パンツ、番号の色、強さ、陣形、攻め方 */
export type ClubBase = (typeof BASE)[number];
/** 架空のクラブを1つ作る。同じ seed なら、いつも同じ顔ぶれになる */
export function makeClub(id: string, [name, code, shirt, shorts, num, lv, formation, style]: ClubBase, seed: number): TeamData {
  const r = new Rng(seed), kit: Kit = { shirt, shorts, socks: shirt, accent: num, num }, used = new Set<string>();
  const players = POS.map((pos, k): PlayerData => {
    let nm = '';
    do nm = SEI[Math.floor(r.next() * SEI.length)] + MEI[Math.floor(r.next() * MEI.length)]; while (used.has(nm));
    used.add(nm);
    const q = lv + r.range(-4, 4) - (LINEUPS[formation].includes(NO[k]) ? 0 : 4), v = (d: number) => Math.round(Math.min(92, Math.max(25, q + d + r.range(-4, 4))));
    const d = { GK: [-14, -36, -10, 5, 0], DF: [0, -16, -4, 6, 4], MF: [1, -2, 6, -6, 5], FW: [5, 6, -2, -26, 0] }[pos];
    return { no: NO[k], name: nm, pos, spd: v(d[0]), sht: v(d[1]), pas: v(d[2]), def: v(d[3]), sta: v(d[4]), skin: Math.floor(r.next() * 2), hair: Math.floor(r.next() * 3) };
  });
  const light = shirt === '#f4f6fa' || shirt === '#f3c81e';
  return { id, name, code, formation, kit, away: light ? { shirt: '#1c3a66', shorts: '#1c3a66', socks: '#1c3a66', accent: '#ffffff', num: '#ffffff' } : { shirt: '#f2f4f8', shorts: shirt, socks: '#f2f4f8', accent: shirt, num: shirt },
    gk: { shirt: '#8bd13c', shorts: '#1f3a14', socks: '#8bd13c', accent: '#1f3a14', num: '#1f3a14' }, lineup: LINEUPS[formation], tactics: { mind: 0, line: 0, press: 0, style }, players };
}
export const CLUBS: TeamData[] = BASE.map((b, i) => makeClub(`club${i}`, b, 9001 + i * 97));

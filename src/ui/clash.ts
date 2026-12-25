import type { Kit, TeamData } from '../sim/types.ts';
import { rgb } from './color.ts';

/** 遠くから見たときの服の色。じま模様などは2色が混ざって見える */
const look = (k: Kit) => { const a = rgb(k.shirt), b = k.sub && (k.pat === 'stripe' || k.pat === 'hoop' || k.pat === 'check' || k.pat === 'half') ? rgb(k.sub) : a; return a.map((v, i) => (v + b[i]) / 2); };
/** 2つの服の見分けやすさ。大きいほど違って見える */
export const apart = (a: Kit, b: Kit) => { const p = look(a), q = look(b); return Math.sqrt(p.reduce((s, v, i) => s + (v - q[i]) ** 2, 0)); };
/** これより近い色は「同じような色」とみなす */
export const NEAR = 0.5;
/** 両チームが着る服（2着目なら true）を決める。まず1着目どうし、似ていれば相手、それでも似ていれば自分が着替える。
 *  どれも似ていれば、いちばん違って見える組にする。fix は自分で選んだ服で、そのまま守る */
export function pickKits(a: TeamData, b: TeamData, fix: [boolean?, boolean?] = []): [boolean, boolean] {
  const l = ([[false, false], [false, true], [true, false], [true, true]] as [boolean, boolean][]).filter(([x, y]) => (fix[0] ?? x) === x && (fix[1] ?? y) === y);
  const d = l.map(([x, y]) => apart(x ? a.away : a.kit, y ? b.away : b.kit)), ok = d.findIndex((v) => v >= NEAR);
  return l[ok >= 0 ? ok : d.indexOf(Math.max(...d))];
}
/** 2着目を1着目として扱うチーム */
export const swapKit = (t: TeamData): TeamData => ({ ...t, kit: t.away, away: t.kit });

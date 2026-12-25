import type { Kit, TeamData } from '../sim/types.ts';
import { rgb } from './color.ts';

/** 遠くから見たときの服の色。じま模様などは2色が混ざって見える */
const look = (k: Kit) => { const a = rgb(k.shirt), b = k.sub && (k.pat === 'stripe' || k.pat === 'hoop' || k.pat === 'check' || k.pat === 'half') ? rgb(k.sub) : a; return a.map((v, i) => (v + b[i]) / 2); };
/** 色が近ければ、部屋に入った側が2着目を着る */
export function netClash(a: TeamData, b: TeamData) {
  const c = look(a.kit), far = (k: Kit) => Math.sqrt(look(k).reduce((s, v, i) => s + (v - c[i]) ** 2, 0)), d = far(b.kit);
  return d < 0.5 && far(b.away) > d;
}

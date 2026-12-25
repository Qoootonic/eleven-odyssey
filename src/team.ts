import { grown } from './custom.ts';
import { ALL } from './data/teams/index.ts';
import { fitness, FORMATIONS, reassign } from './sim/formations.ts';
import { DEFAULT_TACTICS, type PlayerData, type Pos, type Tactics, type TeamData } from './sim/types.ts';

/** 自分で決めた陣形・先発・戦術。チームごとに端末へ保存する */
export interface Plan { formation: string; lineup: number[]; tactics: Tactics }
const KEY = 'eleven-odyssey:plans';
let plans: Record<string, Plan> = {};
try { plans = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* 初期の編成で続行 */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(plans)); } catch { /* 保存なしで続行 */ } };

export const allPlans = () => plans;
export function setAllPlans(p: Record<string, Plan>) { plans = p; save(); }

export const defaultPlan = (t: TeamData): Plan => ({ formation: t.formation, lineup: [...t.lineup], tactics: { ...DEFAULT_TACTICS, ...t.tactics } });
/** 選手データが変わっても壊れないよう、使える編成かを確かめる */
export function validPlan(t: TeamData, p: Plan | undefined): p is Plan {
  if (!p || !FORMATIONS[p.formation] || p.lineup?.length !== 11 || new Set(p.lineup).size !== 11 || !p.tactics) return false;
  const l = p.lineup.map((n) => t.players.find((q) => q.no === n));
  return l.every((q, i) => !!q && (q.pos === 'GK') === (i === 0));
}
export const planOf = (t: TeamData): Plan => { const p = plans[t.id]; return validPlan(t, p) ? structuredClone(p) : defaultPlan(t); };
export function setPlan(t: TeamData, p: Plan | null) { if (p) plans[t.id] = structuredClone(p); else delete plans[t.id]; save(); }
/** 試合に渡すチーム。own なら自分の編成を使う */
export const teamFor = (i: number, own: boolean): TeamData => (own ? { ...grown(ALL[i]), ...planOf(ALL[i]) } : ALL[i]);

export function changeFormation(t: TeamData, p: Plan, name: string): Plan {
  const pos = p.lineup.map((n) => t.players.find((q) => q.no === n)!.pos), r = reassign(FORMATIONS[p.formation], FORMATIONS[name], pos), lineup = [...p.lineup];
  p.lineup.forEach((n, i) => { lineup[r[i]] = n; });
  return { ...p, formation: name, lineup };
}
/** そのポジションでの総合力 */
const W: Record<Pos, [number, number, number, number, number]> = { GK: [0.05, 0, 0.15, 0.7, 0.1], DF: [0.2, 0.05, 0.15, 0.45, 0.15], MF: [0.2, 0.18, 0.32, 0.12, 0.18], FW: [0.28, 0.42, 0.16, 0.02, 0.12] };
export const overall = (p: PlayerData, pos: Pos = p.pos) => Math.round((p.spd * W[pos][0] + p.sht * W[pos][1] + p.pas * W[pos][2] + p.def * W[pos][3] + p.sta * W[pos][4]) * fitness(p.pos, pos));
/** 陣形の枠に、いちばん力の出る選手を並べる */
export function bestLineup(t: TeamData, formation: string): number[] {
  const slots = FORMATIONS[formation], left = [...t.players];
  // 枠の種類ごとに良い選手を取り、その中で左右を本来の並びに近づける
  const out = slots.map((s) => { left.sort((a, b) => overall(b, s.pos) - overall(a, s.pos)); return left.splice(left.findIndex((q) => (q.pos === 'GK') === (s.pos === 'GK')), 1)[0]; });
  return out.map((q) => q.no);
}

import { ALL } from './data/teams/index.ts';
import { forgetStrength } from './modes/cup.ts';
import type { SkillId } from './settings.ts';
import type { Kit, PlayerData, TeamData } from './sim/types.ts';

/** チームと選手の編集。元のデータとの違いだけを持つ */
export type PEdit = Partial<Pick<PlayerData, 'name' | 'spd' | 'sht' | 'pas' | 'def' | 'sta' | 'skin' | 'hair' | 'look'>>;
export interface TeamEdit { name?: string; code?: string; kit?: Kit; away?: Kit; p?: Record<string, PEdit> }
export type Edits = Record<string, TeamEdit>;
/** 育成。使えるポイントと、背番号ごとの伸び（速さ・シュート・パス・守備・体力） */
export type Growth = Record<string, { pt: number; up: Record<string, number[]> }>;
export const STAT = [['spd', '速さ'], ['sht', 'シュート'], ['pas', 'パス'], ['def', '守備'], ['sta', '体力']] as const;
export const MAX_UP = 12;

const ORIG = new Map(ALL.map((t) => [t.id, structuredClone(t)]));
let edits: Edits = {}, growth: Growth = {};
export const allCustom = (): [Edits, Growth] => [edits, growth];

/** 元のデータに編集を重ねる。同じ入れ物を書き換えるので、どの画面にもそのまま反映される */
function apply(t: TeamData) {
  const o = structuredClone(ORIG.get(t.id)!), e = edits[t.id];
  if (e) {
    for (const k of ['name', 'code', 'kit', 'away'] as const) if (e[k] !== undefined) Object.assign(o, { [k]: structuredClone(e[k]) });
    for (const p of o.players) Object.assign(p, e.p?.[p.no]);
  }
  Object.assign(t, o);
}
export function setCustom(e: Edits, g: Growth) { const was = edits; edits = structuredClone(e); growth = structuredClone(g); for (const t of ALL) if (was[t.id] || edits[t.id]) apply(t); forgetStrength(); }
export function editTeam(t: TeamData, e: Omit<TeamEdit, 'p'>) { edits[t.id] = { ...edits[t.id], ...e }; apply(t); }
export function editPlayer(t: TeamData, no: number, e: PEdit) {
  const q = (edits[t.id] ??= {});
  q.p = { ...q.p, [no]: { ...q.p?.[no], ...e } };
  apply(t); forgetStrength();
}
export function resetTeam(t: TeamData) { delete edits[t.id]; apply(t); forgetStrength(); }
export const isEdited = (t: TeamData) => !!edits[t.id];

/** 能力を1上げるのに要るポイント */
export const cost = (v: number) => (v < 70 ? 3 : v < 80 ? 5 : v < 88 ? 8 : 12);
export const pointsOf = (t: TeamData) => growth[t.id]?.pt ?? 0;
export const upOf = (t: TeamData, no: number) => growth[t.id]?.up[no] ?? [0, 0, 0, 0, 0];
/** 育成で伸びた分を足したチーム。自分が使うときだけ */
export function grown(t: TeamData): TeamData {
  const g = growth[t.id];
  if (!g || !Object.keys(g.up).length) return t;
  return { ...t, players: t.players.map((p) => { const u = g.up[p.no]; return u ? { ...p, ...Object.fromEntries(STAT.map(([k], i) => [k, Math.min(99, p[k] + u[i])])) } : p; }) };
}
export function train(t: TeamData, no: number, i: number): boolean {
  const g = growth[t.id], u = [...upOf(t, no)], v = t.players.find((p) => p.no === no)![STAT[i][0]] + u[i];
  if (!g || u[i] >= MAX_UP || v >= 99 || g.pt < cost(v)) return false;
  g.pt -= cost(v); u[i]++; g.up[no] = u;
  return true;
}
/** 試合で得るポイント。強い相手ほど多い */
export function earn(t: TeamData, g: [number, number], skill: SkillId): number {
  const n = Math.round(((g[0] > g[1] ? 10 : g[0] === g[1] ? 6 : 4) + Math.min(5, g[0])) * { easy: 0.7, normal: 1, hard: 1.5, pro: 2, max: 2.5 }[skill]);
  (growth[t.id] ??= { pt: 0, up: {} }).pt += n;
  return n;
}
/** 編集と育成を除いた元のチーム。オンライン対戦では、両方の端末で同じになるようこれを使う */
export const origOf = (id: string): TeamData | null => { const t = ORIG.get(id); return t ? structuredClone(t) : null; };

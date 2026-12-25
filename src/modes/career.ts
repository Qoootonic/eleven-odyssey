import { CLUBS } from '../data/clubs.ts';
import { cost, STAT } from '../custom.ts';
import { shelfOf, teamOf } from '../data/teams/index.ts';
import type { SkillId } from '../settings.ts';
import { FORMATIONS } from '../sim/formations.ts';
import type { Look, PlayerData, PStat, TeamData } from '../sim/types.ts';
import { Rng } from '../sim/util.ts';
import { overall } from '../team.ts';
import { newCup, newLeague, place, type Comp, type Goal } from './cup.ts';

export type CareerPos = 'DF' | 'MF' | 'FW';
/** 作った1人の選手生活。クラブのリーグ戦で評価を上げ、代表に選ばれると世界大会に出る */
export interface Career extends Omit<PlayerData, 'pos' | 'skin' | 'hair'> {
  pos: CareerPos; skin: number; hair: number;
  country: string; club: string; age: number; season: number;
  half: number; skill: SkillId;
  /** 成長ポイントと、代表への評価（100で選出） */
  pts: number; call: number;
  apps: number; goals: number; assists: number; caps: number; titles: number;
  /** 採点の合計 */
  sum: number;
  /** 世界大会の最中か */
  world: boolean;
  comp: Comp;
  log: string[];
}
export const CALL = 100;
export type CareerType = 'speed' | 'shoot' | 'pass' | 'defend';
const BASE: Record<CareerPos, number[]> = { DF: [64, 50, 60, 68, 66], MF: [65, 60, 68, 58, 67], FW: [68, 68, 60, 40, 63] };
const BONUS: Record<CareerType, number[]> = { speed: [7, 0, 0, 0, 3], shoot: [1, 8, 0, 0, 1], pass: [0, 1, 8, 0, 1], defend: [0, 0, 1, 7, 2] };
/** そのクラブが戦うリーグの顔ぶれ */
export const leagueOf = (club: string) => { const s = shelfOf(club); return s.id === 'orig' ? CLUBS : s.teams; };
const league = (c: Pick<Career, 'club' | 'half' | 'skill'>, seed: number) => newLeague(c.club, leagueOf(c.club).map((t) => t.id), 1, c.half, c.skill, seed);

export function newCareer(o: { name: string; pos: CareerPos; type: CareerType; country: string; club: string; no: number; skin: number; hair: number; look?: Partial<Look>; half: number; skill: SkillId }, seed: number): Career {
  const v = BASE[o.pos].map((b, i) => b + BONUS[o.type][i]);
  return { name: o.name, pos: o.pos, country: o.country, club: o.club, no: o.no, skin: o.skin, hair: o.hair, look: o.look, half: o.half, skill: o.skill, spd: v[0], sht: v[1], pas: v[2], def: v[3], sta: v[4],
    age: 18, season: 1, pts: 0, call: 0, apps: 0, goals: 0, assists: 0, caps: 0, titles: 0, sum: 0, world: false, comp: league(o, seed), log: [] };
}
/** 作った選手を先発に入れたチームと、そこでの背番号 */
export function careerTeam(c: Career, base: TeamData): { team: TeamData; no: number } {
  const used = new Set(base.players.map((p) => p.no)), slots = FORMATIONS[base.formation];
  let no = c.no;
  while (used.has(no)) no = no >= 99 ? 23 : no + 1;
  const me: PlayerData = { no, name: c.name, pos: c.pos, spd: c.spd, sht: c.sht, pas: c.pas, def: c.def, sta: c.sta, skin: c.skin, hair: c.hair, look: c.look, from: c.country };
  // 同じポジションの枠のうち、いちばん力の出ていない選手と替わる。その枠がなければ近い枠へ
  const by = (n: number) => base.players.find((p) => p.no === n)!, rank = { DF: ['DF', 'MF'], MF: ['MF', 'FW'], FW: ['FW', 'MF'] }[c.pos];
  let slot = -1;
  for (const pos of rank) { base.lineup.forEach((n, i) => { if (slots[i].pos === pos && (slot < 0 || overall(by(n), pos as CareerPos) < overall(by(base.lineup[slot]), pos as CareerPos))) slot = i; }); if (slot >= 0) break; }
  const lineup = [...base.lineup]; lineup[slot] = no;
  return { team: { ...base, players: [...base.players, me], lineup }, no };
}
export const myTeam = (c: Career) => careerTeam(c, teamOf(c.comp.me));
export interface Gain { v: number; pts: number; call: number }
/** 1試合を終えた評価 */
export function afterGame(c: Career, v: number, s: Pick<PStat, 'g' | 'a'>, won: boolean): Gain {
  const pts = Math.max(3, Math.round((v - 4) * 3) + (won ? 2 : 0)), call = c.world ? 0 : Math.round((v - 6) * 8 + (won ? 4 : 0));
  c.apps++; c.sum += v; c.goals += s.g; c.assists += s.a; c.pts += pts;
  if (c.world) c.caps++;
  c.call = Math.min(CALL, Math.max(0, c.call + call));
  return { v, pts, call };
}
/** 自動で決めた試合の採点。能力が高いほど良くなりやすい */
export function autoGame(c: Career, goals: Goal[], no: number, d: number, rng: Rng): Gain {
  const g = goals.filter((q) => q.team === c.comp.me && q.no === no && !q.own).length, a = goals.filter((q) => q.team === c.comp.me && q.assist?.no === no).length;
  const lv = overall({ ...c, pos: c.pos } as PlayerData), v = Math.min(10, Math.max(3, 5.9 + (lv - 66) * 0.03 + rng.gauss() * 0.5 + g * 1.1 + a * 0.7 + Math.max(-1, Math.min(1, d)) * 0.3));
  return afterGame(c, Math.round(v * 10) / 10, { g, a }, d > 0);
}
export function trainMe(c: Career, i: number): boolean {
  const k = STAT[i][0], n = cost(c[k]);
  if (c[k] >= 99 || c.pts < n) return false;
  c.pts -= n; c[k]++;
  return true;
}
/** いまの大会が終わった後へ進む。代表に選ばれたら世界大会、そうでなければ次のシーズン */
export function nextStage(c: Career, seed: number): 'world' | 'season' {
  const p = place(c.comp);
  c.log.unshift(`${c.season}年目（${c.age}歳）　${c.world ? `世界大会　${teamOf(c.country).name}代表` : teamOf(c.club).name}　${p}`);
  if (c.comp.champion === c.comp.me) c.titles++;
  if (!c.world && c.call >= CALL) { c.world = true; c.comp = newCup(c.country, c.half, c.skill, seed, true); return 'world'; }
  if (c.world) c.call = 40; else c.call = Math.round(c.call * 0.7);
  c.world = false; c.age++; c.season++;
  c.comp = league(c, seed);
  return 'season';
}
/** ほかのクラブへ移る。シーズンの始めだけ */
export const canMove = (c: Career) => !c.world && c.comp.fx.every((f) => !f.r);
export function moveClub(c: Career, id: string, seed: number) { c.club = id; c.comp = league(c, seed); }

import { TEAMS } from './data/teams/index.ts';
import { CUP_ROUNDS, place, table, thirds, type Comp, type Goal, type Scorer } from './modes/cup.ts';
import { thawPk } from './modes/pk.ts';
import type { GrassId } from './render/stadium.ts';
import { thaw } from './sim/match.ts';
import { allPlans, setAllPlans, type Plan } from './team.ts';

/** 途中で止めた試合 */
export interface Mid { kind: 'match' | 'pk'; data: string; /** PK戦の前の試合 */ base?: string; venue: number; grass: GrassId; tie: Tie; comp: 'cup' | 'league' | null; fx: number; label: string }
/** エキシビションで同点のとき：引き分け、延長とPK戦、すぐPK戦 */
export type Tie = 'draw' | 'extra' | 'pk';
export interface Records {
  played: number; w: number; d: number; l: number; gf: number; ga: number; cups: number; leagues: number;
  best: { me: string; vs: string; g: [number, number] } | null;
  scorers: Scorer[];
  history: { kind: 'cup' | 'league'; me: string; place: string; at: number }[];
}
export interface Save { v: 1; at: number; cup: Comp | null; league: Comp | null; mid: Mid | null; records: Records; plans: Record<string, Plan> }

const KEY = 'eleven-odyssey:save', slotKey = (i: number) => `eleven-odyssey:slot${i}`;
const fresh = (): Save => ({ v: 1, at: 0, cup: null, league: null, mid: null, plans: {}, records: { played: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, cups: 0, leagues: 0, best: null, scorers: [], history: [] } });

const ids = new Set(TEAMS.map((t) => t.id));
const num = (...l: unknown[]) => l.every((n) => typeof n === 'number' && Number.isFinite(n));
const fail = (m: string): never => { throw new Error(m); };
function checkComp(c: Comp | null, kind: Comp['kind']) {
  if (c === null) return;
  if (c.kind !== kind || !ids.has(c.me) || !num(c.half, c.seed, c.round, c.legs) || !Array.isArray(c.groups) || !Array.isArray(c.fx) || !Array.isArray(c.scorers)) fail('大会の内容');
  if (!c.groups.flat().every((i) => ids.has(i)) || !c.groups.flat().includes(c.me) || (c.champion && !ids.has(c.champion))) fail('大会のチーム');
  if (!c.fx.every((f, i) => f.id === i && ids.has(f.h) && ids.has(f.a) && num(f.round) && (!f.r || num(...f.r.g, ...(f.r.pk ?? []))))) fail('大会の試合');
  if (!c.scorers.every((s) => ids.has(s.team) && num(s.no, s.goals, s.assists) && typeof s.name === 'string')) fail('大会の得点者');
  if (kind === 'cup') { if (c.groups.length !== 12 || c.round >= CUP_ROUNDS.length) fail('大会の組'); thirds(c); }
  table(c, 0); place(c);
}
/** 中身を確かめて読み込む。壊れていれば例外 */
export function parse(text: string): Save {
  const s = JSON.parse(text) as Save, r = s?.records;
  if (s?.v !== 1 || !r || !num(s.at, r.played, r.w, r.d, r.l, r.gf, r.ga, r.cups, r.leagues) || !Array.isArray(r.scorers) || !Array.isArray(r.history) || typeof s.plans !== 'object' || !s.plans) fail('セーブデータの形');
  checkComp(s.cup, 'cup'); checkComp(s.league, 'league');
  if (!r.scorers.every((q) => ids.has(q.team) && num(q.no, q.goals, q.assists)) || !r.history.every((h) => ids.has(h.me)) || (r.best && !(ids.has(r.best.me) && ids.has(r.best.vs)))) fail('記録');
  if (s.mid) {
    const m = s.mid.kind === 'pk' ? thawPk(s.mid.data).m : thaw(s.mid.data);
    if (m.p?.length !== 22 || !m.teams.every((t) => ids.has(t.data.id)) || !num(m.clock, s.mid.venue, s.mid.fx)) fail('途中の試合');
    if (s.mid.kind === 'pk' && !(s.mid.base && thaw(s.mid.base).teams.every((t) => ids.has(t.data.id)))) fail('途中の試合');
    if (s.mid.comp && !s[s.mid.comp]?.fx[s.mid.fx]) fail('途中の試合');
  }
  return s;
}
export let save: Save = fresh();
try { const t = localStorage.getItem(KEY); if (t) save = parse(t); } catch { /* 壊れていれば最初から */ }

/** 自動保存。入らなかったら false */
export function commit(): boolean {
  save.at = Date.now(); save.plans = allPlans();
  try { localStorage.setItem(KEY, JSON.stringify(save)); return true; } catch { return false; }
}
function replace(s: Save) { save = s; setAllPlans(s.plans); commit(); }
export function readSlot(i: number): Save | null { try { const t = localStorage.getItem(slotKey(i)); return t ? parse(t) : null; } catch { return null; } }
export function writeSlot(i: number): boolean { commit(); try { localStorage.setItem(slotKey(i), JSON.stringify(save)); return true; } catch { return false; } }
export function loadSlot(i: number) { const s = readSlot(i); if (s) replace(s); return !!s; }
export function exportText() { commit(); return JSON.stringify(save); }
export function importText(t: string) { replace(parse(t)); }

/** 自分の試合を通算の記録に入れる。g と pk は自分が先 */
export function addRecord(me: string, vs: string, g: [number, number], pk: [number, number] | undefined, goals: Goal[]) {
  const r = save.records, [x, y] = pk && g[0] === g[1] ? pk : g;
  r.played++; r.gf += g[0]; r.ga += g[1];
  if (x > y) r.w++; else if (x < y) r.l++; else r.d++;
  const d = g[0] - g[1], b = r.best;
  if (d > 0 && (!b || d > b.g[0] - b.g[1] || (d === b.g[0] - b.g[1] && g[0] > b.g[0]))) r.best = { me, vs, g };
  const at = (no: number, name: string) => { let s = r.scorers.find((q) => q.team === me && q.no === no); if (!s) r.scorers.push(s = { team: me, no, name, goals: 0, assists: 0 }); return s; };
  for (const q of goals) if (!q.own && q.team === me) { at(q.no, q.name).goals++; if (q.assist) at(q.assist.no, q.assist.name).assists++; }
}
/** 大会が終わったときの記録。1つの大会につき1回だけ */
export function addHistory(c: Comp) {
  const p = place(c);
  if (c.champion === c.me) save.records[c.kind === 'cup' ? 'cups' : 'leagues']++;
  save.records.history.unshift({ kind: c.kind, me: c.me, place: p, at: Date.now() });
  save.records.history.length = Math.min(30, save.records.history.length);
}

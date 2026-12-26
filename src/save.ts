import { allCustom, setCustom, type Edits, type Growth } from './custom.ts';
import type { Career } from './modes/career.ts';
import { FAC_IDS, ITEMS, kid, myId, ROLE_IDS, syncClub, type Club } from './modes/club.ts';
import { ALL } from './data/teams/index.ts';
import { CUP_ROUNDS, place, table, thirds, type Comp, type Goal, type Scorer } from './modes/cup.ts';
import { thawPk } from './modes/pk.ts';
import type { GrassId } from './render/stadium.ts';
import { thaw } from './sim/match.ts';
import { allPlans, setAllPlans, type Plan } from './team.ts';

/** 途中で止めた試合 */
export interface Mid { kind: 'match' | 'pk'; data: string; /** PK戦の前の試合 */ base?: string; venue: number; grass: GrassId; /** 時間帯 */ time?: DayTime; tie: Tie; mode?: Mode; comp: CompId | null; fx: number; label: string }
/** エキシビションで同点のとき：引き分け、延長とPK戦、すぐPK戦 */
export type Tie = 'draw' | 'extra' | 'pk';
export type CompId = 'cup' | 'league' | 'career' | 'club';
/** 遊び方：操作、監督、1人だけ操作、2人対戦、チャレンジ */
export type Mode = 'play' | 'coach' | 'solo' | 'duo' | 'challenge' | 'net';
export type DayTime = 'day' | 'evening' | 'night';
export interface Records {
  played: number; w: number; d: number; l: number; gf: number; ga: number; cups: number; leagues: number;
  best: { me: string; vs: string; g: [number, number] } | null;
  scorers: Scorer[];
  history: { kind: 'cup' | 'league'; me: string; place: string; at: number }[];
}
export interface Save { v: 1; at: number; cup: Comp | null; league: Comp | null; mid: Mid | null; records: Records; plans: Record<string, Plan>; edits: Edits; growth: Growth; career: Career | null; /** 経営モード */ club: Club | null; /** チャレンジごとの星（1〜3） */ stars: Record<string, number> }

const KEY = 'eleven-odyssey:save', slotKey = (i: number) => `eleven-odyssey:slot${i}`;
const fresh = (): Save => ({ v: 1, at: 0, cup: null, league: null, mid: null, plans: {}, edits: {}, growth: {}, career: null, club: null, stars: {}, records: { played: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, cups: 0, leagues: 0, best: null, scorers: [], history: [] } });

/** 保存データに出てきてよいチーム。経営モードのクラブは、登録していなくても名前の決まりで分かる */
const ids = new Set([...ALL.map((t) => t.id), ...Array.from({ length: 24 }, (_, i) => kid(i))]);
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
const rec = (o: unknown): boolean => typeof o === 'object' && o !== null && !Array.isArray(o);
const color = /^#[0-9a-f]{6}$/i, STATS = ['spd', 'sht', 'pas', 'def', 'sta'] as const;
const BEARDS = ['none', 'stubble', 'full', 'goatee', 'mustache'];
/** 自分で作った顔。知らない項目や大きすぎる数は受け付けない */
const okLook = (l: unknown) => l === undefined || (rec(l) && Object.entries(l as object).every(([k, v]) => v === undefined || (k === 'beard' ? BEARDS.includes(v) : k === 'hairCol' ? color.test(String(v)) : k === 'hair' ? Number.isInteger(v) && v >= -1 && v <= 12 : k === 'tall' ? num(v) && v >= 155 && v <= 205 : ['build', 'asian', 'african', 'jaw', 'nose', 'eye', 'brow', 'lip', 'long', 'ridge', 'lean'].includes(k) && num(v) && Math.abs(v) <= 2)));
function checkCustom(s: Save) {
  if (!rec(s.edits) || !rec(s.growth) || !rec(s.stars) || !num(...Object.values(s.stars))) fail('編集の内容');
  for (const [id, e] of Object.entries(s.edits)) {
    if (!ids.has(id) || !rec(e)) fail('編集したチーム');
    for (const v of [e.name, e.code]) if (v !== undefined && (typeof v !== 'string' || !v || v.length > 14)) fail('チームの名前');
    for (const k of [e.kit, e.away]) if (k !== undefined && (!rec(k) || !(['shirt', 'shorts', 'socks', 'accent', 'num'] as const).every((c) => color.test(String(k[c]))))) fail('ユニフォーム');
    for (const p of Object.values(e.p ?? {})) if (!rec(p) || (p.name !== undefined && (typeof p.name !== 'string' || !p.name || p.name.length > 14)) || STATS.some((k) => p[k] !== undefined && !(num(p[k]) && p[k]! >= 1 && p[k]! <= 99)) || [[p.skin, 6], [p.hair, 4]].some(([v, n]) => v !== undefined && !(Number.isInteger(v) && v >= 0 && v < n!)) || !okLook(p.look)) fail('編集した選手');
  }
  for (const [id, g] of Object.entries(s.growth)) if (!ids.has(id) || !rec(g) || !num(g.pt) || !rec(g.up) || !Object.values(g.up).every((u) => Array.isArray(u) && u.length === 5 && num(...u))) fail('育成の内容');
  const c = s.career;
  if (!c) return;
  if (typeof c.name !== 'string' || !c.name || c.name.length > 14 || !ids.has(c.country) || !ids.has(c.club) || !['DF', 'MF', 'FW'].includes(c.pos) || !num(c.no, c.age, c.season, c.pts, c.call, c.skin, c.hair, c.half, c.apps, c.goals, c.assists, c.caps, c.titles, c.sum, ...STATS.map((k) => c[k])) || !Array.isArray(c.log) || !okLook(c.look)) fail('マイ選手');
  checkComp(c.comp, c.world ? 'cup' : 'league');
  if (!c.comp || c.comp.me !== (c.world ? c.country : c.club)) fail('マイ選手の大会');
}
/** 経営モードの中身。文字は画面にそのまま出るものもあるので、記号を通さない */
function checkClub(c: Club | null) {
  if (!c) return;
  c.paper ??= []; // ニュースができる前のデータには無い
  const txt = (...l: unknown[]) => l.every((s) => typeof s === 'string' && s.length > 0 && s.length <= 24 && !/[<>&"'`]/.test(s)), lines = (l: unknown) => Array.isArray(l) && l.every((s) => typeof s === 'string' && s.length < 400 && !/[<>]/.test(s.replace(/<\/?b>/g, '')));
  const ledger = (l: unknown) => rec(l) && ITEMS.every(([k]) => num((l as Record<string, unknown>)[k]));
  const man = (m: Club['men'][0]) => rec(m) && txt(m.name) && ['GK', 'DF', 'MF', 'FW'].includes(m.pos) && num(m.no, m.age, m.pot, m.wage, m.years, m.cond, m.out, m.apps, m.goals, m.assists, m.ov0) && STATS.every((k) => num(m[k]) && m[k] >= 1 && m[k] <= 99) && [[m.skin, 6], [m.hair, 4]].every(([v, n]) => Number.isInteger(v) && v! >= 0 && v! < n!) && okLook(m.look);
  const sp = (s: Club['offers'][0]) => rec(s) && txt(s.name) && num(s.fix, s.win, s.goal, s.bonus), hand = (s: Club['staff']['coach']) => s === null || (rec(s) && txt(s.name) && num(s.lv, s.wage) && s.lv >= 1 && s.lv <= 5);
  if (!rec(c) || !Number.isInteger(c.at) || c.at < 0 || c.at > 23 || !txt(c.name, c.code) || ![c.shirt, c.shorts, c.num].every((x) => color.test(String(x))) || !num(c.season, c.half, c.rs, c.seed, c.cash, c.fans, c.titles, c.worlds)) fail('経営モードのクラブ');
  if (!Array.isArray(c.men) || c.men.length < 11 || c.men.length > 40 || !c.men.every(man) || new Set(c.men.map((m) => m.no)).size !== c.men.length || !c.men.some((m) => m.pos === 'GK')) fail('経営モードの選手');
  if (!Array.isArray(c.lv) || c.lv.length !== 24 || !num(...c.lv) || !Array.isArray(c.divs) || c.divs.length !== 3 || !c.divs.every((d) => Array.isArray(d) && d.length === 8) || new Set(c.divs.flat()).size !== 24 || !c.divs.flat().every((i) => /^k\d+$/.test(i) && ids.has(i))) fail('経営モードのリーグ');
  if (!rec(c.fac) || !FAC_IDS.every((k) => Number.isInteger(c.fac[k]) && c.fac[k] >= 1 && c.fac[k] <= 5) || (c.build && !(FAC_IDS.includes(c.build.k) && num(c.build.left))) || !rec(c.staff) || !rec(c.cands) || !ROLE_IDS.every((r) => hand(c.staff[r]) && Array.isArray(c.cands[r]) && c.cands[r].every((s) => s && hand(s)))) fail('経営モードの施設とスタッフ');
  if ((c.sponsor && !sp(c.sponsor)) || !Array.isArray(c.offers) || !c.offers.every(sp) || !Array.isArray(c.market) || !c.market.every((o) => rec(o) && num(o.id, o.price) && txt(o.from) && man(o.man)) || !rec(c.bid) || !num(...Object.values(c.bid))) fail('経営モードの契約');
  if (!['all', 'attack', 'pass', 'defend', 'run', 'rest'].includes(c.drill) || !Array.isArray(c.focus) || !num(...c.focus) || !ledger(c.now) || (c.last && !ledger(c.last)) || !lines(c.news) || !lines(c.paper) || !lines(c.log)) fail('経営モードの記録');
  checkComp(c.comp, c.world ? 'cup' : 'league');
  if (!c.comp || c.comp.me !== myId(c)) fail('経営モードの大会');
}
/** 進行中の大会 */
export const compOf = (k: CompId, s: Save = save): Comp | null => (k === 'career' || k === 'club' ? s[k]?.comp ?? null : s[k]);
/** 中身を確かめて読み込む。壊れていれば例外 */
export function parse(text: string): Save {
  const s = JSON.parse(text) as Save, r = s?.records;
  if (s?.v !== 1 || !r || !num(s.at, r.played, r.w, r.d, r.l, r.gf, r.ga, r.cups, r.leagues) || !Array.isArray(r.scorers) || !Array.isArray(r.history) || typeof s.plans !== 'object' || !s.plans) fail('セーブデータの形');
  s.edits ??= {}; s.growth ??= {}; s.career ??= null; s.club ??= null; s.stars ??= {}; // 段階4までのデータには無い
  checkCustom(s); checkClub(s.club);
  checkComp(s.cup, 'cup'); checkComp(s.league, 'league');
  if (!r.scorers.every((q) => ids.has(q.team) && num(q.no, q.goals, q.assists)) || !r.history.every((h) => ids.has(h.me)) || (r.best && !(ids.has(r.best.me) && ids.has(r.best.vs)))) fail('記録');
  if (s.mid) {
    const m = s.mid.kind === 'pk' ? thawPk(s.mid.data).m : thaw(s.mid.data);
    if (m.p?.length !== 22 || !m.teams.every((t) => ids.has(t.data.id)) || !num(m.clock, s.mid.venue, s.mid.fx)) fail('途中の試合');
    if (s.mid.kind === 'pk' && !(s.mid.base && thaw(s.mid.base).teams.every((t) => ids.has(t.data.id)))) fail('途中の試合');
    if (s.mid.comp && !compOf(s.mid.comp, s)?.fx[s.mid.fx]) fail('途中の試合');
  }
  return s;
}
export let save: Save = fresh();
try { const t = localStorage.getItem(KEY); if (t) { save = parse(t); setCustom(save.edits, save.growth); syncClub(save.club); } } catch { /* 壊れていれば最初から */ }

/** 自動保存。入らなかったら false */
export function commit(): boolean {
  save.at = Date.now(); save.plans = allPlans(); [save.edits, save.growth] = allCustom();
  try { localStorage.setItem(KEY, JSON.stringify(save)); return true; } catch { return false; }
}
function replace(s: Save) { save = s; setCustom(s.edits, s.growth); setAllPlans(s.plans); syncClub(s.club); commit(); }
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

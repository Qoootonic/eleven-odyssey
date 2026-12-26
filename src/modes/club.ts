import { SEI, MEI, makeClub, SQUAD, type ClubBase } from '../data/clubs.ts';
import { LEAGUES } from '../data/leagues.ts';
import { setExtra, teamOf } from '../data/teams/index.ts';
import type { SkillId } from '../settings.ts';
import { fitness, FORMATIONS } from '../sim/formations.ts';
import type { PlayerData, Pos, TeamData } from '../sim/types.ts';
import { clamp, Rng } from '../sim/util.ts';
import { allPlans, overall, setPlan, type Plan } from '../team.ts';
import { roundNews, seasonNews } from './clubnews.ts';
import { newCup, newLeague, place, strength, table, toMyMatch, type Comp, type Fixture } from './cup.ts';

// ───────── 形 ─────────
/** 自分のクラブの選手。能力のほかに、契約と調子と成績を持つ。お金の単位はすべて万円 */
export interface Man extends PlayerData {
  age: number;
  /** 伸びしろを含めた、最高の総合力 */
  pot: number;
  /** 1シーズンの年俸と、残りの契約年数 */
  wage: number; years: number;
  /** 調子（0〜100）と、けがで休む残り試合数 */
  cond: number; out: number;
  apps: number; goals: number; assists: number;
  /** このシーズンに上がった総合力の元 */
  ov0: number;
}
/** 移籍市場に出ている選手 */
export interface Offer { id: number; man: Man; price: number; from: string; /** 値切りに失敗した */ hard?: boolean }
export type Facility = 'stadium' | 'train' | 'youth' | 'medical' | 'shop';
export type Role = 'coach' | 'scout' | 'doctor' | 'sales';
export interface Staff { name: string; lv: number; wage: number }
/** スポンサーの契約。シーズンごとの固定額、1勝ごと、目標の順位以内のボーナス */
export interface Sponsor { name: string; fix: number; win: number; goal: number; bonus: number }
export type Item = 'ticket' | 'shop' | 'sponsor' | 'prize' | 'sale' | 'wage' | 'buy' | 'staff' | 'build' | 'keep';
export type Ledger = Record<Item, number>;
export type Drill = 'all' | 'attack' | 'pass' | 'defend' | 'run' | 'rest';
export interface Club {
  /** 自分のクラブの番号（0〜23）。id は k番号 */
  at: number;
  name: string; code: string; shirt: string; shorts: string; num: string;
  season: number; half: number; skill: SkillId;
  /** 乱数の種 */
  rs: number; seed: number;
  cash: number; fans: number;
  men: Man[];
  /** 24クラブの強さと、各部の顔ぶれ */
  lv: number[]; divs: string[][];
  fac: Record<Facility, number>;
  build: { k: Facility; left: number } | null;
  staff: Record<Role, Staff | null>; cands: Record<Role, Staff[]>;
  sponsor: Sponsor | null; offers: Sponsor[];
  market: Offer[]; bid: Record<string, number>;
  drill: Drill; focus: number[];
  now: Ledger; last: Ledger | null;
  world: boolean; comp: Comp;
  /** 世界大会に出られるか */
  ticket: boolean;
  /** 直前の試合の後に起きたこと */
  news: string[];
  /** 新聞のようなニュース。「種類｜本文」 */
  paper: string[];
  log: string[]; titles: number; worlds: number;
}

// ───────── 決まりごと ─────────
export const DIVS = ['1部', '2部', '3部'];
export const MEN_MIN = 16, MEN_MAX = 28;
export const FACS: Record<Facility, { name: string; note: string; cost: number[]; }> = {
  stadium: { name: 'スタジアム', note: '入れる人数が増える', cost: [0, 6000, 18000, 50000, 120000] },
  train: { name: '練習場', note: '選手が伸びやすくなる', cost: [0, 3000, 9000, 24000, 60000] },
  youth: { name: 'ユース', note: '毎年、良い若手が上がってくる', cost: [0, 2500, 7000, 18000, 45000] },
  medical: { name: '医療室', note: '調子の戻りが早く、けがが減る', cost: [0, 2000, 6000, 15000, 36000] },
  shop: { name: 'グッズ店', note: 'グッズの売り上げが増える', cost: [0, 2000, 6000, 16000, 40000] },
};
export const FAC_IDS = Object.keys(FACS) as Facility[];
export const SEATS = [5000, 10000, 18000, 32000, 55000];
export const ROLES: Record<Role, { name: string; note: string }> = {
  coach: { name: 'コーチ', note: '選手が伸びやすくなる' }, scout: { name: 'スカウト', note: '良い選手を見つけ、将来性を正しく見抜く' },
  doctor: { name: 'トレーナー', note: '疲れとけがを減らす' }, sales: { name: '営業', note: 'スポンサーとグッズの収入が増える' },
};
export const ROLE_IDS = Object.keys(ROLES) as Role[];
export const DRILLS: [Drill, string][] = [['all', '全体'], ['attack', 'シュート'], ['pass', 'パス'], ['defend', '守備'], ['run', '走り込み'], ['rest', '休養']];
export const ITEMS: [Item, string][] = [['ticket', '入場料'], ['shop', 'グッズ'], ['sponsor', 'スポンサー'], ['prize', '賞金'], ['sale', '選手の売却'], ['wage', '選手の年俸'], ['buy', '選手の獲得'], ['staff', 'スタッフ'], ['build', '施設の工事'], ['keep', '施設の維持費']];
const zero = (): Ledger => Object.fromEntries(ITEMS.map(([k]) => [k, 0])) as Ledger;
const KEYS = ['spd', 'sht', 'pas', 'def', 'sta'] as const;
/** 部ごとの、入場料（万円/人）と賞金とスポンサーの規模 */
const PRICE = [0.42, 0.3, 0.22], PRIZE = [50000, 13000, 4000], DEAL = [24000, 9000, 3000];

type Row = [string, string, string, string, string, ClubBase[6], ClubBase[7]];
/** 架空の2部と3部のクラブ。1部は、いつもの架空クラブ8つ */
const LOWER: Row[] = [
  ['銀嶺シルヴァーズ', 'GNR', '#aeb8c6', '#1d2a44', '#1d2a44', '4-4-2', 'balance'], ['紅葉野メイプルズ', 'MMJ', '#c4481f', '#f3ead8', '#ffffff', '4-3-3', 'side'], ['蒼海オルカーズ', 'SKI', '#12345f', '#7fc4e8', '#ffffff', '4-2-3-1', 'counter'], ['黄金沢ゴルディア', 'KGZ', '#d8a51f', '#3a2408', '#2a1a06', '3-4-2-1', 'center'],
  ['桜瀬ブロッサム', 'SKR', '#f08bb4', '#ffffff', '#5a1236', '4-3-3', 'side'], ['夜船ルナール', 'YFN', '#1a1c2c', '#f0c850', '#f0c850', '4-2-3-1', 'counter'], ['虎走タイガロス', 'TRB', '#f3a01c', '#17181c', '#17181c', '4-4-2', 'center'], ['大河リヴェルト', 'TIG', '#19a7c9', '#0e3a52', '#ffffff', '4-2-3-1', 'balance'],
  ['霧ヶ浦フォグス', 'KRU', '#8a94a6', '#ffffff', '#1a1c22', '4-4-2', 'counter'], ['若葉台リーヴス', 'WKB', '#8bd13c', '#1f5a2c', '#143a1c', '4-3-3', 'side'], ['鈴鳴ベルズ', 'SZN', '#f6e27a', '#a3341f', '#7a2212', '4-2-3-1', 'balance'], ['波音コーラルズ', 'NMO', '#f47c6a', '#155e75', '#ffffff', '4-3-3', 'center'],
  ['砂原デューンズ', 'SNH', '#d9bf8c', '#6b4a24', '#4a3014', '3-4-2-1', 'counter'], ['星見ステラス', 'HSM', '#2a2f8f', '#e9ecff', '#ffffff', '4-2-3-1', 'side'], ['風巻ゲイルズ', 'KZM', '#e9f4f1', '#138a78', '#0c5c50', '4-4-2', 'side'], ['苔石モスト', 'KIS', '#4a6b3a', '#d6d2b8', '#ffffff', '4-4-2', 'balance'],
];
export const kid = (i: number) => `k${i}`;
export const kno = (id: string) => +id.slice(1);
export const myId = (c: Pick<Club, 'at'>) => kid(c.at);
const baseOf = (i: number): Row => {
  if (i >= 8) return LOWER[i - 8];
  const t = teamOf(`club${i}`);
  return [t.name, t.code, t.kit.shirt, t.kit.shorts, t.kit.num, t.formation, t.tactics!.style];
};
const LV0 = Array.from({ length: 24 }, (_, i) => (i < 8 ? [68, 71, 66, 73, 69, 67, 65, 74][i] : i < 16 ? 62 + ((i * 5) % 7) * 0.6 : 56 + ((i * 3) % 8) * 0.5));

// ───────── お金と値打ち ─────────
export const wageOf = (ov: number) => Math.round(110 * Math.exp(Math.min(15, ov - 55) * 0.155 + Math.max(0, ov - 70) * 0.105));
/** 移籍金の目安 */
export function valueOf(m: Man): number {
  const ov = overall(m), a = m.age;
  return Math.round(wageOf(ov) * (a <= 21 ? 3.2 : a <= 25 ? 3 : a <= 28 ? 2.4 : a <= 31 ? 1.5 : a <= 33 ? 0.8 : 0.3) * (1 + Math.max(0, m.pot - ov) * 0.05) / 10) * 10;
}
/** 「1億2,300万円」の形にする */
export function yen(n: number): string {
  const s = n < 0 ? '−' : '', v = Math.abs(Math.round(n)), o = Math.floor(v / 10000), r = v % 10000;
  if (!v) return '0円';
  return `${s}${o ? `${o.toLocaleString('ja-JP')}億` : ''}${r || !o ? `${r.toLocaleString('ja-JP')}万` : ''}円`;
}
export const divOf = (c: Club) => c.divs.findIndex((d) => d.includes(myId(c)));
export const seats = (c: Club) => SEATS[c.fac.stadium - 1];
export const wages = (c: Club) => c.men.reduce((s, m) => s + m.wage, 0);
export const staffWages = (c: Club) => ROLE_IDS.reduce((s, r) => s + (c.staff[r]?.wage ?? 0), 0);
/** 1シーズンの施設の維持費 */
export const keepCost = (c: Club) => FAC_IDS.reduce((s, f) => s + [80, 220, 600, 1500, 3600][c.fac[f] - 1], 0);
const pay = (c: Club, k: Item, v: number) => { const n = Math.round(v); c.cash += n; c.now[k] += n; };
const rnd = (c: Club) => new Rng((c.rs = (Math.imul(c.rs, 1664525) + 1013904223) >>> 0));
const any = <T>(r: Rng, l: readonly T[]) => l[Math.floor(r.next() * l.length)];
/** 将来性の段階。スカウトが未熟だと、少しずれて見える */
export function potRank(m: Man, scout: number): string {
  const blur = scout >= 4 ? 0 : (new Rng(m.pot * 977 + m.age * 131 + m.name.charCodeAt(0)).next() - 0.5) * 2 * [7, 5, 3, 1.5][scout], v = m.pot + blur;
  return v >= 86 ? 'S' : v >= 79 ? 'A' : v >= 73 ? 'B' : v >= 67 ? 'C' : v >= 61 ? 'D' : 'E';
}

// ───────── 選手を作る ─────────
const FAR = ['アルベッジ', 'バルデロン', 'コルヴェニ', 'ダルメイロ', 'エストラーン', 'フェルディモ', 'ガルバレス', 'ヘルヴィント', 'イルヴァーノ', 'ジョルカンド', 'カリヴェラ', 'ロンバレオ', 'マルケヴィオ', 'ノルドハイム', 'オルティガン', 'ペルヴァーレ', 'ラヴィエット', 'サルヴァレス', 'トルヴァイン', 'ヴェルナーゾ'];
const D: Record<Pos, number[]> = { GK: [-14, -36, -10, 5, 0], DF: [0, -16, -4, 6, 4], MF: [1, -2, 6, -6, 5], FW: [5, 6, -2, -26, 0] };
/** 総合力が ov くらいの選手を作る */
function newMan(r: Rng, pos: Pos, ov: number, age: number, used: Set<string>): Man {
  let name = '';
  do name = r.next() < 0.15 ? any(r, FAR) : any(r, SEI) + any(r, MEI); while (used.has(name));
  used.add(name);
  const far = !/[一-龠]/.test(name), v = (d: number) => Math.round(clamp(ov + d + r.range(-4, 4), 20, 96));
  const m: Man = { no: 0, name, pos, spd: v(D[pos][0]), sht: v(D[pos][1]), pas: v(D[pos][2]), def: v(D[pos][3]), sta: v(D[pos][4]), skin: Math.floor(r.next() * (far ? 5 : 2)), hair: Math.floor(r.next() * 3), age, pot: 0, wage: 0, years: 1 + Math.floor(r.next() * 3), cond: 90, out: 0, apps: 0, goals: 0, assists: 0, ov0: 0 };
  const now = overall(m);
  m.pot = Math.round(clamp(now + (age <= 18 ? r.range(6, 20) : age <= 21 ? r.range(3, 14) : age <= 24 ? r.range(1, 8) : age <= 27 ? r.range(0, 3) : 0), now, 94));
  m.wage = Math.round(wageOf(now) * r.range(0.9, 1.15) / 10) * 10; m.ov0 = now;
  return m;
}
/** 空いている背番号 */
function freeNo(c: Pick<Club, 'men'>, pos: Pos): number {
  const used = new Set(c.men.map((m) => m.no)), want = SQUAD.filter(([, p]) => p === pos).map(([n]) => n);
  const n = want.find((x) => !used.has(x));
  if (n) return n;
  let i = 23; while (used.has(i)) i++;
  return i;
}
const usedNames = (c: Club) => new Set([...c.men, ...c.market.map((o) => o.man)].map((m) => m.name));
/** 先発11人くらいの平均 */
export const level = (c: Club) => { const l = c.men.map((m) => overall(m)).sort((a, b) => b - a).slice(0, 14); return l.reduce((a, b) => a + b, 0) / (l.length || 1); };

// ───────── チームの形にする ─────────
/** けがや移籍で抜けた選手を、控えのいちばん合う選手で埋める */
export function clubTeam(c: Club): TeamData {
  const t = makeClub(myId(c), [c.name, c.code, c.shirt, c.shorts, c.num, 60, '4-4-2', 'balance'], 1), plan = allPlans()[myId(c)] as Plan | undefined;
  const ok = c.men.filter((m) => !m.out), formation = plan && FORMATIONS[plan.formation] ? plan.formation : '4-4-2', slots = FORMATIONS[formation];
  // 疲れていると、能力が少し下がる
  const tired = (m: Man) => 1 - Math.max(0, 80 - m.cond) * 0.0022;
  const men = (ok.length >= 11 && ok.some((m) => m.pos === 'GK') ? ok : c.men).map((m): PlayerData => ({ no: m.no, name: m.name, pos: m.pos, ...(Object.fromEntries(KEYS.map((k) => [k, Math.max(1, Math.round(m[k] * tired(m)))])) as Pick<PlayerData, (typeof KEYS)[number]>), skin: m.skin, hair: m.hair, look: m.look }));
  const left = new Map(men.map((m) => [m.no, m])), out: (number | null)[] = slots.map((s, i) => {
    const m = left.get(plan?.lineup[i] ?? -1);
    if (!m || (m.pos === 'GK') !== (s.pos === 'GK')) return null;
    left.delete(m.no); return m.no;
  });
  slots.forEach((s, i) => {
    if (out[i] !== null) return;
    const l = [...left.values()].filter((m) => (m.pos === 'GK') === (s.pos === 'GK')), b = (l.length ? l : [...left.values()]).sort((x, y) => overall(y, s.pos) * fitness(y.pos, s.pos) - overall(x, s.pos) * fitness(x.pos, s.pos))[0];
    out[i] = b.no; left.delete(b.no);
  });
  return { ...t, players: men, formation, lineup: out as number[], tactics: plan?.tactics ?? { mind: 0, line: 0, press: 0, style: 'balance' } };
}
/** 24クラブをゲームに登録する。クラブに変化があるたびに呼ぶ */
export function syncClub(c: Club | null): TeamData[] {
  if (!c) { setExtra([]); return []; }
  const l = c.lv.map((lv, i) => { if (i === c.at) return clubTeam(c); const [n, k, a, b, d, f, s] = baseOf(i); return makeClub(kid(i), [n, k, a, b, d, Math.round(lv), f, s], c.seed + i * 97); });
  setExtra(l);
  return l;
}

// ───────── 始める ─────────
export interface Pickup { at: number; name: string; cash: number; fans: number; stadium: number; lv: number; note: string }
/** 買い取れる3部のクラブ */
export const PICKUPS: Pickup[] = [
  { at: 16, name: '', cash: 6000, fans: 3400, stadium: 1, lv: 59, note: '選手はそこそこ。お金は少なめ' }, { at: 17, name: '', cash: 9000, fans: 2600, stadium: 1, lv: 56, note: '若い選手が多く、伸びしろがある' },
  { at: 20, name: '', cash: 7000, fans: 4200, stadium: 2, lv: 55, note: '広いスタジアムと熱心なファン。戦力は弱い' }, { at: 21, name: '', cash: 14000, fans: 2200, stadium: 1, lv: 54, note: 'お金に余裕があり、一から作り直せる' },
].map((p) => ({ ...p, name: LOWER[p.at - 8][0] }));
export const FOUND = { at: 23, cash: 10000, fans: 1800, stadium: 1, lv: 54 };
export function newClub(o: { at: number; own?: { name: string; code: string; shirt: string; shorts: string; num: string }; half: number; skill: SkillId }, seed: number): Club {
  const p = o.own ? FOUND : PICKUPS.find((q) => q.at === o.at)!, b = baseOf(p.at), young = p.at === 17;
  const c: Club = {
    at: p.at, name: b[0], code: b[1], shirt: b[2], shorts: b[3], num: b[4], ...o.own, season: 1, half: o.half, skill: o.skill, rs: seed >>> 0, seed, cash: p.cash, fans: p.fans, men: [], lv: [...LV0],
    divs: [0, 1, 2].map((d) => Array.from({ length: 8 }, (_, i) => kid(d * 8 + i))), fac: { stadium: p.stadium, train: 1, youth: 1, medical: 1, shop: 1 }, build: null,
    staff: { coach: null, scout: null, doctor: null, sales: null }, cands: { coach: [], scout: [], doctor: [], sales: [] }, sponsor: null, offers: [], market: [], bid: {}, drill: 'all', focus: [],
    now: zero(), last: null, world: false, comp: null as unknown as Comp, ticket: false, news: [], paper: [], log: [], titles: 0, worlds: 0,
  };
  const r = rnd(c), used = new Set<string>();
  SQUAD.forEach(([no, pos], i) => { const m = newMan(r, pos, p.lv + r.range(-3, 3) - (i % 3 === 2 ? 3 : 0), Math.round(young ? r.range(18, 24) : r.range(19, 33)), used); m.no = no; if (young) m.pot = Math.min(94, m.pot + 3); c.men.push(m); });
  setPlan({ id: myId(c) } as TeamData, null);
  freshOffers(c); refreshMarket(c); refreshStaff(c);
  syncClub(c);
  c.comp = newLeague(myId(c), c.divs[2], 2, c.half, c.skill, r.next() * 2 ** 31 | 0);
  return c;
}

// ───────── 移籍 ─────────
/** 移籍市場を入れ替える。自分のクラブに近い強さの選手が並ぶ */
export function refreshMarket(c: Club, youth = false) {
  const r = rnd(c), used = new Set(c.men.map((m) => m.name)), sc = c.staff.scout?.lv ?? 0, lv = level(c);
  c.market = youth ? c.market.filter((o) => o.from === 'ユース') : []; c.bid = {};
  const l: Pos[] = ['GK', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', any(r, ['DF', 'MF', 'FW'] as Pos[])];
  // 上の部にいるほど、力のある選手が来てくれる
  const top = [80, 70, 63][divOf(c)] + sc * 0.8 + Math.min(4, c.worlds * 2);
  l.forEach((pos, i) => {
    const age = Math.round(r.range(18, 34)), man = newMan(r, pos, Math.min(top + r.range(-3, 2), lv + r.range(-4, 4 + sc * 0.6)) - (age < 21 ? 3 : 0), age, used), free = r.next() < 0.22;
    if (sc && age <= 24) man.pot = Math.min(94, man.pot + Math.floor(r.next() * (sc + 1)));
    c.market.push({ id: c.rs % 1e6 * 20 + i, man, price: free ? 0 : Math.round(valueOf(man) * r.range(0.9, 1.35) / 10) * 10, from: free ? '所属なし' : any(r, ['国内のクラブ', '海外のクラブ', '国内のクラブ']) });
  });
}
export type Deal = 'ok' | 'money' | 'full' | 'gone';
export function buy(c: Club, id: number): Deal {
  const o = c.market.find((q) => q.id === id);
  if (!o) return 'gone';
  if (c.men.length >= MEN_MAX) return 'full';
  if (c.cash < o.price) return 'money';
  pay(c, 'buy', -o.price);
  c.market = c.market.filter((q) => q !== o);
  c.men.push({ ...o.man, no: freeNo(c, o.man.pos), years: Math.max(2, o.man.years) });
  return 'ok';
}
/** 値切る。うまくいけば安くなり、失敗すると、もう値引きに応じない。ときどき交渉が壊れる */
export function haggle(c: Club, id: number): 'ok' | 'no' | 'gone' {
  const o = c.market.find((q) => q.id === id);
  if (!o || o.hard || !o.price) return 'no';
  const x = rnd(c).next(); o.hard = true;
  if (x < 0.5) { o.price = Math.round(o.price * (0.78 + x * 0.24) / 10) * 10; return 'ok'; }
  if (x > 0.88) { c.market = c.market.filter((q) => q !== o); return 'gone'; }
  return 'no';
}
/** 売りに出したときに届く金額。市場が入れ替わるまで変わらない */
export function bidFor(c: Club, m: Man): number { return (c.bid[m.no] ??= Math.round(valueOf(m) * (m.out ? 0.6 : 1) * rnd(c).range(0.65, 1.12) / 10) * 10); }
/** 手放せるか。人数とキーパーが足りなくならないようにする */
export const canSell = (c: Club, m: Man) => c.men.length > MEN_MIN && (m.pos !== 'GK' || c.men.filter((q) => q.pos === 'GK').length > 2);
export function sell(c: Club, no: number): boolean {
  const m = c.men.find((q) => q.no === no);
  if (!m || !canSell(c, m)) return false;
  pay(c, 'sale', bidFor(c, m)); drop(c, no);
  return true;
}
function drop(c: Club, no: number) { c.men = c.men.filter((q) => q.no !== no); c.focus = c.focus.filter((n) => n !== no); delete c.bid[no]; }
/** 契約を延ばすときの新しい年俸。いまの力に合わせて決まる */
export const askWage = (m: Man) => Math.round(wageOf(overall(m)) * (m.age <= 23 ? 1.15 : m.age >= 32 ? 0.85 : 1.05) / 10) * 10;
export function renew(c: Club, no: number, years: number): boolean {
  const m = c.men.find((q) => q.no === no);
  if (!m || years <= m.years || years > 4) return false;
  m.years = years; m.wage = askWage(m);
  return true;
}

// ───────── 施設・スタッフ・スポンサー ─────────
export const upCost = (c: Club, f: Facility) => (c.fac[f] >= 5 ? 0 : FACS[f].cost[c.fac[f]]);
/** 工事を始める。1度に1か所だけで、段階が上がるほど長くかかる */
export function build(c: Club, f: Facility): boolean {
  const n = upCost(c, f);
  if (!n || c.build || c.cash < n) return false;
  pay(c, 'build', -n); c.build = { k: f, left: 2 + c.fac[f] };
  return true;
}
const staffWage = (lv: number) => [0, 180, 520, 1400, 3400, 7500][lv];
export function refreshStaff(c: Club) {
  const r = rnd(c), top = [5, 4, 3][divOf(c) < 0 ? 2 : divOf(c)];
  for (const k of ROLE_IDS) c.cands[k] = [0, 1].map((i) => { const lv = clamp(1 + Math.floor(r.next() * (top - 1)) + i, 1, top); return { name: any(r, SEI) + any(r, MEI), lv, wage: Math.round(staffWage(lv) * r.range(0.85, 1.2) / 10) * 10 }; });
}
/** 雇うときは、契約金として年俸の3割を先に払う */
export const signFee = (s: Staff) => Math.round(s.wage * 0.3);
export function hire(c: Club, k: Role, i: number): boolean {
  const s = c.cands[k][i];
  if (!s || c.cash < signFee(s)) return false;
  pay(c, 'staff', -signFee(s)); c.staff[k] = s; c.cands[k] = c.cands[k].filter((q) => q !== s);
  return true;
}
export const fire = (c: Club, k: Role) => { c.staff[k] = null; };
const FIRMS = ['ミナト製菓', 'ヒバリ電工', 'アサギ飲料', 'ツバメ運輸', 'コモレビ生命', 'ハヤテ自動車', 'ナギサ水産', 'ユキシロ薬品', 'トビウオ通信', 'カザミ建設', 'ホシクズ玩具', 'シオサイ銀行', 'ワカバ農園', 'イナズマ靴店', 'クジラ印刷', 'モミジ旅館'];
/** シーズンの始めに届く、性格の違う3つの申し出 */
function freshOffers(c: Club) {
  const r = rnd(c), l = [...FIRMS], name = () => l.splice(Math.floor(r.next() * l.length), 1)[0], n = DEAL[c.divs.length ? divOf(c) : 2] * (0.8 + Math.min(3, c.fans / [22000, 9000, 3500][divOf(c)]) * 0.35) * (1 + (c.staff.sales?.lv ?? 0) * 0.07), q = (v: number) => Math.round(v * r.range(0.92, 1.1) / 10) * 10;
  c.sponsor = null;
  c.offers = [{ name: name(), fix: q(n), win: 0, goal: 0, bonus: 0 }, { name: name(), fix: q(n * 0.5), win: q(n * 0.1), goal: 0, bonus: 0 }, { name: name(), fix: q(n * 0.6), win: 0, goal: 2, bonus: q(n * 1.1) }];
}
/** この節が終わると、申し出はなくなる */
export const OFFER_END = 3;
export function sign(c: Club, i: number): boolean {
  if (c.sponsor || !c.offers[i]) return false;
  c.sponsor = c.offers[i]; c.offers = [];
  pay(c, 'sponsor', c.sponsor.fix * 0.4); // 先に4割、残りは試合ごと
  return true;
}

// ───────── 1試合の後 ─────────
/** 練習で上がりやすい能力 */
const MENU: Record<Drill, number[]> = { all: [1, 1, 1, 1, 1], attack: [1, 4, 1, 0.5, 0.5], pass: [0.5, 1, 4, 0.5, 1], defend: [0.5, 0.3, 1, 4, 1], run: [3, 0.5, 0.5, 0.5, 3], rest: [1, 1, 1, 1, 1] };
const NEED: Record<Pos, number[]> = { GK: [0.3, 0, 0.8, 4, 0.6], DF: [1.2, 0.3, 0.9, 2.6, 1], MF: [1.2, 1.1, 2, 0.8, 1.1], FW: [1.6, 2.4, 1, 0.1, 0.8] };
/** 伸びる勢い。1試合に上がる能力の数の目安 */
export function growth(c: Club, m: Man, played: boolean): number {
  const age = m.age <= 18 ? 1.7 : m.age <= 21 ? 1.35 : m.age <= 24 ? 0.9 : m.age <= 27 ? 0.5 : m.age <= 30 ? 0.2 : 0;
  return age * (0.55 + c.fac.train * 0.11) * (0.8 + (c.staff.coach?.lv ?? 0) * 0.1) * (played ? 1.25 : 0.75) * (c.focus.includes(m.no) ? 1.6 : 1) * (c.drill === 'rest' ? 0.35 : 1) * clamp((m.pot - overall(m)) / 7, 0, 1);
}
/** 自分の試合が1つ終わった。収入と支出、疲れ、けが、成長、工事を進める */
export function afterRound(c: Club, f: Fixture, onPitch: number[], home = f.h === myId(c)) {
  const r = rnd(c), me = myId(c), [a, b] = f.h === me ? f.r!.g : [f.r!.g[1], f.r!.g[0]], pk = f.r!.pk, won = pk ? (f.h === me ? pk[0] > pk[1] : pk[1] > pk[0]) : a > b, news: string[] = [], rounds = 14, div = divOf(c), sales = c.staff.sales?.lv ?? 0;
  // 観客とお金
  if (c.world) { if (won) { const n = [8000, 8000, 8000, 15000, 25000, 40000, 60000, 120000][f.round]; pay(c, 'prize', n); news.push(`世界大会の勝利の賞金 ${yen(n)}`); } }
  else {
    if (home) {
      const n = Math.round(Math.min(seats(c), c.fans * r.range(0.8, 1.15))), g = n * 0.05 * (0.7 + c.fac.shop * 0.35) * (1 + sales * 0.06);
      pay(c, 'ticket', n * PRICE[div]); pay(c, 'shop', g);
      news.push(`観客 ${n.toLocaleString('ja-JP')}人${n >= seats(c) ? '（満員）' : ''}　入場料 ${yen(n * PRICE[div])}`);
    }
    if (c.sponsor) { pay(c, 'sponsor', (c.sponsor.fix * 0.6) / rounds); if (won && c.sponsor.win) { pay(c, 'sponsor', c.sponsor.win); news.push(`${c.sponsor.name}から勝利ボーナス ${yen(c.sponsor.win)}`); } }
    pay(c, 'wage', -wages(c) / rounds); pay(c, 'staff', -staffWages(c) / rounds); pay(c, 'keep', -keepCost(c) / rounds);
  }
  c.fans = Math.round(clamp(c.fans * (won ? 1.035 : a === b ? 1.004 : 0.984) + (won ? 40 : 0), 800, 90000));
  // 選手
  const on = new Set(onPitch), doc = (c.staff.doctor?.lv ?? 0) + c.fac.medical - 1, grew: string[] = [];
  for (const m of c.men) {
    const played = on.has(m.no), was = overall(m);
    if (m.out > 0) { if (--m.out === 0) { m.cond = 75; news.push(`${m.name}がけがから戻りました`); } }
    else {
      m.cond = clamp(m.cond - (played ? 21 - m.sta * 0.08 : 0) + 9 + doc * 0.8 + (c.drill === 'rest' ? 9 : c.drill === 'run' ? -2 : 0) + (played ? 0 : 7), 25, 100);
      if (played) {
        m.apps++;
        if (r.next() < (0.012 + Math.max(0, 75 - m.cond) * 0.0009 + Math.max(0, m.age - 30) * 0.002) * (1 - doc * 0.07)) { m.out = 1 + Math.floor(r.next() * r.next() * 7); news.push(`<b>${m.name}がけが。${m.out}試合休みます</b>`); }
      }
      for (let g = growth(c, m, played); g > 0; g--) if (r.next() < g) {
        const w = KEYS.map((k, i) => (m[k] >= 96 ? 0 : MENU[c.drill][i] * NEED[m.pos][i])); let x = r.next() * w.reduce((p, q) => p + q, 0);
        const i = w.findIndex((v) => (x -= v) <= 0); if (i >= 0 && w[i] > 0) m[KEYS[i]]++;
      }
      if (overall(m) > was) grew.push(`${m.name} ${overall(m)}`);
    }
  }
  if (grew.length) news.push(`総合力が上がった選手：${grew.slice(0, 5).join('、')}${grew.length > 5 ? ` ほか${grew.length - 5}人` : ''}`);
  if (c.build && --c.build.left <= 0) { c.fac[c.build.k]++; news.push(`<b>${FACS[c.build.k].name}の工事が終わりました（段階${c.fac[c.build.k]}）</b>`); c.build = null; }
  if (!c.world) {
    const n = f.round + 1;
    if (n % 3 === 0) { refreshMarket(c, true); news.push('移籍市場の顔ぶれが入れ替わりました'); }
    if (n === OFFER_END && c.offers.length) { c.offers = []; news.push('<b>スポンサーの申し出が期限切れになりました</b>'); }
    if (n === 7) refreshStaff(c);
    if (n === 10) { const l = c.men.filter((m) => m.years <= 1); if (l.length) news.push(`<b>契約が今シーズンで切れる選手が${l.length}人います</b>`); }
  }
  if (c.cash < 0) news.push('<b>お金が足りません。シーズンの終わりまでに黒字にしないと、選手を手放すことになります</b>');
  c.news = news;
  syncClub(c);
  c.paper = roundNews(c, f);
}
/** 得点とアシストを選手の成績に足す */
export function addGoals(c: Club, goals: { team: string; no: number; own?: boolean; assist?: { no: number } }[]) {
  const by = (n?: number) => c.men.find((m) => m.no === n);
  for (const g of goals) if (g.team === myId(c) && !g.own) { const s = by(g.no), a = by(g.assist?.no); if (s) s.goals++; if (a) a.assists++; }
}

// ───────── シーズンの終わり ─────────
export interface Report { title: string; lines: string[]; next: 'world' | 'season' }
/** 世界クラブ大会の顔ぶれ：自分と、各国の強いクラブ47。1つのリーグから7つまで */
export function worldPool(c: Club): TeamData[] {
  const l = LEAGUES.flatMap((q) => [...q.teams].sort((a, b) => strength(b) - strength(a)).slice(0, 7)).sort((a, b) => strength(b) - strength(a)).slice(0, 47);
  return [teamOf(myId(c)), ...l];
}
/** 大会が終わった後へ進む。1部の2位以内なら世界クラブ大会、その後は次のシーズン */
export function nextTerm(c: Club): Report {
  const was = c.divs.map((d) => [...d]), lines: string[] = [], me = myId(c), p = place(c.comp), div = divOf(c), r = rnd(c);
  if (!c.world) {
    const rank = table(c.comp, 0).findIndex((q) => q.id === me) + 1, prize = Math.round(PRIZE[div] * [1, 0.7, 0.5, 0.4, 0.32, 0.26, 0.22, 0.18][rank - 1]);
    pay(c, 'prize', prize); lines.push(`${DIVS[div]}${rank}位の賞金 ${yen(prize)}`);
    if (rank === 1) c.titles++;
    if (c.sponsor?.bonus && rank <= c.sponsor.goal) { pay(c, 'sponsor', c.sponsor.bonus); lines.push(`${c.sponsor.name}から目標達成のボーナス ${yen(c.sponsor.bonus)}`); }
    c.log.unshift(`${c.season}年目　${DIVS[div]}　${p}`);
    if (div === 0 && rank <= 2) {
      c.world = true; c.offers = []; c.news = []; c.paper = ['世界大会｜世界の強豪48クラブが集結。いよいよ開幕']; lines.push('<b>世界クラブ大会への出場が決まりました！</b>');
      for (const m of c.men) { m.cond = Math.max(m.cond, 88); m.out = Math.max(0, m.out - 3); }
      syncClub(c);
      // 入れ替えは、世界大会の後にまとめて行う
      swapDivs(c, lines); syncClub(c);
      c.comp = newCup(me, c.half, c.skill, Math.floor(r.next() * 2 ** 31), true, worldPool(c));
      return { title: `${c.season}年目のリーグが終わりました`, lines, next: 'world' };
    }
    swapDivs(c, lines);
  } else {
    c.log.unshift(`${c.season}年目　世界クラブ大会　${p}`);
    if (c.comp.champion === me) { c.worlds++; c.fans = Math.round(c.fans * 1.3); lines.push('<b>世界一のクラブになりました！</b>'); }
  }
  newSeason(c, lines);
  c.paper = seasonNews(c, was);
  return { title: `${c.season}年目のシーズンが始まります`, lines, next: 'season' };
}
/** ほかの部の結果を出し、上下2クラブずつを入れ替える */
function swapDivs(c: Club, lines: string[]) {
  const me = myId(c), was = divOf(c), r = rnd(c);
  const order = c.divs.map((ids, d) => {
    let q = c.comp;
    if (d !== was) { q = newLeague(ids[0], ids, 2, 3, c.skill, Math.floor(r.next() * 2 ** 31)); q.me = ''; toMyMatch(q); }
    return table(q, 0).map((x) => x.id);
  });
  c.divs = [[...order[0].slice(0, 6), ...order[1].slice(0, 2)], [...order[0].slice(6), ...order[1].slice(2, 6), ...order[2].slice(0, 2)], [...order[1].slice(6), ...order[2].slice(2)]];
  const now = divOf(c);
  // ほかのクラブも、その部にふさわしい強さへ少しずつ近づく
  c.lv = c.lv.map((v, i) => { const d = c.divs.findIndex((l) => l.includes(kid(i))); return clamp(v + ([70.5, 64, 57.5][d] - v) * 0.15 + r.range(-1.4, 1.6), 53, 78); });
  if (now < was) { lines.push(`<b>${DIVS[now]}へ昇格しました！</b>`); c.fans = Math.round(c.fans * 1.35 + 600); }
  if (now > was) { lines.push(`<b>${DIVS[now]}へ降格しました…</b>`); c.fans = Math.round(c.fans * 0.8); }
  if (order[was][0] === me) lines.push(`<b>${DIVS[was]}で優勝しました！</b>`);
}
function newSeason(c: Club, lines: string[]) {
  const r = rnd(c);
  // 年を取る、契約が切れる、引退する
  const gone: string[] = [], stop: string[] = [];
  for (const m of [...c.men]) {
    m.age++; m.years--;
    if (m.age >= 31) { const n = (m.age - 29) * 0.55; m.spd = Math.max(20, Math.round(m.spd - r.range(0.4, 1.3) * n)); m.sta = Math.max(20, Math.round(m.sta - r.range(0.3, 1) * n)); m.sht -= Math.round(r.next() * n * 0.5); m.def -= Math.round(r.next() * n * (m.pos === 'GK' ? 0.4 : 0.6)); m.sht = Math.max(5, m.sht); m.def = Math.max(5, m.def); m.pot = Math.min(m.pot, overall(m)); }
    if (m.age >= 34 && r.next() < (m.age - 33) * 0.22) { stop.push(`${m.name}（${m.age}歳）`); drop(c, m.no); } else if (m.years <= 0) { gone.push(m.name); drop(c, m.no); }
  }
  if (stop.length) lines.push(`引退：${stop.join('、')}`);
  if (gone.length) lines.push(`契約が切れて退団：${gone.join('、')}`);
  // 赤字なら、値打ちの高い選手から手放す
  while (c.cash < 0 && c.men.length > 11) {
    const m = [...c.men].filter((q) => q.pos !== 'GK' || c.men.filter((x) => x.pos === 'GK').length > 1).sort((a, b) => valueOf(b) - valueOf(a))[0];
    const v = Math.round(valueOf(m) * 0.8); pay(c, 'sale', v); drop(c, m.no); lines.push(`<b>赤字のため、${m.name}を${yen(v)}で手放しました</b>`);
  }
  if (c.cash < 0) { lines.push('<b>赤字は、支援者の助けで帳消しになりました</b>'); c.cash = 0; }
  c.last = c.now; c.now = zero(); c.world = false; c.season++; c.news = [];
  for (const m of c.men) { m.cond = 95; m.out = 0; m.apps = m.goals = m.assists = 0; m.ov0 = overall(m); }
  c.market = [];
  refreshMarket(c); refreshStaff(c); freshOffers(c);
  // ユースから上がってくる若手
  const used = usedNames(c), y = c.fac.youth, lv = level(c), n = 2 + (y >= 3 ? 1 : 0);
  for (let i = 0; i < n; i++) {
    const man = newMan(r, any(r, ['GK', 'DF', 'DF', 'MF', 'MF', 'FW', 'FW'] as Pos[]), Math.min(76, lv - 11 + y * 1.1 + r.range(-3, 3)), 16 + Math.floor(r.next() * 3), used);
    man.pot = Math.round(clamp(overall(man) + r.range(7, 13) + y * 2.2, overall(man), 95)); man.wage = Math.round(man.wage * 0.6 / 10) * 10; man.years = 3;
    c.market.unshift({ id: 9e7 + c.season * 10 + i, man, price: 0, from: 'ユース' });
  }
  lines.push(`ユースから若手が${n}人上がってきました。「移籍」の画面で契約できます`);
  fill(c, r, lines);
  syncClub(c);
  c.comp = newLeague(myId(c), c.divs[divOf(c)], 2, c.half, c.skill, Math.floor(r.next() * 2 ** 31));
}
/** 人数が足りなければ、練習生で埋める */
function fill(c: Club, r: Rng, lines: string[]) {
  const used = usedNames(c), lv = level(c) || 55, add: string[] = [];
  const need = (): Pos | null => { const n = (p: Pos) => c.men.filter((m) => m.pos === p).length; return n('GK') < 2 ? 'GK' : n('DF') < 5 ? 'DF' : n('MF') < 5 ? 'MF' : n('FW') < 3 ? 'FW' : c.men.length < MEN_MIN ? 'MF' : null; };
  for (let p = need(); p; p = need()) { const m = newMan(r, p, Math.max(48, lv - 8), Math.round(r.range(18, 23)), used); m.no = freeNo(c, p); m.years = 1; c.men.push(m); add.push(m.name); }
  if (add.length) lines.push(`人数が足りないため、練習生と契約しました：${add.join('、')}`);
}
/** シーズンの前か、試合が残っているか */
export const started = (c: Club) => c.comp.fx.some((f) => f.r);

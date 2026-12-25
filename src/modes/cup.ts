import { GROUPS, NATIONS, teamOf } from '../data/teams/index.ts';
import type { SkillId } from '../settings.ts';
import { Rng } from '../sim/util.ts';
import type { TeamData } from '../sim/types.ts';
import { overall } from '../team.ts';

/** 1試合の結果。g はホーム側・アウェイ側の得点 */
export interface Result { g: [number, number]; extra?: boolean; pk?: [number, number] }
export interface Fixture { id: number; round: number; h: string; a: string; group?: number; r?: Result }
export interface Scorer { team: string; no: number; name: string; goals: number; assists: number }
export interface Row { id: string; p: number; w: number; d: number; l: number; gf: number; ga: number; pts: number }
/** 進行中の大会。このまま保存できる */
export interface Comp {
  kind: 'cup' | 'league';
  me: string;
  half: number;
  skill: SkillId;
  seed: number;
  groups: string[][];
  round: number;
  fx: Fixture[];
  scorers: Scorer[];
  /** 優勝。まだなら空 */
  champion: string;
  /** リーグ戦の回り数 */
  legs: number;
}
export type Goal = { team: string; no: number; name: string; own?: boolean; assist?: { no: number; name: string } };

// ───────── 強さと自動の試合結果 ─────────
let power = new WeakMap<TeamData, number>();
/** 能力値を編集したら、覚えている強さを捨てる */
export const forgetStrength = () => { power = new WeakMap(); };
export function strength(t: TeamData): number {
  let v = power.get(t);
  if (v === undefined) { v = t.lineup.reduce((s, n) => s + overall(t.players.find((p) => p.no === n)!), 0) / 11; power.set(t, v); }
  return v;
}
const poisson = (r: Rng, m: number) => { let k = 0, p = r.next(); const l = Math.exp(-m); while (p > l) { k++; p *= r.next(); } return k; };
/** 強さの差から、得点と得点者を決める。ko なら延長とPK戦まで */
export function autoResult(r: Rng, h: TeamData, a: TeamData, ko: boolean): { r: Result; goals: Goal[] } {
  const d = (strength(h) - strength(a)) * 0.055, m = [1.4 * Math.exp(d), 1.4 * Math.exp(-d)];
  const g: [number, number] = [poisson(r, m[0]), poisson(r, m[1])], res: Result = { g };
  if (ko && g[0] === g[1]) {
    res.extra = true;
    g[0] += poisson(r, m[0] * 0.33); g[1] += poisson(r, m[1] * 0.33);
    if (g[0] === g[1]) {
      const win = r.next() < 0.5 + d * 0.15 ? 0 : 1, lose = 2 + Math.floor(r.next() * 3), pk: [number, number] = [lose, lose];
      pk[win] = Math.min(5, lose + 1 + Math.floor(r.next() * 2));
      res.pk = pk;
    }
  }
  const goals: Goal[] = [];
  [h, a].forEach((t, i) => { for (let n = 0; n < g[i]; n++) goals.push(scorer(r, t)); });
  return { r: res, goals };
}
function scorer(r: Rng, t: TeamData): Goal {
  const on = t.lineup.map((n) => t.players.find((p) => p.no === n)!).filter((p) => p.pos !== 'GK');
  // 先発の外からも、ときどき得点者が出る
  const pool = r.next() < 0.18 ? t.players.filter((p) => p.pos !== 'GK' && !t.lineup.includes(p.no)) : on;
  const pick = (f: (p: (typeof pool)[0]) => number, l = pool) => { let x = r.next() * l.reduce((s, p) => s + f(p), 0); return l.find((p) => (x -= f(p)) <= 0) ?? l[l.length - 1]; };
  const s = pick((p) => (p.pos === 'FW' ? 5 : p.pos === 'MF' ? 2 : 0.5) * (p.sht / 80) ** 6), rest = on.filter((p) => p !== s);
  const as = r.next() < 0.7 ? pick((p) => (p.pos === 'DF' ? 1 : 2.4) * (p.pas / 80) ** 6, rest) : null;
  return { team: t.id, no: s.no, name: s.name, ...(as && { assist: { no: as.no, name: as.name } }) };
}

// ───────── 組み合わせ ─────────
const shuffle = <T>(r: Rng, l: T[]) => { const o = [...l]; for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(r.next() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; };
/** 強い順に12か国ずつ4段に分け、各段から1か国ずつ組に入れる */
export function drawGroups(seed: number, pool: TeamData[] = NATIONS): string[][] {
  const r = new Rng(seed), s = [...pool].sort((a, b) => strength(b) - strength(a)).map((t) => t.id), g: string[][] = Array.from({ length: 12 }, () => []);
  for (let p = 0; p < 4; p++) shuffle(r, s.slice(p * 12, p * 12 + 12)).forEach((id, i) => g[i].push(id));
  return g;
}
const base = (o: Pick<Comp, 'kind' | 'me' | 'half' | 'skill' | 'seed' | 'groups' | 'legs'>): Comp => ({ ...o, round: 0, fx: [], scorers: [], champion: '' });
const add = (c: Comp, round: number, h: string, a: string, group?: number) => { c.fx.push({ id: c.fx.length, round, h, a, ...(group !== undefined && { group }) }); };
export function newCup(me: string, half: number, skill: SkillId, seed: number, draw: boolean, pool?: TeamData[]): Comp {
  const c = base({ kind: 'cup', me, half, skill, seed, legs: 1, groups: draw ? drawGroups(seed, pool) : GROUPS.map((g) => [...g]) });
  c.groups.forEach(([a, b, d, e], g) => { ([[0, a, b], [0, d, e], [1, a, d], [1, e, b], [2, e, a], [2, b, d]] as [number, string, string][]).forEach(([r, h, w]) => add(c, r, h, w, g)); });
  return c;
}
export function newLeague(me: string, ids: string[], legs: 1 | 2, half: number, skill: SkillId, seed: number): Comp {
  const c = base({ kind: 'league', me, half, skill, seed, legs, groups: [[...ids]] });
  // 総当たり：1つを固定して残りを回す。奇数なら1チームずつ休む
  const l: (string | null)[] = shuffle(new Rng(seed), ids);
  if (l.length % 2) l.push(null);
  const n = l.length;
  for (let leg = 0; leg < legs; leg++) for (let r = 0; r < n - 1; r++) {
    const q = [l[0], ...Array.from({ length: n - 1 }, (_, i) => l[1 + ((i + r) % (n - 1))])];
    for (let i = 0; i < n / 2; i++) {
      const x = q[i], y = q[n - 1 - i];
      if (x && y) { const flip = ((i ? i : r) + leg) % 2; add(c, leg * (n - 1) + r, flip ? y : x, flip ? x : y, 0); }
    }
  }
  return c;
}

// ───────── 順位 ─────────
export function table(c: Comp, g: number): Row[] {
  const rows = new Map(c.groups[g].map((id) => [id, { id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 } as Row]));
  const fx = c.fx.filter((f) => f.group === g && f.r);
  for (const f of fx) for (const [id, x, y] of [[f.h, f.r!.g[0], f.r!.g[1]], [f.a, f.r!.g[1], f.r!.g[0]]] as [string, number, number][]) {
    const q = rows.get(id)!;
    q.p++; q.gf += x; q.ga += y;
    if (x > y) { q.w++; q.pts += 3; } else if (x === y) { q.d++; q.pts++; } else q.l++;
  }
  if (!fx.length) return [...rows.values()]; // 始まる前は組の並びのまま
  const l = [...rows.values()], key = (q: Row) => `${q.pts}/${q.gf - q.ga}/${q.gf}`;
  // 勝ち点・得失点差・総得点が全部同じなら、当該チーム同士の勝ち点、最後は抽選
  const head = (q: Row) => fx.reduce((s, f) => {
    const o = f.h === q.id ? f.a : f.a === q.id ? f.h : '';
    if (!o || key(rows.get(o)!) !== key(q)) return s;
    const [x, y] = f.h === q.id ? f.r!.g : [f.r!.g[1], f.r!.g[0]];
    return s + (x > y ? 3 : x === y ? 1 : 0);
  }, 0);
  return l.sort((a, b) => cmp(a, b) || head(b) - head(a) || lot(c, a.id) - lot(c, b.id));
}
const cmp = (a: Row, b: Row) => b.pts - a.pts || b.gf - b.ga - (a.gf - a.ga) || b.gf - a.gf;
const lot = (c: Comp, id: string) => { let h = c.seed >>> 0; for (const k of id) h = Math.imul(h ^ k.charCodeAt(0), 16777619) >>> 0; return new Rng(h).next(); };
/** 各組3位の順位。上位8チームが決勝トーナメントへ進む */
export const thirds = (c: Comp) => c.groups.map((_, g) => ({ g, row: table(c, g)[2] })).sort((a, b) => cmp(a.row, b.row) || lot(c, a.row.id) - lot(c, b.row.id));

// ───────── 決勝トーナメント ─────────
/** 32チームの並び。数字は順位と組、文字だけのものは「その組の3位のどれか」。隣り合う勝者が次に当たる */
const R32 = ['1E:ABCDF', '1I:CDFGH', '2A:2B', '1F:2C', '2K:2L', '1H:2J', '1D:BEFIJ', '1G:AEHIJ', '1C:2F', '2E:2I', '1A:CEFHI', '1L:EHIJK', '1J:2H', '2D:2G', '1B:EFGIJ', '1K:DEIJL'];
/** 3位の8チームを、同じ組の相手と当たらない場所へ割り振る */
export function placeThirds(groups: string[]): Map<string, string> | null {
  const slots = R32.map((s) => s.split(':')[1]).filter((s) => s.length === 5), out = new Map<string, string>();
  const go = (i: number, left: string[]): boolean => i === slots.length || left.some((g) => {
    if (!slots[i].includes(g)) return false;
    out.set(slots[i], g);
    return go(i + 1, left.filter((x) => x !== g));
  });
  return go(0, groups) ? out : null;
}
const L = 'ABCDEFGHIJKL';
function knockout(c: Comp) {
  const t = c.groups.map((_, g) => table(c, g)), third = placeThirds(thirds(c).slice(0, 8).map((x) => L[x.g]).sort())!;
  const at = (s: string) => (s.length === 2 ? t[L.indexOf(s[1])][+s[0] - 1].id : t[L.indexOf(third.get(s)!)][2].id);
  for (const s of R32) { const [h, a] = s.split(':'); add(c, 3, at(h), at(a)); }
}
export const winner = (f: Fixture) => { const { g, pk } = f.r!; return (pk ? pk[0] > pk[1] : g[0] > g[1]) ? f.h : f.a; };
const loser = (f: Fixture) => (winner(f) === f.h ? f.a : f.h);
export const CUP_ROUNDS = ['予選 第1戦', '予選 第2戦', '予選 第3戦', '32強', '16強', '準々決勝', '準決勝', '3位決定戦と決勝'];
export const roundName = (c: Comp, r: number, f?: Fixture) => (c.kind === 'league' ? `第${r + 1}節` : r === 7 && f ? (f === last(c) ? '決勝' : '3位決定戦') : CUP_ROUNDS[r]);
const last = (c: Comp) => c.fx[c.fx.length - 1];

// ───────── 進行 ─────────
export const isKo = (c: Comp, f: Fixture) => c.kind === 'cup' && f.round >= 3;
export const nextFor = (c: Comp) => c.fx.find((f) => f.round === c.round && !f.r && (f.h === c.me || f.a === c.me)) ?? null;
/** まだ自分の試合が残っているか（勝ち残っているか） */
export const alive = (c: Comp) => !c.champion && (c.kind === 'league' ? c.fx.some((f) => !f.r && (f.h === c.me || f.a === c.me)) : c.round < 3 || c.fx.some((f) => f.round === c.round && (f.h === c.me || f.a === c.me)));
export function record(c: Comp, f: Fixture, r: Result, goals: Goal[]) {
  if (f.r) return;
  f.r = r;
  const at = (team: string, no: number, name: string) => { let s = c.scorers.find((q) => q.team === team && q.no === no); if (!s) c.scorers.push(s = { team, no, name, goals: 0, assists: 0 }); return s; };
  for (const g of goals) { if (g.own) continue; at(g.team, g.no, g.name).goals++; if (g.assist) at(g.team, g.assist.no, g.assist.name).assists++; }
}
export const ranking = (c: Comp) => [...c.scorers].sort((a, b) => b.goals - a.goals || b.assists - a.assists || a.name.localeCompare(b.name, 'ja'));
export function playAuto(c: Comp, f: Fixture, team: (id: string) => TeamData = teamOf) {
  const x = autoResult(new Rng(Math.imul(c.seed + f.id * 7919, 2654435761)), team(f.h), team(f.a), isKo(c, f));
  record(c, f, x.r, x.goals);
  return x;
}
/** この回の残り試合を自動で決め、次の回へ進む。自分の試合が残っていれば何もしない */
export function advance(c: Comp) {
  if (c.champion || nextFor(c)) return;
  for (const f of c.fx) if (f.round === c.round && !f.r) playAuto(c, f);
  if (c.kind === 'league') { if (c.fx.every((f) => f.r)) c.champion = table(c, 0)[0].id; else c.round++; return; }
  const now = c.fx.filter((f) => f.round === c.round);
  if (c.round < 2) { c.round++; return; }
  if (c.round === 7) { c.champion = winner(last(c)); return; }
  if (c.round === 2) knockout(c);
  else if (c.round === 6) { add(c, 7, loser(now[0]), loser(now[1])); add(c, 7, winner(now[0]), winner(now[1])); }
  else for (let i = 0; i < now.length; i += 2) add(c, c.round + 1, winner(now[i]), winner(now[i + 1]));
  c.round++;
}
/** 自分の出番が来るまで（なければ大会の終わりまで）進める */
export function toMyMatch(c: Comp) { for (let i = 0; i < 99 && !c.champion && !nextFor(c); i++) advance(c); }
/** 大会での最終成績 */
export function place(c: Comp): string {
  if (c.kind === 'league') return `${table(c, 0).findIndex((r) => r.id === c.me) + 1}位`;
  const mine = c.fx.filter((f) => f.r && (f.h === c.me || f.a === c.me)), f = mine[mine.length - 1];
  if (!f || f.round < 3) return '予選敗退';
  if (f.round === 7) return f === last(c) ? (winner(f) === c.me ? '優勝' : '準優勝') : winner(f) === c.me ? '3位' : '4位';
  return CUP_ROUNDS[f.round];
}

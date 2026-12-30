import { teamOf } from '../data/teams/index.ts';
import type { SkillId } from '../settings.ts';
import { HL, HW } from '../sim/const.ts';
import { Match } from '../sim/match.ts';
import type { TeamData, Weather } from '../sim/types.ts';

/** 残り時間と点差が決まったお題 */
export interface Challenge {
  id: string; name: string; text: string; me: string; vs: string;
  /** 始まる時刻（分）と、そのときの点数 */
  min: number; score: [number, number];
  weather?: Weather; night?: boolean; venue: number;
  /** 味方の退場者 */
  out?: boolean; corner?: boolean; gauge?: boolean;
  /** 達成したか。g は自分・相手の得点 */
  ok: (g: [number, number], m: Match) => boolean;
  /** 達成したら、時間を待たずに終える */
  early?: boolean;
  /** もう達成できないと決まったら、そこで終わる */
  lost?: (g: [number, number], m: Match) => boolean;
}
const win = (g: [number, number]) => g[0] > g[1], notLose = (g: [number, number]) => g[0] >= g[1];
export const CHALLENGES: Challenge[] = [
  { id: 'equal', name: '残り15分の同点劇', text: '1点を追う後半30分。負けずに終える', me: 'japan', vs: 'sweden', min: 75, score: [0, 1], venue: 0, ok: notLose },
  { id: 'hold', name: '逃げ切れ', text: '1点リードの後半30分。そのまま勝つ', me: 'japan', vs: 'england', min: 75, score: [1, 0], venue: 1, ok: win },
  { id: 'super', name: '必殺の一撃', text: 'ゲージは満タン。必殺シュートで得点する', me: 'japan', vs: 'tunisia', min: 70, score: [0, 0], gauge: true, night: true, venue: 0, early: true, ok: (_, m) => m.goals.some((q) => q.team === 0 && !!q.sup) },
  { id: 'rain', name: '雨の決戦', text: '同点の後半30分、雨。勝つ', me: 'uruguay', vs: 'ghana', min: 75, score: [1, 1], weather: 'rain', venue: 2, ok: win },
  { id: 'ten', name: '10人の意地', text: '1人少ない後半25分から、負けずに終える', me: 'croatia', vs: 'brazil', min: 70, score: [0, 0], out: true, venue: 1, ok: notLose },
  { id: 'corner', name: 'ラストプレー', text: '後半42分のコーナーキックから、勝ち越して終える', me: 'mexico', vs: 'germany', min: 87, score: [1, 1], corner: true, night: true, venue: 0, ok: win },
  { id: 'two', name: '2点差を追え', text: '0対2の後半15分。負けずに終える', me: 'morocco', vs: 'spain', min: 60, score: [0, 2], venue: 1, ok: notLose },
  { id: 'zero', name: '無失点の壁', text: '後半10分から、1点も与えずに終える', me: 'switzerland', vs: 'france', min: 55, score: [0, 0], venue: 0, ok: (g) => g[1] === 0, lost: (g) => g[1] > 0 },
  { id: 'hat', name: 'ゴールラッシュ', text: '後半の45分で3点取る', me: 'norway', vs: 'newzealand', min: 45, score: [0, 0], venue: 2, early: true, ok: (g) => g[0] >= 3 },
  { id: 'snow', name: '雪の逆転劇', text: '雪の後半15分、1点を追う。勝つ', me: 'canada', vs: 'austria', min: 60, score: [0, 1], weather: 'snow', venue: 2, ok: win },
  { id: 'giant', name: '大番狂わせ', text: '後半開始から、世界の強豪に勝つ', me: 'curacao', vs: 'argentina', min: 45, score: [0, 0], night: true, venue: 1, ok: win },
  { id: 'miracle', name: '奇跡の45分', text: '0対3で迎えた後半。負けずに終える', me: 'japan', vs: 'netherlands', min: 45, score: [0, 3], weather: 'rain', night: true, venue: 0, ok: notLose },
];
export function startChallenge(d: Challenge, me: TeamData, skill: SkillId, useAway: boolean, seed?: number): Match {
  const m = new Match({ teams: [me, teamOf(d.vs)], halfMinutes: 5, humans: [true, false], skill, useAway, weather: d.weather ?? 'sunny', special: true, seed });
  m.nextHalf();
  m.clock = d.min * 60;
  d.score.forEach((n, t) => { m.teams[t].stats.goals = n; });
  for (const p of m.p) p.stamina = 1 - (d.min / 90) * 0.35;
  if (d.gauge) m.sp[0] = 1;
  if (d.out) { const p = m.p.find((q) => q.team === 0 && m.slotOf(q).pos === 'MF')!; p.off = true; m.teams[0].stats.red = 1; }
  if (d.corner) m.setup({ type: 'corner', team: 0, x: m.dir[0] * (HL - 0.3), z: HW - 0.3, indirect: false, taker: -1 });
  else if (d.out) m.kickoff(m.restart!.team);
  m.events.length = 0;
  return m;
}
/** 難しさに応じた星の数 */
export const STARS: Record<SkillId, number> = { easy: 1, normal: 2, hard: 3, pro: 3, max: 3 };

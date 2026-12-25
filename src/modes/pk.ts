import { CIRCLE, DT, HL } from '../sim/const.ts';
import { Match, type MatchOpts } from '../sim/match.ts';
import type { Pad, TeamId } from '../sim/types.ts';

/** 勝敗。まだ決まらなければ -1。5本ずつ、その後は1本ずつの延長 */
export function pkWinner(r: [boolean[], boolean[]]): TeamId | -1 {
  const n = r.map((l) => l.length), g = r.map((l) => l.filter(Boolean).length);
  if (n[0] <= 5 && n[1] <= 5) {
    if (g[0] > g[1] + (5 - n[1])) return 0;
    if (g[1] > g[0] + (5 - n[0])) return 1;
    return -1;
  }
  return n[0] === n[1] && g[0] !== g[1] ? (g[0] > g[1] ? 0 : 1) : -1;
}

/** PK戦。試合の計算をそのまま使い、同じゴールへ交互に蹴る */
export class Shootout {
  m: Match;
  results: [boolean[], boolean[]] = [[], []];
  team: TeamId;
  winner: TeamId | -1 = -1;
  private order: [number[], number[]];
  private wait = 0;
  private flight = -1;
  private done = false;
  constructor(o: MatchOpts) {
    this.m = new Match(o);
    this.m.noClock = true;
    this.order = [0, 1].map((t) => this.m.mates(t as TeamId).filter((p) => !this.m.isGK(p)).sort((a, b) => b.info.sht - a.info.sht).map((p) => p.id)) as [number[], number[]];
    this.team = this.m.rng.next() < 0.5 ? 0 : 1;
    this.m.events.length = 0;
    this.place();
  }
  private place() {
    const m = this.m, t = this.team, o = this.order[t];
    m.dir = t === 0 ? [1, -1] : [-1, 1]; // どちらも右のゴールへ
    m.setup({ type: 'penalty', team: t, x: HL - 11, z: 0, indirect: false, taker: o[this.results[t].length % o.length] });
    const gk = m.p[m.teams[1 - t].gk];
    m.hideCursor = m.teams[1 - t].human;
    let i = 0;
    for (const p of m.p) {
      if (p.off || p === gk || p.id === m.restart!.taker) continue;
      const a = (i++ / 20) * Math.PI * 2; // ほかの選手はセンターサークルで見守る
      p.x = p.ox = p.tx = Math.cos(a) * (CIRCLE - 1.5); p.z = p.oz = p.tz = Math.sin(a) * (CIRCLE - 1.5);
      p.face = 0;
    }
    this.flight = -1; this.done = false;
  }
  step(pads: [Pad | null, Pad | null]) {
    const m = this.m;
    if (this.winner >= 0) return;
    if (this.done) {
      this.wait -= DT;
      m.step([null, null]);
      if (m.phase === 'dead') m.phaseT = -9; // 通常の再開はさせない
      if (m.phase === 'goal') m.phaseT = Math.min(m.phaseT, 2);
      if (this.wait < 0.25 && this.wait + DT >= 0.25) m.events.push({ type: 'wipe' });
      if (this.wait <= 0) { this.winner = pkWinner(this.results); if (this.winner < 0) { this.team = (1 - this.team) as TeamId; this.place(); } }
      return;
    }
    const before = m.phase;
    m.step(pads);
    if (before === 'ready' && m.phase === 'play') this.flight = 0;
    if (this.flight < 0) return;
    this.flight += DT;
    for (const p of m.p) if (!m.isGK(p)) { p.cool = 9; p.tx = p.x; p.tz = p.z; p.sprint = false; } // こぼれ球は押し込めない
    const own = m.owner(), scored = m.phase === 'goal';
    if (scored || m.phase === 'dead' || own || this.flight > 2.2) {
      this.results[this.team].push(scored);
      this.done = true; this.wait = scored ? 2.6 : 1.9;
    }
  }
}

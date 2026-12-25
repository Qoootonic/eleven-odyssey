import { describe, expect, it } from 'vitest';
import { TEAMS } from '../src/data/teams/index.ts';
import { FORMATIONS, reassign } from '../src/sim/formations.ts';
import { Match } from '../src/sim/match.ts';
import { DEFAULT_TACTICS, type Tactics } from '../src/sim/types.ts';
import { bestLineup, changeFormation, defaultPlan, planOf, setPlan, teamFor, validPlan } from '../src/team.ts';

const names = Object.keys(FORMATIONS), J = TEAMS[0];
const mk = (t: Partial<Tactics> = {}) => new Match({ teams: [{ ...J, tactics: { ...DEFAULT_TACTICS, ...t } }, TEAMS[1]], halfMinutes: 5, humans: [true, false], seed: 3 });
const perm = (m: Match, t: number) => m.p.filter((p) => p.team === t).map((p) => p.slot).sort((a, b) => a - b);

describe('陣形', () => {
  it('どれも11人で、GKは1人だけ先頭、位置が範囲内で重ならない', () => {
    for (const n of names) {
      const f = FORMATIONS[n];
      expect(f).toHaveLength(11);
      expect(f.map((s) => s.pos).filter((p) => p === 'GK')).toHaveLength(1);
      expect(f[0].pos).toBe('GK');
      for (const [i, a] of f.entries()) if (i) for (const b of f.slice(i + 1)) expect(Math.hypot((a.d - b.d) * 2, a.w - b.w), n).toBeGreaterThan(0.2);
      const line = n.split('-').map(Number);
      expect(line.reduce((a, b) => a + b, 0)).toBe(10);
      expect(f.filter((s) => s.pos === 'DF')).toHaveLength(line[0]);
    }
  });
  it('どの陣形からどの陣形へ変えても全員が1枠ずつに入り、GKは動かない', () => {
    for (const a of names) for (const b of names) {
      const r = reassign(FORMATIONS[a], FORMATIONS[b], FORMATIONS[a].map((s) => s.pos));
      expect([...r].sort((x, y) => x - y)).toEqual(Array.from({ length: 11 }, (_, i) => i));
      expect(r[0]).toBe(0);
    }
  });
  it('試合中に変えても、GKと人数はそのまま', () => {
    const m = mk();
    for (const n of names) { m.setFormation(0, n); expect(perm(m, 0)).toEqual(Array.from({ length: 11 }, (_, i) => i)); expect(m.isGK(m.p[m.teams[0].gk])).toBe(true); expect(m.p[m.teams[0].gk].slot).toBe(0); }
  });
  it('退場者がいても陣形を変えられる', () => {
    const m = mk();
    m.p[5].off = true; m.setFormation(0, '5-4-1');
    expect(perm(m, 0)).toEqual(Array.from({ length: 11 }, (_, i) => i));
    for (let i = 0; i < 600; i++) m.step([null, null]);
    expect(m.p.every((p) => Number.isFinite(p.x + p.z))).toBe(true);
  });
  it('位置の入れ替えはGKには効かない', () => {
    const m = mk(), [g, a, b] = [m.p[m.teams[0].gk], m.p[3], m.p[8]], sa = a.slot, sb = b.slot;
    m.swapSlots(g, a); expect(a.slot).toBe(sa);
    m.swapSlots(a, b); expect([a.slot, b.slot]).toEqual([sb, sa]);
  });
});

describe('編成', () => {
  it('陣形を変えても同じ11人のまま', () => { for (const n of names) { const p = changeFormation(J, defaultPlan(J), n); expect(validPlan(J, p)).toBe(true); expect(new Set(p.lineup)).toEqual(new Set(J.lineup)); } });
  it('おまかせは、どのチームのどの陣形でも使える11人を選ぶ', () => { for (const t of TEAMS) for (const n of names) expect(validPlan(t, { ...defaultPlan(t), formation: n, lineup: bestLineup(t, n) }), `${t.id} ${n}`).toBe(true); });
  it('保存した編成が試合に入り、壊れた編成は初期設定に戻る', () => {
    const p = { ...changeFormation(J, defaultPlan(J), '3-5-2'), tactics: { ...DEFAULT_TACTICS, press: 1 as const } };
    setPlan(J, p);
    expect(teamFor(0, true)).toMatchObject({ formation: '3-5-2', tactics: { press: 1 } });
    expect(teamFor(0, false).formation).toBe(J.formation);
    setPlan(J, { ...p, lineup: [...p.lineup.slice(0, 10), 999] }); expect(planOf(J)).toEqual(defaultPlan(J));
    setPlan(J, { ...p, lineup: [p.lineup[1], p.lineup[0], ...p.lineup.slice(2)] }); expect(planOf(J)).toEqual(defaultPlan(J));
    setPlan(J, null);
  });
  it('元のチームデータを書き換えない', () => { const before = JSON.stringify(J), m = mk(); m.teams[0].tactics.line = 1; m.setFormation(0, '5-4-1'); expect(JSON.stringify(J)).toBe(before); });
});

describe('戦術', () => {
  const height = (t: Partial<Tactics>) => { // 相手が中盤でボールを持つときの、最終ラインの高さ（ボールの位置で変わるので、場面をそろえて数試合を平均）
    let s = 0, n = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const m = new Match({ teams: [{ ...J, tactics: { ...DEFAULT_TACTICS, ...t } }, TEAMS[1]], halfMinutes: 5, humans: [false, false], seed });
      for (let i = 0; i < 60 * 240; i++) { m.step([null, null]); m.events.length = 0; if (m.phase === 'play' && m.poss === 1 && m.possT > 1 && Math.abs(m.ball.x) < 14 && i % 10 === 0) { s += Math.min(...m.mates(0).filter((p) => m.slotOf(p).label === 'CB').map((p) => p.x * m.dir[0])); n++; } }
    }
    return s / n;
  };
  it('守備ラインの高さの指示で、実際の位置が変わる', () => { expect(height({ line: 1 })).toBeGreaterThan(height({ line: -1 }) + 3); });
});

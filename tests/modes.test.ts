import { describe, expect, it } from 'vitest';
import { TEAMS } from '../src/data/teams/index.ts';
import { Drill, DRILLS } from '../src/modes/drill.ts';
import { pkWinner, Shootout } from '../src/modes/pk.ts';
import { Match, SKILLS } from '../src/sim/match.ts';
import { emptyPad, type Pad } from '../src/sim/types.ts';

const R = (s: string) => [...s].map((c) => c === 'o');
const pad = (o: Partial<Pad>): Pad => ({ ...emptyPad(), ...o });

describe('PK戦の勝敗', () => {
  it.each([
    ['ooo', 'xxx', 0], ['ooo', 'xx', -1], ['ooox', 'xxo', -1], ['ooooo', 'oooox', 0], ['ooooo', 'oooo', -1], ['ooooo', 'ooooo', -1],
    ['oooooo', 'ooooo', -1], ['oooooo', 'ooooox', 0], ['ooooox', 'oooooo', 1], ['xxx', 'ooo', 1],
  ] as const)('%s 対 %s → %i', (a, b, w) => expect(pkWinner([R(a), R(b)])).toBe(w));
  it('最後まで進み、決まる割合が現実的', () => {
    let kicks = 0, goals = 0;
    for (let i = 0; i < 40; i++) {
      const s = new Shootout({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 5, humans: [false, false], seed: i + 1 });
      for (let n = 0; n < 60 * 300 && s.winner < 0; n++) { s.step([null, null]); s.m.events.length = 0; }
      expect(s.winner).toBeGreaterThanOrEqual(0);
      const f = s.results.flat(); kicks += f.length; goals += f.filter(Boolean).length;
    }
    console.log(`PK ${goals}/${kicks} = ${(goals / kicks).toFixed(2)}`);
    expect(goals / kicks).toBeGreaterThan(0.6);
    expect(goals / kicks).toBeLessThan(0.88);
  });
  it('人が蹴って決められる', () => {
    let ok = 0;
    for (let i = 0; i < 30; i++) {
      const s = new Shootout({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 5, humans: [true, false], seed: i + 1 });
      for (let n = 0; n < 60 * 25 && !s.results[0].length; n++) s.step([s.team === 0 ? pad({ mz: -0.9, shoot: n % 60 > 20 && n % 60 < 40 }) : pad({}), null]);
      if (s.results[0][0]) ok++;
    }
    expect(ok).toBeGreaterThan(15);
    expect(ok).toBeLessThan(30);
  });
});

describe('操作練習', () => {
  it.each(DRILLS.map((d) => [d.name, d] as const))('%s が止まったり壊れたりしない', (_, def) => {
    const d = new Drill(def, 5);
    for (let i = 0; i < 60 * 60; i++) {
      const p = d.m.p[d.m.ctrl[0].cur];
      d.step(pad({ mx: Math.cos(i / 90), mz: Math.sin(i / 70), dash: i % 200 < 90, pass: i % 170 < 8, shoot: i % 230 > 200, long: i % 410 > 380 }));
      d.m.events.length = 0;
      expect(Number.isFinite(p.x + d.m.ball.x)).toBe(true);
    }
    expect(d.m.clock).toBe(0);
  });
  it('走る練習は印に着くと成功する', () => {
    const d = new Drill(DRILLS[0], 1);
    for (let i = 0; i < 60 * 60 && !d.clear; i++) { const p = d.m.p[8], x = d.mark!.x - p.x, z = d.mark!.z - p.z, l = Math.hypot(x, z) || 1; d.step(pad({ mx: x / l, mz: z / l, dash: true })); }
    expect(d.clear).toBe(true);
  });
  it.each([['pass', { pass: true }], ['through', { mx: 1, through: true }], ['long', { mx: 0.4, mz: -0.9, long: true }], ['head', { mx: 1, head: true }], ['shoot', { mx: 1, mz: 0.7, shoot: true }]] as const)('%s の練習を、説明どおりの操作で達成できる', (id, o) => {
    const d = new Drill(DRILLS.find((q) => q.id === id)!, 3);
    let i = 0;
    for (; i < 60 * 240 && !d.clear; i++) {
      const press = i % 70 > 40 && i % 70 < 58, f = { ...o } as Partial<Pad>;
      if (!press) for (const k of ['pass', 'through', 'long', 'shoot', 'head'] as const) delete f[k];
      if (id === 'head' && d.m.ball.head >= 0) delete f.head; // 押し直すと解除になる
      if (id === 'pass') { const t = d.m.mates(0).find((q) => q.id !== d.m.ctrl[0].cur && !d.m.isGK(q))!, p = d.m.p[d.m.ctrl[0].cur], l = Math.hypot(t.x - p.x, t.z - p.z) || 1; f.mx = (t.x - p.x) / l; f.mz = (t.z - p.z) / l; }
      if (id === 'shoot') { const x = d.m.p[10].x; f.mz = x >= 33 ? -0.9 : 0; f.shoot = x >= 33 && x < 36; if (!f.shoot) delete f.shoot; } // 近づきすぎる前に、遠い側へ
      d.step(pad(f));
    }
    console.log(id, d.count, `${(i / 60).toFixed(0)}秒`);
    expect(d.clear).toBe(true);
  });
  it('フリーキックの練習は、同じ蹴り方を続けても半分以上の場合で4分以内に達成できる', () => {
    let ok = 0;
    for (let s = 1; s <= 8; s++) {
      const d = new Drill(DRILLS.find((q) => q.id === 'fk')!, s);
      for (let i = 0; i < 60 * 240 && !d.clear; i++) { d.step(pad({ mz: 0.3, shoot: i % 70 > 40 && i % 70 < 53 })); d.m.events.length = 0; }
      if (d.clear) ok++;
    }
    expect(ok).toBeGreaterThanOrEqual(4);
  });
});

describe('難易度', () => {
  it('強いほど反応が速く、正確で、寄せが厳しい', () => {
    expect(SKILLS.easy.think).toBeGreaterThan(SKILLS.normal.think);
    expect(SKILLS.normal.err).toBeGreaterThan(SKILLS.hard.err);
    expect(SKILLS.hard.press).toBeGreaterThan(SKILLS.easy.press);
    const m = new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 5, humans: [true, false], skill: 'hard' });
    expect(m.teams[1].skill).toBe(SKILLS.hard);
  });
});

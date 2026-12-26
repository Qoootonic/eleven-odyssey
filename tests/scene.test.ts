import { describe, expect, it } from 'vitest';
import { ALL } from '../src/data/teams/index.ts';
import { autoResult } from '../src/modes/cup.ts';
import { SceneMaker, timeline } from '../src/modes/scene.ts';
import { ReplayPlayer } from '../src/render/replay.ts';
import { Rng } from '../src/sim/util.ts';

const game = (s: number, ko = false) => { const r = new Rng(s * 977), a = ALL[Math.floor(r.next() * 40)], b = ALL[41 + Math.floor(r.next() * 60)], x = autoResult(new Rng(s), a, b, ko); return { teams: [a, b] as [typeof a, typeof b], ...x, beats: timeline([a, b], x.goals, x.r, s) }; };

describe('飛ばした試合のハイライト', () => {
  it('得点の数・得点者・アシストは結果のまま。時間の順に並び、延長の試合は90分で同点', () => {
    for (let s = 1; s < 300; s++) {
      const { teams, r, goals, beats } = game(s, s % 2 === 0), g = beats.filter((b) => b.goal);
      expect(g.map((b) => `${teams[b.team].id}:${b.who}:${b.by}`).sort()).toEqual(goals.map((q) => `${q.team}:${q.no}:${q.assist?.no}`).sort());
      expect(beats.map((b) => b.min)).toEqual([...beats.map((b) => b.min)].sort((x, y) => x - y)); expect(new Set(beats.map((b) => b.min)).size).toBe(beats.length);
      if (beats.length) expect(beats[beats.length - 1].score).toEqual(r.g);
      expect(beats.some((b) => !b.goal)).toBe(true);
      if (r.extra) { const n = [0, 1].map((t) => g.filter((b) => b.team === t && b.min <= 90).length); expect(n[0]).toBe(n[1]); } else expect(beats.every((b) => b.min <= 90)).toBe(true);
    }
  });
  it('場面は、決まった選手が決め、惜しい場面では入らない。音も付く', () => {
    let goals = 0;
    for (const s of [3, 8, 14, 20, 31]) {
      const { teams, beats } = game(s, s % 2 === 0), mk = new SceneMaker({ teams, skill: 'normal', weather: s === 8 ? 'snow' : 'sunny' }, beats, s);
      for (let i = 0; i < 5000 && !mk.done; i++) mk.work(600);
      expect(mk.done).toBe(true); expect(mk.clips.filter((c) => c.goal)).toHaveLength(beats.filter((b) => b.goal).length);
      for (const c of mk.clips) {
        expect(c.at).toBeGreaterThan(30); expect(c.f.length - c.at).toBeGreaterThan(20);
        expect(c.m.goals).toHaveLength(c.goal ? 1 : 0); goals += c.m.goals.length;
        if (c.goal) expect(beats.some((b) => b.goal && b.who === c.m.goals[0].no && b.team === c.m.goals[0].team)).toBe(true);
        const p = new ReplayPlayer(c, 0, 4), heard: string[] = []; for (let i = 0; i < 1500 && !p.done; i++) { p.step(1 / 60); heard.push(...p.heard().map((e) => e.type)); }
        expect(p.done).toBe(true); expect(heard.filter((e) => e === 'goal')).toHaveLength(c.goal ? 1 : 0); expect(heard).toContain('kick');
      }
    }
    expect(goals).toBeGreaterThan(5);
  });
});

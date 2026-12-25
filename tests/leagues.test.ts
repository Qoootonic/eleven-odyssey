import { describe, expect, it } from 'vitest';
import { LEAGUES } from '../src/data/leagues.ts';
import { ALL, NATIONS, SHELVES, shelfOf } from '../src/data/teams/index.ts';
import { autoResult, newLeague } from '../src/modes/cup.ts';
import { newCareer, nextStage } from '../src/modes/career.ts';
import { validPlan } from '../src/team.ts';
import { Rng } from '../src/sim/util.ts';
import { netClash } from '../src/ui/clash.ts';

describe('各国のリーグ', () => {
  it('リーグごとのチーム数が合い、どのチームも試合に出られる', () => {
    expect(LEAGUES.map((l) => [l.id, l.teams.length])).toEqual([['j1', 20], ['j2', 20], ['kl', 12], ['pl', 20], ['ll', 20], ['sa', 20], ['bl', 18], ['l1', 18], ['ed', 18], ['pt', 18], ['br', 20]]);
    expect(SHELVES.flatMap((s) => s.teams).length).toBe(ALL.length);
    for (const l of LEAGUES) for (const t of l.teams) {
      expect(shelfOf(t.id).id).toBe(l.id); expect(t.code, t.name).toMatch(/^[A-Z0-9]{2,3}$/); expect(t.name.length, t.name).toBeLessThanOrEqual(14);
      expect(validPlan(t, { formation: t.formation, lineup: t.lineup, tactics: t.tactics! }), t.name).toBe(true);
      expect(new Set(t.players.map((p) => p.name)).size, t.name).toBe(t.players.length);
      for (const p of t.players) for (const k of ['spd', 'sht', 'pas', 'def', 'sta'] as const) { expect(p[k]).toBeGreaterThanOrEqual(25); expect(p[k]).toBeLessThanOrEqual(96); }
    }
  });
  it('1着目と2着目は見分けがつき、色は正しい形で入っている', () => {
    for (const t of [...NATIONS, ...LEAGUES.flatMap((l) => l.teams)]) {
      for (const k of [t.kit, t.away]) for (const c of [k.shirt, k.shorts, k.socks, k.num, ...(k.pat ? [k.sub!] : [])]) expect(c, t.name).toMatch(/^#[0-9a-f]{6}$/);
      expect(t.kit.shirt + (t.kit.sub ?? ''), t.name).not.toBe(t.away.shirt + (t.away.sub ?? ''));
    }
  });
  it('どの組み合わせでも、着替えれば色が近すぎない', () => {
    for (const l of LEAGUES) for (const a of l.teams) for (const b of l.teams) if (a !== b && netClash(a, b)) expect(netClash(a, { ...b, kit: b.away, away: b.kit }) && netClash(a, b), `${a.name} ${b.name}`).toBe(false);
  });
  it('リーグ戦とマイ選手が、そのリーグの顔ぶれで進む', () => {
    for (const l of LEAGUES) { const c = newLeague(l.teams[0].id, l.teams.map((t) => t.id), 2, 5, 'normal', 1); expect(c.fx.length).toBe(l.teams.length * (l.teams.length - 1)); }
    const c = newCareer({ name: 'あ', pos: 'FW', type: 'speed', country: 'japan', club: 'bl-fcb', no: 10, skin: 0, hair: 0, half: 5, skill: 'normal' }, 3);
    expect(c.comp.groups[0]).toHaveLength(18); nextStage(c, 4); expect(c.comp.groups[0]).toHaveLength(18);
  });
  it('強いクラブほど勝ちやすい', () => {
    const t = LEAGUES[3].teams, r = new Rng(2); let w = 0, l = 0;
    for (let i = 0; i < 300; i++) { const g = autoResult(r, t[0], t[19], false).r.g; w += +(g[0] > g[1]); l += +(g[0] < g[1]); }
    expect(w).toBeGreaterThan(l * 2);
  });
});

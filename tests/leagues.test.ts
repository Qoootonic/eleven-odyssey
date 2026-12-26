import { CLUBS } from '../src/data/clubs.ts';
import { crestOf, hasCrest, leagueSvg } from '../src/data/crests.ts';
import { describe, expect, it } from 'vitest';
import { LEAGUES } from '../src/data/leagues.ts';
import { ALL, NATIONS, SHELVES, shelfOf } from '../src/data/teams/index.ts';
import { autoResult, newLeague } from '../src/modes/cup.ts';
import { newCareer, nextStage } from '../src/modes/career.ts';
import { validPlan } from '../src/team.ts';
import { Rng } from '../src/sim/util.ts';
import { apart, NEAR, pickKits } from '../src/ui/clash.ts';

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
  it('どの組み合わせでも、似た色の服どうしにならない', () => {
    const all = ALL, bad: string[] = [];
    for (const a of all) for (const b of all) if (a !== b) {
      const [x, y] = pickKits(a, b), d = apart(x ? a.away : a.kit, y ? b.away : b.kit);
      if (d < NEAR) bad.push(`${a.name}-${b.name} ${d.toFixed(2)}`);
      if (apart(a.kit, b.kit) >= NEAR && (x || y)) throw new Error(`${a.name}と${b.name}は着替えなくてよい`);
    }
    expect(bad).toEqual([]);
  });
  it('自分で選んだ服は変えず、相手が合わせる', () => {
    const l = LEAGUES[4].teams, a = l[1], b = l[15];
    expect(pickKits(a, b, [true])[0]).toBe(true); expect(pickKits(a, b, [false, false])).toEqual([false, false]); expect(pickKits(a, b)).toEqual([false, true]);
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

describe('エンブレム', () => {
  it('全クラブと全リーグにあり、図柄がすべて違う', () => {
    const plain = (s: string) => s.replace(/<text.*?<\/text>/g, '').replace(/\b[cl]\d+\b/g, ''), all = [...LEAGUES.flatMap((l) => l.teams), ...CLUBS].map((t) => { expect(hasCrest(t.id)).toBe(true); const s = crestOf(t.id); expect(s).toContain(`>${t.code}</text>`); expect(s).not.toMatch(/undefined|NaN/); return plain(s); });
    expect(new Set(all).size).toBe(all.length);
    expect(new Set(LEAGUES.map((l) => { const s = leagueSvg(l.id); expect(s).not.toMatch(/undefined|NaN/); return s; })).size).toBe(LEAGUES.length); expect(hasCrest('japan')).toBe(false);
  });
});

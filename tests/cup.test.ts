import { describe, expect, it } from 'vitest';
import { GROUPS, NATIONS, TEAMS } from '../src/data/teams/index.ts';
import { advance, alive, autoResult, drawGroups, isKo, newCup, newLeague, nextFor, place, placeThirds, playAuto, ranking, record, strength, table, thirds, toMyMatch, winner, type Comp } from '../src/modes/cup.ts';
import { afterMatch, freezePk, thawPk } from '../src/modes/pk.ts';
import { exportText, importText, loadSlot, parse, readSlot, save, addRecord, writeSlot } from '../src/save.ts';
import { freeze, Match, thaw } from '../src/sim/match.ts';
import { emptyPad } from '../src/sim/types.ts';
import { Rng } from '../src/sim/util.ts';

const all = NATIONS.map((t) => t.id);
const run = (c: Comp) => { for (let i = 0; i < 99 && !c.champion; i++) { const f = nextFor(c); if (f) playAuto(c, f); advance(c); } return c; };

describe('48か国', () => {
  it('48か国あり、12組に4か国ずつ、重なりなく入る', () => { expect(new Set(all).size).toBe(48); expect(GROUPS).toHaveLength(12); expect(GROUPS.every((g) => g.length === 4)).toBe(true); expect([...GROUPS.flat()].sort()).toEqual([...all].sort()); });
  it('どの国も26人以上、GK3人以上、名前の重なりなし、略称の重なりなし', () => {
    for (const t of NATIONS) { expect(t.players.length, t.name).toBeGreaterThanOrEqual(26); expect(t.players.filter((p) => p.pos === 'GK').length, t.name).toBeGreaterThanOrEqual(3); expect(new Set(t.players.map((p) => p.name)).size, t.name).toBe(t.players.length); }
    expect(new Set(TEAMS.map((t) => t.code)).size).toBe(TEAMS.length);
  });
  it('漢字圏以外の選手名はカタカナ', () => { for (const t of NATIONS) if (t.id !== 'japan' && t.id !== 'korea') for (const p of t.players) expect(p.name, t.name).toMatch(/^[ァ-ヶー・A-Z()（）]+$/); });
  it('抽選でも、強さの段ごとに1か国ずつ入る', () => { for (let s = 0; s < 20; s++) { const g = drawGroups(s); expect(new Set(g.flat()).size).toBe(48); const o = [...NATIONS].sort((a, b) => strength(b) - strength(a)).map((t) => t.id); for (const l of g) expect(l.map((i) => Math.floor(o.indexOf(i) / 12))).toEqual([0, 1, 2, 3]); } });
});
describe('トーナメント', () => {
  it('3位の上位8組は、495通りすべてで割り振れる', () => {
    const L = [...'ABCDEFGHIJKL']; let n = 0;
    const go = (i: number, l: string[]) => { if (l.length === 8) { n++; const m = placeThirds(l); expect(m, l.join('')).not.toBeNull(); expect(new Set(m!.values()).size).toBe(8); for (const [k, v] of m!) expect(k).toContain(v); return; } for (let j = i; j < 12; j++) go(j + 1, [...l, L[j]]); };
    go(0, []); expect(n).toBe(495);
  });
  it('最後まで進み、試合数と勝ち上がりが正しい', () => {
    for (let s = 1; s <= 30; s++) {
      const c = run(newCup(all[s], 5, 'normal', s, s % 2 === 0));
      expect(c.champion).not.toBe('');
      expect([0, 1, 2, 3, 4, 5, 6, 7].map((r) => c.fx.filter((f) => f.round === r).length)).toEqual([24, 24, 24, 16, 8, 4, 2, 2]);
      expect(new Set(c.fx.filter((f) => f.round === 3).flatMap((f) => [f.h, f.a])).size).toBe(32);
      for (let r = 0; r < 3; r++) expect(new Set(c.fx.filter((f) => f.round === r).flatMap((f) => [f.h, f.a])).size).toBe(48);
      const q = new Set(c.fx.filter((f) => f.round === 3).flatMap((f) => [f.h, f.a]));
      c.groups.forEach((_, g) => { const t = table(c, g); expect(q.has(t[0].id) && q.has(t[1].id) && !q.has(t[3].id)).toBe(true); });
      expect(thirds(c).map((x) => q.has(x.row.id))).toEqual([...Array(8).fill(true), ...Array(4).fill(false)]);
      const g = c.fx.reduce((n, f) => n + f.r!.g[0] + f.r!.g[1], 0); expect(ranking(c).reduce((n, x) => n + x.goals, 0)).toBe(g);
      for (const f of c.fx) if (isKo(c, f)) expect(f.r!.g[0] !== f.r!.g[1] || (f.r!.pk && f.r!.pk[0] !== f.r!.pk[1])).toBeTruthy();
      expect(winner(c.fx[c.fx.length - 1])).toBe(c.champion); expect(place(c)).toBeTruthy();
    }
  });
  it('自分の試合が残っている間は先へ進まず、負けた後は最後まで進める', () => {
    const c = newCup('curacao', 5, 'normal', 3, false);
    advance(c); expect(c.round).toBe(0);
    for (let r = 0; r < 3; r++) { const f = nextFor(c)!; record(c, f, { g: f.h === 'curacao' ? [0, 9] : [9, 0] }, []); toMyMatch(c); }
    expect(alive(c)).toBe(false); expect(c.champion).not.toBe(''); expect(place(c)).toBe('予選敗退');
  });
  it('同じ勝ち点なら、得失点差、総得点、当該チームの順で決まる', () => {
    const c = newCup('japan', 5, 'normal', 1, false), [a, b, d, e] = c.groups[0], set = (h: string, w: string, g: [number, number]) => { const f = c.fx.find((q) => (q.h === h && q.a === w) || (q.h === w && q.a === h))!; f.r = { g: f.h === h ? g : [g[1], g[0]] }; };
    set(a, b, [0, 1]); set(d, e, [0, 0]); set(a, d, [2, 0]); set(e, b, [1, 0]); set(e, a, [0, 1]); set(b, d, [2, 1]);
    expect(table(c, 0).map((r) => r.id)).toEqual([a, b, e, d]); // aとbは勝ち点6、得失点差でa
    set(a, d, [2, 1]); set(b, d, [2, 1]); set(e, b, [1, 0]); set(e, a, [0, 1]); // a:+1 3得点, b:+1 3得点 → 直接対決でb
    expect(table(c, 0).slice(0, 2).map((r) => r.id)).toEqual([b, a]);
  });
  it('強い国ほど勝ちやすいが、番狂わせもある', () => {
    const r = new Rng(5), s = NATIONS.find((t) => t.id === 'spain')!, j = NATIONS.find((t) => t.id === 'curacao')!; let w = 0, l = 0, g = 0;
    for (let i = 0; i < 2000; i++) { const x = autoResult(r, s, j, false).r.g; g += x[0] + x[1]; if (x[0] > x[1]) w++; if (x[0] < x[1]) l++; }
    expect(w / 2000).toBeGreaterThan(0.7); expect(l / 2000).toBeGreaterThan(0.01); expect(g / 2000).toBeLessThan(7);
  });
});
describe('リーグ戦', () => {
  it('4〜20か国、1回戦も2回戦も、全員が同じ数だけ当たる', () => {
    for (let n = 4; n <= 20; n++) for (const legs of [1, 2] as const) {
      const ids = all.slice(0, n), c = newLeague(ids[0], ids, legs, 5, 'normal', n);
      expect(c.fx).toHaveLength((n * (n - 1) / 2) * legs);
      for (const a of ids) for (const b of ids) if (a < b) { const f = c.fx.filter((q) => (q.h === a && q.a === b) || (q.h === b && q.a === a)); expect(f).toHaveLength(legs); if (legs === 2) expect(f[0].h).not.toBe(f[1].h); }
      for (let r = 0; r <= Math.max(...c.fx.map((f) => f.round)); r++) { const t = c.fx.filter((f) => f.round === r).flatMap((f) => [f.h, f.a]); expect(t.length).toBeGreaterThan(0); expect(new Set(t).size).toBe(t.length); }
      for (const a of ids) { const h = c.fx.filter((f) => f.h === a).length; expect(Math.abs(h * 2 - (n - 1) * legs)).toBeLessThanOrEqual(legs === 2 ? 0 : 3); }
      run(c); expect(c.champion).toBe(table(c, 0)[0].id); expect(table(c, 0).every((q) => q.p === (n - 1) * legs)).toBe(true);
    }
  });
});
describe('休みの節', () => {
  it('奇数のリーグで初節が休みでも、次の自分の試合まで進む', () => {
    const ids = all.slice(0, 5); let bye = 0;
    for (let s = 0; s < 40; s++) { const c = newLeague(ids[0], ids, 1, 5, 'normal', s); if (nextFor(c)) continue; bye++; expect(alive(c)).toBe(true); toMyMatch(c); expect(nextFor(c)).not.toBeNull(); expect(c.round).toBe(1); }
    expect(bye).toBeGreaterThan(0);
  });
});
describe('延長と中断', () => {
  const T = (seed: number, extra = true) => new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 3, humans: [false, false], seed, extra });
  const pads = (i: number) => [{ ...emptyPad(), mx: Math.cos(i / 50), mz: Math.sin(i / 70), dash: i % 200 < 90, pass: i % 150 < 9, shoot: i % 260 > 230 }, null] as const;
  it('同点なら15分ずつの延長に入り、120分で終わる。同点でなければ90分で終わる', () => {
    for (const [diff, end] of [[0, 4], [1, 2]]) {
      const m = T(2); let n = 0; const halves: string[] = [];
      while (m.phase !== 'fulltime' && n++ < 60 * 60 * 14) { m.step([null, null]); m.events.length = 0; m.teams[0].stats.goals = diff; m.teams[1].stats.goals = 0; if (m.phase === 'halftime') { halves.push(`${m.half}:${Math.floor(m.clock / 60)}`); m.nextHalf(); } }
      expect(m.phase).toBe('fulltime'); expect(m.half).toBe(end); expect(halves).toHaveLength(end - 1);
      expect(m.clock / 60).toBeGreaterThanOrEqual(end === 4 ? 120 : 90); expect(m.clock / 60).toBeLessThan(end === 4 ? 126 : 100);
    }
  });
  it('途中で保存して再開しても、最後まで続けた場合と全く同じ試合になる', () => {
    for (const at of [500, 4000, 9000]) {
      const m = new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 3, humans: [true, false], seed: at }); let c: Match | null = null;
      for (let i = 0; i < 16000; i++) {
        if (i === at) c = thaw(freeze(m));
        for (const q of [m, c]) if (q) { q.step([{ ...pads(i)[0] }, null]); q.events.length = 0; if (q.phase === 'halftime') q.nextHalf(); }
      }
      expect(freeze(c!)).toBe(freeze(m));
    }
  });
  it('試合の後のPK戦は、ピッチにいた選手で行い、退場者は蹴らない。途中で保存できる', () => {
    const m = T(4), gone = m.p[7].info.no; m.p[7].off = true; m.setFormation(0, '5-4-1');
    const inn = m.teams[0].bench.find((q) => q.pos === 'MF')!; m.p[8].info = inn;
    let s = afterMatch(m); const k = new Set<number>();
    expect(s.m.isGK(s.m.p[0])).toBe(true); expect(s.m.p.filter((p) => p.team === 0).map((p) => p.info.no)).toContain(inn.no);
    for (let i = 0; i < 60 * 600 && s.winner < 0; i++) { s.step([null, null]); s.m.events.length = 0; const r = s.m.restart; if (r && s.team === 0) k.add(s.m.p[r.taker].info.no); if (i % 1500 === 700) s = thawPk(freezePk(s)); }
    expect(s.winner).toBeGreaterThanOrEqual(0); expect(k.has(gone)).toBe(false);
  });
  it('アシストは同じチームの別の選手につく', () => {
    let g = 0, a = 0;
    for (let s = 1; s <= 10; s++) { const m = T(s, false); let n = 0; while (m.phase !== 'fulltime' && n++ < 60 * 60 * 14) { m.step([null, null]); m.events.length = 0; if (m.phase === 'halftime') m.nextHalf(); } for (const q of m.goals) { g++; if (q.assist) { a++; expect(q.assist.no).not.toBe(q.no); expect(q.own).toBe(false); expect(m.teams[q.team].data.players.some((p) => p.no === q.assist!.no)).toBe(true); } } }
    expect(g).toBeGreaterThan(3); expect(a).toBeGreaterThan(0);
  });
});
describe('保存', () => {
  const box: Record<string, string> = {};
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => box[k] ?? null, setItem: (k: string, v: string) => { box[k] = v; }, removeItem: (k: string) => { delete box[k]; } } });
  it('保存枠とファイルから、大会・途中の試合・記録が元どおりになる', () => {
    const c = newCup('japan', 5, 'normal', 9, true), f = nextFor(c)!; playAuto(c, f); toMyMatch(c);
    save.cup = c; save.league = newLeague('japan', all.slice(0, 7), 2, 5, 'easy', 2);
    const m = new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 3, humans: [true, false], seed: 3 }); for (let i = 0; i < 500; i++) m.step([null, null]);
    save.mid = { kind: 'match', data: freeze(m), venue: 0, grass: 'stripe', tie: 'draw', comp: 'cup', fx: nextFor(c)!.id, label: 'x' };
    addRecord('japan', 'brazil', [3, 1], undefined, [{ team: 'japan', no: 18, name: '植田綺星', assist: { no: 8, name: '久保田建栄' } }]);
    expect(writeSlot(1)).toBe(true); const text = exportText(), before = JSON.stringify({ ...save, at: 0 });
    save.cup = null; save.mid = null; save.records.w = 99;
    expect(loadSlot(1)).toBe(true); expect(JSON.stringify({ ...save, at: 0 })).toBe(before);
    save.league = null; importText(text); expect(JSON.stringify({ ...save, at: 0 })).toBe(before);
    expect(save.records).toMatchObject({ played: 1, w: 1, gf: 3, ga: 1 }); expect(readSlot(2)).toBeNull();
  });
  it('壊れたファイルは断り、今のデータを変えない', () => {
    const now = JSON.stringify(save), t = exportText();
    for (const bad of ['', '{}', '[]', 'null', t.slice(0, 500), t.replace('"me":"japan"', '"me":"nowhere"'), t.replace('"v":1', '"v":7'), JSON.stringify({ ...JSON.parse(t), mid: { ...JSON.parse(t).mid, data: '{}' } })]) expect(() => importText(bad), bad.slice(0, 40)).toThrow();
    expect(JSON.stringify({ ...save, at: 0 })).toBe(JSON.stringify({ ...JSON.parse(now), at: 0 })); expect(() => parse(t)).not.toThrow();
  });
});

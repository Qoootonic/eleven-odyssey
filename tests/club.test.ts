import { afterEach, describe, expect, it } from 'vitest';
import { ALL, FIXED, teamOf } from '../src/data/teams/index.ts';
import { advance, nextFor, playAuto, strength, table, toMyMatch } from '../src/modes/cup.ts';
import { addGoals, afterRound, askWage, bidFor, build, buy, canSell, clubTeam, divOf, FACS, haggle, hire, level, MEN_MAX, MEN_MIN, myId, newClub, nextTerm, PICKUPS, renew, sell, sign, syncClub, worldPool, yen, type Club } from '../src/modes/club.ts';
import { exportText, parse, save } from '../src/save.ts';
import { validPlan } from '../src/team.ts';

const mk = (seed = 7, at = 16) => newClub({ at, half: 3, skill: 'normal' }, seed);
/** 大会の終わりまで、結果だけで進める */
function season(c: Club) {
  for (let i = 0; i < 99 && !c.comp.champion; i++) {
    toMyMatch(c.comp); const f = nextFor(c.comp); if (!f) break;
    const on = clubTeam(c).lineup, { goals } = playAuto(c.comp, f);
    advance(c.comp); addGoals(c, goals); afterRound(c, f, on);
  }
}
afterEach(() => { syncClub(null); save.club = null; });

describe('経営モード', () => {
  it('どのクラブでも、作ったクラブでも始められ、試合に出せるチームになる', () => {
    for (const o of [...PICKUPS.map((p) => ({ at: p.at })), { at: 0, own: { name: 'テスト', code: 'TST', shirt: '#123456', shorts: '#ffffff', num: '#ffffff' } }]) {
      const c = newClub({ ...o, half: 5, skill: 'normal' }, 11), t = teamOf(myId(c));
      expect(ALL.length).toBe(FIXED + 24); expect(divOf(c)).toBe(2); expect(c.comp.fx).toHaveLength(56); expect(c.men).toHaveLength(20);
      expect(validPlan(t, { formation: t.formation, lineup: t.lineup, tactics: t.tactics! })).toBe(true);
      expect(new Set(ALL.slice(FIXED).map((q) => q.name)).size).toBe(24);
    }
  });
  it('1部ほど強い', () => {
    const c = mk(), avg = c.divs.map((d) => d.reduce((s, i) => s + strength(teamOf(i)), 0) / 8);
    expect(avg[0]).toBeGreaterThan(avg[1] + 3); expect(avg[1]).toBeGreaterThan(avg[2] + 3);
  });
  it('お金の表し方', () => { expect([yen(0), yen(950), yen(12300), yen(20000), yen(-1500)]).toEqual(['0円', '950万円', '1億2,300万円', '2億円', '−1,500万円']); });
  it('選手を買う・値切る・売る・契約を延ばす', () => {
    const c = mk(); c.cash = 99999;
    const o = c.market.find((q) => q.price > 0)!, was = c.cash, p = o.price;
    haggle(c, o.id); expect(haggle(c, o.id)).not.toBe('ok');
    const q = c.market.find((x) => x.price > 0 && x !== o)!;
    expect(buy(c, q.id)).toBe('ok'); expect(c.cash).toBe(was - q.price); expect(c.men).toHaveLength(21); expect(new Set(c.men.map((m) => m.no)).size).toBe(21); expect(buy(c, q.id)).toBe('gone'); expect(p).toBeGreaterThan(0);
    c.cash = 0; const d = c.market.find((x) => x.price > 0)!; expect(buy(c, d.id)).toBe('money');
    const m = c.men.find((x) => x.pos === 'MF')!, v = bidFor(c, m); expect(bidFor(c, m)).toBe(v); expect(sell(c, m.no)).toBe(true); expect(c.cash).toBe(v);
    const gk = c.men.filter((x) => x.pos === 'GK'); if (gk.length === 2) expect(canSell(c, gk[0])).toBe(false);
    for (const x of [...c.men]) sell(c, x.no); expect(c.men.length).toBe(MEN_MIN); syncClub(c); expect(teamOf(myId(c)).lineup).toHaveLength(11);
    const k = c.men[0], w = askWage(k); k.years = 1; expect(renew(c, k.no, 3)).toBe(true); expect([k.years, k.wage]).toEqual([3, w]); expect(renew(c, k.no, 2)).toBe(false);
    expect(c.men.length).toBeLessThanOrEqual(MEN_MAX);
  });
  it('スポンサー・スタッフ・工事はお金が動き、工事は試合が進むと終わる', () => {
    const c = mk(); c.cash = 50000;
    const s = c.offers[0]; expect(sign(c, 0)).toBe(true); expect(sign(c, 0)).toBe(false); expect(c.cash).toBe(50000 + Math.round(s.fix * 0.4));
    expect(hire(c, 'coach', 0)).toBe(true); expect(c.staff.coach).not.toBeNull();
    const b = c.cash; expect(build(c, 'train')).toBe(true); expect(build(c, 'shop')).toBe(false); expect(c.cash).toBe(b - FACS.train.cost[1]);
    season(c); expect(c.fac.train).toBe(2); expect(c.build).toBeNull();
    const all = Object.values(c.now).reduce((x, y) => x + y, 0); expect(c.cash).toBe(50000 + all); // 帳簿と残高が合う
    expect(c.now.ticket).toBeGreaterThan(0); expect(c.now.wage).toBeLessThan(0);
  });
  it('けがをした選手は先発から外れ、代わりが入る', () => {
    const c = mk(), on = clubTeam(c).lineup, hurt = on[5]; c.men.find((m) => m.no === hurt)!.out = 3;
    const t = clubTeam(c); expect(t.lineup).not.toContain(hurt); expect(t.lineup).toHaveLength(11); expect(new Set(t.lineup).size).toBe(11); expect(t.players.some((p) => p.no === hurt)).toBe(false);
  });
  it('若い選手はベテランより伸びる', () => {
    const up = (age: number) => { let n = 0; for (let s = 0; s < 6; s++) { const c = mk(100 + s); for (const m of c.men) { m.age = age; m.pot = 90; } const a = level(c); season(c); n += level(c) - a; } return n / 6; };
    const y = up(18), o = up(32); expect(y).toBeGreaterThan(o + 1); expect(y).toBeLessThan(9);
  });
  it('優勝すると昇格し、最下位なら降格する。部の顔ぶれはいつも8クラブずつ', () => {
    const c = mk(), set = (v: number) => c.men.forEach((m) => { for (const k of ['spd', 'sht', 'pas', 'def', 'sta'] as const) m[k] = v; m.years = 9; m.age = 26; });
    set(95); syncClub(c); season(c); expect(table(c.comp, 0)[0].id).toBe(myId(c));
    expect(nextTerm(c).next).toBe('season'); expect(divOf(c)).toBe(1); expect(c.season).toBe(2); expect(c.divs.map((d) => d.length)).toEqual([8, 8, 8]); expect(new Set(c.divs.flat()).size).toBe(24);
    set(25); c.cash = 99999; syncClub(c); season(c); nextTerm(c); expect(divOf(c)).toBe(2); expect(c.log).toHaveLength(2);
  });
  it('1部で2位以内なら世界クラブ大会へ進み、終わると次のシーズンになる。保存して読み戻せる', () => {
    const c = mk(3); [c.divs[0][0], c.divs[2][0]] = [myId(c), c.divs[0][0]];
    for (const m of c.men) { for (const k of ['spd', 'sht', 'pas', 'def', 'sta'] as const) m[k] = 97; m.years = 9; m.age = 25; }
    syncClub(c); c.comp.groups = [c.divs[0]]; // 1部の顔ぶれに差し替えて始める
    c.comp.fx.forEach((f) => { f.h = c.divs[0][(kNo(f.h) - 16) % 8]; f.a = c.divs[0][(kNo(f.a) - 16) % 8]; });
    season(c); const r = nextTerm(c); expect(r.next).toBe('world'); expect(c.comp.groups).toHaveLength(12); expect(new Set(worldPool(c).map((t) => t.id)).size).toBe(48);
    save.club = c; const back = parse(exportText()); expect(back.club!.world).toBe(true); expect(back.club!.comp.fx).toHaveLength(72);
    season(c); while (!c.comp.champion) advance(c.comp);
    expect(c.now.prize).toBeGreaterThan(0); expect(nextTerm(c).next).toBe('season'); expect(c.world).toBe(false); expect(c.season).toBe(2); expect(divOf(c)).toBe(0);
  });
  it('赤字で終わると選手を手放し、借金は残らない。人数は必ず足りる', () => {
    const c = mk(); c.cash = -999999; season(c); nextTerm(c);
    expect(c.cash).toBeGreaterThanOrEqual(0); expect(c.men.length).toBeGreaterThanOrEqual(MEN_MIN); expect(c.men.filter((m) => m.pos === 'GK').length).toBeGreaterThanOrEqual(2);
  });
  it('何も手をかけなくても、10シーズン続けて壊れない', () => {
    const c = mk(21, 20); for (let i = 0; i < 10; i++) { season(c); while (!c.comp.champion) advance(c.comp); nextTerm(c); save.club = c; parse(exportText()); }
    expect(c.season).toBeGreaterThanOrEqual(8);
  });
  it('ニュースは試合のたびに出て、うわさの選手は移籍市場にいる。保存しても残る', () => {
    const c = mk(5); expect(c.paper).toEqual([]);
    for (let y = 0; y < 4; y++) {
      for (let i = 0; i < 99 && !c.comp.champion; i++) {
        toMyMatch(c.comp); const f = nextFor(c.comp); if (!f) break;
        const on = clubTeam(c).lineup, { goals } = playAuto(c.comp, f); advance(c.comp); addGoals(c, goals); afterRound(c, f, on);
        expect(c.paper.length).toBeGreaterThanOrEqual(2); expect(c.paper.length).toBeLessThanOrEqual(4); expect(c.paper[0]).toMatch(/^試合｜/); expect(new Set(c.paper).size).toBe(c.paper.length);
        for (const p of c.paper) { expect(p).toMatch(/^[^｜]+｜[^｜]+$/); expect(p).not.toMatch(/undefined|NaN|<|勝点-/); }
        for (const p of c.paper.filter((q) => q.startsWith('移籍｜'))) expect(c.market.some((o) => p.includes(o.man.name))).toBe(true);
      }
      while (!c.comp.champion) advance(c.comp);
      nextTerm(c); expect(c.paper.length).toBeGreaterThanOrEqual(1);
    }
    save.club = c; expect(parse(exportText()).club!.paper).toEqual(c.paper);
    const s = JSON.parse(exportText()); delete s.club.paper; expect(parse(JSON.stringify(s)).club!.paper).toEqual([]);
    s.club.paper = ['試合｜<img src=x>']; expect(() => parse(JSON.stringify(s))).toThrow();
  });
  it('壊れたデータや、記号の入った名前は読み込まない', () => {
    save.club = mk(); const ok = exportText(); expect(() => parse(ok)).not.toThrow();
    const bad = (f: (c: Club) => void) => { const s = JSON.parse(ok); f(s.club); return () => parse(JSON.stringify(s)); };
    expect(bad((c) => { c.name = '<img>'; })).toThrow(); expect(bad((c) => { c.men[0].name = '<b>x'; })).toThrow(); expect(bad((c) => { c.news = ['<img src=x>']; })).toThrow();
    expect(bad((c) => { c.men.length = 5; })).toThrow(); expect(bad((c) => { c.fac.train = 9; })).toThrow(); expect(bad((c) => { (c as { cash: unknown }).cash = 'x'; })).toThrow(); expect(bad((c) => { c.at = 3; })).toThrow();
    const s = JSON.parse(ok); delete s.club; expect(parse(JSON.stringify(s)).club).toBeNull(); // 前の版のデータ
  });
});
const kNo = (id: string) => +id.slice(1);

import { afterEach, describe, expect, it } from 'vitest';
import { allCustom, cost, earn, editPlayer, editTeam, grown, isEdited, MAX_UP, pointsOf, resetTeam, setCustom, train } from '../src/custom.ts';
import { CLUBS } from '../src/data/clubs.ts';
import { ALL, NATIONS, SHELVES, TEAMS, teamOf } from '../src/data/teams/index.ts';
import { advance, nextFor, playAuto, strength, toMyMatch } from '../src/modes/cup.ts';
import { afterGame, autoGame, CALL, careerTeam, myTeam, newCareer, nextStage, trainMe, type CareerPos } from '../src/modes/career.ts';
import { CHALLENGES, startChallenge } from '../src/modes/challenge.ts';
import { afterMatch } from '../src/modes/pk.ts';
import { Recorder, ReplayPlayer } from '../src/render/replay.ts';
import { exportText, parse, save } from '../src/save.ts';
import { FORMATIONS } from '../src/sim/formations.ts';
import { freeze, Match, mvp, rating, superOf, SUPERS, thaw, type MatchOpts } from '../src/sim/match.ts';
import { emptyPad, type Weather } from '../src/sim/types.ts';
import { Rng } from '../src/sim/util.ts';
import { teamFor, validPlan } from '../src/team.ts';

const mk = (o: Partial<MatchOpts> = {}) => new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 3, humans: [false, false], seed: 5, ...o });
const run = (m: Match, n: number) => { for (let i = 0; i < n; i++) { m.step([null, null]); if (m.phase === 'halftime') m.nextHalf(); } };
/** 指定した選手がゴールの近くで持っている状態にする */
function give(m: Match, id: number, x: number, z: number) {
  const p = m.p[id], b = m.ball;
  m.phase = 'play'; m.restart = null; m.next = null; b.owner = id; b.held = false; p.x = x * m.dir[p.team]; p.z = z; b.x = p.x; b.z = z; b.y = 0; m.poss = p.team; m.setCur(p.team, id);
}
afterEach(() => setCustom({}, {}));

describe('必殺シュート', () => {
  it('ゲージが満タンで最大までためると発動し、ゲージは空になる', () => {
    const m = mk({ humans: [true, false], special: true });
    give(m, 10, 32, 2); m.sp[0] = 1;
    const pad = { ...emptyPad(), shoot: true }; let ev: string[] = [];
    for (let i = 0; i < 90; i++) { m.p[10].grace = 1; m.step([i < 48 ? pad : emptyPad(), null]); ev = ev.concat(m.events.map((e) => e.type)); m.events.length = 0; }
    expect(ev).toContain('super'); expect(m.sp[0]).toBeLessThan(0.5); expect(m.teams[0].stats.shots).toBe(1);
  });
  it('必殺ボタンは押すだけで発動し、GKから遠い側を狙う。遠くで押し続けると、打てる位置に入ってから打つ', () => {
    for (const z of [2, -2]) {
      const m = mk({ humans: [true, false], special: true }); give(m, 10, 32, 0); m.sp[0] = 1; m.p[m.teams[1].gk].z = z;
      m.p[10].grace = 1; m.step([{ ...emptyPad(), mz: Math.sign(z), sup: true }, null]);
      expect(m.sp[0]).toBe(0); expect(m.p[10].kick?.sup).toBeTruthy(); expect(Math.sign(m.p[10].kick!.aimZ!)).toBe(-Math.sign(z));
    }
    const m = mk({ humans: [true, false], special: true }); give(m, 10, 14, 2); m.sp[0] = 1; for (const p of m.p) if (p.team === 1 && !m.isGK(p)) p.off = true;
    let at = 0; for (let i = 0; i < 400 && !at; i++) { m.step([{ ...emptyPad(), mx: m.dir[0], dash: true, sup: true }, null]); if (m.sp[0] < 0.5) at = m.p[10].x * m.dir[0]; }
    expect(at).toBeGreaterThan(18); expect(at).toBeLessThan(26);
    const n = mk({ humans: [true, false], special: true }); give(n, 10, 32, 2); n.step([{ ...emptyPad(), sup: true }, null]); expect(n.p[10].kick).toBeNull(); // ゲージ不足
  });
  it('ゲージが足りない時、遠い時、設定が「なし」の時は打てない', () => {
    const m = mk({ humans: [true, false], special: true }); give(m, 10, 32, 2);
    expect(m.canSuper(m.p[10])).toBe(false); m.sp[0] = 1; expect(m.canSuper(m.p[10])).toBe(true);
    give(m, 10, 5, 2); expect(m.canSuper(m.p[10])).toBe(false);
    const n = mk({ humans: [true, false] }); give(n, 10, 32, 2); n.sp[0] = 1; expect(n.canSuper(n.p[10])).toBe(false);
  });
  it('4種類とも、どのチームかに持つ選手がいる', () => { expect(new Set(TEAMS[0].players.map(superOf)).size).toBe(SUPERS.length); });
});

describe('天候', () => {
  it('雨は球がよく伸び、雪は止まりやすい', () => {
    const go = (weather: Weather) => { const m = mk({ weather }); m.phase = 'play'; m.restart = null; for (const p of m.p) { p.x = -45; p.z = 30; } Object.assign(m.ball, { owner: -1, x: -10, z: -20, y: 0, vx: 16, vz: 0 }); for (let i = 0; i < 60; i++) m.step([null, null]); return m.ball.x; };
    const [s, r, w] = (['sunny', 'rain', 'snow'] as const).map(go);
    expect(r).toBeGreaterThan(s + 0.2); expect(w).toBeLessThan(s - 0.2);
  });
  it('どの天候でも、途中で保存して再開した試合は同じ結果になる', () => {
    for (const weather of ['rain', 'snow'] as const) { const a = mk({ weather, special: true }); run(a, 3000); const b = thaw(freeze(a)); run(a, 3000); run(b, 3000); expect(freeze(b)).toBe(freeze(a)); }
  });
});

describe('1人だけの操作と監督', () => {
  it('操作する選手は最後まで変わらず、本人が動かす時以外もみんな動く', () => {
    const m = mk({ humans: [true, false], solo: TEAMS[0].lineup[9], special: true }), id = m.solo[0];
    expect(id).toBeGreaterThan(0);
    for (let i = 0; i < 15000 && m.phase !== 'fulltime'; i++) { m.step([{ ...emptyPad(), pass: i % 50 < 4 }, null]); if (m.phase === 'halftime') m.nextHalf(); if (!m.p[id].off) expect(m.ctrl[0].cur).toBe(id); }
    expect(m.half).toBe(2); expect(m.teams[0].stats.passes).toBeGreaterThan(40);
    expect(m.p[id].info.no).toBe(TEAMS[0].lineup[9]);
  });
  it('パスを呼ぶと、操作する選手へのパスが増える', () => {
    const count = (call: boolean) => { let n = 0; for (let s = 0; s < 6; s++) { const m = mk({ humans: [true, false], solo: TEAMS[0].lineup[9], seed: s }); let last = -9; for (let i = 0; i < 6000; i++) { m.step([{ ...emptyPad(), pass: call && i % 20 < 3 }, null]); if (m.phase === 'halftime') m.nextHalf(); if (m.pass?.to === m.solo[0] && m.ball.kickId !== last) { n++; last = m.ball.kickId; } } } return n; };
    expect(count(true)).toBeGreaterThan(count(false) * 1.2);
  });
  it('監督モードでは勝手に交代せず、指示した交代は入る', () => {
    let foe = 0;
    for (const seed of [5, 6, 7]) {
    const m = mk({ coach: true, seed }), t = m.teams[0]; let ordered = false;
    for (let i = 0; i < 40000 && m.phase !== 'fulltime'; i++) { m.step([null, null]); if (m.phase === 'halftime') { expect(t.subs).toBe(0); const p = m.p.find((q) => q.team === 0 && q.slot === 9)!, b = t.bench.find((q) => q.pos !== 'GK')!; t.pending.push({ out: p.id, in: b.no }); ordered = true; m.nextHalf(); } }
    expect(ordered).toBe(true); expect(m.phase).toBe('fulltime'); expect(t.subs).toBe(1); foe += m.teams[1].subs;
    }
    expect(foe).toBeGreaterThan(2);
  });
  it('2人とも操作できる', () => {
    const m = mk({ humans: [true, true] }); give(m, 10, 0, 0);
    const a = m.p[m.ctrl[0].cur], b = m.p[m.ctrl[1].cur], az = a.z, bz = b.z;
    for (let i = 0; i < 30; i++) m.step([{ ...emptyPad(), mz: -1 }, { ...emptyPad(), mz: 1 }]);
    expect(a.z).toBeLessThan(az - 1); expect(b.z).toBeGreaterThan(bz + 1);
  });
});

describe('個人成績とリプレイ', () => {
  it('得点・アシストの合計が試合の記録と合い、最優秀選手が決まる', () => {
    for (let seed = 1; seed < 5; seed++) {
      const m = mk({ seed, special: true }); run(m, 60000);
      const l = Object.values(m.ps), own = m.goals.filter((g) => g.own).length;
      expect(l.reduce((a, s) => a + s.g, 0)).toBe(m.goals.length - own); expect(l.reduce((a, s) => a + s.a, 0)).toBe(m.goals.filter((g) => g.assist).length);
      const b = mvp(m)!; expect(b.name).toBeTruthy(); expect(b.v).toBeGreaterThanOrEqual(rating(m, 0, TEAMS[0].lineup[5])); expect(b.v).toBeLessThanOrEqual(10);
    }
  });
  it('録画の再生は、試合そのものを変えない', () => {
    const m = mk({ seed: 3 }), rec = new Recorder(); let c = null as ReturnType<Recorder['cut']> | null;
    for (let i = 0; i < 60000 && !c; i++) { m.step([null, null]); m.events.length = 0; if (m.phase === 'halftime') m.nextHalf(); rec.push(m); if (m.phase === 'goal' && m.phaseT > 2) c = rec.cut(m, m.phaseT, true, '', ''); }
    const before = freeze(m), s = new ReplayPlayer(c!, 0), x0 = s.clip.m.ball.x; let n = 0;
    while (!s.done && n++ < 2000) s.step(1 / 60);
    expect(s.done).toBe(true); expect(n).toBeGreaterThan(120); expect(freeze(m)).toBe(before);
    expect(Math.abs(s.clip.f[s.clip.at][0])).toBeGreaterThan(48); expect(s.clip.m.ball.x).not.toBe(x0); expect(s.clip.m).not.toBe(m);
  });
});

describe('編集と育成', () => {
  it('編集は元に戻せて、ほかのチームには影響しない', () => {
    const t = teamOf('japan'), o = structuredClone(t), other = JSON.stringify(TEAMS[1]);
    editTeam(t, { name: 'テスト', kit: { ...t.kit, shirt: '#123456' } }); editPlayer(t, 10, { name: '名無し', sht: 99 });
    expect(teamOf('japan').name).toBe('テスト'); expect(t.players.find((p) => p.no === 10)).toMatchObject({ name: '名無し', sht: 99 }); expect(isEdited(t)).toBe(true); expect(JSON.stringify(TEAMS[1])).toBe(other);
    resetTeam(t); expect(t).toEqual(o);
  });
  it('育成は、ポイントの分だけ、自分が使う時だけ効く', () => {
    const t = teamOf('haiti'), no = t.lineup[10], v = t.players.find((p) => p.no === no)!.sht;
    expect(train(t, no, 1)).toBe(false);
    for (let i = 0; i < 80; i++) earn(t, [5, 0], 'hard');
    const p = pointsOf(t); expect(train(t, no, 1)).toBe(true); expect(pointsOf(t)).toBe(p - cost(v));
    for (let i = 0; i < 40; i++) train(t, no, 1);
    const i = TEAMS.indexOf(t), get = (own: boolean) => teamFor(i, own).players.find((q) => q.no === no)!.sht;
    expect(get(true)).toBe(Math.min(99, v + MAX_UP)); expect(get(false)).toBe(v); expect(grown(TEAMS[1])).toBe(TEAMS[1]);
  });
  it('強さの表示は、編集に合わせて変わる', () => { const t = teamOf('qatar'), a = strength(t); for (const n of t.lineup) editPlayer(t, n, { spd: 99, sht: 99, pas: 99, def: 99 }); expect(strength(t)).toBeGreaterThan(a + 10); });
  it('保存して読み込め、段階4までのデータも読める。おかしな値は断る', () => {
    const t = teamOf('japan'); editPlayer(t, 10, { name: 'あ', spd: 50 }); earn(t, [1, 0], 'normal');
    save.career = newCareer({ name: '花', pos: 'MF', type: 'pass', country: 'japan', club: 'club0', no: 10, skin: 1, hair: 0, half: 3, skill: 'normal' }, 1);
    const text = exportText(), s = parse(text); expect(s.edits.japan.p!['10'].spd).toBe(50); expect(s.career!.name).toBe('花'); expect(allCustom()[1].japan.pt).toBeGreaterThan(0);
    const old = JSON.parse(text); for (const k of ['edits', 'growth', 'career', 'stars']) delete old[k];
    expect(parse(JSON.stringify(old)).edits).toEqual({});
    const bad = (f: (d: any) => void) => { const d = JSON.parse(text); f(d); expect(() => parse(JSON.stringify(d))).toThrow(); };
    bad((d) => { d.edits.japan.p['10'].spd = 500; }); bad((d) => { d.edits.japan.p['10'].hair = 4; }); bad((d) => { d.edits.nowhere = {}; }); bad((d) => { d.edits.japan.kit = { shirt: 'url(x)' }; }); bad((d) => { d.career.club = 'x'; }); bad((d) => { d.career.spd = 'fast'; }); bad((d) => { d.growth.japan.up = { 10: [1] }; });
    save.career = null;
  });
});

describe('チャレンジ', () => {
  it('12のお題は、時刻と点差のとおりに始まり、最後まで進む', () => {
    expect(new Set(CHALLENGES.map((d) => d.id)).size).toBe(12);
    for (const d of CHALLENGES) {
      const m = startChallenge(d, teamOf(d.me), 'normal', false, 7);
      expect(m.half).toBe(2); expect(Math.floor(m.clock / 60)).toBe(d.min); expect(m.teams.map((t) => t.stats.goals)).toEqual(d.score); expect(m.p.filter((p) => p.off).length).toBe(d.out ? 1 : 0);
      if (d.corner) { expect(m.restart).toMatchObject({ type: 'corner', team: 0 }); expect(Math.sign(m.ball.x)).toBe(m.dir[0]); }
      m.teams[0].human = false;
      for (let i = 0; i < 30000 && m.phase !== 'fulltime'; i++) m.step([null, null]);
      expect(m.phase).toBe('fulltime'); expect(typeof d.ok(m.teams.map((t) => t.stats.goals) as [number, number], m)).toBe('boolean');
    }
  });
});

describe('マイ選手', () => {
  const make = (pos: CareerPos = 'FW') => newCareer({ name: '主人公', pos, type: 'shoot', country: 'japan', club: 'club2', no: 10, skin: 1, hair: 0, half: 3, skill: 'normal' }, 11);
  it('架空クラブは8つ、使える編成で、名前と略称が重ならない', () => {
    expect(CLUBS.length).toBe(8); for (const s of SHELVES) expect(new Set(s.teams.map((t) => t.code)).size, s.name).toBe(s.teams.length); expect(new Set(ALL.map((t) => t.id)).size).toBe(ALL.length); expect(new Set(ALL.map((t) => t.name)).size).toBe(ALL.length);
    for (const t of CLUBS) { expect(validPlan(t, { formation: t.formation, lineup: t.lineup, tactics: { mind: 0, line: 0, press: 0, style: 'side' } })).toBe(true); expect(new Set(t.players.map((p) => p.no)).size).toBe(20); }
  });
  it('どのクラブと代表でも、作った選手が合うポジションで先発し、背番号は重ならない', () => {
    for (const pos of ['DF', 'MF', 'FW'] as const) for (const t of [...CLUBS, ...NATIONS]) {
      const { team, no } = careerTeam({ ...make(pos), no: 9 }, t), i = team.lineup.indexOf(no);
      expect(i).toBeGreaterThan(0); expect(FORMATIONS[team.formation][i].pos).toBe(pos); expect(new Set(team.players.map((p) => p.no)).size).toBe(team.players.length); expect(team.players.length).toBe(t.players.length + 1); expect(new Set(team.lineup).size).toBe(11);
    }
  });
  it('シーズンを終え、評価が足りれば世界大会、その後は次のシーズンへ進む', () => {
    const c = make(), rng = new Rng(1), play = () => { for (let i = 0; i < 60 && !c.comp.champion; i++) { const f = nextFor(c.comp); if (!f) { advance(c.comp); continue; } const my = myTeam(c), x = playAuto(c.comp, f, (id) => (id === c.comp.me ? my.team : teamOf(id))); autoGame(c, x.goals, my.no, f.h === c.comp.me ? x.r.g[0] - x.r.g[1] : x.r.g[1] - x.r.g[0], rng); } if (!c.comp.champion) toMyMatch(c.comp); };
    play(); expect(c.apps).toBe(7); expect(c.pts).toBeGreaterThan(15); expect(trainMe(c, 1)).toBe(true);
    c.call = CALL; expect(nextStage(c, 3)).toBe('world'); expect(c.comp.me).toBe('japan'); play(); expect(c.caps).toBeGreaterThanOrEqual(3);
    save.career = c; expect(() => parse(exportText())).not.toThrow(); save.career = null;
    expect(nextStage(c, 4)).toBe('season'); expect(c).toMatchObject({ season: 2, age: 19, world: false }); expect(c.log.length).toBe(2);
  });
  it('良い採点ほど成長と評価が大きい', () => { const a = afterGame(make(), 8.5, { g: 2, a: 0 }, true), b = afterGame(make(), 5, { g: 0, a: 0 }, false); expect(a.pts).toBeGreaterThan(b.pts); expect(a.call).toBeGreaterThan(0); expect(b.call).toBeLessThan(0); });
  it('延長でも決まらなければ、作った選手がいるままPK戦になる', () => { const { team, no } = careerTeam(make(), teamOf('japan')), m = new Match({ teams: [team, TEAMS[1]], halfMinutes: 3, humans: [true, false], solo: no, seed: 2 }), s = afterMatch(m); expect(s.m.solo[0]).toBe(-1); expect(s.m.p.some((p) => p.info.no === no && p.team === 0)).toBe(true); });
});

import { describe, expect, it } from 'vitest';
import { TEAMS } from '../src/data/teams/index.ts';
import { FORMATIONS } from '../src/sim/formations.ts';
import { BOX_D, CHARGE_TIME, CIRCLE, DT, GOAL_H, GOAL_HW, HL, HW } from '../src/sim/const.ts';
import { performKick } from '../src/sim/kick.ts';
import { tryKeeper } from '../src/sim/keeper.ts';
import { freeze, Match, SKILLS, thaw } from '../src/sim/match.ts';
import { pickTarget } from '../src/sim/kick.ts';
import { emptyPad, type MatchEvent, type Pad, type TeamId } from '../src/sim/types.ts';

const mk = (human = false, seed = 1, half = 5) => new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: half, humans: [human, false], seed });
const pad = (o: Partial<Pad>): Pad => ({ ...emptyPad(), ...o });
/** プレー中の状態を作り、全員を遠ざけておく */
function open(m: Match) {
  m.phase = 'play'; m.restart = null; m.ball.owner = -1;
  m.p.forEach((p, i) => { p.x = -30 + (i % 11) * 2; p.z = p.team ? -30 : 30; p.cool = 0; });
  return m;
}
function give(m: Match, id: number, x: number, z: number) {
  const p = m.p[id];
  p.x = p.ox = x; p.z = p.oz = z; m.ball.x = m.ball.ox = x; m.ball.z = m.ball.oz = z; m.ball.y = 0;
  m.ball.owner = id; m.ball.lastTouch = id; m.ball.lastTeam = p.team; m.poss = p.team;
  return p;
}
const has = (m: Match, f: (e: MatchEvent) => boolean) => m.events.some(f);

describe('チームデータ', () => {
  it('先発が陣形の枠と一致し、能力値が範囲内', () => {
    for (const t of TEAMS) {
      expect(FORMATIONS[t.formation]).toHaveLength(11);
      expect(new Set(t.lineup).size).toBe(11);
      expect(new Set(t.players.map((p) => p.no)).size).toBe(t.players.length);
      t.lineup.forEach((n) => expect(t.players.some((p) => p.no === n)).toBe(true));
      expect(t.players.find((p) => p.no === t.lineup[0])!.pos).toBe('GK');
      for (const p of t.players) for (const k of ['spd', 'sht', 'pas', 'def', 'sta'] as const) expect(p[k] >= 1 && p[k] <= 99).toBe(true);
    }
  });
});

describe('ルール', () => {
  it('オフサイドの位置の味方が触ると相手の間接FK', () => {
    const m = open(mk());
    const a = give(m, 8, 10, 0), f = m.p[10];
    f.x = 35; f.z = 5; m.p[11].x = 50; m.p[11].z = 0;
    performKick(m, a, { kind: 'pass', c: 0.5, dx: 1, dz: 0, t: 0, target: 10 });
    expect(m.offside).toContain(10);
    m.gain(f);
    expect(has(m, (e) => e.type === 'offside')).toBe(true);
    expect(m.next).toMatchObject({ type: 'freekick', team: 1, indirect: true });
  });
  it('キーパーが弾いた球は、来た時より速くならず、横への流れに逆らって大きく曲がらず、ゴールにも入らない', () => {
    let n = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const m = open(new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 5, humans: [false, false], seed })), g = m.p[m.teams[0].gk], d = m.dir[0], b = m.ball, r = (k: number) => ((seed * k) % 97) / 97;
      for (const p of m.p) if (p !== g) p.x = 0;
      const off = (r(31) - 0.5) * 2.2, vz = (r(53) - 0.5) * 24, vx = -d * (14 + r(71) * 18);
      g.x = g.ox = -d * (HL - 1.5); g.z = g.oz = (r(17) - 0.5) * 3; m.setState(g, 'dive', 1.05); g.diveZ = Math.sign(off) * 0.8;
      Object.assign(b, { owner: -1, held: false, x: g.x + d * 0.1, z: g.z + off, y: r(41) * 2.2, vx, vz, vy: 0, ax: 0, az: 0, shotBy: 20, lastTeam: 1, lastTouch: 20, sup: 0 });
      b.ox = b.x - vx / 60; b.oz = b.z - vz / 60; b.oy = b.y;
      if (!tryKeeper(m) || b.owner >= 0) continue;
      n++;
      expect(Math.sqrt(b.vx ** 2 + b.vz ** 2)).toBeLessThan(Math.sqrt(vx ** 2 + vz ** 2) * 1.05);
      if (Math.abs(vz) > 6 && b.vz * vz < 0) expect(Math.abs(b.vz)).toBeLessThan(Math.sqrt(vx ** 2 + vz ** 2) * 0.4);
      const gone = b.vx * d < 0; if (gone) { const T = (HL - Math.abs(b.x)) / Math.abs(b.vx), z = Math.abs(b.z + b.vz * T), y = b.y + b.vy * T - 5 * T * T; expect(z > GOAL_HW - 0.1 || y > GOAL_H - 0.25, `${seed} z${z} y${y}`).toBe(true); }
    }
    expect(n).toBeGreaterThan(40);
  });
  it('キーパーは手で捕る。味方が狙って戻したパスは、ゴールエリアの外では足で受ける', () => {
    const get = (back: boolean, out: number) => {
      const m = open(mk()), g = m.p[m.teams[0].gk], d = m.dir[0], a = give(m, 3, -20 * d, 0);
      g.x = g.ox = -d * (HL - out); g.z = g.oz = 0;
      performKick(m, a, { kind: 'pass', c: 0.3, dx: -d, dz: 0, t: 0, target: back ? g.id : 4 });
      Object.assign(m.ball, { x: g.x, ox: g.x, z: 0, oz: 0, y: 0.1, oy: 0.1 });
      m.gain(g); m.step([emptyPad(), null]);
      return m.ball.owner === g.id && m.ball.held;
    };
    expect(get(false, 10)).toBe(true); expect(get(true, 10)).toBe(false); expect(get(true, 3)).toBe(true);
  });
  it('オフサイドの位置の味方は、シュートをよけるので笛が鳴らない', () => {
    const run = (shot: boolean) => {
      const m = new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 5, humans: [false, false], seed: 1 }), d = m.dir[0], b = m.ball, q = m.p.find((p) => p.team === 0 && !m.isGK(p))!;
      m.phase = 'play'; m.restart = null;
      for (const p of m.p) if (p !== q) p.z = p.oz = 30;
      Object.assign(q, { x: 30 * d, ox: 30 * d, z: 0, oz: 0, cool: 0 });
      Object.assign(b, { owner: -1, held: false, x: 30.2 * d, ox: 29.8 * d, y: 0.2, oy: 0.2, z: 0, oz: 0, vx: 20 * d, vy: 0, vz: 0, shotBy: shot ? 9 : -1 });
      m.offside = [q.id]; m.events.length = 0; m.contacts();
      return m.events.some((e) => e.type === 'offside');
    };
    expect(run(false)).toBe(true); expect(run(true)).toBe(false);
  });
  it('最終ラインより手前、またはスローインならオフサイドではない', () => {
    const m = open(mk());
    const a = give(m, 8, 10, 0);
    m.p[10].x = 30; m.p[12].x = 40; m.p[11].x = 50;
    performKick(m, a, { kind: 'pass', c: 0.5, dx: 1, dz: 0, t: 0, target: 10 });
    expect(m.offside).not.toContain(10);
    const n = mk();
    n.setup({ type: 'throwin', team: 0, x: 20, z: HW, indirect: false, taker: -1 });
    n.p[10].x = 45;
    performKick(n, n.p[n.ball.owner], { kind: 'pass', c: 0.5, dx: 1, dz: -1, t: 0 });
    expect(n.offside).toHaveLength(0);
  });
  it.each([
    ['守備側が出すとCK', 1, 'corner', 0], ['攻撃側が出すとゴールキック', 0, 'goalkick', 1],
  ] as const)('%s', (_, last, type, team) => {
    const m = open(mk());
    Object.assign(m.ball, { x: HL + 0.5, ox: HL - 0.2, z: 12, oz: 12, lastTeam: last as TeamId, lastTouch: last * 11 + 5 });
    m.checkOut();
    expect(m.next).toMatchObject({ type, team });
  });
  it('タッチラインを割ると相手のスローイン', () => {
    const m = open(mk());
    Object.assign(m.ball, { x: 3, z: HW + 0.4, lastTeam: 0, lastTouch: 5 });
    m.checkOut();
    expect(m.next).toMatchObject({ type: 'throwin', team: 1 });
  });
  it('間接FKとスローインの直接ゴールは無効、普通のゴールは有効', () => {
    for (const [nd, ok] of [[0, false], [-1, true]] as const) {
      const m = open(mk());
      Object.assign(m.ball, { x: HL + 0.5, ox: HL - 0.2, z: 1, oz: 1, y: 1, oy: 1, lastTeam: 0, lastTouch: 8 });
      m.noDirect = nd;
      m.checkOut();
      expect(m.teams[0].stats.goals).toBe(ok ? 1 : 0);
      if (!ok) expect(m.next!.type).toBe('goalkick');
    }
  });
  it('エリア内のファウルはPK、エリア外はFK', () => {
    for (const [x, type] of [[HL - 8, 'penalty'], [HL - BOX_D - 8, 'freekick']] as const) {
      const m = open(mk());
      const on = give(m, 10, x, 3);
      m.foul(m.p[14], on, 0.2);
      expect(m.next).toMatchObject({ type, team: 0 });
    }
  });
  it('警告2枚で退場し、10人で続く。GKの退場では代わりがゴールに入る', () => {
    const m = open(mk());
    m.card(m.p[15], 'yellow'); m.card(m.p[15], 'yellow');
    expect(m.p[15].off).toBe(true);
    expect(m.teams[1].stats.red).toBe(1);
    m.card(m.p[11], 'red'); m.clock = 600;
    m.kickoff(0);
    expect(m.mates(1)).toHaveLength(9);
    const g = m.p[m.teams[1].gk];
    expect(g.off).toBe(false);
    expect(g.info.pos).toBe('GK');
    expect(Math.abs(g.x)).toBeGreaterThan(45);
  });
  it('交代は5人まで', () => {
    const m = mk(true);
    m.teams[0].pending = m.teams[0].bench.slice(0, 7).map((q, i) => ({ out: i + 1, in: q.no }));
    m.applySubs();
    expect(m.teams[0].subs).toBe(5);
  });
  it('FKとCKで相手は9.15m離れる', () => {
    for (const r of [{ type: 'freekick', x: 30, z: 8 }, { type: 'corner', x: HL - 0.3, z: HW - 0.3 }, { type: 'freekick', x: -20, z: 0 }] as const) {
      const m = mk();
      m.setup({ ...r, team: 0, indirect: false, taker: -1 });
      for (const p of m.mates(1)) if (!m.isGK(p)) expect(Math.hypot(p.x - r.x, p.z - r.z)).toBeGreaterThan(CIRCLE - 1.2);
    }
  });
});

describe('時間', () => {
  it.each([3, 5, 7, 10])('前後半%i分の設定が、画面の45分になる', (h) => {
    const m = mk(false, 3, h);
    m.phase = 'dead'; m.phaseT = -1e9; m.next = { type: 'throwin', team: 0, x: 0, z: HW, indirect: false, taker: -1 };
    for (let i = 0; i < h * 60 * 60; i++) m.runClock();
    expect(m.clock / 60).toBeCloseTo(45, 1);
  });
});

describe('人の操作', () => {
  const run = (m: Match, n: number, p: Pad) => { for (let i = 0; i < n; i++) m.step([p, null]); };
  it('スティックの方向へ動き、ダッシュの方が速い', () => {
    const go = (dash: boolean) => { const m = open(mk(true)); give(m, 8, -20, 0); run(m, 60, pad({ mx: 1, dash })); return m.p[8].x; };
    expect(go(false)).toBeGreaterThan(-16);
    expect(go(true)).toBeGreaterThan(go(false) + 0.8);
  });
  it('長押しするほどシュートが強い', () => {
    const v = (hold: number) => {
      const m = open(mk(true)); give(m, 8, 32, 0);
      run(m, Math.round(hold / DT), pad({ mx: 1, shoot: true }));
      let top = 0;
      for (let i = 0; i < 20; i++) { m.step([pad({ mx: 1 }), null]); top = Math.max(top, Math.hypot(m.ball.vx, m.ball.vz)); }
      expect(m.teams[0].stats.shots).toBe(1);
      return top;
    };
    expect(v(CHARGE_TIME)).toBeGreaterThan(v(0.05) + 6);
  });
  it('パスは向けた方向の味方に渡り、操作も移る', () => {
    const m = open(mk(true)); give(m, 8, -10, 0);
    m.p[9].x = 4; m.p[9].z = 6; m.p[13].x = 30;  m.p[11].x = 50;
    run(m, 5, pad({ mx: 0.9, mz: 0.4, pass: true })); run(m, 90, pad({}));
    expect(m.ctrl[0].cur).toBe(9);
    expect(m.teams[0].stats.passOk).toBe(1);
  });
  it('守備中はパスボタンで選手が切り替わり、シュートボタンで滑る', () => {
    const m = open(mk(true)); give(m, 20, -10, 0);
    m.p[5].x = -14; m.p[5].z = 1; m.p[6].x = -16; m.p[6].z = -3; m.ctrl[0].cur = 5;
    run(m, 1, pad({ pass: true }));
    expect(m.ctrl[0].cur).not.toBe(5);
    run(m, 1, pad({})); run(m, 1, pad({ mx: 1, shoot: true }));
    expect(m.p[m.ctrl[0].cur].st).toBe('slide');
  });
  it('GKが持ったまま何もしなくても、自動でボールを放す', () => {
    const m = open(mk(true)); const g = give(m, 0, -HL + 4, 0); m.ball.held = true;
    run(m, 60 * 9, pad({}));
    expect(m.ball.owner === g.id && m.ball.held).toBe(false);
  });
  it('スティックを前に倒したままでも、受け手はパスを受けに行く', () => {
    const m = open(mk(true)); give(m, 8, -10, 0);
    m.p[9].x = 6; m.p[9].z = 0; m.p[13].x = 30; m.p[11].x = 50;
    run(m, 5, pad({ mx: 1, dash: true, pass: true })); run(m, 80, pad({ mx: 1, dash: true }));
    expect(m.teams[0].stats.passOk).toBe(1);
  });
  it('キックオフから操作して試合を始められる', () => {
    const m = mk(true);
    run(m, 30, pad({})); run(m, 5, pad({ pass: true })); run(m, 20, pad({}));
    expect(m.phase).toBe('play');
  });
});

describe('こぼれ球', () => {
  it('一度触り損ねた選手でも、止まったボールは拾える', () => {
    const m = open(mk()); const p = m.p[5];
    p.x = m.ball.x = 0; p.z = m.ball.z = 0; p.contact = m.ball.kickId;
    m.contacts();
    expect(m.ball.owner).toBe(5);
  });
});

describe('通し', () => {
  it.each([11, 12, 13, 14])('CPU同士が最後まで正しく進む（種%i）', (seed) => {
    const m = mk(false, seed);
    let n = 0, still = 0;
    while (m.phase !== 'fulltime' && n++ < 60 * 60 * 14) {
      m.step([null, null]);
      if (m.phase === 'halftime') m.nextHalf();
      m.events.length = 0;
      still = m.phase === 'play' && Math.hypot(m.ball.x - m.ball.ox, m.ball.z - m.ball.oz) < 0.01 ? still + 1 : 0;
      expect(still).toBeLessThan(60 * 5);
      if (!Number.isFinite(m.ball.x + m.ball.y + m.ball.z)) throw new Error('ボールの位置が壊れた');
      if (n % 30 === 0) for (const p of m.p) if (!Number.isFinite(p.x + p.z)) throw new Error('選手の位置が壊れた');
    }
    expect(m.phase).toBe('fulltime');
    expect(m.goals).toHaveLength(m.teams[0].stats.goals + m.teams[1].stats.goals);
  });
  it('同じ種なら同じ結果になる', () => {
    const go = () => { const m = mk(false, 99); for (let i = 0; i < 9000; i++) m.step([null, null]); return [m.ball.x, m.rng.s, m.p[7].z]; };
    expect(go()).toEqual(go());
  });
});

describe('ヘディングダッシュ', () => {
  const run = (o: Partial<Pad>, n = 90, x = -20, at = 5) => {
    const m = open(mk(true)); const p = give(m, 8, x, 0); m.ctrl[0].cur = 8; p.grace = 99;
    for (let i = 0; i < n; i++) m.step([pad({ mx: 1, dash: true, ...(i === at ? o : {}) }), null]);
    return { m, p };
  };
  it('頭の高さで運び、足元のダッシュより速く、疲れやすい', () => {
    const a = run({ head: true }, 200, -20, 40), b = run({}, 200, -20, 40);
    expect(a.m.heading(a.p)).toBe(true);
    expect(a.m.ball.y).toBeGreaterThan(1.5);
    expect(a.p.x).toBeGreaterThan(b.p.x + 0.8);
    expect(a.p.stamina).toBeLessThan(b.p.stamina);
  });
  it('もう一度押すか、時間がたつと足元に戻る', () => {
    const { m, p } = run({ head: true });
    m.step([pad({ mx: 1, head: true }), null]);
    for (let i = 0; i < 20; i++) m.step([pad({ mx: 1 }), null]);
    expect(m.heading(p)).toBe(false); expect(m.ball.owner).toBe(8); expect(m.ball.y).toBeLessThan(0.1);
    const t = run({ head: true }, 230);
    expect(t.m.heading(t.p)).toBe(false); expect(t.m.ball.owner).toBe(8);
  });
  it('途中からシュートとパスにつながる', () => {
    for (const k of ['shoot', 'pass'] as const) {
      const { m } = run({ head: true }, 90, 5);
      for (let i = 0; i < 10; i++) m.step([pad({ mx: 1, [k]: i < 5 }), null]);
      expect(m.ball.owner).toBe(-1); expect(m.ball.head).toBe(-1);
      expect(k === 'shoot' ? m.teams[0].stats.shots : m.teams[0].stats.passes).toBe(1);
    }
  });
  it('浮き球を頭で受けて、そのまま走れる', () => {
    const m = open(mk(true)), p = give(m, 8, 0, 0), b = m.ball; m.ctrl[0].cur = 8;
    b.owner = -1; b.x = -6; b.y = 1.5; b.vx = 10; b.vy = 5; b.kickId++; b.lastTouch = 6; b.lastTeam = 0;
    let ok = false;
    for (let i = 0; i < 90 && !ok; i++) { m.step([pad({ head: i % 20 === 0 }), null]); ok = m.heading(p) && b.y > 1.3; }
    expect(ok).toBe(true);
  });
  it('スライディングで崩される', () => {
    let lost = 0;
    for (let s = 1; s <= 30; s++) {
      const m = open(mk(true, s)), p = give(m, 8, 0, 0), q = m.p[15]; m.ctrl[0].cur = 8;
      m.step([pad({ mx: 1, head: true }), null]);
      for (let i = 0; i < 20; i++) m.step([pad({ mx: 1 }), null]);
      q.x = p.x + 2.4; q.z = p.z; m.slide(q, Math.PI);
      for (let i = 0; i < 25; i++) m.step([pad({ mx: 1 }), null]);
      if (m.ball.owner !== 8) lost++;
    }
    expect(lost).toBeGreaterThan(20);
  });
});

describe('はじく操作の蹴り分けと守備', () => {
  /** 敵陣で1対1。押したままはじいて離すまでを再現する */
  const kick = (btn: 'shoot' | 'pass' | 'through', mod: 0 | 1 | 2 | 3, seed = 3) => {
    const m = new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 5, humans: [true, false], seed });
    m.phase = 'play'; m.restart = m.next = null; m.pass = null;
    const p = m.p[10];
    Object.assign(p, { x: HL - 22, z: 0, vx: 0, vz: 0, face: 0, cool: 0, grace: 5 });
    Object.assign(m.ball, { x: p.x + 0.6, z: 0, y: 0, vx: 0, vy: 0, vz: 0, owner: 10, held: false }); m.poss = 0; m.ctrl[0].cur = 10;
    let top = 0, v = 0, bend = 0, kind = '';
    for (let i = 0; i < 60; i++) {
      const q = emptyPad(); q.mx = 1;
      if (i < 8) { q[btn] = true; if (mod && i > 3) q.mod = mod; }
      m.step([q, null]);
      if (m.ball.owner < 0) { top = Math.max(top, m.ball.y); v = Math.max(v, Math.hypot(m.ball.vx, m.ball.vz)); bend = Math.max(bend, Math.abs(m.ball.az)); kind ||= (m.pass as { kind: string } | null)?.kind ?? ''; }
    }
    return { top, v, bend, kind };
  };
  it('シュートは、上でループ、下で巻き、横で強くなる', () => {
    const [n, up, down, side] = ([0, 1, 2, 3] as const).map((k) => kick('shoot', k));
    expect(up.top).toBeGreaterThan(2.6); expect(up.v).toBeLessThan(n.v);
    expect(down.bend).toBeGreaterThan(n.bend * 1.5);
    expect(side.v).toBeGreaterThan(n.v + 4);
  });
  it('パスを上下にはじくと浮き球、スルーも浮き球になる', () => {
    expect(kick('pass', 0).kind).toBe('pass'); expect(kick('pass', 1).kind).toBe('long'); expect(kick('pass', 3).kind).toBe('pass');
    expect(kick('through', 1).top).toBeGreaterThan(1);
  });
  it('切替は、はじいた向きの味方へ移る', () => {
    const m = new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 5, humans: [true, false], seed: 1 });
    const c = m.p[5]; m.ctrl[0].cur = 5;
    Object.assign(m.p[7], { x: c.x + 1, z: c.z + 12 });
    for (const q of m.mates(0)) if (q !== c && q !== m.p[7]) q.z = Math.min(q.z, c.z - 3);
    m.switchPlayer(0, { ...emptyPad(), mz: 1, mod: 1 });
    expect(m.ctrl[0].cur).toBe(7);
  });
});

describe('浮き球に合わせるシュート', () => {
  /** 操作中の選手へ浮き球を送る。y はボールが届く高さ、ahead は体の前後のずれ、back は背中向き */
  const feed = (seed: number, y: number, o: { back?: boolean; miss?: number; vx?: number; press?: boolean; pull?: boolean } = {}) => {
    const m = new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 5, humans: [true, false], seed }), p = m.p[10], b = m.ball, T = 0.7;
    m.noClock = m.noOffside = true; m.phase = 'play'; m.restart = m.next = null;
    for (const q of m.p) if (q !== p && q !== m.p[11] && q.id !== 6) q.off = true;
    const at = 41, vx = o.vx ?? 0; p.x = p.ox = at - vx * T; p.z = p.oz = 2; p.vx = vx; p.face = o.back ? Math.PI : 0; p.tx = at + 9; p.tz = 2;
    m.p[11].x = 51; m.p[11].z = 0; m.p[6].x = 20; m.p[6].z = 20;
    Object.assign(b, { x: at + (o.miss ?? 0), z: 2 - 16 * T, y: 0.3, owner: -1, held: false, lastTouch: 6, lastTeam: 0, shotBy: -1, vx: 0, vz: 16, vy: (y - 0.3 + 6.25 * T * T) / T }); b.kickId++; m.poss = 0; m.pass = null;
    m.ctrl[0].cur = 10; m.events.length = 0;
    const seen: string[] = []; let goal = false;
    for (let i = 0; i < 150; i++) {
      const pad = { ...emptyPad(), mx: vx ? 1 : o.pull && i > 25 ? -0.6 : 0, dash: !!vx, shoot: o.press !== false && i >= 6 && i < 18 };
      if (o.back && p.st === 'run') p.face = Math.PI;
      m.step([pad, null]); for (const e of m.events) { if (e.type === 'air') seen.push(e.kind); if (e.type === 'goal') goal = e.team === 0; } m.events.length = 0;
      if (m.phase !== 'play') break;
    }
    return { seen, goal, m };
  };
  const rate = (y: number, o: Parameters<typeof feed>[2], kind: string) => { let n = 0, g = 0; for (let s = 1; s <= 40; s++) { const r = feed(s, y, o); if (r.seen[0] === kind) { n++; if (r.goal) g++; } } return [n, g]; };
  it('腰の高さならボレー、背中を向けた高い球ならオーバーヘッド、走って届かない球ならダイビングヘッド', () => {
    const v = rate(1, {}, 'volley'), h = rate(1.9, { back: true }, 'over'), k = rate(1.9, { pull: true }, 'over'), d = rate(1.1, { vx: 6, miss: 1.4 }, 'dhead');
    expect(v[0]).toBeGreaterThan(30); expect(h[0]).toBeGreaterThan(30); expect(k[0]).toBeGreaterThan(20); expect(d[0]).toBeGreaterThan(20);
    for (const [n, g] of [v, h, d]) { expect(g).toBeGreaterThan(0); expect(g / n).toBeLessThan(0.7); }
  });
  it('シュートを押さなければ、勝手に打たない。ゴールへ向いた高い球はふつうのヘディング', () => {
    for (let s = 1; s <= 20; s++) { expect(feed(s, 1, { press: false }).seen).toEqual([]); expect(feed(s, 1.9, { back: true, press: false }).seen).toEqual([]); expect(feed(s, 1.95, {}).seen).not.toContain('over'); }
  });
});

describe('ドリブルと抜き技', () => {
  /** 操作する選手を右へ走らせ、gap m 手前まで来た相手の前で turn 度だけスティックを切る */
  const go = (seed: number, turn: number, o: { gap?: number; slow?: boolean; shoot?: boolean } = {}) => {
    const m = new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 5, humans: [true, false], seed }), p = m.p[8], q = m.p[14], b = m.ball;
    open(m); m.noClock = true; for (const x of m.p) if (x !== p && x !== q) x.off = true;
    p.x = p.ox = -10; p.z = p.oz = 0; p.face = 0; p.grace = 9; q.x = q.ox = 30; q.z = q.oz = 25;
    b.owner = p.id; b.x = -9.4; b.z = 0; m.poss = 0; m.ctrl[0].cur = p.id;
    const run = (a: number, n: number, x: Partial<Pad> = {}) => { for (let i = 0; i < n; i++) m.step([pad({ mx: Math.cos(a), mz: Math.sin(a), ...x }), null]); };
    run(0, 40); q.x = q.ox = p.x + (o.gap ?? 1.7); q.z = q.oz = p.z; q.vx = q.vz = 0; m.setState(q, 'run', 0); m.events.length = 0;
    const a = (turn * Math.PI) / 180; if (o.slow) for (let i = 1; i <= 40; i++) run((a * i) / 40, 1); else run(a, 1, { shoot: o.shoot });
    const e = m.events.find((x) => x.type === 'trick'); const st = p.st, hit = q.st === 'stagger'; run(a, 30);
    return { e, st, hit, m, p };
  };
  it('近くの相手の前で急に横へ倒すとまたぎ、逆へ倒すと切り返し。倒した向きへ抜ける', () => {
    for (const [turn, kind] of [[80, 'feint'], [-80, 'feint'], [180, 'cut']] as const) {
      let ok = 0;
      for (let s = 1; s <= 40; s++) { const r = go(s, turn); expect(r.st).toBe(kind); expect(r.e && r.e.type === 'trick' && r.e.ok).toBe(r.hit); if (r.hit) { ok++; expect(r.m.ball.owner).toBe(8); expect(turn === 180 ? -r.p.vx : r.p.vz * Math.sign(turn)).toBeGreaterThan(3); } }
      expect(ok).toBeGreaterThan(10); expect(ok).toBeLessThan(34);
    }
  });
  it('相手が遠い時、ゆっくり曲がる時、シュートを狙っている時は出ない', () => {
    for (let s = 1; s <= 10; s++) { expect(go(s, 90, { gap: 6 }).e).toBeUndefined(); expect(go(s, 90, { slow: true, gap: 2.8 }).e).toBeUndefined(); }
    const m = go(1, 0).m, p = m.p[8]; p.trickCool = 0; m.setState(p, 'run', 0); m.p[14].x = p.x + 1.7; m.p[14].z = p.z; m.setState(m.p[14], 'run', 0); m.events.length = 0;
    m.step([pad({ mx: 1, shoot: true }), null]); m.step([pad({ mz: 1, shoot: true }), null]); expect(m.events.some((e) => e.type === 'trick')).toBe(false);
  });
  it('球は足元から離れすぎず、ダッシュの方が前へ転がる', () => {
    const far = (dash: boolean) => { const { m, p } = go(1, 0, { gap: 30 }); let mx = 0, mn = 9; for (let i = 0; i < 120; i++) { m.step([pad({ mx: 1, dash }), null]); if (i > 30) { const d = Math.hypot(m.ball.x - p.x, m.ball.z - p.z); mx = Math.max(mx, d); mn = Math.min(mn, d); } } expect(m.ball.owner).toBe(8); return [mn, mx]; };
    const a = far(false), b = far(true); expect(a[0]).toBeGreaterThan(0.3); expect(b[1]).toBeGreaterThan(a[1] + 0.2); expect(b[1]).toBeLessThan(1.5); expect(b[1] - b[0]).toBeGreaterThan(0.3);
  });
});

describe('人のパス', () => {
  const lay = (seed: number, human = true) => {
    const m = new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 5, humans: [human, false], seed }), b = m.ball;
    open(m); m.noClock = true; m.noOffside = true; for (const p of m.p) p.off = ![5, 6, 7, 14].includes(p.id);
    const put = (i: number, x: number, z: number) => { const p = m.p[i]; p.x = p.ox = p.tx = x; p.z = p.oz = p.tz = z; p.vx = p.vz = 0; };
    put(5, -10, 0); put(6, 6, 0); put(7, 6, 5.5); put(14, -3, -1);
    m.p[5].face = 0; b.owner = 5; b.x = -9.4; b.z = 0; m.poss = 0; m.ctrl[0].cur = 5;
    return m;
  };
  it('間に相手がいる味方より、少し横の空いた味方を選ぶ。倒した向きから大きく外れた味方は選ばない', () => {
    const m = lay(1), p = m.p[5];
    expect(pickTarget(m, p, 1, 0.12, 16, 1.15, false)).toBe(6);
    expect(pickTarget(m, p, 1, 0.12, 16, 1.15, false, true)).toBe(7);
    m.p[7].z = 16; expect(pickTarget(m, p, 1, 0, 16, 1.15, false, true)).toBe(6);
  });
  it('難しいほど、相手は早く読んで確実にカットする', () => {
    const { easy, normal, hard } = SKILLS;
    expect(easy.read).toBeGreaterThan(normal.read); expect(normal.read).toBeGreaterThan(hard.read);
    expect(easy.cut).toBeLessThan(normal.cut); expect(normal.cut).toBeLessThan(hard.cut);
  });
});

describe('ダッシュの勢い', () => {
  const chase = (dash: boolean, before = 0) => {
    const m = new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 5, humans: [true, false], seed: 3 }), p = m.p[8], q = m.p[14], b = m.ball;
    open(m); m.noClock = true; for (const x of m.p) x.off = x !== p && x !== q;
    p.x = p.ox = -30; p.z = p.oz = 0; p.face = 0; p.vx = 5.5; q.x = q.ox = -32; q.z = q.oz = 0; q.vx = 5.5; p.info = { ...p.info }; q.info = { ...q.info, spd: p.info.spd };
    b.owner = 8; b.x = -29.4; b.z = 0; m.poss = 0; m.ctrl[0].cur = 8; p.dashT = before;
    let top = 0; for (let i = 0; i < 150; i++) { m.step([pad({ mx: 1, dash }), null]); if (i < 60) top = Math.max(top, p.vx); }
    return { gap: p.x - q.x, top, end: p.vx, own: b.owner };
  };
  it('同じ足の速さの相手を、ボールを持ったまま引き離せる', () => {
    const r = chase(true); expect(r.own).toBe(8); expect(r.gap).toBeGreaterThan(4);
  });
  it('踏み出しが一番速く、続けると少し落ち着く。続けた直後は勢いが出ない', () => {
    const r = chase(true); expect(r.top).toBeGreaterThan(r.end * 1.05); expect(chase(true, 2.2).top).toBeLessThan(r.top * 0.95);
  });
});

it('スローイン・コーナーキック・ゴールキックになった時に、審判が1回だけ笛を吹く', () => {
  for (const [kind, o, team] of [['throwin', { x: 5, z: HW - 0.2, vx: 0, vz: 12 }, 0], ['corner', { x: HL - 0.2, z: 12, vx: 12, vz: 0 }, 1], ['goalkick', { x: HL - 0.2, z: 12, vx: 12, vz: 0 }, 0]] as const) {
    const m = mk(false, 4), b = m.ball; open(m); m.noClock = true; for (const p of m.p) { p.x = p.ox = -20; p.z = p.oz = p.id - 11; }
    Object.assign(b, { ...o, ox: o.x, oz: o.z, y: 0, vy: 0, owner: -1, held: false, lastTeam: team, lastTouch: team * 11 + 5 }); m.events.length = 0;
    const seen: MatchEvent[] = []; for (let i = 0; i < 200 && !seen.some((e) => e.type === 'restart'); i++) { m.step([pad({}), null]); seen.push(...m.events.splice(0)); }
    expect(seen.filter((e) => e.type === 'whistle')).toEqual([{ type: 'whistle', kind: 'out' }]);
    expect(seen.find((e) => e.type === 'restart')).toMatchObject({ kind });
  }
});

describe('アドバンテージ', () => {
  const set = (x = 10, foe = 20) => {
    const m = open(mk(false, 2)), on = give(m, 10, x, 0), p = m.p[14]; p.x = p.ox = x - 1; p.z = p.oz = 0.5; on.vx = 6; on.face = 0;
    for (const q of m.p) if (q.team === 1 && q !== p && !m.isGK(q)) { q.x = q.ox = x + foe; q.z = q.oz = q.id - 16; }
    m.rng.next = () => 0.1; m.events.length = 0; // 黄色が出る目
    return { m, on, p };
  };
  const has = (m: Match, t: string) => m.events.some((e) => e.type === t);
  it('運び続けられるなら笛を吹かずに続け、カードは次に止まった時に出す', () => {
    const { m, on, p } = set(); m.foul(p, on, 0.4);
    expect(m.phase).toBe('play'); expect(m.ball.owner).toBe(on.id); expect(has(m, 'advantage')).toBe(true); expect(has(m, 'whistle')).toBe(false); expect(has(m, 'card')).toBe(false); expect(m.teams[1].stats.fouls).toBe(1);
    m.adv!.t = 1.8; m.watchAdv(); expect(m.adv).toBeNull(); expect(m.phase).toBe('play');
    m.stop({ type: 'throwin', team: 0, x: 0, z: HW, indirect: false, taker: -1 }, 1); expect(p.yellow).toBe(1); expect(has(m, 'card')).toBe(true);
  });
  it('すぐ相手に渡ったら、元の場所のフリーキックに戻す', () => {
    const { m, on, p } = set(); m.foul(p, on, 0.4); m.ball.owner = 16; m.watchAdv();
    expect(m.phase).toBe('dead'); expect(m.next).toMatchObject({ type: 'freekick', team: 0, x: 10 }); expect(m.adv).toBeNull(); expect(has(m, 'whistle')).toBe(true); expect(p.yellow).toBe(1);
  });
  it('近くに相手がいる時、エリア内、自陣の奥では流さない', () => {
    const a = set(10, 1.5); a.m.foul(a.p, a.on, 0.4); expect(a.m.phase).toBe('dead');
    const b = set(HL - 8); b.m.foul(b.p, b.on, 0.4); expect(b.m.next!.type).toBe('penalty');
    const c = set(-30); c.m.foul(c.p, c.on, 0.4); expect(c.m.phase).toBe('dead');
  });
  it('中断して再開しても、流している反則が残る', () => { const { m, on, p } = set(); m.foul(p, on, 0.4); const r = thaw(freeze(m)); expect(r.adv).toEqual(m.adv); expect(r.late).toEqual([p.id]); });
});

describe('スルーパス', () => {
  it('守備の裏の空いた場所へ出て、受け手は走り込んで受ける', () => {
    const m = open(mk(true, 3)), p = give(m, 6, 0, 0), q = m.p[10];
    for (const o of m.p) if (o !== p && o !== q) { const f = o.team === 1; o.x = o.ox = m.isGK(o) ? (f ? 50 : -50) : f ? 14 : -20; o.z = o.oz = f ? (o.id - 16.5) * 24 : (o.id - 5) * 6; }
    q.x = q.ox = 12; q.z = q.oz = 0; p.face = 0;
    m.startKick(p, { kind: 'through', c: 0.3, dx: 1, dz: 0, t: 0.01, target: q.id });
    let aim = 0, got = 0;
    for (let i = 0; i < 240 && !got; i++) { m.step([pad({}), null]); if (m.pass) aim = m.pass.x; if (m.ball.owner === q.id) got = q.x; }
    expect(aim).toBeGreaterThan(18); expect(got).toBeGreaterThan(17);
  });
});

describe('センタリングとキーパー', () => {
  const wing = (press: number, mx = 1, x = 40, face = 0) => {
    const m = open(mk(true, 4)); give(m, 7, x, 25); m.p[7].face = face; m.ctrl[0].cur = 7;
    Object.assign(m.p[10], { x: 42, ox: 42, z: 0, oz: 0 }); Object.assign(m.p[14], { x: 47, ox: 47, z: -8, oz: -8 }); Object.assign(m.p[15], { x: 47, ox: 47, z: 8, oz: 8 });
    let top = 0, long = false;
    for (let i = 0; i < 75; i++) { m.step([pad({ mx, pass: i < press }), null]); long ||= m.pass?.kind === 'long'; top = Math.max(top, m.ball.y); }
    return { top, long };
  };
  it('サイドでパスを長押しすると、浮いたセンタリングになる。軽く押す、後ろへ倒す、中盤ではふつうのパス', () => {
    const c = wing(24); expect(c.long).toBe(true); expect(c.top).toBeGreaterThan(2);
    expect(wing(24, 0, 40, Math.PI).long).toBe(true); // 後ろ向きに立っていても、倒していなければ上げる
    for (const r of [wing(5), wing(24, -1), wing(24, 1, 5)]) expect(r.long).toBe(false);
  });
  it('遠くからのシュートには、すぐ飛ばずに足で寄り、近づいてから飛ぶ', () => {
    for (let s = 1; s < 12; s++) {
      const m = open(mk(false, s)), k = m.p[m.teams[1].gk]; m.p.forEach((p) => { if (p.team === 1 && p !== k) p.x = -40; });
      Object.assign(k, { x: 50, ox: 50, z: 0, oz: 0 }); Object.assign(m.ball, { x: 24, ox: 24, z: 0, oz: 0, y: 0.5, vx: 27, vy: 5, vz: 2.8, owner: -1, shotBy: 10, lastTouch: 10, lastTeam: 0 });
      for (let i = 0; i < 90 && m.phase === 'play'; i++) { m.step([null, null]); if (k.st === 'dive') { expect(50 - m.ball.x).toBeLessThan(16); break; } if (i < 12) expect(Math.abs(k.vz)).toBeLessThan(1.5); }
    }
  });
  it('横に飛んで捕ったボールは手の先にあり、起きると胸の前へ来る', () => {
    const m = open(mk()), k = m.p[m.teams[1].gk]; Object.assign(k, { x: 50, ox: 50, z: 0, oz: 0, face: Math.PI, think: 9 });
    m.gain(k); m.ball.held = true; m.setState(k, 'dive', 1.05); k.t = 0.4; k.diveZ = 1; m.ball.y = 0.4;
    for (let i = 0; i < 20; i++) m.step([null, null]);
    expect(m.ball.y).toBeLessThan(0.6); expect(m.ball.z - k.z).toBeGreaterThan(0.9);
    for (let i = 0; i < 60; i++) m.step([null, null]);
    expect(m.ball.held).toBe(true); expect(m.ball.y).toBeGreaterThan(1.2); expect(Math.hypot(m.ball.x - k.x, m.ball.z - k.z)).toBeLessThan(0.6);
  });
});

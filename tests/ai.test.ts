import { expect, it } from 'vitest';
import { ALL } from '../src/data/teams/index.ts';
import { SKILL_NAMES } from '../src/settings.ts';
import { landing, stepBall } from '../src/sim/ball.ts';
import { Match, SKILLS } from '../src/sim/match.ts';

it('敵の強さは1〜5の5段階で、数字が大きいほど強い', () => {
  expect(SKILL_NAMES.map(([, n]) => n)).toEqual(['1', '2', '3', '4', '5']);
  const l = SKILL_NAMES.map(([k]) => SKILLS[k]);
  for (let i = 1; i < 5; i++) {
    for (const k of ['think', 'err', 'react', 'read'] as const) expect(l[i][k]).toBeLessThan(l[i - 1][k]);
    for (const k of ['speed', 'steal', 'cut'] as const) expect(l[i][k]).toBeGreaterThan(l[i - 1][k]);
  }
});
it('CPUは、自分のゴール前で何本も続けてパスを回さない', () => {
  let n = 0;
  for (const seed of [3, 4, 5, 6]) {
    const m = new Match({ teams: [ALL[seed], ALL[seed + 20]], halfMinutes: 3, humans: [false, false], seed }); let id = -1;
    for (let i = 0; i < 40000 && m.phase !== 'fulltime'; i++) {
      m.step([null, null]); m.events.length = 0; if (m.phase === 'halftime') m.nextHalf();
      if (m.phase === 'play' && m.pass && m.ball.kickId !== id) { id = m.ball.kickId; if (m.ball.x * m.dir[m.pass.team] < -34) n++; }
    }
  }
  expect(n / 4).toBeLessThan(26); // 前の版では平均で約34本だった
}, 60000);
it('浮き球の落下点の印は、飛んでいる間ほとんど動かない', () => {
  const m = new Match({ teams: [ALL[0], ALL[1]], halfMinutes: 3, humans: [false, false], seed: 1 }), b = m.ball;
  Object.assign(b, { owner: -1, x: -10, y: 0.5, z: 3, vx: 15, vy: 9, vz: -4, ax: 0, az: 3 });
  const a = landing(b)!; let far = 0;
  for (let i = 0; i < 200 && b.y > 0.1; i++) { const q = landing(b)!; far = Math.max(far, Math.hypot(q.x - a.x, q.z - a.z)); stepBall(b, 1 / 60); }
  expect(far).toBeLessThan(0.3); expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(0.6);
});
const none = { mx: 0, mz: 0, dash: false, pass: false, shoot: false, through: false, long: false };
it('ゴールキックは、長く押すほど遠くへ、最後は相手の陣地まで飛ぶ', () => {
  const far = (btn: 'long' | 'shoot', hold: number) => {
    const m = new Match({ teams: [ALL[2], ALL[11]], halfMinutes: 3, humans: [true, false], seed: 5 }), d = m.dir[0];
    m.setup({ type: 'goalkick', team: 0, x: -47 * d, z: 6, indirect: false, taker: m.teams[0].gk });
    for (let i = 0; i < 40; i++) m.step([none, null]);
    for (let i = 0; i < hold; i++) m.step([{ ...none, mx: d, [btn]: true }, null]);
    for (let i = 0; i < 60 && !(m.phase === 'play' && m.ball.owner < 0); i++) m.step([none, null]);
    return m.pass!.x * d + 47;
  };
  for (const btn of ['long', 'shoot'] as const) {
    const a = far(btn, 4), b = far(btn, 60);
    expect(a).toBeGreaterThan(28); expect(a).toBeLessThan(46); expect(b).toBeGreaterThan(58);
  }
});
it('CPUのゴールキックは、選手が並んで画面が切り替わる間を待ってから蹴る', () => {
  const m = new Match({ teams: [ALL[2], ALL[11]], halfMinutes: 3, humans: [false, false], seed: 5 });
  m.setup({ type: 'goalkick', team: 1, x: -47 * m.dir[1], z: 6, indirect: false, taker: m.teams[1].gk });
  let n = 0; while (m.phase === 'ready' && n < 600) { m.step([null, null]); n++; }
  expect(n).toBeGreaterThan(60); expect(n).toBeLessThan(150);
});

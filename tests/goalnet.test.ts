import * as THREE from 'three';
import { expect, it } from 'vitest';
import { Nets } from '../src/render/net.ts';
import { netDepth, newBall, stepBall } from '../src/sim/ball.ts';
import { GOAL_H, GOAL_HW, HL } from '../src/sim/const.ts';
import { Match } from '../src/sim/match.ts';
import { TEAMS } from '../src/data/teams/index.ts';

const shot = (vx: number, vy: number, y: number, z: number, fps = 60) => {
  const n = new Nets(new THREE.MeshBasicMaterial()), b = new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 3, humans: [false, false], seed: 1 }).ball;
  Object.assign(b, { x: 48, y, z, vx, vy, vz: 0 });
  const top = [0, 0, 0, 0]; let still = -1, t0 = performance.now(), cost = 0;
  for (let i = 0; i < fps * 8; i++) {
    for (let k = 0; k < 60 / fps; k++) stepBall(b, 1 / 60);
    t0 = performance.now(); n.update(1 / fps, b.x, b.y + 0.11, b.z); cost = Math.max(cost, performance.now() - t0);
    n.goals[1].forEach((p, j) => { for (const d of p.d) { expect(Number.isFinite(d)).toBe(true); top[j] = Math.max(top[j], Math.abs(d)); } });
    if (n.goals[1].some((p) => p.awake)) still = i / fps;
  }
  return { top: top.map((x) => +x.toFixed(2)), still, left: n.goals[0].some((p) => p.awake), cost };
};
const fly = (o: object, secs: number) => { const b = Object.assign(newBall(), o), out: [number, number, number, number][] = []; for (let i = 0; i < secs * 60; i++) { stepBall(b, 1 / 60); out.push([b.x, b.y, b.z, netDepth(b)]); } return out; };
it('入ったボールは網に食い込んで受け止められ、ゴールの中の足元に落ちて止まる', () => {
  for (const s of [1, -1]) for (const [vx, vy, y, z, vz] of [[30, 1, 0.4, 0, 0], [24, 3, 1.6, 2.6, 3], [16, 0, 0, -2, -4], [34, 5, 0.5, 0, 0], [8, 0, 0, 1, 0]]) {
    const l = fly({ x: s * 48, y, z, vx: s * vx, vy, vz }, 5), e = l[l.length - 1], deep = Math.max(...l.map((q) => q[3]));
    if (vx > 12) expect(deep).toBeGreaterThan(0.4);
    if (vx > 22) { expect(deep).toBeGreaterThan(1); expect(l.filter((q) => q[3] > 0.35).length).toBeGreaterThan(20); } // 深く突き刺さり、しばらく網に包まれる
    expect(deep).toBeLessThan(1.9);
    expect(Math.abs(e[0])).toBeGreaterThan(HL); expect(Math.abs(e[0])).toBeLessThan(HL + 3); expect(Math.abs(e[2])).toBeLessThan(GOAL_HW + 0.1); expect(e[1]).toBeLessThan(0.05);
    expect(Math.hypot(e[0] - l[l.length - 30][0], e[2] - l[l.length - 30][2])).toBeLessThan(0.3);
  }
});
it('枠を越えて裏へ落ちたボールや、横から来たボールは、ゴールの中へ入らない', () => {
  for (const o of [{ x: 48, y: 2.8, z: 0, vx: 18, vy: 2 }, { x: 52.9, y: 4, z: 1, vx: 0.5, vy: 0 }, { x: 53.5, y: 1, z: 8, vx: 0, vy: 1, vz: -14 }, { x: 57, y: 1, z: 0, vx: -12, vy: 1 }]) {
    const l = fly(o, 4); let last = l[0];
    for (const q of l) { expect(q[3]).toBe(0); expect(Math.abs(q[0]) > HL + 0.35 && Math.abs(q[0]) < HL + 0.8 && Math.abs(q[2]) < GOAL_HW - 0.1 && q[1] < GOAL_H - 0.1).toBe(false); expect(Math.hypot(q[0] - last[0], q[1] - last[1], q[2] - last[2])).toBeLessThan(0.8); last = q; }
  }
});
it('強いシュートほどゴールネットが大きくふくらみ、しばらく揺れて止まる', () => {
  const a = shot(26, 1, 0.4, 0), b = shot(9, 1, 0.3, 1), c = shot(24, 2, 1.7, 2.5), d = shot(26, 1, 0.4, 0, 30);
  for (const r of [a, c, d]) { expect(r.top[0]).toBeGreaterThan(0.9); expect(r.still).toBeGreaterThan(1.2); expect(r.still).toBeLessThan(6); expect(r.left).toBe(false); }
  expect(b.top[0]).toBeLessThan(a.top[0]);
  expect(shot(5, 0, 5, 20).top.every((x) => x === 0)).toBe(true); // 枠の外では揺れない
});
it('速いシュートほど、網の端まで大きく揺れ、長く続く', () => {
  const run = (v: number) => {
    const n = new Nets(new THREE.MeshBasicMaterial()), b = Object.assign(newBall(), { x: 48, y: 1, z: 0, vx: v, vy: 30 / v }), p = n.goals[1][0], w = p.nu + 1; let far = 0, still = 0;
    for (let i = 0; i < 540; i++) { stepBall(b, 1 / 60); n.update(1 / 60, b.x, b.y + 0.11, b.z); far = Math.max(far, Math.abs(p.d[5 * w + 4])); if (n.goals[1].some((q) => q.awake)) still = i; }
    return [far, still / 60];
  };
  const l = [8, 16, 24, 32].map(run);
  for (let i = 1; i < l.length; i++) { expect(l[i][0]).toBeGreaterThan(l[i - 1][0] * 1.4); expect(l[i][1]).toBeGreaterThan(l[i - 1][1]); }
  expect(l[3][1]).toBeLessThan(8.5);
});

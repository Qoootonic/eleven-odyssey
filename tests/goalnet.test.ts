import * as THREE from 'three';
import { expect, it } from 'vitest';
import { Nets } from '../src/render/net.ts';
import { stepBall } from '../src/sim/ball.ts';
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
it('強いシュートほどゴールネットが大きくふくらみ、しばらく揺れて止まる', () => {
  const a = shot(26, 1, 0.4, 0), b = shot(9, 1, 0.3, 1), c = shot(24, 2, 1.7, 2.5), d = shot(26, 1, 0.4, 0, 30);
  for (const r of [a, c, d]) { expect(r.top[0]).toBeGreaterThan(0.45); expect(r.still).toBeGreaterThan(1.2); expect(r.still).toBeLessThan(6); expect(r.left).toBe(false); }
  expect(b.top[0]).toBeLessThan(a.top[0]);
  expect(shot(5, 0, 5, 20).top.every((x) => x === 0)).toBe(true); // 枠の外では揺れない
});

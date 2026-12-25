import { GOAL_H, GOAL_HW, GRAV, HL, ROLL } from './const.ts';
import type { Ball } from './types.ts';
import { clamp, hyp } from './util.ts';

export const newBall = (): Ball => ({
  x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, az: 0, ox: 0, oy: 0, oz: 0,
  owner: -1, held: false, kickId: 1, lastTouch: -1, lastTeam: 0, shotBy: -1, head: -1, headT: 0, roll: ROLL, sup: 0,
});

type Kin = Pick<Ball, 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' | 'ax' | 'az' | 'roll'>;

export function integrate(b: Kin, dt: number) {
  if (b.y > 0 || b.vy > 0) {
    b.vx += b.ax * dt; b.vz += b.az * dt;
    b.vy -= GRAV * dt;
    b.y += b.vy * dt;
    if (b.y <= 0) {
      b.y = 0; b.ax = b.az = 0;
      if (b.vy < -2) { b.vy *= -0.5; b.vx *= 0.8; b.vz *= 0.8; } else b.vy = 0;
    }
  } else {
    const v = hyp(b.vx, b.vz);
    if (v > 0) {
      const k = Math.max(0, v - b.roll * dt) / v;
      b.vx *= k; b.vz *= k;
    }
  }
  b.x += b.vx * dt; b.z += b.vz * dt;
}

/** 1ステップ進める。ポストに当たったら true */
export function stepBall(b: Ball, dt: number): boolean {
  let hit = false;
  const n = 4, h = dt / n;
  for (let i = 0; i < n; i++) {
    const wasIn = Math.abs(b.x) > HL && Math.abs(b.z) < GOAL_HW && b.y < GOAL_H;
    integrate(b, h);
    const s = Math.sign(b.x);
    if (wasIn) { // ネットの中
      if (Math.abs(b.x) < HL) b.x = s * HL + s * 0.01;
      if (Math.abs(b.x) > HL + 1.9) { b.x = s * (HL + 1.9); b.vx *= -0.05; b.vz *= 0.4; b.vy *= 0.5; } // 網が勢いを受け止め、足元へ落とす
      if (b.vx * s < 0) b.vx *= 1 - 2.2 * h; // 中で転がるボールは、外まで戻る前に止まる
      if (Math.abs(b.z) > GOAL_HW - 0.12) { b.z = clamp(b.z, -GOAL_HW + 0.12, GOAL_HW - 0.12); b.vz *= -0.15; }
      if (b.y > GOAL_H - 0.12) { b.y = GOAL_H - 0.12; b.vy = -Math.abs(b.vy) * 0.2; }
      continue;
    }
    const dx = b.x - s * HL, R = 0.2;
    if (Math.abs(dx) > 0.3) continue;
    for (const pz of [-GOAL_HW, GOAL_HW]) {
      const dz = b.z - pz, d = hyp(dx, dz);
      if (d < R && b.y < GOAL_H + 0.1) bounce(b, dx / (d || 1), dz / (d || 1), 0, R - d), (hit = true);
    }
    const dy = b.y + 0.11 - GOAL_H, d = hyp(dx, dy);
    if (d < R && Math.abs(b.z) < GOAL_HW) bounce(b, dx / (d || 1), 0, dy / (d || 1), R - d), (hit = true);
  }
  return hit;
}
function bounce(b: Ball, nx: number, nz: number, ny: number, push: number) {
  const vn = b.vx * nx + b.vz * nz + b.vy * ny;
  b.x += nx * push; b.z += nz * push; b.y = Math.max(0, b.y + ny * push);
  if (vn >= 0) return;
  b.vx -= 1.6 * vn * nx; b.vz -= 1.6 * vn * nz; b.vy -= 1.6 * vn * ny;
  b.ax = b.az = 0;
}

export const PATH_DT = 0.1;
export interface PathPt { x: number; y: number; z: number }
/** フリーのボールのこの先の軌道 */
export function predict(b: Ball, secs = 3.6): PathPt[] {
  const c: Kin = { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, ax: b.ax, az: b.az, roll: b.roll };
  const out: PathPt[] = [{ x: c.x, y: c.y, z: c.z }];
  for (let t = 0; t < secs; t += PATH_DT) {
    integrate(c, PATH_DT / 3); integrate(c, PATH_DT / 3); integrate(c, PATH_DT / 3);
    out.push({ x: c.x, y: c.y, z: c.z });
  }
  return out;
}

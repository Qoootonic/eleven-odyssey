import { DT, GOAL_H, GOAL_HW, GRAV, HL, NET_DEEP, NET_TOP, ROLL } from './const.ts';
import type { Ball } from './types.ts';
import { clamp, hyp } from './util.ts';

export const newBall = (): Ball => ({
  x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, az: 0, ox: 0, oy: 0, oz: 0,
  owner: -1, held: false, kickId: 1, lastTouch: -1, lastTeam: 0, shotBy: -1, head: -1, headT: 0, roll: ROLL, sup: 0, net: false,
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

/** ネットの形：奥の網は斜めで、上ほど手前にある。値は render/net.ts の見た目と合わせる */
const DEEP = NET_DEEP, SLOPE = (NET_DEEP - NET_TOP) / (GOAL_H + 0.06);
/** ゴールの中のボールが、奥・天井・横の網をどれだけ押し込んでいるか(m)。触れていなければ 0 */
export function netDepth(b: Pick<Ball, 'x' | 'y' | 'z' | 'net'>) {
  return b.net ? Math.max(0, Math.abs(b.x) + 0.11 - HL - DEEP + SLOPE * b.y, b.y + 0.22 - GOAL_H, Math.abs(b.z) + 0.11 - GOAL_HW) : 0;
}
/** 網が受け止める。v は外向きの速さ。はじめはたるみの分だけやわらかく伸び、深いほど強く引く。戻りは勢いを吸ってゆっくり返す */
const caught = (v: number, d: number, h: number, k = 15) => (d <= 0 ? v : v - h * (k * d + 48 * d * d * d + (v > 0 ? 5 : 62) * v));

/** 1ステップ進める。ポストに当たったら true */
export function stepBall(b: Ball, dt: number): boolean {
  let hit = false;
  const n = 4, h = dt / n;
  for (let i = 0; i < n; i++) {
    const before = Math.abs(b.x);
    integrate(b, h);
    const s = Math.sign(b.x), x = Math.abs(b.x), inBox = Math.abs(b.z) < GOAL_HW && b.y < GOAL_H;
    if (x < HL - 0.3) b.net = false;
    else if (!b.net && before <= HL && x > HL && inBox) b.net = true; // 前から入った時だけ、網の中とみなす
    if (b.net) {
      if (x < HL) b.x = s * HL + s * 0.01;
      const back = x + 0.11 - HL - DEEP + SLOPE * b.y, top = b.y + 0.22 - GOAL_H, side = Math.abs(b.z) + 0.11 - GOAL_HW, sz = Math.sign(b.z);
      const vx = b.vx * s, nx = caught(vx, back, h, 15 + 50 * Math.max(0, 1 - b.y / 0.6)); // すそは地面に留めてあるので少し固い
      b.vx = nx * s; if (back > 0 && b.y > 0) b.vy = Math.max(Math.min(b.vy, -1.5), b.vy + (nx - vx) * 0.05); // 斜めの網なので、下へも落とされる
      b.vy = caught(b.vy, top, h); b.vz = caught(b.vz * sz, side, h) * sz;
      if (back > 0 || top > 0 || side > 0) { const k = 1 - 7 * h; b.ax = b.az = 0; if (back > 0) b.vz *= k; else b.vx *= k; b.vy *= k; } // 網目にこすれる
      else if (b.vx * s < 0) b.vx *= 1 - 2.2 * h; // 中で転がるボールは、外まで戻る前に止まる
      continue;
    }
    if (x > HL && inBox) { // 外から網に当たったら、いちばん近い面の外へやわらかく返す
      const back = HL + DEEP - SLOPE * b.y - x, top = GOAL_H - b.y, side = GOAL_HW - Math.abs(b.z), sz = Math.sign(b.z);
      if (back > 0) {
        if (top <= back && top <= side) { b.y = GOAL_H; b.vy = Math.abs(b.vy) * 0.15; b.vx = b.vx * 0.8 + s * 0.4; }
        else if (side < back) { b.z = sz * GOAL_HW; b.vz = sz * Math.abs(b.vz) * 0.15; b.vx *= 0.8; }
        else { b.x += s * back; b.vx = s * Math.abs(b.vx) * 0.15; b.vz *= 0.8; }
      }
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

/** 浮き球が次に地面へ着く所。刻みの間も補って、毎回同じ所を返す */
export function landing(b: Ball): { x: number; z: number } | null {
  const c: Kin = { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, ax: b.ax, az: b.az, roll: b.roll };
  for (let i = 0; i < 240; i++) {
    const { x, y, z } = c; integrate(c, DT);
    if (c.y <= 0.02 || (y < 0.3 && c.vy > 0 && i > 3)) { const u = y > c.y ? clamp(y / (y - c.y), 0, 1) : 0; return { x: x + (c.x - x) * u, z: z + (c.z - z) * u }; }
  }
  return null;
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

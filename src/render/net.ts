import * as THREE from 'three';
import { GOAL_H, GOAL_HW, HL } from '../sim/const.ts';

type P3 = [number, number, number];
const H = 1 / 120, CELL = 0.3, WAVE = 6, STIFF = 34, DAMP = 1.8, MAX = 1.15;

/** ネット1面。格子の点を面の外向きにだけ動かし、波のように揺らす。ふちは枠に留める */
export class NetPanel {
  mesh: THREE.Mesh;
  /** 外へのずれ(m)と、その速さ */
  d: Float32Array; v: Float32Array;
  readonly nu: number; readonly nv: number;
  awake = false;
  private base: Float32Array;
  private n: THREE.Vector3;
  constructor(c: [P3, P3, P3, P3], ru: number, rv: number, mat: THREE.Material, inside: THREE.Vector3) {
    const [A, B, C, D] = c.map((p) => new THREE.Vector3(...p));
    const nu = this.nu = Math.max(3, Math.round(A.distanceTo(B) / CELL)), nv = this.nv = Math.max(3, Math.round(A.distanceTo(D) / CELL)), k = (nu + 1) * (nv + 1);
    this.d = new Float32Array(k); this.v = new Float32Array(k); this.base = new Float32Array(k * 3);
    const uv = new Float32Array(k * 2), idx: number[] = [], p = new THREE.Vector3(), q = new THREE.Vector3();
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const o = j * (nu + 1) + i;
      p.lerpVectors(A, B, i / nu).lerp(q.lerpVectors(D, C, i / nu), j / nv).toArray(this.base, o * 3);
      uv[o * 2] = (i / nu) * ru; uv[o * 2 + 1] = (j / nv) * rv;
      if (i < nu && j < nv) idx.push(o, o + 1, o + nu + 2, o, o + nu + 2, o + nu + 1);
    }
    this.n = B.clone().sub(A).cross(D.clone().sub(A)).normalize();
    if (this.n.dot(inside.clone().sub(A)) > 0) this.n.negate();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.base.slice(), 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false;
  }
  private each(f: (o: number, x: number, y: number, z: number) => void) {
    const w = this.nu + 1, b = this.base;
    for (let j = 1; j < this.nv; j++) for (let i = 1; i < this.nu; i++) { const o = j * w + i; f(o, b[o * 3], b[o * 3 + 1], b[o * 3 + 2]); }
  }
  /** (x,y,z) のあたりを、外向きの速さ s で突く。size は広がり(m) */
  hit(x: number, y: number, z: number, s: number, size: number) {
    this.awake = true;
    this.each((o, a, b, c) => { this.v[o] += s * Math.exp(-((a - x) ** 2 + (b - y) ** 2 + (c - z) ** 2) / (2 * size * size)); });
  }
  /** ボールが面より外へ出ていれば、その分だけ網を押し出す */
  push(x: number, y: number, z: number) {
    const b = this.base, n = this.n, out = (x - b[0]) * n.x + (y - b[1]) * n.y + (z - b[2]) * n.z + 0.13;
    if (out <= 0 || out > 1.5) return;
    this.each((o, a, e, c) => {
      const dx = x - a, dy = y - e, dz = z - c, r2 = dx * dx + dy * dy + dz * dz - (out - 0.13) ** 2, q = Math.min(MAX, out) * Math.exp(-Math.max(0, r2) / 0.55);
      if (q > 0.02 && q > this.d[o]) { this.d[o] = q; this.awake = true; if (this.v[o] < 0) this.v[o] = 0; }
    });
  }
  step() {
    const w = this.nu + 1, { d, v } = this, c = (WAVE * WAVE) / (CELL * CELL);
    this.each((o) => { v[o] += ((d[o - 1] + d[o + 1] + d[o - w] + d[o + w] - 4 * d[o]) * c - STIFF * d[o] - DAMP * v[o]) * H; });
    this.each((o) => { d[o] = Math.max(-MAX, Math.min(MAX, d[o] + v[o] * H)); });
  }
  /** 形を画面へ送る。ほぼ止まったら眠らせて、次に当たるまで計算しない */
  flush() {
    let e = 0; const p = this.mesh.geometry.attributes.position as THREE.BufferAttribute, a = p.array as Float32Array, b = this.base, n = this.n;
    this.each((o) => { e = Math.max(e, Math.abs(this.d[o]), Math.abs(this.v[o]) * 0.1); });
    if (e < 0.004) { this.d.fill(0); this.v.fill(0); this.awake = false; }
    this.each((o) => { const k = this.d[o]; a[o * 3] = b[o * 3] + n.x * k; a[o * 3 + 1] = b[o * 3 + 1] + n.y * k; a[o * 3 + 2] = b[o * 3 + 2] + n.z * k; });
    p.needsUpdate = true;
  }
}

/** 両ゴールのネット。試合の計算には触れず、ボールの動きだけを見て揺らす */
export class Nets {
  group = new THREE.Group();
  /** [左, 右] それぞれ 奥・天井・手前と奥の横 */
  goals: NetPanel[][];
  private last: P3 | null = null;
  private vel: P3 = [0, 0, 0];
  private rest = 0;
  constructor(mat: THREE.Material) {
    this.goals = [-1, 1].map((s) => {
      const x = s * HL, X = s * (HL + 2.1), T = s * (HL + 0.9), h = GOAL_H + 0.06, Z = GOAL_HW + 0.06, mid = new THREE.Vector3(s * (HL + 0.7), 1, 0);
      const l = [
        new NetPanel([[X, 0, -Z], [X, 0, Z], [T, h, Z], [T, h, -Z]], 28, 10, mat, mid),
        new NetPanel([[x, h, -Z], [x, h, Z], [T, h, Z], [T, h, -Z]], 28, 4, mat, mid),
        ...[-Z, Z].map((z) => new NetPanel([[x, 0, z], [X, 0, z], [T, h, z], [x, h, z]], 8, 9, mat, mid)),
      ];
      l.forEach((p) => this.group.add(p.mesh));
      return l;
    });
  }
  /** dt は画面の中で経った時間。cut は場面の切り替わり */
  update(dt: number, x: number, y: number, z: number, cut = false) {
    const o = this.last, v = this.vel;
    this.last = [x, y, z];
    if (dt <= 0) return;
    if (cut || !o || Math.hypot(x - o[0], y - o[1], z - o[2]) > 60 * dt + 0.5) { this.vel = [0, 0, 0]; return; }
    const now: P3 = [(x - o[0]) / dt, (y - o[1]) / dt, (z - o[2]) / dt], s = Math.sign(x), g = this.goals[s > 0 ? 1 : 0];
    const inside = Math.abs(x) > HL && Math.abs(x) < HL + 2.6 && Math.abs(z) < GOAL_HW + 0.4 && y < GOAL_H + 0.4;
    if (inside) {
      const stop = (i: number, side: number) => Math.max(0, v[i] * side - Math.max(0, now[i] * side)); // 急に失った、外向きの速さ
      const hx = Math.abs(x) > HL + 1.2 ? stop(0, s) : 0, hy = y > GOAL_H - 0.5 ? stop(1, 1) : 0, sz = Math.sign(z), hz = Math.abs(z) > GOAL_HW - 0.6 ? stop(2, sz) : 0;
      const all = Math.hypot(hx, hy, hz);
      if (hx > 3) g[0].hit(x, y, z, Math.min(30, hx) * 0.62, 0.62);
      if (hy > 3) g[1].hit(x, y, z, Math.min(30, hy) * 0.5, 0.5);
      if (hz > 3) g[sz > 0 ? 3 : 2].hit(x, y, z, Math.min(30, hz) * 0.55, 0.55);
      if (all > 3) for (const p of g) p.hit(x, y, z, Math.min(30, all) * 0.07, 2.4); // つながった網全体へ伝わる震え
      for (const p of g) p.push(x, y, z);
    }
    this.vel = now;
    this.rest = Math.min(0.1, this.rest + dt);
    const l = this.goals.flat().filter((p) => p.awake);
    while (this.rest >= H) { this.rest -= H; for (const p of l) p.step(); if (inside) for (const p of g) p.push(x, y, z); }
    for (const p of l) p.flush();
  }
}

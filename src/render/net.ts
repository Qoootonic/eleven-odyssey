import * as THREE from 'three';
import { GOAL_H, GOAL_HW, HL, NET_DEEP, NET_TOP } from '../sim/const.ts';

type P3 = [number, number, number];
const H = 1 / 120, CELL = 0.24, WAVE = 3, STIFF = 4, MAX = 2.8;
/** 網の太さと目の粗さを足した、見た目のボールの半径(m) */
const WRAP = 0.32;
/** 奥・天井・左右の面。外向きの単位ベクトルと、面の上の1点 */
interface Face { n: P3; o: P3 }

/** ゴール1つ分の網。奥・天井・左右を継ぎ目でつないだ1枚の布として、格子の点を3方向に動かす。留めてあるのはゴールの枠だけ */
export class Net {
  mesh: THREE.Mesh;
  /** 点ごとのずれ(m)と速さ。x,y,z の順 */
  d: Float32Array; v: Float32Array;
  awake = false;
  /** 揺れの収まりやすさ。強いシュートほど小さくして、長く揺らす */
  damp = 2;
  /** 揺れていない時の形（たるみ込み） */
  rest: Float32Array;
  private base: Float32Array;
  private out: Float32Array;
  /** 枠に近いほど動きにくい（0〜1） */
  private free: Float32Array;
  private near: number[][];
  private foot: number[];
  /** ボールがもたれたまま止まっている */
  lean = false; long = false;
  /** 最後に当たった強さ（0〜1）。強いほど長く揺れる */
  hard = 0;
  /** 描く頂点が、どの点にあたるか */
  private at: number[] = [];
  readonly faces: Face[];
  constructor(s: number, mat: THREE.Material) {
    const x = s * HL, X = s * (HL + NET_DEEP), T = s * (HL + NET_TOP), h = GOAL_H + 0.06, Z = GOAL_HW + 0.06, mid = new THREE.Vector3(s * (HL + 0.7), 1, 0);
    const cu = Math.round((2 * Z) / CELL), cx = Math.round(NET_DEEP / CELL), cy = Math.round(h / CELL);
    // [四隅, 横と縦の目の数, 模様の繰り返し, たるみ, すそがあるか]
    const parts: [P3[], number, number, number, number, number, boolean][] = [
      [[[X, 0, -Z], [X, 0, Z], [T, h, Z], [T, h, -Z]], cu, cy, 28, 10, 0.22, true],
      [[[x, h, -Z], [x, h, Z], [T, h, Z], [T, h, -Z]], cu, cx, 28, 8, -0.22, false],
      ...[-Z, Z].map((z): [P3[], number, number, number, number, number, boolean] => [[[x, 0, z], [X, 0, z], [T, h, z], [x, h, z]], cx, cy, 9, 9, 0.12, true]),
    ];
    const ids = new Map<string, number>(), base: number[] = [], rest: number[] = [], out: number[] = [], near: Set<number>[] = [], uv: number[] = [], idx: number[] = [], p = new THREE.Vector3(), q = new THREE.Vector3();
    this.faces = parts.map(([c, nu, nv, ru, rv, slack]) => {
      const [A, B, C, D] = c.map((k) => new THREE.Vector3(...k)), n = B.clone().sub(A).cross(D.clone().sub(A)).normalize(), first = this.at.length;
      if (n.dot(mid.clone().sub(A)) > 0) n.negate();
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        p.lerpVectors(A, B, i / nu).lerp(q.lerpVectors(D, C, i / nu), j / nv);
        const key = p.toArray().map((k) => Math.round(k * 200)).join(); // 継ぎ目の点は、隣の面と同じ点にする
        let o = ids.get(key);
        if (o === undefined) { o = near.length; ids.set(key, o); base.push(p.x, p.y, p.z); rest.push(p.x, p.y, p.z); out.push(0, 0, 0); near.push(new Set()); }
        const sag = slack * Math.sin((Math.PI * i) / nu) ** 0.6 * Math.sin((Math.PI * j) / nv);
        n.toArray().forEach((k, a) => { rest[o! * 3 + a] += k * sag; out[o! * 3 + a] += k; });
        this.at.push(o); uv.push((i / nu) * ru, (j / nv) * rv);
        const w = nu + 1, e = first + j * w + i;
        if (i) { near[o].add(this.at[e - 1]); near[this.at[e - 1]].add(o); }
        if (j) { near[o].add(this.at[e - w]); near[this.at[e - w]].add(o); }
        if (i < nu && j < nv) idx.push(e, e + 1, e + nu + 2, e, e + nu + 2, e + nu + 1);
      }
      return { n: n.toArray() as P3, o: c[0] };
    });
    this.base = new Float32Array(base); this.rest = new Float32Array(rest); this.d = new Float32Array(base.length); this.v = new Float32Array(base.length);
    this.near = near.map((l) => [...l]); this.foot = near.flatMap((_, o) => (base[o * 3 + 1] < 0.01 ? [o * 3 + 1] : []));
    this.free = new Float32Array(near.map((_, o) => { const e = Math.abs(base[o * 3] - x); return e < 0.01 ? 0 : Math.min(1, e / (CELL * 1.4)); }));
    this.out = new Float32Array(out); for (let o = 0; o < near.length; o++) { const l = Math.hypot(out[o * 3], out[o * 3 + 1], out[o * 3 + 2]) || 1; for (let a = 0; a < 3; a++) this.out[o * 3 + a] /= l; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.at.length * 3), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false;
    this.flush();
  }
  /** (x,y,z) のあたりを、向き dir へ速さ e で突く。まわりの網にも外向きの震えが広がる */
  hit(x: number, y: number, z: number, dir: P3, e: number, size: number) {
    this.awake = true;
    const { base: b, v, out } = this;
    for (let o = 0; o < this.near.length; o++) {
      const r2 = (b[o * 3] - x) ** 2 + (b[o * 3 + 1] - y) ** 2 + (b[o * 3 + 2] - z) ** 2, k = e * this.free[o], a = k * Math.exp(-r2 / (2 * size * size)), w = k * 0.45 * Math.exp(-r2 / (2 * (size + 0.7) ** 2));
      for (let c = 0; c < 3; c++) v[o * 3 + c] += dir[c] * a + out[o * 3 + c] * w;
    }
  }
  /** 面からどれだけ外へ出ているか。奥・天井・左右の順 */
  depth(x: number, y: number, z: number) { return this.faces.map(({ n, o }) => (x - o[0]) * n[0] + (y - o[1]) * n[1] + (z - o[2]) * n[2] + WRAP); }
  /** 中のボールが面より外へ出ていれば、その分だけ網を押し出す。角では、はみ出した面の向きを合わせた斜めへ押す。返すのは押した量と向き */
  push(x: number, y: number, z: number): { l: number; dir: P3 } {
    const P: P3 = [0, 0, 0], c: P3 = [x, y, z];
    this.depth(x, y, z).forEach((q, i) => { if (q > 0) { const n = this.faces[i].n; for (let a = 0; a < 3; a++) { P[a] += n[a] * q; c[a] += n[a] * (WRAP - q); } } });
    if (y < 0.45) { P[1] = Math.min(0, P[1]); c[1] = y; } // 地面の近くでは、真横へ押す
    const l = Math.hypot(...P);
    if (l < 1e-4) return { l: 0, dir: [0, 0, 0] };
    const u = P.map((k) => k / l) as P3, { base: b, rest, d, v } = this, top = Math.min(MAX, l), k1 = 0.1 + 0.28 * Math.max(0, l - 0.3), k2 = 0.95 + 0.45 * l;
    for (let o = 0; o < this.near.length; o++) {
      if (!this.free[o]) continue;
      const i = o * 3, l2 = Math.max(0, (b[i] - c[0]) ** 2 + (b[i + 1] - c[1]) ** 2 + (b[i + 2] - c[2]) ** 2 - 0.16);
      const want = top * (0.5 * Math.exp(-l2 / k1) + 0.5 * Math.exp(-Math.sqrt(l2) / k2)) * this.free[o]; // ボールの形に突き刺さり、まわりは広くテントのように引っぱられる
      const now = (rest[i] - b[i] + d[i]) * u[0] + (rest[i + 1] - b[i + 1] + d[i + 1]) * u[1] + (rest[i + 2] - b[i + 2] + d[i + 2]) * u[2], add = want - now;
      const w = (want / top) ** 2;
      if (want < 0.02 || (add <= 0 && w < 0.3)) continue;
      if (add > 0.01) this.awake = true;
      const back = Math.min(0, v[i] * u[0] + v[i + 1] * u[1] + v[i + 2] * u[2]);
      for (let a = 0; a < 3; a++) {
        if (add > 0) d[i + a] += u[a] * add;
        d[i + a] += ((add > 0 ? u[a] * want : u[a] * now) - (rest[i + a] - b[i + a]) - d[i + a]) * w; // 前に別の向きへ引かれた横ずれを消して、球に沿わせる
        v[i + a] = (v[i + a] - u[a] * back) * (1 - w);
      }
    }
    this.hem();
    return { l, dir: u };
  }
  /** すそは地面から浮かせない */
  private hem() { for (const i of this.foot) this.d[i] = this.v[i] = 0; }
  step() {
    const { d, v, near, free } = this, c = (WAVE * WAVE) / (CELL * CELL);
    for (let o = 0; o < near.length; o++) {
      if (!free[o]) continue;
      const l = near[o], k = (4 / l.length) * c;
      for (let a = o * 3; a < o * 3 + 3; a++) { let s = 0; for (const q of l) s += d[q * 3 + (a % 3)] - d[a]; v[a] += (s * k - STIFF * d[a] - this.damp * v[a]) * H; }
    }
    for (let a = 0; a < d.length; a++) d[a] = Math.max(-MAX, Math.min(MAX, d[a] + v[a] * H));
    this.hem();
  }
  /** 形を画面へ送る。ほぼ止まったら眠らせて、次に当たるまで計算しない */
  flush() {
    let e = 0, q = 0; const { d, v, rest, at } = this, p = this.mesh.geometry.attributes.position as THREE.BufferAttribute, a = p.array as Float32Array;
    for (let i = 0; i < d.length; i++) e = Math.max(e, Math.abs(d[i]), Math.abs(v[i]) * 0.1), q = Math.max(q, Math.abs(v[i]));
    if (e < 0.004) { d.fill(0); v.fill(0); this.awake = false; } else if (this.lean && (q < 0.3 || this.long)) { v.fill(0); this.awake = false; } // もたれた形のまま眠る
    for (let i = 0; i < at.length; i++) { const o = at[i] * 3; a[i * 3] = rest[o] + d[o]; a[i * 3 + 1] = Math.max(0.01, rest[o + 1] + d[o + 1]); a[i * 3 + 2] = rest[o + 2] + d[o + 2]; }
    p.needsUpdate = true;
  }
}

/** 両ゴールのネット。試合の計算には触れず、ボールの動きだけを見て揺らす */
export class Nets {
  group = new THREE.Group();
  /** [左, 右] */
  goals: Net[];
  private last: P3 | null = null;
  private rest = 0;
  private lazy = 0;
  private touch = 0;
  /** 前から入って、網の中にあるか */
  private in = false;
  constructor(mat: THREE.Material) { this.goals = [-1, 1].map((s) => new Net(s, mat)); this.goals.forEach((g) => this.group.add(g.mesh)); }
  /** dt は画面の中で経った時間。cut は場面の切り替わり */
  update(dt: number, x: number, y: number, z: number, cut = false) {
    const o = this.last, ax = Math.abs(x);
    this.last = [x, y, z];
    if (dt <= 0) return;
    if (cut || !o || Math.hypot(x - o[0], y - o[1], z - o[2]) > 60 * dt + 0.5) { this.in = ax > HL && ax < HL + NET_DEEP && Math.abs(z) < GOAL_HW && y < GOAL_H; for (const p of this.goals) if (p.lean) { p.lean = false; p.awake = true; } return; }
    const sp = Math.hypot(x - o[0], y - o[1], z - o[2]) / dt, g = this.goals[x > 0 ? 1 : 0], was = Math.abs(o[0]);
    if (ax < HL - 0.3 || ax > HL + NET_DEEP + 3) this.in = false;
    else if (!this.in && was <= HL && ax > HL) { const k = (HL - was) / (ax - was); this.in = Math.abs(o[2] + (z - o[2]) * k) < GOAL_HW + 0.05 && o[1] + (y - o[1]) * k < GOAL_H + 0.05; }
    this.lazy = sp > 0.25 ? 0 : this.lazy + dt;
    this.touch -= dt;
    const f = Math.min(1, sp / 36), e = f * f, held = this.in, lean = held && this.lazy > 0.4;
    for (const p of this.goals) { const on = lean && p === g; if (p.lean && !on) p.awake = true; p.lean = on; p.long = this.lazy > 1.6 + 4 * p.hard; if (on && this.lazy > 0.8 + 4 * p.hard) p.damp = 9; } // もたれているだけなら、形はそのままで揺れを収める
    if (held && (!lean || g.awake)) {
      const { l, dir } = g.push(x, y, z);
      if (l > 0.02) { // 触れた瞬間、つながった網全体へ震えが走る。勢い（速さの2乗）に合わせて、大きさ・広がり・続く長さを変える
        if (this.touch <= 0 && sp > 3) { g.damp = 2.6 - 1.8 * f; g.hard = f; g.hit(x, y, z, dir, 8 * e, 0.8 + 1.4 * f); }
        this.touch = 0.25;
      }
    } else if (!held && ax > HL && sp > 3 && this.touch <= 0) { // 外から当たった時は、内へ小さく揺らす
      const q = g.depth(x, y, z).map((k) => k - WRAP), m = Math.max(...q);
      if (m > -0.3 && m < 0.35) { const n = g.faces[q.indexOf(m)].n; g.damp = 3 - 2 * f; g.hit(x, y, z, n.map((k) => -k) as P3, 4 * e, 0.8); this.touch = 0.25; }
    }
    this.rest = Math.min(0.1, this.rest + dt);
    const l = this.goals.filter((p) => p.awake);
    while (this.rest >= H) { this.rest -= H; for (const p of l) p.step(); if (held && g.awake) g.push(x, y, z); }
    for (const p of l) p.flush();
  }
}

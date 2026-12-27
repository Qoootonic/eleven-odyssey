import * as THREE from 'three';
import { GOAL_H, GOAL_HW, HL, NET_DEEP, NET_TOP } from '../sim/const.ts';

type P3 = [number, number, number];
const H = 1 / 120, CELL = 0.24, WAVE = 3.5, STIFF = 7, MAX = 2.3;
/** 網の太さと目の粗さを足した、見た目のボールの半径(m) */
const WRAP = 0.26;

/** ネット1面。格子の点を面の外向きにだけ動かし、波のように揺らす。ふちは枠に留める */
export class NetPanel {
  mesh: THREE.Mesh;
  /** 外へのずれ(m)と、その速さ */
  d: Float32Array; v: Float32Array;
  readonly nu: number; readonly nv: number;
  awake = false;
  /** 揺れの収まりやすさ。強いシュートほど小さくして、長く揺らす */
  damp = 2;
  /** 自分の重みでたるんでいる分(m)。外向きがプラス */
  private sag: Float32Array;
  /** 下のふち（j=0）が留められておらず、引っぱられて動くか */
  private hem: boolean;
  private eu: THREE.Vector3; private ev: THREE.Vector3;
  private base: Float32Array;
  private n: THREE.Vector3;
  constructor(c: [P3, P3, P3, P3], ru: number, rv: number, mat: THREE.Material, inside: THREE.Vector3, slack = 0, hem = false) {
    this.hem = hem;
    const [A, B, C, D] = c.map((p) => new THREE.Vector3(...p));
    const nu = this.nu = Math.max(3, Math.round(A.distanceTo(B) / CELL)), nv = this.nv = Math.max(3, Math.round(A.distanceTo(D) / CELL)), k = (nu + 1) * (nv + 1);
    this.d = new Float32Array(k); this.v = new Float32Array(k); this.base = new Float32Array(k * 3); this.sag = new Float32Array(k);
    const uv = new Float32Array(k * 2), idx: number[] = [], p = new THREE.Vector3(), q = new THREE.Vector3();
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const o = j * (nu + 1) + i;
      p.lerpVectors(A, B, i / nu).lerp(q.lerpVectors(D, C, i / nu), j / nv).toArray(this.base, o * 3);
      this.sag[o] = slack * Math.sin((Math.PI * i) / nu) ** 0.6 * Math.sin((Math.PI * j) / nv);
      uv[o * 2] = (i / nu) * ru; uv[o * 2 + 1] = (j / nv) * rv;
      if (i < nu && j < nv) idx.push(o, o + 1, o + nu + 2, o, o + nu + 2, o + nu + 1);
    }
    this.n = B.clone().sub(A).cross(D.clone().sub(A)).normalize();
    this.eu = B.clone().sub(A).normalize(); this.ev = D.clone().sub(A).normalize();
    if (this.n.dot(inside.clone().sub(A)) > 0) this.n.negate();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.base.slice(), 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false;
    this.flush();
  }
  private each(f: (o: number, x: number, y: number, z: number, edge: number) => void) {
    const w = this.nu + 1, b = this.base;
    for (let j = this.hem ? 0 : 1; j < this.nv; j++) for (let i = 1; i < this.nu; i++) { const o = j * w + i; f(o, b[o * 3], b[o * 3 + 1], b[o * 3 + 2], Math.min(1, Math.min(i, this.hem ? 9 : j, this.nu - i, this.nv - j) * 0.7)); }
  }
  /** (x,y,z) のあたりを、外向きの速さ s で突く。size は広がり(m) */
  hit(x: number, y: number, z: number, s: number, size: number) {
    this.awake = true;
    this.each((o, a, b, c) => { this.v[o] += s * Math.exp(-((a - x) ** 2 + (b - y) ** 2 + (c - z) ** 2) / (2 * size * size)); });
  }
  /** ボールが面より外へ出ていれば、その分だけ網を押し出す */
  push(x: number, y: number, z: number) {
    const b = this.base, n = this.n, out = (x - b[0]) * n.x + (y - b[1]) * n.y + (z - b[2]) * n.z + WRAP;
    if (out <= 0 || out > 3) return 0;
    this.each((o, a, e, c, edge) => {
      const dx = x - a, dy = y - e, dz = z - c, r2 = dx * dx + dy * dy + dz * dz - (out - WRAP) ** 2, l2 = Math.max(0, r2 - 0.09), q = Math.min(MAX, out) * (0.5 * Math.exp(-l2 / (0.1 + 0.28 * Math.max(0, out - 0.3))) + 0.5 * Math.exp(-Math.sqrt(l2) / (0.95 + 0.45 * out))) * edge - this.sag[o]; // ボールの形に突き刺さり、まわりは広くテントのように引っぱられる
      if (q > 0.02 && q > this.d[o]) { this.d[o] = q; this.awake = true; if (this.v[o] < 0) this.v[o] = 0; }
    });
    return out;
  }
  step() {
    const w = this.nu + 1, { d, v } = this, c = (WAVE * WAVE) / (CELL * CELL);
    this.each((o) => { v[o] += ((d[o - 1] + d[o + 1] + (o < w ? d[o + w] : d[o - w]) + d[o + w] - 4 * d[o]) * c - STIFF * d[o] - this.damp * v[o]) * H; });
    this.each((o) => { d[o] = Math.max(-MAX, Math.min(MAX, d[o] + v[o] * H)); });
  }
  /** 形を画面へ送る。ほぼ止まったら眠らせて、次に当たるまで計算しない */
  flush() {
    let e = 0; const p = this.mesh.geometry.attributes.position as THREE.BufferAttribute, a = p.array as Float32Array, b = this.base, n = this.n;
    this.each((o) => { e = Math.max(e, Math.abs(this.d[o]), Math.abs(this.v[o]) * 0.1); });
    if (e < 0.004) { this.d.fill(0); this.v.fill(0); this.awake = false; }
    const { d, eu, ev } = this, w = this.nu + 1;
    this.each((o) => { // へこんだ所へ、まわりの網目が引き寄せられる
      const k = d[o] + this.sag[o], m = Math.min(1, Math.abs(d[o]) * 2.5) * 0.2, u = Math.max(-0.12, Math.min(0.12, (d[o + 1] - d[o - 1]) * m)), v = Math.max(-0.12, Math.min(0.12, (d[o + w] - (o < w ? d[o] : d[o - w])) * m));
      a[o * 3] = b[o * 3] + n.x * k + eu.x * u + ev.x * v; a[o * 3 + 1] = b[o * 3 + 1] + n.y * k + eu.y * u + ev.y * v; a[o * 3 + 2] = b[o * 3 + 2] + n.z * k + eu.z * u + ev.z * v;
    });
    p.needsUpdate = true;
  }
}

/** 両ゴールのネット。試合の計算には触れず、ボールの動きだけを見て揺らす */
export class Nets {
  group = new THREE.Group();
  /** [左, 右] それぞれ 奥・天井・手前と奥の横 */
  goals: NetPanel[][];
  private last: P3 | null = null;
  private rest = 0;
  private lazy = 0;
  private touch = [0, 0, 0, 0];
  constructor(mat: THREE.Material) {
    this.goals = [-1, 1].map((s) => {
      const x = s * HL, X = s * (HL + NET_DEEP), T = s * (HL + NET_TOP), h = GOAL_H + 0.06, Z = GOAL_HW + 0.06, mid = new THREE.Vector3(s * (HL + 0.7), 1, 0);
      const l = [
        new NetPanel([[X, 0, -Z], [X, 0, Z], [T, h, Z], [T, h, -Z]], 28, 10, mat, mid, 0.22, true),
        new NetPanel([[x, h, -Z], [x, h, Z], [T, h, Z], [T, h, -Z]], 28, 8, mat, mid, -0.22),
        ...[-Z, Z].map((z) => new NetPanel([[x, 0, z], [X, 0, z], [T, h, z], [x, h, z]], 9, 9, mat, mid, 0.12, true)),
      ];
      l.forEach((p) => this.group.add(p.mesh));
      return l;
    });
  }
  /** dt は画面の中で経った時間。cut は場面の切り替わり */
  update(dt: number, x: number, y: number, z: number, cut = false) {
    const o = this.last;
    this.last = [x, y, z];
    if (dt <= 0) return;
    if (cut || !o || Math.hypot(x - o[0], y - o[1], z - o[2]) > 60 * dt + 0.5) return;
    const sp = Math.hypot(x - o[0], y - o[1], z - o[2]) / dt, s = Math.sign(x), g = this.goals[s > 0 ? 1 : 0];
    this.lazy = sp > 0.25 ? 0 : this.lazy + dt;
    const inside = Math.abs(x) > HL && Math.abs(x) < HL + NET_DEEP + 2 && Math.abs(z) < GOAL_HW + 1.8 && y < GOAL_H + 1.8 && this.lazy < 0.4; // しばらく止まって網にもたれているだけなら、揺れを収める
    if (inside) {
      g.forEach((p, i) => { // 触れた瞬間、つながった網全体へ震えが走る
        const out = p.push(x, y, z);
        if (out > 0.02 && this.touch[i] <= 0 && sp > 3) { // 勢い（速さの2乗）に合わせて、揺れの大きさ・広がり・続く長さを変える
          const f = Math.min(1, sp / 36), e = f * f;
          for (const q of g) { q.damp = 3 - 2 * f; q.hit(x, y, z, 7.5 * e * (q === p ? 1 : 0.6), (q === p ? 0.8 : 1.3) + 1.4 * f); }
        }
        this.touch[i] = out > 0.02 ? 0.25 : this.touch[i] - dt;
      });
    }
    this.rest = Math.min(0.1, this.rest + dt);
    const l = this.goals.flat().filter((p) => p.awake);
    while (this.rest >= H) { this.rest -= H; for (const p of l) p.step(); if (inside) for (const p of g) p.push(x, y, z); }
    for (const p of l) p.flush();
  }
}

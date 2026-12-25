import * as THREE from 'three';
import type { DayTime } from '../save.ts';
import type { Weather } from '../sim/types.ts';

export const WEATHERS: [Weather, string][] = [['sunny', '晴れ'], ['cloudy', 'くもり'], ['rain', '雨'], ['snow', '雪']];
export const TIMES: [DayTime, string][] = [['day', '昼'], ['evening', '夕方'], ['night', '夜']];
export interface Look { top: string; low: string; fog: string; sun: string; sunK: number; hemi: number; shade: number; dim: number }
const DAY: Record<Weather, Look> = {
  sunny: { top: '#5fa6e0', low: '#cfe5f3', fog: '#bcd9ec', sun: '#fff3dc', sunK: 2.7, hemi: 1.75, shade: 1, dim: 1 },
  cloudy: { top: '#93a7ba', low: '#d5dde4', fog: '#c6d0d9', sun: '#f2f4f6', sunK: 1.7, hemi: 2.1, shade: 0.45, dim: 0.92 },
  rain: { top: '#5d6d7e', low: '#a3b1bd', fog: '#97a5b2', sun: '#e2ebf5', sunK: 1.25, hemi: 1.95, shade: 0.35, dim: 0.72 },
  snow: { top: '#a2b0c0', low: '#e6ebf0', fog: '#dbe2e9', sun: '#f4f8ff', sunK: 1.6, hemi: 2.25, shade: 0.4, dim: 0.95 },
};
export function lookOf(w: Weather, t: DayTime): Look {
  const d = DAY[w];
  if (t === 'evening') return w === 'sunny' ? { top: '#5b6fb0', low: '#f7b27a', fog: '#e0a78c', sun: '#ffc489', sunK: 2.5, hemi: 1.45, shade: 0.9, dim: 0.85 } : { ...d, top: '#5f6683', low: '#c9a59b', fog: '#ad9aa0', sun: '#ffdcc0', hemi: d.hemi * 0.88, dim: d.dim * 0.82 };
  if (t === 'night') return { top: '#070d24', low: w === 'sunny' ? '#22355f' : '#2c3850', fog: w === 'snow' ? '#46536a' : '#1d2b4a', sun: '#f3f7ff', sunK: w === 'rain' ? 1.9 : 2.3, hemi: 1.15, shade: 0.4, dim: 0.34 };
  return d;
}
/** 背景の空 */
export function skyTex(l: Look, night: boolean) {
  const c = document.createElement('canvas'); c.width = night ? 1024 : 4; c.height = night ? 512 : 256;
  const g = c.getContext('2d')!, f = g.createLinearGradient(0, 0, 0, c.height);
  f.addColorStop(0, l.top); f.addColorStop(0.5, l.low); f.addColorStop(1, l.low);
  g.fillStyle = f; g.fillRect(0, 0, c.width, c.height);
  if (night) for (let i = 0; i < 130; i++) { g.fillStyle = `rgba(255,255,255,${0.2 + Math.random() * 0.6})`; g.fillRect(Math.random() * 1024, Math.random() * 190, 1, 1); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const BOX = [90, 30, 70], N = 1500;
/** 雨と雪。位置は頂点の計算で動かすので、数が多くても軽い */
export class Fall {
  group = new THREE.Group();
  private rain: THREE.LineSegments;
  private snow: THREE.Points;
  private uni = { t: { value: 0 }, c: { value: new THREE.Vector3() }, px: { value: 1 } };
  constructor() {
    const pos: number[] = [], end: number[] = [], dot: number[] = [];
    for (let i = 0; i < N; i++) {
      const p = BOX.map((s) => Math.random() * s);
      pos.push(...p, ...p); end.push(0, 1); dot.push(...p);
    }
    const g = new THREE.BufferGeometry(), s = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('end', new THREE.Float32BufferAttribute(end, 1));
    s.setAttribute('position', new THREE.Float32BufferAttribute(dot, 3));
    const mat = (vs: string, color: string) => new THREE.ShaderMaterial({ uniforms: this.uni, transparent: true, depthWrite: false, vertexShader: `uniform float t, px; uniform vec3 c;\nconst vec3 B = vec3(${BOX.map((v) => v.toFixed(1)).join()});\n${vs}`, fragmentShader: color });
    this.rain = new THREE.LineSegments(g, mat(`attribute float end;
      void main() { vec3 p = position; p.y = mod(p.y - t * 34.0, B.y); p.xz = mod(p.xz - c.xz, B.xz) - B.xz * 0.5 + c.xz; p.y += end * 0.85; p.x += end * 0.1; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    'void main() { gl_FragColor = vec4(0.86, 0.92, 1.0, 0.34); }'));
    this.snow = new THREE.Points(s, mat(`void main() { vec3 p = position; float s = 2.0 + fract(position.x * 7.3) * 1.6; p.y = mod(p.y - t * s, B.y); p.x += sin(t * 0.9 + position.z) * 0.8;
      p.xz = mod(p.xz - c.xz, B.xz) - B.xz * 0.5 + c.xz; vec4 v = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * v; gl_PointSize = px * 0.2 / -v.z; }`,
    'void main() { float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(1.0, 1.0, 1.0, 0.85 * (1.0 - d)); }'));
    for (const o of [this.rain, this.snow]) { o.frustumCulled = false; o.visible = false; this.group.add(o); }
  }
  set(w: Weather) { this.rain.visible = w === 'rain'; this.snow.visible = w === 'snow'; }
  density(k: number) { this.rain.geometry.setDrawRange(0, Math.floor(N * k) * 2); this.snow.geometry.setDrawRange(0, Math.floor(N * k)); }
  update(time: number, look: THREE.Vector3, h: number, fov: number) {
    if (!this.rain.visible && !this.snow.visible) return;
    this.uni.t.value = time; this.uni.c.value.copy(look); this.uni.px.value = h / Math.tan((fov * Math.PI) / 360);
  }
}

const K = 240, TRAIL = 44;
export const SUPER_COLORS = ['#ffd23a', '#39d7ff', '#ff4b2b', '#b06bff'];
/** 紙吹雪と、必殺シュートの光 */
export class Fx {
  group = new THREE.Group();
  private paper: THREE.InstancedMesh;
  private bits: { x: number; y: number; z: number; vx: number; vz: number; s: number }[] = [];
  private t = 99;
  private trail: THREE.InstancedMesh;
  private hist: THREE.Vector3[] = [];
  private aura: THREE.Mesh;
  private mt = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private one = new THREE.Vector3(1, 1, 1);
  constructor() {
    this.paper = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.3, 0.46), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), K);
    const glow = () => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.trail = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.34, 1), glow(), TRAIL);
    this.aura = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.75, 2.6, 24, 1, true).translate(0, 1.3, 0), glow());
    for (const o of [this.paper, this.trail]) o.frustumCulled = false;
    this.paper.visible = this.trail.visible = this.aura.visible = false;
    this.group.add(this.paper, this.trail, this.aura);
  }
  /** ゴールの後、得点した側のゴール前に色紙を降らせる */
  burst(x: number, cols: string[], k: number) {
    const c = new THREE.Color();
    this.bits = Array.from({ length: Math.floor(K * k) }, (_, i) => {
      this.paper.setColorAt(i, c.set([...cols, '#ffffff', '#ffce2e'][i % (cols.length + 2)]));
      return { x: x + (Math.random() - 0.5) * 44, y: 3 + Math.random() * 17, z: (Math.random() - 0.5) * 48, vx: Math.random() * 2 - 1, vz: Math.random() * 2 - 1, s: Math.random() * 6 };
    });
    this.paper.count = this.bits.length; this.paper.instanceColor!.needsUpdate = true; this.t = 0;
  }
  stop() { this.t = 99; this.hist = []; }
  update(dt: number, time: number, ball: THREE.Vector3, sup: number, shooter: THREE.Vector3 | null, mv: number) {
    this.t += dt;
    this.paper.visible = this.t < 7;
    if (this.paper.visible) {
      this.bits.forEach((b, i) => {
        const y = Math.max(0.03, b.y - this.t * (2.6 + b.s * 0.15)), on = y > 0.04;
        this.mt.compose(this.e2(b, on ? this.t : 0, y), this.q.setFromEuler(this.e.set(on ? this.t * 5 + b.s : Math.PI / 2, b.s, on ? this.t * 3 : 0)), this.one);
        this.paper.setMatrixAt(i, this.mt);
      });
      this.paper.instanceMatrix.needsUpdate = true;
    }
    if (sup) { // 速い球でも尾が途切れないよう、間を埋める
      const p = this.hist[0] ?? ball.clone(), n = Math.min(12, Math.max(1, Math.ceil(p.distanceTo(ball) / 0.28)));
      for (let i = 1; i <= n; i++) this.hist.unshift(p.clone().lerp(ball, i / n));
      this.hist.length = Math.min(TRAIL, this.hist.length);
    } else this.hist.splice(-3);
    this.trail.visible = this.hist.length > 1;
    if (this.trail.visible) {
      if (sup) (this.trail.material as THREE.MeshBasicMaterial).color.set(SUPER_COLORS[sup - 1]);
      this.hist.forEach((p, i) => { const s = 1.1 * (1 - i / TRAIL); this.trail.setMatrixAt(i, this.mt.makeScale(s, s, s).setPosition(p)); });
      this.trail.count = this.hist.length; this.trail.instanceMatrix.needsUpdate = true;
    }
    this.aura.visible = !!shooter;
    if (shooter) {
      this.aura.position.copy(shooter); this.aura.rotation.y = time * 6; const s = 1 + Math.sin(time * 34) * 0.1; this.aura.scale.set(s, 1, s);
      (this.aura.material as THREE.MeshBasicMaterial).color.set(SUPER_COLORS[mv - 1]);
    }
  }
  private pv = new THREE.Vector3();
  private e2(b: { x: number; z: number; vx: number; vz: number; s: number }, t: number, y: number) { return this.pv.set(b.x + b.vx * this.t + Math.sin(t * 2 + b.s) * 0.5, y, b.z + b.vz * this.t); }
}

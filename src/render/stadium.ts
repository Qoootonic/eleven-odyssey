import * as THREE from 'three';
import { Nets } from './net.ts';
import { BOX_D, BOX_HW, CIRCLE, GOAL_H, GOAL_HW, HL, HW, SPOT, NET_DEEP, NET_TOP } from '../sim/const.ts';

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export type GrassId = 'stripe' | 'check' | 'diagonal' | 'ring' | 'worn';
export const GRASSES: { id: GrassId; name: string }[] = [
  { id: 'stripe', name: '縦じま' }, { id: 'check', name: '市松' }, { id: 'diagonal', name: 'ななめ' }, { id: 'ring', name: '円もよう' }, { id: 'worn', name: '使い込んだ芝' },
];
/** 注視点から見た太陽の方向 */
export const SUN = [-26, 56, 17] as const;
interface Tier { rows: number; rise: number; run: number; d: number; y: number }
export interface Venue {
  name: string; note: string;
  /** スタンド最前列がつくる角丸の四角（中心からの距離と角の半径） */
  hx: number; hz: number; r: number;
  tiers: Tier[]; seats: [string, string]; text: string; crowd: number;
  roof: boolean; track: boolean; trees: boolean;
  turf: [string, string]; ground: string; grass: GrassId;
}
export const VENUES: Venue[] = [
  { name: '蒼天スタジアム', note: '客席が近い球技専用', hx: 62, hz: 42, r: 11, crowd: 0.86, roof: true, track: false, trees: false,
    tiers: [{ rows: 13, rise: 0.5, run: 0.85, d: 0, y: 1.5 }, { rows: 15, rise: 0.72, run: 0.85, d: 13, y: 11 }],
    seats: ['#e8ecf2', '#c3ccda'], text: 'ELEVEN', turf: ['#5a9a35', '#48852b'], ground: '#3d6b45', grass: 'stripe' },
  { name: '潮風総合競技場', note: '赤い陸上トラックの大型競技場', hx: 80, hz: 56, r: 46, crowd: 0.42, roof: true, track: true, trees: false,
    tiers: [{ rows: 12, rise: 0.48, run: 0.9, d: 0, y: 2 }, { rows: 17, rise: 0.74, run: 0.9, d: 13.5, y: 11.5 }],
    seats: ['#8e9fd0', '#b9c2da'], text: 'ODYSSEY', turf: ['#5f9431', '#527f2a'], ground: '#4d8a66', grass: 'check' },
  { name: '緑丘グラウンド', note: '木々に囲まれた小さな会場', hx: 61, hz: 41, r: 14, crowd: 0.6, roof: false, track: false, trees: true,
    tiers: [{ rows: 8, rise: 0.46, run: 0.9, d: 0, y: 1.2 }],
    seats: ['#3f7f5a', '#d9d3bd'], text: '', turf: ['#6c9739', '#5d8631'], ground: '#5f7d3f', grass: 'worn' },
];

/** 角丸の四角の輪郭。手前の中央から左回りに一周し、外向きの法線を持つ */
interface PathP { x: number; z: number; nx: number; nz: number }
function loop(hx: number, hz: number, r: number): PathP[] {
  const o: PathP[] = [];
  const seg = (x0: number, z0: number, x1: number, z1: number, nx: number, nz: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 4));
    for (let i = 0; i < n; i++) o.push({ x: x0 + ((x1 - x0) * i) / n, z: z0 + ((z1 - z0) * i) / n, nx, nz });
  };
  const arc = (cx: number, cz: number, a0: number) => {
    const n = Math.max(6, Math.ceil(r / 2.6));
    for (let i = 0; i < n; i++) { const a = a0 + (i / n) * (Math.PI / 2), c = Math.cos(a), q = Math.sin(a); o.push({ x: cx + c * r, z: cz + q * r, nx: c, nz: q }); }
  };
  const X = hx - r, Z = hz - r;
  seg(0, hz, -X, hz, 0, 1); arc(-X, Z, Math.PI / 2);
  seg(-hx, Z, -hx, -Z, -1, 0); arc(-X, -Z, Math.PI);
  seg(-X, -hz, X, -hz, 0, -1); arc(X, -Z, Math.PI * 1.5);
  seg(hx, -Z, hx, Z, 1, 0); arc(X, Z, 0);
  seg(X, hz, 0, hz, 0, 1);
  o.push(o[0]);
  return o;
}
/** 断面 [外へのずれ, 高さ] の列を輪郭に沿って伸ばした面 */
function sweep(path: PathP[], prof: [number, number][], lift: (p: PathP) => number = () => 0, uvLen = 0) {
  const pos: number[] = [], uv: number[] = [];
  let u = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i], b = path[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z), u1 = u + (uvLen ? L / uvLen : 0);
    for (let j = 0; j + 1 < prof.length; j++) {
      const v = (p: PathP, k: number) => [p.x + p.nx * prof[k][0], prof[k][1] + lift(p), p.z + p.nz * prof[k][0]];
      pos.push(...v(a, j), ...v(b, j), ...v(b, j + 1), ...v(a, j), ...v(b, j + 1), ...v(a, j + 1));
      uv.push(u, j, u1, j, u1, j + 1, u, j, u1, j + 1, u, j + 1);
    }
    u = u1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** 芝に積もる雪（0〜1） */
export const turfSnow = { value: 0 };
function turf(v: Venue, id: GrassId) {
  // トラックの内側、または客席の手前まで
  const hx = v.track ? 66 : HL + 6.5, hz = v.track ? 42 : HW + 5.6, r = v.track ? 32 : 2;
  const [light, dark] = v.turf, W = 2048, H = 1400, px = W / (hx * 2);
  const tex = canvasTex(W, H, (g) => {
    g.fillStyle = dark; g.fillRect(0, 0, W, H);
    g.translate(W / 2, H / 2); g.scale(px, H / (hz * 2));
    g.fillStyle = light;
    const w = 5.25;
    if (id === 'stripe' || id === 'worn') { g.globalAlpha = id === 'worn' ? 0.4 : 1; for (let i = -10; i < 10; i += 2) g.fillRect(i * (HL / 9), -hz, HL / 9, hz * 2); }
    else if (id === 'check') { // 縦横に刈った、淡い重なり
      g.globalAlpha = 0.55;
      for (let i = -14; i < 14; i += 2) g.fillRect(i * w, -hz, w, hz * 2);
      for (let i = -9; i < 9; i += 2) g.fillRect(-hx, i * w + w / 2, hx * 2, w);
    } else if (id === 'diagonal') { g.save(); g.rotate(0.62); for (let i = -24; i < 24; i += 2) g.fillRect(i * w, -110, w, 220); g.restore(); }
    else for (let i = 20; i > 0; i--) { g.fillStyle = i % 2 ? light : dark; g.beginPath(); g.arc(0, 0, i * 4.575, 0, Math.PI * 2); g.fill(); }
    g.globalAlpha = 1;
    // 色のムラ
    for (let i = 0; i < 700; i++) {
      const x = (Math.random() * 2 - 1) * hx, z = (Math.random() * 2 - 1) * hz, q = 1.5 + Math.random() * 5;
      const c = Math.random() < 0.5 ? '30,60,10' : '190,190,80', f = g.createRadialGradient(x, z, 0, x, z, q);
      f.addColorStop(0, `rgba(${c},.075)`); f.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = f; g.fillRect(x - q, z - q, q * 2, q * 2);
    }
    if (id === 'worn') { // ゴール前や中央の擦れ
      const wear = (x: number, z: number, sx: number, sz: number, n: number) => { for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.28, d = Math.sqrt(Math.random()), q = 0.5 + Math.random() * 1.6, X = x + Math.cos(a) * d * sx, Z = z + Math.sin(a) * d * sz, f = g.createRadialGradient(X, Z, 0, X, Z, q);
        f.addColorStop(0, 'rgba(164,138,82,.2)'); f.addColorStop(1, 'rgba(164,138,82,0)'); g.fillStyle = f; g.fillRect(X - q, Z - q, q * 2, q * 2);
      } };
      for (const s of [-1, 1]) { wear(s * (HL - 2), 0, 4.5, 5, 130); wear(s * (HL - 11), 0, 4, 5, 60); }
      wear(0, 0, 7, 6, 90); wear(0, -HW, 30, 1.6, 120);
    }
  });
  // 近くで見える葉の細かい模様（遠くでは自然に消える）
  const fine = canvasTex(256, 256, (g) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5200; i++) { const c = 70 + Math.random() * 125; g.strokeStyle = `rgba(${c},${c},${c},.5)`; const x = Math.random() * 256, y = Math.random() * 256; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.random() * 4 - 2, y - 3 - Math.random() * 6); g.stroke(); }
  });
  fine.wrapS = fine.wrapT = THREE.RepeatWrapping; fine.colorSpace = THREE.NoColorSpace;
  const mat = new THREE.MeshLambertMaterial({ map: tex });
  mat.addEventListener('dispose', () => fine.dispose());
  mat.onBeforeCompile = (s) => {
    s.uniforms.fine = { value: fine }; s.uniforms.snow = turfSnow;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D fine; uniform float snow;')
      .replace('#include <map_fragment>', `#include <map_fragment>\nvec2 gp = vMapUv * vec2(${(hx * 2).toFixed(1)}, ${(hz * 2).toFixed(1)});\nfloat blade = texture2D(fine, gp / 3.1).r, tuft = texture2D(fine, vec2(gp.y, -gp.x) / 17.0).r;\ndiffuseColor.rgb *= (0.55 + 0.9 * blade) * (0.72 + 0.56 * tuft);\nfloat sn = texture2D(fine, gp / 41.0).r * 0.6 + tuft * 0.4;\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.94, 1.0) * (0.75 + 0.4 * blade), snow * (0.3 + 0.45 * smoothstep(0.42, 0.58, sn)));`);
  };
  const sh = new THREE.Shape(loop(hx, hz, r).slice(0, -1).map((p) => new THREE.Vector2(p.x, -p.z)));
  const geo = new THREE.ShapeGeometry(sh), p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / (hx * 2) + 0.5, p.getY(i) / (hz * 2) + 0.5);
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2; m.receiveShadow = true; m.name = 'turf';
  return m;
}

function lines() {
  const pos: number[] = [], w = 0.075;
  const quad = (a: number[], b: number[], c: number[], d: number[]) => { for (const [x, z] of [a, b, c, a, c, d]) pos.push(x, 0, z); };
  const seg = (x0: number, z0: number, x1: number, z1: number) => {
    const L = Math.hypot(x1 - x0, z1 - z0), nx = (-(z1 - z0) / L) * w, nz = ((x1 - x0) / L) * w, ex = ((x1 - x0) / L) * w, ez = ((z1 - z0) / L) * w;
    quad([x0 - nx - ex, z0 - nz - ez], [x0 + nx - ex, z0 + nz - ez], [x1 + nx + ex, z1 + nz + ez], [x1 - nx + ex, z1 - nz + ez]);
  };
  const arc = (cx: number, cz: number, r: number, a0: number, a1: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const a = a0 + ((a1 - a0) * i) / n, b = a0 + ((a1 - a0) * (i + 1)) / n;
      quad([cx + Math.cos(a) * (r - w), cz + Math.sin(a) * (r - w)], [cx + Math.cos(b) * (r - w), cz + Math.sin(b) * (r - w)],
        [cx + Math.cos(b) * (r + w), cz + Math.sin(b) * (r + w)], [cx + Math.cos(a) * (r + w), cz + Math.sin(a) * (r + w)]);
    }
  };
  seg(-HL, -HW, HL, -HW); seg(-HL, HW, HL, HW); seg(-HL, -HW, -HL, HW); seg(HL, -HW, HL, HW); seg(0, -HW, 0, HW);
  arc(0, 0, CIRCLE, 0, Math.PI * 2, 72); arc(0, 0, 0.1, 0, Math.PI * 2, 10);
  for (const s of [-1, 1]) {
    for (const [d, h] of [[BOX_D, BOX_HW], [5.5, 9.16]]) {
      seg(s * HL, -h, s * (HL - d), -h); seg(s * HL, h, s * (HL - d), h); seg(s * (HL - d), -h, s * (HL - d), h);
    }
    arc(s * (HL - SPOT), 0, 0.1, 0, Math.PI * 2, 10);
    const a = Math.acos((BOX_D - SPOT) / CIRCLE), c = s > 0 ? Math.PI : 0;
    arc(s * (HL - SPOT), 0, CIRCLE, c - a, c + a, 28);
    for (const q of [-1, 1]) {
      const a0 = s > 0 ? (q > 0 ? Math.PI : Math.PI / 2) : q > 0 ? -Math.PI / 2 : 0;
      arc(s * HL, q * HW, 1, a0, a0 + Math.PI / 2, 8);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: '#f4f8ee', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.position.y = 0.012;
  m.receiveShadow = true;
  return m;
}

function goals() {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35 });
  const net = canvasTex(64, 64, (c) => { c.strokeStyle = 'rgba(255,255,255,.95)'; c.lineWidth = 9; c.strokeRect(0, 0, 64, 64); });
  net.wrapS = net.wrapT = THREE.RepeatWrapping;
  const nets = new Nets(new THREE.MeshBasicMaterial({ map: net, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
  g.name = 'goals'; g.userData.nets = nets; g.add(nets.group);
  for (const s of [-1, 1]) {
    const x = s * HL, H = GOAL_H + 0.06, r = 0.075;
    for (const z of [-GOAL_HW - 0.06, GOAL_HW + 0.06]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, H, 12), white);
      p.position.set(x, H / 2, z); p.castShadow = true; g.add(p);
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, GOAL_HW * 2 + 0.24, 12), white);
    bar.rotation.x = Math.PI / 2; bar.position.set(x, H, 0); bar.castShadow = true; g.add(bar);
    for (const q of [-1, 1]) { // 奥の網を張る細い柱と、ひも
      const z = q * (GOAL_HW + 0.5), X = s * (HL + NET_DEEP + 0.7), top = H + 0.12, gray = new THREE.MeshLambertMaterial({ color: '#5a6470' });
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, top, 6), gray); p.position.set(X, top / 2, z); g.add(p);
      const a = new THREE.Vector3(s * (HL + NET_TOP), H, q * (GOAL_HW + 0.06)), b = new THREE.Vector3(X, top - 0.03, z), cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, a.distanceTo(b), 4), gray);
      cord.position.copy(a).lerp(b, 0.5); cord.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize()); g.add(cord);
    }
    for (const q of [-1, 1]) { // コーナーフラッグ
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 6), white);
      pole.position.set(s * HL, 0.75, q * HW); g.add(pole);
      const f = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.34), new THREE.MeshLambertMaterial({ color: '#ff5a3c', side: THREE.DoubleSide }));
      f.position.set(s * HL - s * 0.27, 1.32, q * HW); g.add(f);
    }
  }
  return g;
}

const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

/** 観客の動き。wave=0 で静止、大きいほど跳ねる */
export const crowdMotion = { time: { value: 0 }, wave: { value: 0 } };
function lively(m: THREE.MeshLambertMaterial) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uT: crowdMotion.time, uW: crowdMotion.wave });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT, uW;').replace('#include <begin_vertex>',
      `#include <begin_vertex>
      float ph = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9, 78.2))) * 4375.5) * 6.283;
      transformed.y += uW * abs(sin(uT * (3.0 + 0.5 * sin(ph)) + ph)) * 0.45;
      transformed.x += uW * sin(uT * 2.1 + ph) * 0.1;`);
  };
  return m;
}

/** 客席・屋根・トラック・看板。観客の色は両チームのユニフォームから */
/** 客席の大きな旗と、観客が振る手旗 */
function supporters(v: Venue, flags: string[], people: { x: number; y: number; z: number; ry: number }[]) {
  const g = new THREE.Group(), t = v.tiers[0], slope = Math.atan2(t.rise, t.run), mt = new THREE.Matrix4();
  flags.forEach((url, k) => {
    // 寸法を持たないSVGは、そのまま渡すと黒くなる環境があるので、一度描いてから貼る
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 384;
    const map = new THREE.CanvasTexture(cv), im = new Image(), q = cv.getContext('2d')!;
    q.fillStyle = '#dfe5ee'; q.fillRect(0, 0, 512, 384);
    im.onload = () => { q.drawImage(im, 0, 0, 512, 384); map.needsUpdate = true; };
    im.src = url;
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    // 一番下の段の斜面に沿わせて、頭の上に広げる
    const h = Math.min(8.4, (t.rows - 1.5) * Math.hypot(t.run, t.rise)), d = t.d + (t.rows / 2) * t.run;
    const cloth = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
    cloth.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uT: crowdMotion.time, uW: crowdMotion.wave });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT, uW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.z += sin(position.x * 0.9 + uT * 1.6) * sin(position.y * 0.7 + uT) * (0.12 + uW * 0.3);');
    };
    const big = new THREE.Mesh(new THREE.PlaneGeometry(h * 4 / 3, h, 24, 16), cloth);
    big.rotation.x = slope - Math.PI / 2;
    big.position.set((k ? 1 : -1) * Math.min(24, (v.hx - v.r) * 0.7), t.y + (t.rows / 2) * t.rise + 2.4, -v.hz - d);
    g.add(big);
    const own = people.filter((p, i) => i % 9 === k * 4 && (p.x < 10 ? 0 : 1) === k);
    const hand = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.86, 0.645).translate(0.2, 1.62, 0.45), lively(new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide })), own.length);
    own.forEach((p, i) => { mt.makeRotationY(p.ry).setPosition(p.x, p.y, p.z); hand.setMatrixAt(i, mt); });
    hand.userData.crowd = own.length;
    g.add(hand);
  });
  return g;
}
function surroundings(v: Venue, cols: string[], flags: string[]) {
  const g = new THREE.Group();
  const lam = (color: string, side: THREE.Side = THREE.DoubleSide) => new THREE.MeshLambertMaterial({ color, side });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, y = 0) => { const o = new THREE.Mesh(geo, m); o.position.y = y; g.add(o); return o; };
  const full = loop(v.hx, v.hz, v.r);
  const bowl = full.filter((p) => p.z < Math.min(v.hz - v.r + 1, 40)); // 手前はカメラの場所なので空ける
  const conc = lam('#aeb6c2'), dark = lam('#4c5a75');

  // 階段状の客席
  const last = v.tiers[v.tiers.length - 1], seats: { x: number; y: number; z: number; ry: number; u: number; row: number; top: boolean; far: boolean }[] = [];
  for (const t of v.tiers) {
    const prof: [number, number][] = [[t.d, t === v.tiers[0] ? 0 : t.y - 2.6], [t.d, t.y]];
    for (let r = 0; r < t.rows; r++) prof.push([t.d + (r + 1) * t.run, t.y + r * t.rise], [t.d + (r + 1) * t.run, t.y + (r + 1) * t.rise]);
    add(sweep(bowl, prof), conc);
    for (let r = 0; r < t.rows; r++) {
      const d = t.d + (r + 0.7) * t.run;
      let carry = 0.4;
      for (let i = 0; i + 1 < bowl.length; i++) {
        const a = bowl[i], b = bowl[i + 1], ax = a.x + a.nx * d, az = a.z + a.nz * d, bx = b.x + b.nx * d, bz = b.z + b.nz * d, L = Math.hypot(bx - ax, bz - az);
        for (; carry < L; carry += 0.86) {
          const k = carry / L, x = ax + (bx - ax) * k, z = az + (bz - az) * k, far = a.nz < -0.99;
          if (Math.abs((far ? x : z) % 14) < 0.7) continue; // 通路
          seats.push({ x, y: t.y + r * t.rise, z, ry: Math.atan2(-(a.nx + b.nx), -(a.nz + b.nz)), u: x, row: r / t.rows, top: t === last, far });
        }
        carry -= L;
      }
    }
  }
  const back = last.d + last.rows * last.run, topY = last.y + last.rows * last.rise;
  add(sweep(bowl, [[back, topY], [back + 0.2, topY + 1.4], [back + 0.4, 0]]), dark);
  if (v.tiers.length > 1) { const t = v.tiers[0], e = t.d + t.rows * t.run; add(sweep(bowl, [[e, t.y + t.rows * t.rise], [last.d + 2.5, t.y + t.rows * t.rise]]), dark); }

  // 座席の色で描く文字
  const ink = document.createElement('canvas'); ink.width = 1024; ink.height = 128;
  const ig = ink.getContext('2d', { willReadFrequently: true })!, wide = (v.hx - v.r) * 1.5 + (v.r > 30 ? 24 : 0);
  if (v.text) {
    ig.font = '900 132px "Arial Black",Arial,sans-serif'; ig.textBaseline = 'alphabetic'; ig.fillStyle = '#fff';
    const L = [...v.text];
    L.forEach((c, i) => { const w = ig.measureText(c).width; ig.save(); ig.translate(((i + 0.5) * 1024) / L.length, 112); ig.scale(Math.min(1.25, 122 / w), 1.1); ig.fillText(c, -w / 2, 0); ig.restore(); });
  }
  const bits = ig.getImageData(0, 0, 1024, 128).data;
  const seat = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.68, 0.62).rotateX(-0.28).translate(0, 0.33, 0), lam('#ffffff'), seats.length);
  const mt = new THREE.Matrix4(), c = new THREE.Color(), people: typeof seats = [];
  seats.forEach((q, i) => {
    mt.makeRotationY(q.ry).setPosition(q.x, q.y, q.z); seat.setMatrixAt(i, mt);
    const px = Math.floor((q.u / wide + 0.5) * 1024), py = Math.floor((1 - q.row) * 127);
    const lit = q.top && q.far && px >= 0 && px < 1024 && bits[(py * 1024 + px) * 4 + 3] > 120;
    const band = Math.floor((q.far ? q.x + 200 : q.z + 200) / 14) % 2;
    seat.setColorAt(i, lit ? c.set('#d2433f') : c.set(v.seats[band]).multiplyScalar(0.92 + hash(i) * 0.12));
    if (hash(i * 1.7) < v.crowd * (lit ? 0.12 : q.top && v.text && q.far ? 0.5 : 1)) people.push(q);
  });
  people.sort((a, b) => hash(a.x * 3.1 + a.z) - hash(b.x * 3.1 + b.z)); // 軽い画質で人数を減らしても偏らないように
  const body = new THREE.InstancedMesh(new THREE.BoxGeometry(0.44, 0.72, 0.3), lively(lam('#ffffff', THREE.FrontSide)), people.length);
  const head = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.15, 0), lively(lam('#ffffff', THREE.FrontSide)), people.length);
  const neutral = ['#f2f2f2', '#2d3a55', '#c9d3df', '#5d6b80', '#e7c9a0'], skins = ['#f0c7a2', '#d9a77d', '#a8724a', '#6f4a31'];
  people.forEach((p, i) => {
    const nx = Math.sin(p.ry) * 0.28, nz = Math.cos(p.ry) * 0.28;
    mt.makeRotationY(p.ry).setPosition(p.x + nx, p.y + 0.5, p.z + nz); body.setMatrixAt(i, mt);
    mt.setPosition(p.x + nx, p.y + 1, p.z + nz); head.setMatrixAt(i, mt);
    body.setColorAt(i, c.set(hash(i * 2.3) < 0.62 ? cols[p.x < 10 ? 0 : 1] : neutral[Math.floor(hash(i) * 5)]).multiplyScalar(0.75 + hash(i * 3) * 0.35));
    head.setColorAt(i, c.set(skins[Math.floor(hash(i * 5) * 4)]));
  });
  body.userData.crowd = head.userData.crowd = people.length;
  g.add(seat, body, head, supporters(v, flags, people));

  if (v.roof) { // 中央が高い屋根と、縁の骨組み
    const H = topY + 6.5, lift = (p: PathP) => (p.nz < -0.5 ? 3.5 * Math.max(0, 1 - (p.x / v.hx) ** 2) : 0), inn = last.d - 3;
    const roof = (prof: [number, number][], color: string, name = 'roof') => { const o = add(sweep(bowl, prof, lift), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })); o.name = name; o.userData.color = color; };
    roof([[inn, H + 2.6], [back + 1.5, H + 0.6], [back + 1.5, H]], '#cfd7e2');
    roof([[inn + 0.6, H - 0.2], [back + 1.4, H - 0.2]], '#5d6a80');
    roof([[inn - 0.1, H - 1], [inn - 0.1, H - 0.45]], '#fffdf0', 'lamp'); // 屋根の先の照明
    const tr = canvasTex(128, 128, (q) => { q.strokeStyle = '#fff'; q.lineWidth = 9; q.strokeRect(0, 4, 128, 120); q.beginPath(); q.moveTo(0, 124); q.lineTo(64, 4); q.lineTo(128, 124); q.stroke(); });
    tr.wrapS = tr.wrapT = THREE.RepeatWrapping;
    add(sweep(bowl, [[inn, H - 0.4], [inn, H + 2.6]], lift, 3), new THREE.MeshLambertMaterial({ map: tr, alphaTest: 0.4, side: THREE.DoubleSide }));
    add(sweep(bowl, [[back + 0.6, topY], [back + 0.6, H]], lift, 3), new THREE.MeshLambertMaterial({ map: tr, color: '#c6cfdb', alphaTest: 0.4, side: THREE.DoubleSide }));
  } else for (const x of [-44, 44]) { // 照明塔
    const z = -v.hz - back - 5;
    const pole = add(new THREE.CylinderGeometry(0.3, 0.5, 26, 8), lam('#d5dbe3')); pole.position.set(x, 13, z);
    const lamp = add(new THREE.BoxGeometry(7, 3.4, 0.7), new THREE.MeshBasicMaterial({ color: '#f6f8fb' })); lamp.name = 'lamp'; lamp.position.set(x, 27, z);
  }
  if (v.roof) { // 手前の屋根がピッチの隅に落とす影。影だけを作る見えない板
    const sh = new THREE.Shape(), h = 35, ex = SUN[0] * (h / SUN[1]), ez = SUN[2] * (h / SUN[1]);
    sh.moveTo(-90, -70);
    for (let x = -90; x <= 24; x += 6) sh.lineTo(x, -(17 + 21 * ((x + 60) / 70) ** 2 * Math.sign(x + 60) * (x < -60 ? 0 : 1)));
    sh.lineTo(24, -70);
    const m = new THREE.Mesh(new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(ex, h, ez); m.castShadow = true; m.name = 'shade'; g.add(m);
  }
  if (v.trees) {
    const n = 230, crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), lam('#ffffff', THREE.FrontSide), n);
    const outer = loop(v.hx + back + 9, v.hz + back + 9, v.r + 12).filter((p) => p.z < 45);
    for (let i = 0; i < n; i++) {
      const p = outer[Math.floor(hash(i) * outer.length)], d = hash(i + 0.3) * 26, q = 3.2 + hash(i + 0.7) * 3.4;
      mt.makeScale(q, q * 1.25, q).setPosition(p.x + p.nx * d + hash(i * 9) * 5 - 2.5, q * 0.95, p.z + p.nz * d);
      crown.setMatrixAt(i, mt); crown.setColorAt(i, c.set(['#3f7a35', '#548c3b', '#2f6535', '#6d9a42'][i % 4]).multiplyScalar(0.85 + hash(i * 3) * 0.3));
    }
    crown.name = 'dark'; g.add(crown);
  }
  if (v.track) { // 8レーン
    const lane = loop(66, 42, 32), w = 1.22;
    add(sweep(lane, [[0.3, 0], [0.3 + w * 8, 0]]), lam('#b5523c'), -0.02).receiveShadow = true;
    const white = lam('#f3e9e2');
    for (let i = 0; i <= 8; i++) add(sweep(lane, [[0.26 + i * w, 0], [0.36 + i * w, 0]]), white, 0.012);
  }

  // 看板。言葉はすべて架空のもの
  const words = ['ELEVEN ODYSSEY', v.name, 'KICK THE SKY', 'イレブン・オデッセイ', 'SORA SPORTS', '星波サイダー'];
  const bg = ['#ffffff', '#ffce2e', '#e8412f', '#10245c', '#19a7c9', '#ffffff'], fg = ['#10245c', '#10245c', '#ffffff', '#ffce2e', '#ffffff', '#e8412f'];
  const ad = canvasTex(4096, 128, (q) => words.forEach((s, i) => {
    const w = 4096 / 6;
    q.fillStyle = bg[i]; q.fillRect(i * w, 0, w, 128);
    q.fillStyle = fg[i]; q.font = 'italic 900 74px "Hiragino Sans","Noto Sans JP",sans-serif'; q.textAlign = 'center'; q.textBaseline = 'middle';
    q.fillText(s, (i + 0.5) * w, 68, w - 60);
  }));
  const board = (len: number, x: number, z: number, rot: number) => {
    const geo = new THREE.PlaneGeometry(len, 1.05), uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * len) / 54);
    const b = new THREE.Mesh(geo, adm);
    b.position.set(x, 0.55, z); b.rotation.y = rot; g.add(b);
  };
  ad.wrapS = THREE.RepeatWrapping;
  const adm = new THREE.MeshLambertMaterial({ map: ad, side: THREE.DoubleSide }), e = v.track ? 18 : 26;
  board(v.track ? 81 : 108, 0, -HW - 5, 0);
  for (const s of [-1, 1]) for (const q of [-1, 1]) board(e, s * (HL + 5.5), q * (e / 2 + 6), -s * Math.PI / 2);
  // 外周の地面
  const gr = add(new THREE.PlaneGeometry(420, 340).rotateX(-Math.PI / 2), lam(v.ground), -0.06); gr.name = 'dark'; gr.userData.color = v.ground; gr.receiveShadow = true;
  return g;
}

export function buildStadium(cols: string[], flags: string[], v: Venue, grass: GrassId) {
  const g = new THREE.Group();
  g.add(turf(v, grass), lines(), goals(), surroundings(v, cols, flags));
  return g;
}
export function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    m.geometry?.dispose();
    for (const q of [m.material].flat()) if (q) { (q as THREE.MeshLambertMaterial).map?.dispose(); q.dispose(); }
    if (c instanceof THREE.InstancedMesh) c.dispose();
  });
}

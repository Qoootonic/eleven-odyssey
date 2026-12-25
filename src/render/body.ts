import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** 選手の体の部品。どれも付け根が原点で、手足は下（-y）へ伸びる。前は +z */
const g2 = (x: number, w: number) => Math.exp(-((x / w) ** 2));

/** 頭の表面。a は正面からの角度、y は高さ(-1〜1)、off は外への厚み */
function skull(a: number, y: number, off = 0): [number, number, number] {
  const r = Math.sqrt(Math.max(0, 1 - y * y)), sx = r * Math.sin(a), sz = r * Math.cos(a), low = Math.max(0, -y), f = Math.max(0, Math.cos(a));
  let x = sx * 0.12, z = sz * (sz > 0 ? 0.134 : 0.142);
  x *= 1 - 0.3 * low ** 1.4; // あごに向かって細く
  z *= sz < 0 ? 1 - 0.38 * low : 1;
  z += 0.014 * low * f - 0.008 * f ** 4 * g2(y, 0.5); // あご先と、平らな顔
  z += 0.021 * g2(a, 0.15) * (y > -0.2 ? g2(y + 0.2, 0.27) : g2(y + 0.2, 0.09)); // 鼻
  z -= 0.008 * g2(Math.abs(a) - 0.4, 0.2) * g2(y - 0.08, 0.13); // 目のくぼみ
  z += 0.005 * g2(a, 0.5) * g2(y - 0.27, 0.1) + 0.006 * g2(a, 0.24) * g2(y + 0.5, 0.1); // まゆの骨と唇
  return [x + sx * off, y * 0.158 + y * off, z + sz * off];
}
/** 横の位置 s(-1〜1) を角度へ。正面ほど細かく割り当て、顔の絵をはっきりさせる */
const angle = (s: number) => Math.PI * Math.sign(s) * Math.abs(s) ** 1.4;
/** 顔の絵の上での位置(0〜1)。a は正面からの角度、y は高さ */
export const faceUv = (a: number, y: number): [number, number] => [0.5 + 0.5 * Math.sign(a) * (Math.abs(a) / Math.PI) ** (1 / 1.4), Math.acos(Math.max(-1, Math.min(1, y))) / Math.PI];

function grid(nu: number, nv: number, f: (s: number, t: number) => { p: [number, number, number]; uv?: [number, number] }) {
  const p: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const q = f((i / nu) * 2 - 1, j / nv); p.push(...q.p); uv.push(...(q.uv ?? [0, 0]));
    if (i < nu && j < nv) { const o = j * (nu + 1) + i; idx.push(o, o + nu + 1, o + 1, o + 1, o + nu + 1, o + nu + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** 頂点に明るさを付ける。脇や継ぎ目を暗くして、形を見えやすくする */
function shade(g: THREE.BufferGeometry, f: (x: number, y: number, z: number) => number = () => 1) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.fill(f(p.getX(i), p.getY(i), p.getZ(i)), i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
const bare = (g: THREE.BufferGeometry) => { g.deleteAttribute('uv'); return g; };
/** 太さの並び [付け根からの距離, 半径] から、丸い断面の部品を作る */
function limb(l: [number, number][], seg = 10, front = 0) {
  const pts = l.map(([y, r]) => new THREE.Vector2(r, -y)).reverse();
  const g = new THREE.LatheGeometry(pts, seg).rotateY(Math.PI); // 継ぎ目は後ろへ
  if (front) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getZ(i) < 0) p.setZ(i, p.getZ(i) * (1 + front)); g.computeVertexNormals(); } // 後ろ側をふくらませる（ふくらはぎ）
  return bare(g);
}

function head() {
  const f = grid(30, 20, (s, t) => { const y = Math.cos(t * Math.PI); return { p: skull(angle(s), y), uv: [0.5 + s / 2, 1 - t] }; });
  const uv = faceUv(1.2, -0.25), ear = (k: number) => {
    const e = new THREE.SphereGeometry(0.03, 8, 6).scale(0.42, 1.15, 0.72).rotateY(k * 0.35).translate(k * 0.121, -0.004, -0.008), u = e.attributes.uv;
    for (let i = 0; i < u.count; i++) u.setXY(i, k > 0 ? uv[0] : 1 - uv[0], 1 - uv[1]);
    return e;
  };
  return shade(mergeGeometries([f, ear(1), ear(-1)])!, (_x, y, z) => (y < -0.11 && z < 0.09 ? 0.82 : 1));
}
/** 髪。front・side・back は生え際の高さ(-1〜1)、thick は厚み、bump は毛束の凹凸 */
function hair(front: number, side: number, back: number, thick: number, bump: number, freq: number, quiff = 0) {
  const line = (a: number) => { const k = Math.abs(a) / Math.PI; return k < 0.3 ? front : k < 0.5 ? front + (side - front) * ((k - 0.3) / 0.2) ** 0.8 : side + (back - side) * ((k - 0.5) / 0.5); };
  const g = grid(26, 9, (s, t) => {
    const a = angle(s), end = Math.acos(line(a)), th = t * end, y = Math.cos(th), edge = Math.min(1, (1 - t) * 4) ** 0.6;
    const wave = Math.sin(a * freq + Math.sin(th * 5) * 1.4) * Math.sin(th * freq * 0.9 + a * 2) * bump * Math.min(1, th * 2);
    return { p: skull(a, y, 0.003 + (thick + wave + quiff * Math.max(0, Math.cos(a)) * g2(y - 0.75, 0.28)) * edge) };
  });
  return shade(bare(g), (x, y, z) => 0.86 + 0.22 * Math.max(0, y / 0.17) + 0.16 * Math.sin(x * 210 + z * 60) * Math.sin(z * 170));
}

export type Part = 'torso' | 'pelvis' | 'neck' | 'head' | 'hair0' | 'hair1' | 'hair2' | 'hair3' | 'uarm' | 'sleeve' | 'farm' | 'hand' | 'sleg' | 'thigh' | 'shin' | 'boot';
/** 髪型の数。最後の1つ（短い刈り上げ）は形を持たず、頭に描くだけ */
export const STYLES = 5;

/** それぞれの部品の形と、1人あたりの数 */
export function bodyParts(): Record<Part, [THREE.BufferGeometry, number]> {
  // ユニフォームの胴。すそはズボンの上に少し広がってかぶる
  const torso = bare(new THREE.LatheGeometry(([[0.187, -0.085], [0.18, -0.02], [0.163, 0.08], [0.16, 0.2], [0.19, 0.34], [0.196, 0.43], [0.178, 0.5], [0.125, 0.55], [0.077, 0.572], [0.066, 0.566]] as const).map(([x, y]) => new THREE.Vector2(x, y)), 20).rotateY(Math.PI).scale(1.06, 1, 0.7));
  const tp = torso.attributes.position;
  for (let i = 0; i < tp.count; i++) { const x = tp.getX(i), y = tp.getY(i), z = tp.getZ(i); if (y < 0.3 && y > -0.07) tp.setZ(i, z + Math.sin(x * 40 + y * 26) * 0.0035); } // 布のしわ
  torso.computeVertexNormals();
  shade(torso, (x, y) => (y > 0.555 ? 0.72 : 1) * (0.86 + 0.14 * Math.min(1, Math.max(0, (0.2 - Math.abs(x)) / 0.05))) * (y < 0.02 ? 0.92 : 1));
  const palm = new THREE.SphereGeometry(0.04, 8, 7).scale(0.62, 1.35, 1).translate(0, -0.035, 0), thumb = new THREE.SphereGeometry(0.016, 6, 5).scale(0.9, 1.9, 0.9).rotateX(-0.5).translate(0, -0.02, 0.04);
  const upper = new THREE.SphereGeometry(0.056, 12, 8).scale(0.86, 0.95, 2.25).translate(0, 0.004, 0.062), sole = new THREE.BoxGeometry(0.082, 0.022, 0.245, 2, 1, 4).translate(0, -0.043, 0.062);
  { const p = sole.attributes.position; for (let i = 0; i < p.count; i++) if (Math.abs(p.getZ(i) - 0.062) > 0.1) p.setX(i, p.getX(i) * 0.62); }
  const boot = mergeGeometries([shade(bare(upper), (_x, y) => (y > 0.03 ? 0.8 : 1)), shade(bare(sole), () => 0.3)])!;
  const sock = limb([[-0.012, 0.05], [0.02, 0.0585], [0.04, 0.056], [0.12, 0.061], [0.2, 0.055], [0.3, 0.041], [0.4, 0.038], [0.43, 0.03]], 10, 0.28);
  return {
    torso: [torso, 1],
    pelvis: [shade(bare(new THREE.SphereGeometry(0.165, 14, 8).scale(1, 0.7, 0.62))), 1],
    neck: [shade(limb([[-0.13, 0.05], [-0.04, 0.053], [0.03, 0.066]], 12), (_x, y) => (y > 0.05 ? 0.78 : 0.92)), 1],
    head: [head(), 1],
    hair0: [hair(0.6, 0.02, -0.38, 0.014, 0.004, 9), 1], // 短め
    hair1: [hair(0.6, 0.06, -0.34, 0.02, 0.007, 7, 0.026), 1], // 前髪を上げる
    hair2: [hair(0.46, -0.3, -0.75, 0.024, 0.005, 6), 1], // 耳にかかる長さ
    hair3: [hair(0.58, 0.04, -0.4, 0.028, 0.011, 15), 1], // 巻き毛
    uarm: [shade(limb([[0, 0.05], [0.1, 0.05], [0.2, 0.043], [0.28, 0.038], [0.3, 0.02]])), 2],
    sleeve: [shade(limb([[-0.05, 0.012], [-0.041, 0.037], [-0.008, 0.06], [0.06, 0.063], [0.185, 0.07], [0.178, 0.05]], 12), (_x, y) => (y < -0.15 ? 0.84 : 1)), 2],
    farm: [shade(limb([[-0.02, 0.026], [0, 0.038], [0.07, 0.042], [0.16, 0.033], [0.25, 0.025], [0.27, 0.015]])), 2],
    hand: [shade(bare(mergeGeometries([palm, thumb])!)), 2],
    sleg: [shade(limb([[-0.03, 0.05], [0.01, 0.092], [0.1, 0.11], [0.275, 0.126], [0.265, 0.09]], 12), (_x, y) => (y < -0.25 ? 0.82 : 1)), 2],
    thigh: [shade(limb([[0, 0.085], [0.12, 0.084], [0.26, 0.07], [0.36, 0.056], [0.41, 0.055], [0.45, 0.04]], 10), (_x, y) => (y > -0.3 ? 0.88 : 1)), 2],
    shin: [shade(sock, (_x, y) => (y > -0.025 ? 0.9 : 1)), 2],
    boot: [boot, 2],
  };
}

/** 顔を1人分描く。(x,y) から一辺 s の正方形に、頭を一周した絵を入れる。seed で目鼻立ちを変える */
export function drawFace(g: CanvasRenderingContext2D, x: number, y: number, s: number, skin: string, hairCol: string, seed: number, shaved: boolean) {
  let n = seed >>> 0;
  const rnd = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  rnd(); rnd();
  const P = (a: number, h: number): [number, number] => { const [u, v] = faceUv(a, h); return [x + u * s, y + v * s]; };
  const mix = (c: string, d: string, k: number) => `#${new THREE.Color().setStyle(c, THREE.LinearSRGBColorSpace).lerp(new THREE.Color().setStyle(d, THREE.LinearSRGBColorSpace), k).getHexString(THREE.LinearSRGBColorSpace)}`;
  const blob = (a: number, h: number, rx: number, ry: number, col: string, al: number) => {
    const [px, py] = P(a, h); g.save(); g.translate(px, py); g.scale(rx * s, ry * s);
    const r = g.createRadialGradient(0, 0, 0, 0, 0, 1), c = new THREE.Color().setStyle(col, THREE.LinearSRGBColorSpace), q = `${Math.round(c.r * 255)} ${Math.round(c.g * 255)} ${Math.round(c.b * 255)}`;
    r.addColorStop(0, `rgb(${q} / ${al})`); r.addColorStop(1, `rgb(${q} / 0)`); g.fillStyle = r; g.fillRect(-1, -1, 2, 2); g.restore();
  };
  const oval = (px: number, py: number, rx: number, ry: number, col: string) => { g.fillStyle = col; g.beginPath(); g.ellipse(px, py, rx * s, ry * s, 0, 0, 7); g.fill(); };
  g.save(); g.beginPath(); g.rect(x, y, s, s); g.clip();
  g.fillStyle = skin; g.fillRect(x, y, s, s);
  const dark = mix(skin, '#3a1408', 0.42), warm = mix(skin, '#c2452e', 0.35), light = mix(skin, '#ffffff', 0.35), brow = mix(hairCol, '#1a100a', 0.45);
  // 肌の明暗
  for (const k of [-1, 1]) { blob(k * 0.6, -0.26, 0.1, 0.08, warm, 0.28); blob(k * 0.41, 0.15, 0.08, 0.045, dark, 0.38); blob(k * 1.15, -0.55, 0.08, 0.14, dark, 0.22); blob(k * 0.2, -0.24, 0.03, 0.035, dark, 0.65); }
  blob(0, -0.05, 0.03, 0.12, light, 0.5); blob(0, 0.4, 0.16, 0.06, light, 0.35); blob(0, -0.33, 0.07, 0.025, dark, 0.6); blob(0, -0.68, 0.1, 0.03, dark, 0.3); blob(0, -0.98, 0.5, 0.12, dark, 0.55);
  // ひげ
  const beard = rnd();
  if (beard < 0.24) { const al = beard < 0.1 ? 0.75 : 0.28; for (const [a, h, w, t] of [[0, -0.86, 0.22, 0.06], [0.55, -0.74, 0.1, 0.06], [-0.55, -0.74, 0.1, 0.06], [0.98, -0.5, 0.045, 0.1], [-0.98, -0.5, 0.045, 0.1], [0, -0.41, 0.085, 0.014]]) blob(a, h, w, t, brow, al); }
  // 目
  const eye = 0.42 + rnd() * 0.05, ew = 0.036 + rnd() * 0.005, eh = 0.021 + rnd() * 0.004, tilt = (rnd() - 0.4) * 0.014, iris = ['#3b2414', '#2a1a10', '#4d3219', '#5a6b4a', '#4a6a86'][Math.floor(rnd() ** 1.6 * (hairCol === '#17140f' ? 3 : 5))], bw = 0.013 + rnd() * 0.007;
  for (const k of [-1, 1]) {
    const [px, py] = P(k * eye, 0.07);
    oval(px, py, ew, eh, '#f7f4ef');
    oval(px, py + 0.001 * s, eh * 0.9, eh * 0.98, iris); oval(px, py + 0.001 * s, eh * 0.45, eh * 0.5, '#080606'); oval(px - 0.005 * s, py - 0.006 * s, 0.005, 0.005, '#ffffff');
    g.lineCap = 'round'; g.strokeStyle = '#20120c'; g.lineWidth = 0.0075 * s; g.beginPath(); g.ellipse(px, py + 0.002 * s, ew * s, eh * 1.08 * s, 0, Math.PI * 1.04, Math.PI * 1.96); g.stroke(); // 上まぶた
    g.strokeStyle = mix(skin, '#3a1408', 0.3); g.lineWidth = 0.004 * s; g.beginPath(); g.ellipse(px, py, ew * 0.95 * s, eh * 1.15 * s, 0, 0.35, Math.PI - 0.35); g.stroke();
    const [bx, by] = P(k * eye, 0.26); g.strokeStyle = brow; g.lineWidth = bw * s; g.beginPath(); // まゆ
    g.moveTo(bx - k * 0.036 * s, by + 0.004 * s); g.quadraticCurveTo(bx + k * 0.008 * s, by - (0.014 - tilt) * s, bx + k * 0.043 * s, by + (0.008 + tilt) * s); g.stroke();
  }
  // 鼻の穴と口
  for (const k of [-1, 1]) { const [px, py] = P(k * 0.075, -0.31); oval(px, py, 0.007, 0.005, mix(skin, '#2a0c06', 0.65)); }
  const mw = 0.094 + rnd() * 0.016, [mx, my] = P(0, -0.52), smile = (rnd() - 0.3) * 0.008, lip = mix(skin, '#a8342e', 0.5);
  g.fillStyle = lip; g.beginPath(); g.moveTo(mx - mw * s, my); g.quadraticCurveTo(mx - 0.015 * s, my - 0.017 * s, mx, my - 0.01 * s); g.quadraticCurveTo(mx + 0.015 * s, my - 0.017 * s, mx + mw * s, my); g.quadraticCurveTo(mx, my + 0.05 * s, mx - mw * s, my); g.fill();
  g.strokeStyle = mix(skin, '#3a0c0a', 0.75); g.lineWidth = 0.007 * s; g.beginPath(); g.moveTo(mx - mw * s, my - smile * s); g.quadraticCurveTo(mx, my + smile * 1.5 * s + 0.002 * s, mx + mw * s, my - smile * s); g.stroke();
  // 髪の生え際。髪の部品との境目が目立たないように、頭にも描いておく
  g.fillStyle = shaved ? mix(hairCol, skin, 0.22) : hairCol; g.beginPath();
  const line: [number, number][] = [[-Math.PI, -0.36], [-2, -0.2], [-1.55, 0], [-1.35, -0.08], [-1.22, 0.02], [-1.12, 0.36], [-0.86, 0.56], [-0.4, 0.64], [0, 0.66], [0.4, 0.64], [0.86, 0.56], [1.12, 0.36], [1.22, 0.02], [1.35, -0.08], [1.55, 0], [2, -0.2], [Math.PI, -0.36]];
  g.moveTo(x, y); for (const [a, h] of line) g.lineTo(...P(a, h)); g.lineTo(x + s, y); g.fill();
  g.restore();
}

import * as THREE from 'three';
import { BOX_D, BOX_HW, CIRCLE, GOAL_H, GOAL_HW, HL, HW, SPOT } from '../sim/const.ts';

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function grass() {
  const W = HL * 2 + 24, H = HW * 2 + 20;
  const tex = canvasTex(2048, 1400, (g) => {
    const px = 2048 / W;
    g.fillStyle = '#3c8f3a'; g.fillRect(0, 0, 2048, 1400);
    const n = 18, sw = (HL * 2) / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle = i % 2 ? '#47a043' : '#3b9139';
      g.fillRect((12 + i * sw) * px, 0, sw * px + 1, 1400);
    }
    // 芝のムラ
    for (let i = 0; i < 42000; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(20,60,20,.06)' : 'rgba(210,240,150,.045)';
      g.fillRect(Math.random() * 2048, Math.random() * 1400, 1 + Math.random() * 3, 2 + Math.random() * 5);
    }
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshLambertMaterial({ map: tex }));
  m.rotation.x = -Math.PI / 2;
  m.receiveShadow = true;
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
  const net = canvasTex(64, 64, (c) => { c.strokeStyle = 'rgba(255,255,255,.95)'; c.lineWidth = 5; c.strokeRect(0, 0, 64, 64); });
  net.wrapS = net.wrapT = THREE.RepeatWrapping;
  const panel = (pts: number[][], ru: number, rv: number) => {
    const b = new THREE.BufferGeometry();
    b.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap((i) => pts[i]), 3));
    b.setAttribute('uv', new THREE.Float32BufferAttribute([[0, 0], [ru, 0], [ru, rv], [0, 0], [ru, rv], [0, rv]].flat(), 2));
    return new THREE.Mesh(b, new THREE.MeshBasicMaterial({ map: net, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
  };
  for (const s of [-1, 1]) {
    const x = s * HL, X = s * (HL + 2.1), T = s * (HL + 0.9), H = GOAL_H + 0.06, r = 0.075;
    for (const z of [-GOAL_HW - 0.06, GOAL_HW + 0.06]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, H, 12), white);
      p.position.set(x, H / 2, z); p.castShadow = true; g.add(p);
      g.add(panel([[x, 0, z], [X, 0, z], [T, H, z], [x, H, z]], 8, 9));
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, GOAL_HW * 2 + 0.24, 12), white);
    bar.rotation.x = Math.PI / 2; bar.position.set(x, H, 0); bar.castShadow = true; g.add(bar);
    const Z = GOAL_HW + 0.06;
    g.add(panel([[X, 0, -Z], [X, 0, Z], [T, H, Z], [T, H, -Z]], 28, 10));
    g.add(panel([[x, H, -Z], [x, H, Z], [T, H, Z], [T, H, -Z]], 28, 4));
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

/** スタンドと観客。色は両チームのユニフォームから */
function stands(cols: string[]) {
  const g = new THREE.Group();
  const conc = new THREE.MeshLambertMaterial({ color: '#8391a6' }), dark = new THREE.MeshLambertMaterial({ color: '#33415c' }), roofM = new THREE.MeshLambertMaterial({ color: '#e9eef5' });
  const people: { x: number; y: number; z: number; r: number; side: number }[] = [];
  const ROWS = 20, RISE = 0.62, RUN = 0.95;
  const side = (len: number, place: (u: number, depth: number) => [number, number], rot: number, k: number) => {
    const holder = new THREE.Group();
    // 階段状の断面を押し出す
    const sh = new THREE.Shape();
    sh.moveTo(0, 0); sh.lineTo(0, 1.6);
    for (let r = 0; r < ROWS; r++) { sh.lineTo((r + 1) * RUN, 1.6 + r * RISE); sh.lineTo((r + 1) * RUN, 1.6 + (r + 1) * RISE); }
    sh.lineTo(ROWS * RUN, 0);
    const geo = new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false });
    const m = new THREE.Mesh(geo, conc);
    m.position.z = -len / 2;
    holder.add(m);
    const top = 1.6 + ROWS * RISE;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 8, len), dark);
    wall.position.set(ROWS * RUN + 0.3, top + 2, 0); holder.add(wall);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(ROWS * RUN * 0.8, 0.4, len), roofM);
    roof.position.set(ROWS * RUN * 0.62, top + 6.4, 0); roof.rotation.z = -0.07; holder.add(roof);
    const [px, pz] = place(0, 0);
    holder.position.set(px, 0, pz); holder.rotation.y = rot;
    g.add(holder);
    for (let r = 0; r < ROWS; r++) for (let i = 0; i < len / 0.78; i++) {
      const s = r * 311 + i * 7.7 + k * 97;
      if (hash(s) < 0.13) continue;
      const u = -len / 2 + 0.4 + i * 0.78 + (hash(s + 1) - 0.5) * 0.2;
      const [x, z] = place(u, (r + 0.45) * RUN);
      people.push({ x, y: 1.6 + r * RISE, z, r: hash(s + 2), side: u });
    }
  };
  side(118, (u, d) => [u, -HW - 7.5 - d], Math.PI / 2, 1);
  side(74, (u, d) => [HL + 9 + d, u], 0, 2);
  side(74, (u, d) => [-HL - 9 - d, u], Math.PI, 3);
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.8, 0.3), new THREE.MeshLambertMaterial(), people.length);
  const heads = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.16, 0), new THREE.MeshLambertMaterial(), people.length);
  const mt = new THREE.Matrix4(), c = new THREE.Color();
  const neutral = ['#f2f2f2', '#2d3a55', '#c9d3df', '#5d6b80', '#e7c9a0'];
  const skins = ['#f0c7a2', '#d9a77d', '#a8724a', '#6f4a31'];
  people.forEach((p, i) => {
    mt.makeTranslation(p.x, p.y + 0.42, p.z); mesh.setMatrixAt(i, mt);
    mt.makeTranslation(p.x, p.y + 0.95, p.z); heads.setMatrixAt(i, mt);
    const home = p.side * (p.x > HL ? -1 : 1) < (p.x < -HL ? 99 : p.x > HL ? -99 : 12);
    c.set(p.r < 0.68 ? cols[home ? 0 : 1] : neutral[Math.floor(hash(i) * neutral.length)]).multiplyScalar(0.75 + hash(i * 3) * 0.35);
    mesh.setColorAt(i, c);
    heads.setColorAt(i, c.set(skins[Math.floor(hash(i * 5) * 4)]));
  });
  g.add(mesh, heads);
  // 看板
  const words = ['ELEVEN ODYSSEY', '蒼天スタジアム', 'KICK THE SKY', 'イレブン・オデッセイ', 'SORA SPORTS', '星波サイダー'];
  const bg = ['#ffffff', '#ffce2e', '#e8412f', '#10245c', '#19a7c9', '#ffffff'], fg = ['#10245c', '#10245c', '#ffffff', '#ffce2e', '#ffffff', '#e8412f'];
  const ad = canvasTex(4096, 128, (q) => words.forEach((s, i) => {
    const w = 4096 / 6;
    q.fillStyle = bg[i]; q.fillRect(i * w, 0, w, 128);
    q.fillStyle = fg[i]; q.font = 'italic 900 74px "Hiragino Sans","Noto Sans JP",sans-serif'; q.textAlign = 'center'; q.textBaseline = 'middle';
    q.fillText(s, (i + 0.5) * w, 68, w - 60);
  }));
  ad.wrapS = THREE.RepeatWrapping;
  const board = (len: number, x: number, z: number, rot: number) => {
    const t = ad.clone(); t.repeat.x = len / 54; t.needsUpdate = true;
    const b = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.05), new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide }));
    b.position.set(x, 0.55, z); b.rotation.y = rot; g.add(b);
  };
  board(112, 0, -HW - 5, 0);
  for (const s of [-1, 1]) { board(28, s * (HL + 5.5), -20, -s * Math.PI / 2); board(28, s * (HL + 5.5), 20, -s * Math.PI / 2); }
  // 外周の地面
  const gr = new THREE.Mesh(new THREE.PlaneGeometry(260, 200), new THREE.MeshLambertMaterial({ color: '#4b6b55' }));
  gr.rotation.x = -Math.PI / 2; gr.position.y = -0.05; g.add(gr);
  return g;
}

export function buildStadium(cols: string[]) {
  const g = new THREE.Group();
  g.add(grass(), lines(), goals(), stands(cols));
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

import * as THREE from 'three';
import { bodyParts, drawFace, STYLES, type Part } from './body.ts';
import type { Match } from '../sim/match.ts';
import type { Kit, Player } from '../sim/types.ts';
import { lum } from '../ui/color.ts';
import { angDiff, clamp, hyp } from '../sim/util.ts';

const N = 25; // 選手22 + 主審 + 副審2
const SCALE = 1.24; // 引きの画面でも見分けやすいように少し大きく
const SKIN = ['#f6d2b4', '#eebd94', '#cf9a6b', '#a06f48', '#6d4730'];
const HAIR = ['#17140f', '#4a3222', '#7a5230', '#d9b25c'];
/** 左右で色が違う服の、模様の色になる袖 */
const HALF = 1;
/** 服の模様の番号（シェーダーと合わせる） */
const PATS = { stripe: 1, hoop: 2, check: 3, half: 4, sash: 5, sleeve: 0 } as const;
const REF: Kit = { shirt: '#1d1f24', shorts: '#1d1f24', socks: '#1d1f24', accent: '#e6ff4a', num: '#1d1f24' };

/** 顔の絵を並べる枚数（横×縦）と、1枚の大きさ */
const FX = 8, FY = 4, FACE = 256;
const hashOf = (t: string) => { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return h >>> 0; };

interface Pose {
  hip: number; pitch: number; roll: number; twist: number;
  leg: [number, number]; knee: [number, number]; // 前に上げる角度・膝の曲げ
  arm: [number, number]; abd: [number, number]; elbow: [number, number];
  head: number;
}
interface Vis { face: number; ph: number; w: number; x: number; z: number; seen: boolean; /** 髪型と、ボールを見る首の向き */ style: number; look: number }

export class PlayersView {
  group = new THREE.Group();
  private mesh = {} as Record<Part, THREE.InstancedMesh>;
  private nums: THREE.InstancedMesh;
  /** 標準画質で使う、足元の丸い影 */
  blobs: THREE.InstancedMesh;
  private atlas: HTMLCanvasElement;
  private faces: HTMLCanvasElement;
  private faceTex: THREE.CanvasTexture;
  private tex: THREE.CanvasTexture;
  private vis: Vis[] = [];
  private key = '';
  /** 描画に使った位置（カーソル表示などで使う） */
  pos: THREE.Vector3[] = [];

  constructor() {
    this.faces = document.createElement('canvas'); this.faces.width = FX * FACE; this.faces.height = FY * FACE;
    this.faceTex = new THREE.CanvasTexture(this.faces); this.faceTex.colorSpace = THREE.SRGBColorSpace; this.faceTex.anisotropy = 4;
    const gs = bodyParts();
    for (const k of Object.keys(gs) as Part[]) {
      const m = new THREE.InstancedMesh(gs[k][0], new THREE.MeshLambertMaterial({ vertexColors: true }), N * gs[k][1]);
      m.castShadow = k !== 'hand' && k !== 'neck' && k !== 'uarm'; m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.mesh[k] = m; this.group.add(m);
    }
    { // 頭には、選手ごとに違う顔の絵を貼る
      const at = new Float32Array(N * 2), hm = this.mesh.head.material as THREE.MeshLambertMaterial;
      for (let i = 0; i < N; i++) { at[i * 2] = (i % FX) / FX; at[i * 2 + 1] = 1 - (Math.floor(i / FX) + 1) / FY; }
      this.mesh.head.geometry.setAttribute('cell', new THREE.InstancedBufferAttribute(at, 2));
      hm.map = this.faceTex;
      hm.onBeforeCompile = (s) => {
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 cell;')
          .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = cell + (uv * 0.98 + 0.01) * vec2(${1 / FX}, ${1 / FY});`);
      };
    }
    for (const k of ['torso', 'sleeve'] as const) { // 服の模様は、絵を貼らずに位置から計算する
      const n = this.mesh[k].count, mt = this.mesh[k].material as THREE.MeshLambertMaterial, geo = this.mesh[k].geometry;
      geo.setAttribute('sub', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
      mt.onBeforeCompile = (s) => {
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 sub; varying vec3 vSub; varying vec3 vAt; varying float vPat;')
          .replace('#include <color_vertex>', '#include <color_vertex>\nvSub = color.rgb * sub.rgb; vPat = sub.a; vAt = position;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSub; varying vec3 vAt; varying float vPat;')
          .replace('#include <color_fragment>', `#include <color_fragment>
{ float w = ${k === 'torso' ? '0.066' : '0.045'}, m = 0.0; int pt = int(vPat + 0.5);
  float a = abs(fract(vAt.x / (w * 2.0)) - 0.5) * w * 2.0 - w * 0.5, b = abs(fract(vAt.y / (w * 2.0)) - 0.5) * w * 2.0 - w * 0.5;
  float fa = max(fwidth(vAt.x), 0.0005), fb = max(fwidth(vAt.y), 0.0005), sa = mix(smoothstep(-fa, fa, a), 0.5, smoothstep(w * 0.5, w * 1.5, fa)), sb = mix(smoothstep(-fb, fb, b), 0.5, smoothstep(w * 0.5, w * 1.5, fb));
  if (pt == 1) m = sa; else if (pt == 2) m = sb; else if (pt == 3) m = sa + sb - 2.0 * sa * sb; else if (pt == 4) m = smoothstep(-fa, fa, vAt.x);
  else if (pt == 5) m = 1.0 - smoothstep(-0.01, 0.01, abs(vAt.x * sign(vAt.z + 0.0001) * 1.15 + vAt.y - 0.27) - 0.06);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * vSub, m); }`);
      };
    }
    this.atlas = document.createElement('canvas');
    this.atlas.width = 1024; this.atlas.height = 512;
    this.tex = new THREE.CanvasTexture(this.atlas);
    this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    const g = new THREE.PlaneGeometry(0.35, 0.36, 6, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, -1.75 * p.getX(i) ** 2); // 背中の丸み
    const cell = new Float32Array(N * 2 * 2);
    for (let i = 0; i < N * 2; i++) { const c = i % N; cell[i * 2] = (c % 8) / 8; cell[i * 2 + 1] = 1 - (Math.floor(c / 8) + 1) / 4; }
    g.setAttribute('cell', new THREE.InstancedBufferAttribute(cell, 2));
    const mat = new THREE.MeshLambertMaterial({ map: this.tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -1 });
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 cell;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = cell + uv * vec2(0.125, 0.25);');
    };
    this.nums = new THREE.InstancedMesh(g, mat, N * 2);
    this.nums.frustumCulled = false;
    this.group.add(this.nums);
    this.blobs = new THREE.InstancedMesh(new THREE.CircleGeometry(0.62, 18).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#0a2008', transparent: true, opacity: 0.34, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), N);
    this.blobs.frustumCulled = false; this.blobs.visible = false;
    this.group.add(this.blobs);
    for (let i = 0; i < N; i++) { this.vis.push({ face: 0, ph: i * 1.3, w: 0, x: 0, z: 0, seen: false, style: 0, look: 0 }); this.pos.push(new THREE.Vector3()); }
  }

  kitOf(m: Match, p: Player): Kit {
    const t = m.teams[p.team];
    if (m.isGK(p)) return t.data.gk;
    return p.team === 1 && m.opts.useAway ? t.data.away : t.data.kit;
  }

  /** 袖の色と、胴と袖の模様 */
  private pattern(i: number, kit: Kit, c: THREE.Color) {
    const sub = kit.sub ?? kit.shirt, n = kit.pat ? PATS[kit.pat] : 0, put = (k: 'torso' | 'sleeve', j: number, p: number) => { const at = this.mesh[k].geometry.getAttribute('sub') as THREE.InstancedBufferAttribute; c.set(sub); at.setXYZW(j, c.r, c.g, c.b, p); at.needsUpdate = true; };
    put('torso', i, n);
    for (const j of [0, 1]) { put('sleeve', i + j * N, n === 1 || n === 2 || n === 3 ? n : 0); this.mesh.sleeve.setColorAt(i + j * N, c.set(kit.pat === 'sleeve' || (kit.pat === 'half' && j === HALF) ? sub : kit.shirt)); }
  }

  /** 交代などで見た目が変わった時だけ塗り直す */
  private paint(m: Match) {
    const key = m.p.map((p) => [p.info.name, p.info.skin, p.info.hair, m.isGK(p)].join('/')).join() + m.opts.useAway + JSON.stringify(m.teams.map((t) => [t.data.kit, t.data.away]));
    if (key === this.key) return;
    this.key = key;
    const g = this.atlas.getContext('2d')!, c = new THREE.Color();
    const fg = this.faces.getContext('2d')!;
    g.clearRect(0, 0, 1024, 512);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 104px "Arial Black",Impact,sans-serif';
    const set = (k: Part, i: number, col: string) => { c.set(col); for (let j = 0; j < this.mesh[k].count / N; j++) this.mesh[k].setColorAt(i + j * N, c); };
    for (let i = 0; i < N; i++) {
      const p = m.p[i], kit = p ? this.kitOf(m, p) : REF, gk = p && m.isGK(p);
      const skin = SKIN[p?.info.skin ?? 1], hair = HAIR[p?.info.hair ?? 0];
      set('torso', i, kit.shirt); this.pattern(i, kit, c); set('uarm', i, gk ? kit.shirt : skin); set('neck', i, skin); set('pelvis', i, kit.shorts); set('sleg', i, kit.shorts); set('shin', i, kit.socks);
      // 名前から決めるので、同じ選手はいつも同じ顔と髪型になる
      const h = hashOf(p ? p.info.name + p.info.no : `審判${i}`), style = this.vis[i].style = [0, 0, 0, 1, 1, 1, 2, 3, 4, 4][h % 10] % STYLES;
      drawFace(fg, (i % FX) * FACE, Math.floor(i / FX) * FACE, FACE, skin, hair, h, style === STYLES - 1);
      for (const k of ['hair0', 'hair1', 'hair2', 'hair3'] as const) set(k, i, hair);
      set('thigh', i, skin); set('farm', i, gk ? kit.shirt : skin); set('hand', i, gk ? '#f4f6f8' : skin);
      set('boot', i, p ? ['#f6f6f6', '#ff5533', '#20242c', '#d9ff3b'][(p.info.no * 7) % 4] : '#111111');
      if (p) {
        const x = (i % 8) * 128 + 64, y = Math.floor(i / 8) * 128 + 68;
        if (kit.pat && kit.pat !== 'sleeve') { g.strokeStyle = lum(kit.num) > 0.5 ? '#15181f' : '#f6f7fa'; g.lineWidth = 16; g.lineJoin = 'round'; g.strokeText(String(p.info.no), x, y, 110); } // 模様の上でも読めるようにふちどる
        g.fillStyle = kit.num; g.fillText(String(p.info.no), x, y, 118);
      }
    }
    this.tex.needsUpdate = this.faceTex.needsUpdate = true;
    for (const k in this.mesh) { const c = this.mesh[k as Part].instanceColor; if (c) c.needsUpdate = true; }
  }

  private pose(m: Match, p: Player | null, v: Vis, sp: number, time: number, i: number): Pose {
    const run = clamp(sp / 8.5, 0, 1.1), s = Math.sin(v.ph), idle = Math.sin(time * 2 + i) * 0.02;
    const amp = run * 0.95;
    const o: Pose = {
      hip: 0.9 + Math.abs(Math.cos(v.ph)) * 0.05 * run + idle * 0.3, pitch: 0.04 + run * 0.24, roll: 0, twist: s * 0.22 * run,
      leg: [s * amp + run * 0.12, -s * amp + run * 0.12],
      knee: [0.08 + run * (0.35 + 0.95 * Math.max(0, Math.cos(v.ph))), 0.08 + run * (0.35 + 0.95 * Math.max(0, -Math.cos(v.ph)))],
      arm: [-s * amp * 0.9, s * amp * 0.9], abd: [0.16 + run * 0.1, 0.16 + run * 0.1], elbow: [0.25 + run * 1.2, 0.25 + run * 1.2], head: 0,
    };
    if (!p) return o;
    const u = p.dur > 0 ? clamp(p.t / p.dur, 0, 1) : 0;
    const thrower = m.restart?.type === 'throwin' && m.restart.taker === p.id;
    switch (p.st) {
      case 'kick': {
        const hit = p.dur > 0 ? (p.dur - 0.2) / p.dur : 0.3; // 当たる瞬間
        const a = u < hit ? -0.2 - (u / hit) * 0.9 : -1.1 + Math.min(1, (u - hit) / 0.3 / (1 - hit)) * 2.35;
        o.leg = [-0.12, a]; o.knee = [0.25, u < hit ? 1.25 : clamp(1 - (u - hit) * 4, 0.05, 1)];
        o.pitch = u < hit ? 0.02 : 0.18; o.twist = u < hit ? -0.35 : 0.3;
        o.arm = [0.7, -0.6]; o.abd = [0.9, 0.7]; o.hip = 0.86;
        break;
      }
      case 'slide': {
        const e = Math.min(1, p.t / 0.1) * (p.t > p.dur - 0.2 ? (p.dur - p.t) / 0.2 : 1);
        o.hip = 0.9 - 0.68 * e; o.pitch = -0.75 * e; o.roll = 0.25 * e;
        o.leg = [0.55 * e, 1.35 * e]; o.knee = [1.7 * e, 0.05]; o.arm = [-0.9 * e, -0.3]; o.abd = [0.9 * e, 0.8 * e]; o.elbow = [0.2, 0.4];
        break;
      }
      case 'stagger': o.roll = Math.sin(u * 7) * 0.3; o.pitch = 0.35 * (1 - u); o.arm = [0.6, -0.4]; o.abd = [1, 1.1]; break;
      case 'down': {
        const e = Math.min(1, p.t / 0.22) * (p.t > p.dur - 0.35 ? Math.max(0, (p.dur - p.t) / 0.35) : 1);
        o.hip = 0.9 - 0.72 * e; o.pitch = 1.42 * e; o.leg = [0.15, -0.1]; o.knee = [0.5 * e, 0.15]; o.arm = [2.2 * e, 1.7 * e]; o.abd = [0.5, 0.6]; o.elbow = [0.5, 0.7];
        break;
      }
      case 'jump': o.leg = [-0.3, 0.35]; o.knee = [0.9, 0.8]; o.arm = [0.5, 0.3]; o.abd = [1.1, 1.1]; o.elbow = [0.8, 0.8]; o.pitch = u < 0.45 ? -0.18 : 0.3; o.head = u < 0.45 ? -0.3 : 0.4; break;
      case 'dive': {
        const e = clamp(p.t / 0.22, 0, 1) * (p.t > p.dur - 0.25 ? Math.max(0, (p.dur - p.t) / 0.25) : 1), side = -Math.cos(p.face) * Math.sign(p.diveZ || 1);
        const k = Math.min(1, Math.abs(p.diveZ) * 1.15);
        o.roll = -Math.sign(side) * 1.4 * e * k; o.hip = 0.9 - 0.62 * e * k * clamp((p.t - 0.1) / 0.45, 0.25, 1); o.pitch = 0.05;
        o.arm = [2.95 * e, 2.95 * e]; o.abd = [0.1, 0.1]; o.elbow = [0.1, 0.1]; o.leg = [0.25, -0.2]; o.knee = [0.5, 0.35];
        break;
      }
      case 'celebrate':
        if (p.id === m.scorer && m.goals.length) { // 得点者の喜び方は、選手と得点ごとに変わる
          const k = (p.info.no + m.goals.length) % 4;
          if (k === 1) { o.arm = [0.1, 0.1]; o.abd = [1.5, 1.5]; o.elbow = [0.05, 0.05]; o.roll = Math.sin(time * 3) * 0.3; o.pitch = 0.3; break; } // 飛行機
          if (k === 2 && sp < 4) { o.hip = 0.5; o.leg = [0.15, 0.15]; o.knee = [1.75, 1.75]; o.pitch = -0.25; o.arm = [0.9, 0.9]; o.abd = [1.1, 1.1]; o.elbow = [0.7, 0.7]; o.head = -0.3; break; } // ひざ立ち
          if (k === 3) { o.arm = [2.6 + Math.sin(time * 12) * 0.5, -0.4]; o.abd = [0.15, 0.7]; o.elbow = [0.5, 1.6]; if (sp < 1) o.hip += Math.abs(Math.sin(time * 6)) * 0.3; break; } // こぶしを突き上げる
        }
        o.arm = [2.7 + Math.sin(time * 9 + i) * 0.25, 2.7 - Math.sin(time * 9 + i) * 0.25]; o.abd = [0.45, 0.45]; o.elbow = [0.15, 0.15]; if (sp < 1) o.hip += Math.abs(Math.sin(time * 7 + i)) * 0.22; break;
      case 'dejected': o.head = 0.55; o.pitch = 0.16; o.arm = [0.25, 0.25]; o.abd = [0.55, 0.55]; o.elbow = [1.5, 1.5]; break;
      default:
        if (m.heading(p)) { const n = Math.abs(Math.sin(m.ball.headT * 7.5)); o.pitch = 0.1; o.head = -0.35 + (1 - n) * 0.35; o.abd = [0.95, 0.95]; o.elbow = [0.7, 0.7]; }
        else if (m.ball.held && m.ball.owner === p.id) { o.arm = [1.05, 1.05]; o.abd = [-0.08, -0.08]; o.elbow = [0.55, 0.55]; }
        else if (m.isGK(p) && sp < 2.5 && hyp(m.ball.x - p.x, m.ball.z - p.z) < 32) { o.hip = 0.82; o.pitch = 0.3; o.leg = [0.4, 0.4]; o.knee = [0.55, 0.55]; o.arm = [0.6, 0.6]; o.abd = [0.55, 0.55]; o.elbow = [0.7, 0.7]; }
    }
    if (thrower) { o.arm = [2.9, 2.9]; o.abd = [0, 0]; o.elbow = [0.35, 0.35]; if (p.st === 'kick') { o.pitch = 0.25; o.leg = [0.2, -0.3]; o.twist = 0; } }
    return o;
  }

  update(m: Match, alpha: number, dt: number, time: number) {
    this.paint(m);
    const R = new THREE.Matrix4(), B = new THREE.Matrix4(), T = new THREE.Matrix4(), A = new THREE.Matrix4(), C = new THREE.Matrix4(), L = new THREE.Matrix4();
    const e = new THREE.Euler(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const node = (out: THREE.Matrix4, parent: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
      L.compose(pv.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one);
      return out.multiplyMatrices(parent, L);
    };
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < N; i++) {
      const p = m.p[i] ?? null, v = this.vis[i];
      let x: number, z: number, y = 0, face: number;
      if (p) {
        if (p.off && m.phase !== 'dead') {
          for (const k in this.mesh) for (let j = 0; j < this.mesh[k as Part].count / N; j++) this.mesh[k as Part].setMatrixAt(i + j * N, zero);
          this.nums.setMatrixAt(i, zero); this.nums.setMatrixAt(i + N, zero); this.blobs.setMatrixAt(i, zero);
          continue;
        }
        x = p.ox + (p.x - p.ox) * alpha; z = p.oz + (p.z - p.oz) * alpha; y = p.y; face = p.face;
      } else { // 審判：表示だけ。ボールから少し離れてついていく
        const bx = m.ball.x, bz = m.ball.z;
        const tx = i === 22 ? bx - 6 * Math.sign(bx || 1) : clamp(i === 23 ? m.offsideLine(m.dir[0] > 0 ? 0 : 1) : -m.offsideLine(m.dir[0] > 0 ? 1 : 0), -52, 52);
        const tz = i === 22 ? clamp(bz - 9, -26, 26) : i === 23 ? 35.4 : -35.4;
        if (!v.seen) { v.x = tx; v.z = tz; }
        const dx = tx - v.x, dz = tz - v.z, d = hyp(dx, dz), st = Math.min(d, Math.min(7.5, d * 1.6) * dt);
        if (d > 0.3) { v.x += (dx / d) * st; v.z += (dz / d) * st; }
        x = v.x; z = v.z; face = d > 1.5 ? Math.atan2(dz, dx) : Math.atan2(bz - z, bx - x);
      }
      const jumped = !v.seen || hyp(x - this.pos[i].x, z - this.pos[i].z) > 2.5;
      const sp = p ? hyp(p.vx, p.vz) : dt > 0 ? Math.min(8, hyp(x - this.pos[i].x, z - this.pos[i].z) / dt) : 0;
      v.face = jumped ? face : v.face + angDiff(face, v.face) * (1 - Math.exp(-22 * dt));
      v.w += (sp - v.w) * (1 - Math.exp(-14 * dt));
      v.ph += dt * (3.4 + v.w * 1.32) * (v.w > 0.3 ? 1 : 0);
      v.seen = true;
      this.pos[i].set(x, y, z);
      this.blobs.setMatrixAt(i, L.makeScale(p?.st === 'slide' || p?.st === 'down' || p?.st === 'dive' ? 1.6 : 1.15, 1, 0.85).setPosition(x + 0.15, 0.025, z));

      const o = this.pose(m, p, v, v.w, time, i);
      R.compose(pv.set(x, y * SCALE, z), q.setFromEuler(e.set(0, Math.PI / 2 - v.face, 0)), one.set(SCALE, SCALE, SCALE)); one.set(1, 1, 1);
      node(B, R, 0, o.hip, 0, o.pitch, 0, o.roll);
      this.mesh.pelvis.setMatrixAt(i, B);
      node(T, B, 0, 0.04, 0, 0, o.twist, 0);
      this.mesh.torso.setMatrixAt(i, T);
      // 目はボールを追う。真後ろにあるときは無理に向かない
      const bd = hyp(m.ball.x - x, m.ball.z - z), to = angDiff(Math.atan2(m.ball.z - z, m.ball.x - x), v.face), free = !p || p.st === 'run' || p.st === 'kick';
      const want = free && bd > 1 && Math.abs(to) < 2.3 ? clamp(-to, -1.05, 1.05) : 0;
      v.look += (want - v.look) * (1 - Math.exp(-7 * dt));
      const down = free && bd <= 2.2 && m.ball.y < 1 ? 0.2 : 0;
      node(A, T, 0, 0.44, 0, o.head * 0.4 - o.pitch * 0.5, v.look * 0.35 - o.twist * 0.7, 0);
      node(C, A, 0, 0.13, 0.004, 0, 0, 0); this.mesh.neck.setMatrixAt(i, C);
      node(C, A, 0, 0.3, 0.018, o.head * 0.7 + down, v.look * 0.65, 0);
      this.mesh.head.setMatrixAt(i, C);
      for (let k = 0; k < STYLES - 1; k++) this.mesh[`hair${k}` as Part].setMatrixAt(i, k === v.style ? C : zero);
      node(C, T, 0, 0.335, -0.15, 0, Math.PI, 0); this.nums.setMatrixAt(i, C);
      L.makeScale(0.55, 0.55, 0.55).setPosition(0, 0.36, 0.148); C.multiplyMatrices(T, L); this.nums.setMatrixAt(i + N, C);
      for (let j = 0; j < 2; j++) {
        const s = j ? -1 : 1, n = i + j * N;
        node(A, T, s * 0.194, 0.466, 0, -o.arm[j], 0, s * o.abd[j]);
        this.mesh.uarm.setMatrixAt(n, A); this.mesh.sleeve.setMatrixAt(n, A);
        node(C, A, 0, -0.27, 0, -o.elbow[j], 0, 0); this.mesh.farm.setMatrixAt(n, C);
        node(A, C, 0, -0.27, 0, 0, 0, 0); this.mesh.hand.setMatrixAt(n, A);
        node(A, B, s * 0.092, -0.03, 0, -o.leg[j] - (p?.st === 'down' ? 0 : o.pitch), 0, s * 0.04);
        this.mesh.sleg.setMatrixAt(n, A); this.mesh.thigh.setMatrixAt(n, A);
        node(C, A, 0, -0.41, 0, o.knee[j], 0, 0); this.mesh.shin.setMatrixAt(n, C);
        node(A, C, 0, -0.41, 0, 0.05, 0, 0); this.mesh.boot.setMatrixAt(n, A);
      }
    }
    for (const k in this.mesh) this.mesh[k as Part].instanceMatrix.needsUpdate = true;
    this.nums.instanceMatrix.needsUpdate = true;
    this.blobs.instanceMatrix.needsUpdate = true;
  }
}

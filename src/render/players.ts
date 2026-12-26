import * as THREE from 'three';
import { human, HW, paintFace, REGION } from './human.ts';
import { hashOf, lookOf } from './looks.ts';
import type { Match } from '../sim/match.ts';
import type { Kit, Look, Player } from '../sim/types.ts';
import { lum } from '../ui/color.ts';
import { angDiff, clamp, hyp } from '../sim/util.ts';

const N = 25; // 選手22 + 主審 + 副審2
const SCALE = 1.36; // 引きの画面でも見分けやすいように少し大きく（人体の身長は1.66）
const SKIN = ['#f3c9a8', '#eebd94', '#cf9a6b', '#a06f48', '#7a5036', '#573624'];
const HAIR = ['#17140f', '#4a3222', '#7a5230', '#d9b25c'];
/** 服の模様の番号（シェーダーと合わせる） */
const PATS = { stripe: 1, hoop: 2, check: 3, half: 4, sash: 5, sleeve: 6 } as const;
const REF: Kit = { shirt: '#1d1f24', shorts: '#1d1f24', socks: '#1d1f24', accent: '#e6ff4a', num: '#1d1f24' };

/** 顔の絵を並べる枚数（横×縦）と、1枚の大きさ */
const FX = 8, FY = 4; let FACE = 384;

/** 1人分の色と体つきを入れ、顔を描く */
export function dress(body: ReturnType<typeof human>, g: CanvasRenderingContext2D, i: number, x: number, y: number, s: number, o: { skin: number; hair: number; kit: Kit; gk: boolean; seed: number; num: boolean; boot: string; look: Look }) {
  const c = new THREE.Color(), { kit, look } = o, set = (r: keyof typeof REGION, col: string) => { c.set(col); body.put(i, HW.color + REGION[r], c.r, c.g, c.b, 0); };
  const skin = SKIN[o.skin] ?? SKIN[1], hair = look.hairCol ?? HAIR[o.hair] ?? HAIR[0];
  set('skin', skin); set('head', skin); set('arm', o.gk ? kit.shirt : skin); set('hand', o.gk ? '#f4f6f8' : skin);
  set('shirt', kit.shirt); set('sleeve', kit.pat === 'sleeve' ? kit.sub! : kit.shirt); set('shorts', kit.shorts); set('sock', kit.socks);
  set('boot', o.boot); set('sole', '#2a2d33'); set('hair', hair); set('eye', '#f2efe9');
  body.put(i, HW.morph, look.build, look.asian, look.african, look.jaw);
  body.put(i, HW.morph + 1, look.nose, look.hair + 1, kit.pat ? PATS[kit.pat] : 0, o.num ? 1 : 0);
  c.set(kit.sub ?? kit.shirt); body.put(i, HW.sub, c.r, c.g, c.b, look.eye); body.put(i, HW.face, look.long, look.ridge, look.lean, o.skin > 1 || look.asian > 0.5 ? 0 : o.hair >= 2 || o.seed % 5 < 2 ? 1 + (o.seed >> 4) % 2 : 0);
  paintFace(g, x, y, s, skin, hair, o.seed, look);
}

interface Pose {
  hip: number; pitch: number; roll: number; twist: number;
  leg: [number, number]; knee: [number, number]; // 前に上げる角度・膝の曲げ
  arm: [number, number]; abd: [number, number]; elbow: [number, number];
  head: number;
  out: [number, number]; // 足を外へ開く角度
}
interface Vis { face: number; ph: number; w: number; x: number; z: number; seen: boolean; /** ボールを見る首の向き */ look: number }

export class PlayersView {
  group = new THREE.Group();
  private body: ReturnType<typeof human>;
  /** 標準画質で使う、足元の丸い影 */
  blobs: THREE.InstancedMesh;
  private atlas: HTMLCanvasElement;
  private faces: HTMLCanvasElement;
  private faceTex: THREE.CanvasTexture;
  private tex: THREE.CanvasTexture;
  private vis: Vis[] = [];
  private key = '';
  private ones: string[] = [];
  private size: number[] = [];
  /** 描画に使った位置（カーソル表示などで使う） */
  pos: THREE.Vector3[] = [];

  constructor() {
    this.faces = document.createElement('canvas'); this.faces.width = FX * FACE; this.faces.height = FY * FACE;
    this.faceTex = new THREE.CanvasTexture(this.faces); this.faceTex.colorSpace = THREE.SRGBColorSpace; this.faceTex.anisotropy = 4;
    this.atlas = document.createElement('canvas'); this.atlas.width = 1024; this.atlas.height = 512;
    this.tex = new THREE.CanvasTexture(this.atlas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    this.body = human(N, this.faceTex, this.tex, FX, FY);
    this.group.add(this.body.mesh);
    this.blobs = new THREE.InstancedMesh(new THREE.CircleGeometry(0.62, 18).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#0a2008', transparent: true, opacity: 0.34, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), N);
    this.blobs.frustumCulled = false; this.blobs.visible = false;
    this.group.add(this.blobs);
    for (let i = 0; i < N; i++) { this.vis.push({ face: 0, ph: i * 1.3, w: 0, x: 0, z: 0, seen: false, look: 0 }); this.pos.push(new THREE.Vector3()); }
  }

  /** 画質「軽い」では、体を粗い形で描く */
  rough(on: boolean) { this.body.rough(on); const f = on ? 256 : 384; if (f === FACE && this.faces.width === FX * f) return; FACE = f; this.faces.width = FX * f; this.faces.height = FY * f; this.faceTex.dispose(); this.key = ''; this.ones = []; }

  kitOf(m: Match, p: Player): Kit {
    const t = m.teams[p.team];
    if (m.isGK(p)) return t.data.gk;
    return p.team === 1 && m.opts.useAway ? t.data.away : t.data.kit;
  }

  /** 交代などで見た目が変わった時だけ塗り直す */
  private paint(m: Match) {
    const key = m.p.map((p) => [p.info.name, p.info.skin, p.info.hair, JSON.stringify(p.info.look), m.isGK(p)].join('/')).join() + m.opts.useAway + JSON.stringify(m.teams.map((t) => [t.data.kit, t.data.away]));
    if (key === this.key) return;
    this.key = key;
    const g = this.atlas.getContext('2d')!;
    const fg = this.faces.getContext('2d')!;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 104px "Arial Black",Impact,sans-serif';
    for (let i = 0; i < N; i++) {
      const p = m.p[i], kit = p ? this.kitOf(m, p) : REF, gk = p && m.isGK(p), h = hashOf(p ? p.info.name : `審判${i}`);
      const one = JSON.stringify([p?.info.name, p?.info.no, p?.info.skin, p?.info.hair, p?.info.look, p && m.teams[p.team].data.id, gk, kit]); if (one === this.ones[i]) continue; this.ones[i] = one; // 変わった選手だけ描き直す
      g.clearRect((i % 8) * 128, Math.floor(i / 8) * 128, 128, 128);
      const skin = p?.info.skin ?? 1, hair = p?.info.hair ?? 0;
      const look = p ? lookOf(m.teams[p.team].data.id, p.info, m.teams[p.team].data.players) : lookOf('', { no: i, name: `審判${i}` }); this.size[i] = SCALE * (1 + (look.tall / 180 - 1) * 1.25); // 身長の差は、遠目でも分かるように少し強める
      dress(this.body, fg, i, (i % FX) * FACE, Math.floor(i / FX) * FACE, FACE, { skin, hair, kit, gk: !!gk, seed: h, num: !!p, boot: p ? ['#f6f6f6', '#ff5533', '#20242c', '#d9ff3b'][(p.info.no * 7) % 4] : '#111111', look });
      if (p) {
        const x = (i % 8) * 128 + 64, y = Math.floor(i / 8) * 128 + 68;
        if (kit.pat && kit.pat !== 'sleeve') { g.strokeStyle = lum(kit.num) > 0.5 ? '#15181f' : '#f6f7fa'; g.lineWidth = 16; g.lineJoin = 'round'; g.strokeText(String(p.info.no), x, y, 110); } // 模様の上でも読めるようにふちどる
        g.fillStyle = kit.num; g.fillText(String(p.info.no), x, y, 118);
      }
    }
    this.tex.needsUpdate = this.faceTex.needsUpdate = true;
  }

  private pose(m: Match, p: Player | null, v: Vis, sp: number, time: number, i: number): Pose {
    const run = clamp(sp / 8.5, 0, 1.1), s = Math.sin(v.ph), idle = Math.sin(time * 2 + i) * 0.02;
    const amp = run * 0.95;
    const o: Pose = {
      hip: 0.9 + Math.abs(Math.cos(v.ph)) * 0.05 * run + idle * 0.3, pitch: 0.04 + run * 0.24, roll: 0, twist: s * 0.22 * run,
      leg: [s * amp + run * 0.12, -s * amp + run * 0.12],
      knee: [0.08 + run * (0.35 + 0.95 * Math.max(0, Math.cos(v.ph))), 0.08 + run * (0.35 + 0.95 * Math.max(0, -Math.cos(v.ph)))],
      arm: [-s * amp * 0.9, s * amp * 0.9], abd: [0.16 + run * 0.1, 0.16 + run * 0.1], elbow: [0.25 + run * 1.2, 0.25 + run * 1.2], head: 0, out: [0, 0],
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
      case 'feint': { // ボールの上を外へまたぎ、反対側へ抜ける
        const f = Math.sin(clamp(p.t / 0.2, 0, 1) * Math.PI), g = Math.sin(clamp((p.t - 0.15) / 0.29, 0, 1) * Math.PI), d = p.diveZ < 0 ? -1 : 1, a = d > 0 ? 0 : 1;
        o.hip = 0.88 - 0.1 * f - 0.05 * g; o.roll = d * (-0.3 * f + 0.34 * g); o.twist = d * 0.4 * f; o.pitch = 0.12 + 0.2 * g;
        o.leg = [0.1, 0.1]; o.knee = [0.4, 0.4]; o.leg[a] = 0.75 * f - 0.6 * g; o.knee[a] = 0.45 + 0.4 * g; o.out[a] = 0.6 * f; o.leg[1 - a] = -0.25 * f + 0.7 * g; o.out[1 - a] = 0.25 * g;
        o.arm = [0.3, 0.3]; o.abd = [0.9, 0.9]; o.elbow = [0.7, 0.7];
        break;
      }
      case 'cut': { // 踏ん張って止まり、足の内側で引き戻す
        const f = Math.sin(clamp(p.t / 0.26, 0, 1) * Math.PI), g = clamp((p.t - 0.17) / 0.2, 0, 1), d = p.diveZ < 0 ? -1 : 1, a = d > 0 ? 0 : 1;
        o.hip = 0.9 - 0.18 * f; o.pitch = -0.16 * f + 0.28 * g; o.roll = d * 0.3 * f; o.twist = d * 0.5 * f;
        o.leg = [0, 0]; o.knee = [0.5, 0.5]; o.leg[1 - a] = -0.35 * f - 0.3 * g; o.knee[1 - a] = 0.8 * f + 0.4; o.leg[a] = 0.85 * f + 0.3 * g; o.knee[a] = 0.35; o.out[a] = 0.3 * f;
        o.arm = [0.4, -0.2]; o.abd = [1, 1]; o.elbow = [0.6, 0.6];
        break;
      }
      case 'volley': { // 体を横に倒し、足を水平に振り抜く
        const w = clamp(p.t / 0.2, 0, 1), f = clamp((p.t - 0.11) / 0.13, 0, 1), e = w * clamp((p.dur - p.t) / 0.3, 0, 1);
        o.roll = 0.72 * e; o.pitch = -0.38 * e; o.hip = 0.9 - 0.05 * e; o.twist = (-0.6 * w + 1.25 * f) * e;
        o.leg = [-0.05, (-0.75 * w + 2.45 * f) * e]; o.knee = [0.3 * e, (1.5 * w * (1 - f) + 0.08) * e]; o.arm = [0.9 * e, -0.7 * e]; o.abd = [1.35 * e + 0.16, 1.1 * e + 0.16]; o.elbow = [0.4, 0.5];
        break;
      }
      case 'dhead': { // 前へ飛び込み、腹ばいで着地して起き上がる
        const w = clamp(p.t / 0.18, 0, 1), up = clamp((p.dur - p.t) / 0.4, 0, 1), e = w * up, land = clamp((p.t - 0.25) / 0.2, 0, 1);
        o.pitch = 1.4 * e; o.hip = 0.9 - (0.08 + 0.62 * land) * e; o.head = -0.75 * e;
        o.leg = [-1.25 * e, -1.5 * e]; o.knee = [0.45 * e, 0.2 * e]; o.arm = [(0.9 + 1.2 * land) * e, (0.9 + 1.2 * land) * e]; o.abd = [0.9 * e, 0.9 * e]; o.elbow = [0.7, 0.7];
        break;
      }
      case 'over': { // 後ろへ倒れながら跳び、頭の上で蹴る
        const w = clamp(p.t / 0.18, 0, 1), f = clamp((p.t - 0.14) / 0.1, 0, 1), land = clamp((p.t - 0.38) / 0.17, 0, 1), up = clamp((p.dur - p.t) / 0.45, 0, 1), e = w * up;
        o.pitch = -1.5 * e; o.hip = 0.9 - 0.7 * land * up; o.head = 0.4 * e;
        const hi = (1 - land) * up;
        o.leg = [(1.9 - 0.9 * f) * hi + 1.2 * land * up, (0.6 + 2.2 * f) * hi + 1.5 * land * up]; o.knee = [0.9 * e, (1.1 * (1 - f) + 0.05) * e]; o.arm = [-0.8 * e, -0.8 * e]; o.abd = [1.1 * e, 1.1 * e]; o.elbow = [0.35, 0.35];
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
    const zero = new THREE.Matrix4().makeScale(0, 0, 0), { at, bone } = this.body;
    const off = (a: string, b: string, k: 'x' | 'y' | 'z') => at[b][k] - at[a][k];
    const len = (a: string, b: string) => -at[a].distanceTo(at[b]);
    for (let i = 0; i < N; i++) {
      const p = m.p[i] ?? null, v = this.vis[i];
      let x: number, z: number, y = 0, face: number;
      if (p) {
        if (p.off && m.phase !== 'dead') {
          this.body.hide(i); this.blobs.setMatrixAt(i, zero);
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
      // ドリブル中は、球に触る瞬間と足の運びをそろえる
      const ours = !!p && m.ball.owner === i && !m.ball.held && m.ball.head < 0 && p.st === 'run' && v.w > 0.6 && m.ball.drib !== undefined;
      if (ours) v.ph += angDiff(m.ball.drib!, v.ph) * (1 - Math.exp(-14 * dt));
      v.seen = true;
      this.pos[i].set(x, y, z);
      this.blobs.setMatrixAt(i, L.makeScale(p?.st === 'slide' || p?.st === 'down' || p?.st === 'dive' || p?.st === 'dhead' || p?.st === 'over' ? 1.6 : 1.15, 1, 0.85).setPosition(x + 0.15, 0.025, z));

      const o = this.pose(m, p, v, v.w, time, i);
      R.compose(pv.set(x, y * SCALE, z), q.setFromEuler(e.set(0, Math.PI / 2 - v.face, 0)), one.setScalar(this.size[i])); one.set(1, 1, 1);
      node(B, R, 0, o.hip, 0, o.pitch, 0, o.roll);
      bone(i, 'pelvis', B);
      node(T, B, 0, off('pelvis', 'torso', 'y'), 0, 0, o.twist, 0);
      bone(i, 'torso', T);
      // 目はボールを追う。真後ろにあるときは無理に向かない
      const bd = hyp(m.ball.x - x, m.ball.z - z), to = angDiff(Math.atan2(m.ball.z - z, m.ball.x - x), v.face), free = !p || p.st === 'run' || p.st === 'kick';
      const want = free && bd > 1 && Math.abs(to) < 2.3 ? clamp(-to, -1.05, 1.05) : 0;
      v.look += (want - v.look) * (1 - Math.exp(-7 * dt));
      const down = free && bd <= 2.2 && m.ball.y < 1 ? 0.2 : 0;
      node(A, T, 0, off('torso', 'neck', 'y'), off('torso', 'neck', 'z'), o.head * 0.4 - o.pitch * 0.5, v.look * 0.35 - o.twist * 0.7, 0);
      bone(i, 'neck', A);
      node(C, A, 0, off('neck', 'head', 'y'), off('neck', 'head', 'z'), o.head * 0.7 + down, v.look * 0.65, 0);
      bone(i, 'head', C);
      for (let j = 0; j < 2; j++) {
        const s = j ? -1 : 1, u = `uarm${j}`, f = `farm${j}`, t = `thigh${j}`, h = `shin${j}`;
        node(A, T, off('torso', u, 'x'), off('torso', u, 'y'), off('torso', u, 'z'), -o.arm[j], 0, s * o.abd[j]);
        bone(i, u, A);
        node(C, A, 0, len(u, f), 0, -o.elbow[j], 0, 0); bone(i, f, C);
        node(A, C, 0, len(f, `hand${j}`), 0, 0, 0, 0); bone(i, `hand${j}`, A);
        node(A, B, off('pelvis', t, 'x'), off('pelvis', t, 'y'), 0, -o.leg[j] - (p?.st === 'down' ? 0 : o.pitch), 0, s * (0.045 + o.out[j]));
        bone(i, t, A);
        node(C, A, 0, len(t, h), 0, o.knee[j], 0, 0); bone(i, h, C);
        node(A, C, 0, len(h, `foot${j}`), 0, 0.05, 0, -s * 0.045); bone(i, `foot${j}`, A);
      }
    }
    this.body.data.needsUpdate = true;
    this.blobs.instanceMatrix.needsUpdate = true;
  }
}

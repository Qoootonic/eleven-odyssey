import * as THREE from 'three';
import { human, HW, paintFace, REGION } from './human.ts';
import { hashOf, lookOf } from './looks.ts';
import type { Match } from '../sim/match.ts';
import type { Kit, Look, Player } from '../sim/types.ts';
import { lum } from '../ui/color.ts';
import { angDiff, clamp, hyp } from '../sim/util.ts';

const N = 25; // 選手22 + 主審 + 副審2
const SCALE = 1.36; // 引きの画面でも見分けやすいように少し大きく（人体の身長は1.66）
/** 見た目のボールの半径。選手と同じ倍率で大きくして、体との比率を本物に合わせる */
export const BALL_R = 0.15;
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
interface Vis { face: number; ph: number; w: number; x: number; z: number; seen: boolean; /** ボールを見る首の向き */ look: number; /** キーパーの手をボールへ伸ばす強さと、その行き先。toss は手で投げている間 */ reach: number; hx: number; hy: number; hz: number; toss: boolean;
  /** 球に触れる所。選手から見た球の位置（触れる瞬間）、触れるまでの秒（触れた後はマイナス）、合わせる強さ */
  c: { kind: 'foot' | 'head'; x: number; y: number; z: number; T: number; lead: number } | null; cw: number; leg: 0 | 1;
  /** 動きをつなぐための、前のコマの姿勢・切り替わる前の姿勢・切り替わってからの秒 */
  o: Pose | null; from: Pose | null; mode: string; bt: number; rise: boolean;
  /** 体の寄せと足首の補正の、今の量 */
  sh: THREE.Vector3; fix: [THREE.Vector3, THREE.Vector3]; low: boolean;
  /** スローインで投げている間か、今の蹴りの強さ（0〜1。強いほど大きく振り抜く） */
  thrown: boolean; pow: number }
/** a を b へ、1コマに lim まで近づける */
const chase = (a: THREE.Vector3, b: THREE.Vector3, lim: number) => { const d = a.distanceTo(b); return d <= lim ? a.copy(b) : a.lerp(b, lim / d); };
const KEYS = ['hip', 'pitch', 'roll', 'twist', 'head'] as const, PAIRS = ['arm', 'abd', 'elbow'] as const, LEGS = ['leg', 'knee', 'out'] as const;
/** 動きの切り替わりにかける秒。蹴る・飛ぶは素早く、走りに戻る時はゆっくり */
const JOIN: Partial<Record<Player['st'], number>> = { kick: 0.07, volley: 0.09, over: 0.1, dhead: 0.09, slide: 0.1, dive: 0.07, jump: 0.12, feint: 0.08, cut: 0.08, run: 0.24, celebrate: 0.35, dejected: 0.35 };
const smooth = (x: number) => { const u = clamp(x, 0, 1); return u * u * (3 - 2 * u); };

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
  /** 頭の上や手の中にある時の、球の見た目のずらし。体を大きく描いている分を合わせる */
  off = new THREE.Vector3();
  private offBy = -1;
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
    for (let i = 0; i < N; i++) { this.vis.push({ face: 0, ph: i * 1.3, w: 0, x: 0, z: 0, seen: false, look: 0, reach: 0, hx: 0, hy: 0, hz: 0, toss: false, c: null, cw: 0, leg: 1, o: null, from: null, mode: '', bt: 9, rise: false, sh: new THREE.Vector3(), fix: [new THREE.Vector3(), new THREE.Vector3()], low: false, thrown: false, pow: 0.5 }); this.pos.push(new THREE.Vector3()); }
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
    const taking = m.restart?.type === 'throwin' && m.restart.taker === p.id, thrower = taking || v.thrown;
    v.thrown = p.st === 'kick' && (taking || v.thrown);
    switch (p.st) {
      case 'kick': {
        if (v.toss) { // 手で投げる：後ろへ引いた腕を、下から前へ振る
          const w = clamp(p.t / Math.max(0.05, p.dur - 0.2), 0, 1), f = clamp((p.t - p.dur + 0.2) / 0.14, 0, 1);
          o.hip = 0.8; o.pitch = 0.2 + 0.25 * w; o.leg = [0.65 * w, -0.45 * w]; o.knee = [0.6, 0.5]; o.twist = -0.3 * w * (1 - f) + 0.3 * f;
          o.arm = [0.5, -0.9 * w * (1 - f) + 1.7 * f]; o.abd = [0.5, 0.15]; o.elbow = [0.6, 0.15];
          break;
        }
        const hit = p.dur > 0 ? (p.dur - 0.2) / p.dur : 0.3; // 当たる瞬間
        const a = u < hit ? -0.2 - (u / hit) * 0.9 : -1.1 + Math.min(1, (u - hit) / 0.45 / (1 - hit)) * (1.5 + 0.85 * v.pow);
        if (u < hit) v.pow = 0.5; else if (p.t - p.dur + 0.2 < 0.05) v.pow = clamp((hyp(m.ball.vx, m.ball.vz) - 9) / 16, 0, 1);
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
        // 沈んで踏み切り、体を伸ばして跳び、わき腹から落ち、ひざをついて起きる
        const k = Math.min(1, Math.abs(p.diveZ) * 1.15), lo = side > 0 ? 0 : 1, hi = 1 - lo, load = Math.sin(clamp(p.t / 0.2, 0, 1) * Math.PI), fly = smooth((p.t - 0.08) / 0.2), land = smooth((p.t - 0.34) / 0.2), rise = clamp((p.t - p.dur + 0.32) / 0.32, 0, 1);
        o.roll = -Math.sign(side) * (0.25 * load + 1.38 * e) * k; 
        const low = v.reach > 0.3 ? clamp((1.25 - v.hy) / 0.9, 0, 1) : 0.4; // 低い球ほど、早く体を倒して地面に近づける
        o.hip = 0.9 - 0.14 * load - 0.58 * e * k * clamp((p.t - 0.06) / (0.4 - 0.2 * low), 0.2, 1); o.pitch = 0.05 + 0.16 * load + 0.22 * land * e; o.twist = Math.sign(side) * 0.3 * e * k; o.head = -0.15 * e;
        o.arm[lo] = 0.6 + 2.35 * e; o.arm[hi] = 0.6 + 2.1 * e - 0.35 * land * e; o.abd = [0.14, 0.14]; o.elbow[lo] = 0.12; o.elbow[hi] = 0.2 + 0.3 * land * e;
        o.leg[lo] = 0.5 * load - 0.12 * fly * e + 0.3 * land * e; o.knee[lo] = 0.9 * load + 0.12 + 0.35 * land * e; // 踏み切る足は伸びきる
        o.leg[hi] = 0.3 * load + 0.75 * fly * e; o.knee[hi] = 0.4 * load + 1.15 * fly * e; o.out[lo] = -0.12 * e * k; o.out[hi] = 0.1; // 反対の足はひざを引き上げる
        if (rise > 0) { const u = Math.sin(rise * Math.PI); o.hip -= 0.2 * u; o.leg[hi] += 0.7 * u; o.knee[hi] += 0.7 * u; o.knee[lo] += 1.3 * u; }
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
        else if (m.ball.held && m.ball.owner === p.id) { o.pitch += 0.04; o.twist *= 0.4; }
        else if (this.guarding(m, p, v)) this.guard(m, p, v, o, time);
    }
    if (thrower) { o.arm = [2.9, 2.9]; o.abd = [0, 0]; o.elbow = [0.35, 0.35]; o.twist = 0; o.roll = 0; o.hip = 0.88; o.leg = [0.16, -0.2]; o.knee = [0.12, 0.2]; o.pitch = -0.12; o.head = 0;
      if (p.st === 'kick') { // 両足を地面につけたまま、反らした体を戻しながら投げる
        const f = smooth((p.t - p.dur + 0.3) / 0.24); o.pitch = -0.12 + 0.42 * f; o.arm = [2.9 - 1.5 * f, 2.9 - 1.5 * f]; o.elbow = [0.35 - 0.2 * f, 0.35 - 0.2 * f];
      }
    }
    return o;
  }

  private guarding(m: Match, p: Player, v: Vis) { return p.st === 'run' && m.isGK(p) && m.ball.owner !== p.id && v.w < (v.mode.includes('guard') ? 6.4 : 5.4) && m.inBox(p.team, p.x, p.z); }
  faceOf(i: number) { return this.vis[i].face; }

  /** キーパーの構え。球へ体を向けたまま、横は足を交差させずに、後ろは小さく下がる */
  private guard(m: Match, p: Player, v: Vis, o: Pose, time: number) {
    const b = m.ball, D = hyp(b.x - p.x, b.z - p.z), foe = b.owner >= 0 && m.p[b.owner].team !== p.team, shot = b.owner < 0 && b.shotBy >= 0 && m.p[b.shotBy].team !== p.team && b.vx * m.dir[p.team] < -6;
    const f = p.face, go = p.vx * Math.cos(f) + p.vz * Math.sin(f), lat = p.vx * Math.sin(f) - p.vz * Math.cos(f), side = clamp(Math.abs(lat) / 2.2, 0, 1), s = Math.sin(v.ph), c = Math.cos(v.ph);
    const near = foe && D < 6.5 ? smooth((6.5 - D) / 3) : 0, set = shot ? 1 : foe ? smooth((30 - D) / 14) * 0.7 : 0, calm = 1 - Math.max(set, near);
    o.roll = 0; o.head = -0.12; o.pitch = 0.16 + 0.16 * set + 0.12 * near; o.twist = 0;
    o.hip = 0.87 - 0.08 * set - 0.13 * near - 0.025 * Math.abs(Math.sin(time * 4.2)) * (shot ? 0 : set); // 細かく弾んで備え、打たれたら止まる
    const a = clamp(go / 3.2, -1, 1), bend = 0.26 + 0.24 * set + 0.3 * near;
    o.leg = [bend + s * 0.42 * a, bend - s * 0.42 * a];
    o.knee = [bend * 1.45 + Math.max(0, c * (a < 0 ? -1 : 1)) * 0.6 * Math.abs(a) + Math.max(0, c) * 0.4 * side, bend * 1.45 + Math.max(0, -c * (a < 0 ? -1 : 1)) * 0.6 * Math.abs(a) + Math.max(0, -c) * 0.4 * side];
    const open = 0.06 + 0.12 * set + 0.3 * near, step = 0.17 * side * s;
    o.out = [open + 0.05 * side + step, open + 0.05 * side + step];
    o.arm = [0.35 + 0.35 * set - 0.25 * near, 0.35 + 0.35 * set - 0.25 * near]; o.abd = [0.3 + 0.35 * set + 0.5 * near, 0.3 + 0.35 * set + 0.5 * near]; o.elbow = [1.1 - 0.3 * set - 0.6 * near, 1.1 - 0.3 * set - 0.6 * near];
    if (calm > 0.9) { o.arm[0] += s * 0.12 * Math.abs(a); o.arm[1] -= s * 0.12 * Math.abs(a); }
  }

  /** 姿勢が急に変わらないように、前の動きからなめらかにつなぐ */
  private join(v: Vis, o: Pose, st: Player['st'] | 'ref', mode: string, dt: number, cut: boolean) {
    const copy = (a: Pose): Pose => ({ ...a, leg: [...a.leg], knee: [...a.knee], arm: [...a.arm], abd: [...a.abd], elbow: [...a.elbow], out: [...a.out] });
    if (cut || !v.o) { v.o = copy(o); v.mode = mode; v.bt = 9; return; }
    if (mode !== v.mode) { v.rise = /^(dive|down|dhead|over|slide)/.test(v.mode); v.mode = mode; v.from = copy(v.o); v.bt = 0; }
    v.bt += dt;
    const D = st === 'run' && v.rise ? 0.4 : (st !== 'ref' && JOIN[st]) || 0.15, // 倒れた所からは、ゆっくり起き上がる
      u = smooth(v.bt / D), k = 1 - Math.exp(-34 * dt), f = v.from, w = v.o;
    if (u < 1 && f) {
      for (const n of KEYS) o[n] = f[n] + (o[n] - f[n]) * u;
      for (const n of [...PAIRS, ...LEGS]) for (const j of [0, 1]) o[n][j] = f[n][j] + (o[n][j] - f[n][j]) * u;
    }
    for (const n of KEYS) o[n] = w[n] + (o[n] - w[n]) * k; // 上半身は、さらに少しだけ遅れてついてくる
    for (const n of PAIRS) for (const j of [0, 1]) o[n][j] = w[n][j] + (o[n][j] - w[n][j]) * k;
    v.o = copy(o);
  }

  /** 球に触れる時刻と場所を先に読み、足か頭を合わせる準備をする */
  private touch(m: Match, p: Player, v: Vis, x: number, z: number, b: THREE.Vector3, late: number, dt: number) {
    const q = m.ball, own = q.owner === p.id, thrower = m.restart?.type === 'throwin' && m.restart.taker === p.id;
    const set = (kind: 'foot' | 'head', T: number, bx: number, by: number, bz: number, lead: number) => { if (!v.c || v.c.T < -0.02 || v.c.kind !== kind) { v.c = { kind, x: 0, y: 0, z: 0, T, lead }; } Object.assign(v.c, { T, x: bx - x - p.vx * T, y: by, z: bz - z - p.vz * T }); };
    const fly = (t: number): [number, number, number] => { const y = b.y - BALL_R; return [b.x + q.vx * t, Math.max(0, y < 0.03 && q.vy <= 0 ? 0 : y + q.vy * t - 6.25 * t * t) + BALL_R, b.z + q.vz * t]; };
    let on = false;
    if (p.st === 'kick' && !thrower && !v.thrown && !v.toss) {
      const T = p.dur - 0.2 - p.t + late;
      if (own && T > -0.02) { set('foot', Math.max(0, T), b.x + p.vx * T, q.held ? 0.62 : b.y, b.z + p.vz * T, 0.12); on = true; }
    } else if (p.st === 'volley' || p.st === 'dhead' || p.st === 'over') {
      const T = 0.2 - p.t + late;
      if (T > -0.005 && q.owner < 0) { const [bx, by, bz] = fly(Math.max(0, T)); set(p.st === 'dhead' ? 'head' : 'foot', Math.max(0, T), bx, by, bz, 0.2); on = true; }
    } else if (p.st === 'run' && q.owner < 0 && m.phase === 'play' && p.cool <= 0.1 && p.contact !== q.kickId && !(m.isGK(p) && m.inBox(p.team, p.x, p.z)) && hyp(b.x - x, b.z - z) < 9) {
      for (let t = 0; t <= 0.3; t += 1 / 60) {
        const [bx, by, bz] = fly(t), dx = bx - x - p.vx * t, dz = bz - z - p.vz * t, h = by - BALL_R, d = hyp(dx, dz);
        if (d > (h > 1.5 ? 1.05 : 0.95)) continue;
        if (h > 1.45 && h < 2.65 && q.vy - 12.5 * t < 3) { set('head', t, bx, by, bz, 0.24); on = true; }
        else if (h < 0.95 && Math.abs(angDiff(Math.atan2(dz, dx), v.face)) < 1.8) { set('foot', t, bx, by, bz, 0.18); on = true; }
        break;
      }
    }
    const c = v.c; if (!c) return;
    if (!on) { if (c.T > 0.05) c.T = -0.1; c.T -= dt; if (c.kind === 'foot') { const d = hyp(c.x, c.z) || 1; c.x += (c.x / d) * 1.6 * dt; c.z += (c.z / d) * 1.6 * dt; c.y += 1.4 * dt; } } // 触れた後は、そのまま振り抜く
    const want = c.T > 0 ? smooth(1 - c.T / c.lead) : smooth(1 + c.T / (c.kind === 'head' ? 0.32 : 0.16));
    v.cw += clamp(want - v.cw, -dt / 0.14, dt / (p.st === 'kick' ? 0.045 : 0.07));
    if (c.T < -0.35 && v.cw < 0.01) { v.c = null; v.cw = 0; }
  }

  /** 球を体に合わせてずらす量を決める */
  private carry(m: Match, dt: number, alpha: number) {
    const b = m.ball, o = b.owner >= 0 ? m.p[b.owner] : null, w = new THREE.Vector3(); let by = -1, k = 1 - Math.exp(-9 * dt);
    if (o && !o.off) {
      const s = this.size[o.id] ?? SCALE, fx = Math.cos(o.face), fz = Math.sin(o.face), y = b.oy + (b.y - b.oy) * alpha, top = 1.67 * s;
      if (m.phase === 'ready' && m.restart?.type === 'throwin' && m.restart.taker === o.id) { by = o.id; const u = o.st === 'kick' ? clamp(o.t / 0.15, 0, 1) : 0; w.set(fx * (0.34 * u - 0.12), top + 0.05 - y, fz * (0.34 * u - 0.12)); }
      else if (b.head === o.id) { by = o.id; w.set(-fx * 0.16, top - 1.68, -fz * 0.16); }
      else if (b.held && o.st === 'kick' && !this.vis[o.id].toss) { by = o.id; const u = smooth(1 - Math.max(0, o.dur - 0.2 - o.t) / 0.2); w.set(fx * 0.3 * u, (0.62 - BALL_R - y) * u, fz * 0.3 * u); } // 手から落として蹴る
    }
    if (by >= 0) k = by === this.offBy ? 1 - Math.exp(-28 * dt) : b.head === by ? 1 - Math.exp(-12 * dt) : 1;
    this.offBy = by; this.off.lerp(w, k);
  }

  /** キーパーの手の行き先を決める。持っている時はボールの両わき、飛んで来る時は体の前を通る所 */
  private hands(m: Match, p: Player, v: Vis, x: number, z: number, alpha: number, dt: number) {
    const b = m.ball, held = b.held && b.owner === p.id, bx = b.ox + (b.x - b.ox) * alpha + this.off.x, by = b.oy + (b.y - b.oy) * alpha + BALL_R + this.off.y, bz = b.oz + (b.z - b.oz) * alpha + this.off.z;
    let on = false;
    if (held && (p.st !== 'kick' || v.toss || p.dur - 0.2 - p.t > 0.1)) { on = true; v.hx = bx; v.hy = by; v.hz = bz; }
    else if (b.owner < 0 && (p.st === 'run' || p.st === 'dive') && m.inBox(p.team, p.x, p.z) && b.lastTouch !== p.id) {
      const vx = (b.x - b.ox) * 60, vy = (b.y - b.oy) * 60, vz = (b.z - b.oz) * 60, w = vx * vx + vz * vz, t = w > 9 ? ((x - bx) * vx + (z - bz) * vz) / w : -1;
      if (t > -0.03 && t < (p.st === 'dive' ? 0.6 : 0.42)) {
        const s = Math.max(0, t - 0.35 / Math.sqrt(w)), hx = bx + vx * s, hy = Math.max(BALL_R, by + vy * s - 6 * s * s), hz = bz + vz * s; // 体の少し手前で受ける
        if (hyp(hx - x, hz - z) < 2.4 && hy < 3.2) { on = true; const k = v.reach < 0.05 ? 1 : 1 - Math.exp(-25 * dt); v.hx += (hx - v.hx) * k; v.hy += (hy - v.hy) * k; v.hz += (hz - v.hz) * k; }
      }
    }
    v.reach += ((on ? 1 : 0) - v.reach) * (1 - Math.exp(-(on ? 18 : 9) * dt));
    v.toss = p.st === 'kick' && (held ? p.kick?.kind === 'pass' : v.toss);
  }

  update(m: Match, alpha: number, dt: number, time: number) {
    this.paint(m); this.carry(m, dt, alpha);
    const ball = new THREE.Vector3(m.ball.ox + (m.ball.x - m.ball.ox) * alpha, m.ball.oy + (m.ball.y - m.ball.oy) * alpha + BALL_R, m.ball.oz + (m.ball.z - m.ball.oz) * alpha).add(this.off);
    const F = [new THREE.Matrix4(), new THREE.Matrix4()], TH = [new THREE.Matrix4(), new THREE.Matrix4()], SH = [new THREE.Matrix4(), new THREE.Matrix4()], sh = new THREE.Vector3(), hp = new THREE.Vector3(), an = new THREE.Vector3(), q2 = new THREE.Quaternion(), sc2 = new THREE.Vector3(), sc = new THREE.Vector3();
    const R = new THREE.Matrix4(), B = new THREE.Matrix4(), T = new THREE.Matrix4(), A = new THREE.Matrix4(), C = new THREE.Matrix4(), L = new THREE.Matrix4();
    const e = new THREE.Euler(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const node = (out: THREE.Matrix4, parent: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
      L.compose(pv.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one);
      return out.multiplyMatrices(parent, L);
    };
    const inv = new THREE.Matrix4(), tg = new THREE.Vector3(), up = new THREE.Vector3(), ax = new THREE.Vector3(), M1 = new THREE.Matrix4(), M2 = new THREE.Matrix4(), qk = new THREE.Quaternion();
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
      const aim = p?.st === 'kick' && p.kick && hyp(p.kick.dx, p.kick.dz) > 0.1 && !m.restart ? Math.atan2(p.kick.dz, p.kick.dx) : face; // 振りかぶる間に、蹴る方へ体を向け始める
      v.face = jumped ? face : v.face + clamp(angDiff(aim, v.face) * (1 - Math.exp(-22 * dt)), -13 * dt, 13 * dt);
      v.w += (sp - v.w) * (1 - Math.exp(-14 * dt));
      v.ph += dt * (3.4 + v.w * 1.32) * (v.w > 0.3 ? 1 : 0);
      // ドリブル中は、球に触る瞬間と足の運びをそろえる
      const ours = !!p && m.ball.owner === i && !m.ball.held && m.ball.head < 0 && p.st === 'run' && v.w > 0.6 && m.ball.drib !== undefined;
      if (ours) v.ph += angDiff(m.ball.drib!, v.ph) * (1 - Math.exp(-14 * dt));
      v.seen = true;
      this.pos[i].set(x, y, z);
      this.blobs.setMatrixAt(i, L.makeScale(p?.st === 'slide' || p?.st === 'down' || p?.st === 'dive' || p?.st === 'dhead' || p?.st === 'over' ? 1.6 : 1.15, 1, 0.85).setPosition(x + 0.15, 0.025, z));

      const gk = !!p && m.isGK(p);
      const thrower = !!p && m.phase === 'ready' && m.restart?.type === 'throwin' && m.restart.taker === i && m.ball.owner === i;
      if (gk) this.hands(m, p, v, x, z, alpha, dt); else if (thrower) { v.reach = 1; v.hx = ball.x; v.hy = ball.y; v.hz = ball.z; } else v.reach = v.reach > 0.02 && p?.st === 'kick' ? v.reach * Math.exp(-12 * dt) : 0;
      if (p) this.touch(m, p, v, x, z, ball, (1 - alpha) / 60, dt);
      const c = v.c, w = c ? v.cw : 0, S = this.size[i];
      const o = this.pose(m, p, v, v.w, time, i);
      const crouch = !!p && this.guarding(m, p, v) ? 'guard' : '', thr = !!p && m.restart?.type === 'throwin' && m.restart.taker === i;
      this.join(v, o, p?.st ?? 'ref', `${p?.st}${crouch}${thr || v.thrown}${!!p && m.heading(p)}${v.toss}`, dt, jumped);
      if (jumped) { v.c = null; v.cw = 0; v.sh.set(0, 0, 0); v.fix[0].set(0, 0, 0); v.fix[1].set(0, 0, 0); }
      if (gk && v.reach > 0.02 && p.st === 'run' && v.hy > 2.3 * S / SCALE) { // 高い球には、片ひざを上げて跳びつく
        const l = clamp((v.hy - 2.3 * S / SCALE) / 0.6, 0, 1) * v.reach; y += 0.42 * l; o.leg[0] += 0.75 * l; o.knee[0] += 0.9 * l; o.leg[1] -= 0.15 * l; o.pitch -= 0.15 * l;
      }
      if (gk && v.reach > 0.02 && p.st === 'run') { // 低い球には、ひざを曲げて体ごとかがむ
        const l = clamp((1.15 - v.hy) / 0.95, 0, 1) * v.reach;
        o.hip -= 0.24 * l; o.pitch += 0.5 * l; o.leg = [o.leg[0] + 0.55 * l, o.leg[1] + 0.2 * l]; o.knee = [o.knee[0] + 0.85 * l, o.knee[1] + 0.8 * l];
      }
      if (gk && p.st === 'dive') { // 真上の球では、手が届く高さまでだけ跳ぶ。低い球では浮かない
        const k = Math.min(1, Math.abs(p.diveZ) * 1.15), hi = v.reach > 0.3 ? v.hy : 1.2;
        y = Math.min(y, Math.max(0, hi - (2.35 - 1.7 * k) * S / SCALE) / SCALE + 0.02 * k);
      }
      if (p?.st === 'jump') { if (c?.kind === 'head') v.low = true; if (v.low) y = 0; } else v.low = false;
      const air = p && (p.st === 'dhead' || p.st === 'over' || p.st === 'volley');
      if (c && w > 0) {
        if (c.kind === 'head') { if (!air) { o.pitch += (c.T > 0 ? -0.16 : 0.2) * w; o.head += (c.T > 0 ? -0.35 : 0.3) * w; } }
        else if (!air) { o.hip -= 0.07 * w; o.arm = [o.arm[0] + (0.5 - o.arm[0]) * w * 0.7, o.arm[1] + (-0.5 - o.arm[1]) * w * 0.7]; o.abd = [o.abd[0] + (0.8 - o.abd[0]) * w * 0.7, o.abd[1] + (0.65 - o.abd[1]) * w * 0.7]; } // 腕を開いて釣り合いを取る
      }
      R.compose(pv.set(x, y * SCALE, z), q.setFromEuler(e.set(0, Math.PI / 2 - v.face, 0)), one.setScalar(S)); one.set(1, 1, 1);
      node(B, R, 0, o.hip, 0, o.pitch, 0, o.roll);
      node(T, B, 0, off('pelvis', 'torso', 'y'), 0, 0, o.twist, 0);
      // 目はボールを追う。真後ろにあるときは無理に向かない
      const bd = hyp(m.ball.x - x, m.ball.z - z), to = angDiff(Math.atan2(m.ball.z - z, m.ball.x - x), v.face), free = !p || p.st === 'run' || p.st === 'kick';
      const want = free && bd > 1 && Math.abs(to) < 2.3 ? clamp(-to, -1.05, 1.05) : 0;
      v.look += (want - v.look) * (1 - Math.exp(-7 * dt));
      const down = free && bd <= 2.2 && m.ball.y < 1 ? 0.2 : 0;
      node(A, T, 0, off('torso', 'neck', 'y'), off('torso', 'neck', 'z'), o.head * 0.4 - o.pitch * 0.5, v.look * 0.35 - o.twist * 0.7, 0);
      node(C, A, 0, off('neck', 'head', 'y'), off('neck', 'head', 'z'), o.head * 0.7 + down, v.look * 0.65, 0);
      // 触れる所へ、体ごと寄せる：頭なら伸び上がるか沈み、足なら踏み込む
      sh.set(0, 0, 0);
      if (c && w > 0) {
        if (c.kind === 'head') {
          const d = hyp(c.x, c.z), ux = d > 0.2 ? c.x / d : Math.cos(v.face), uz = d > 0.2 ? c.z / d : Math.sin(v.face), g = BALL_R + 0.115 * S;
          hp.set(0, 0.09, 0.02).applyMatrix4(C); sh.set(x + c.x - ux * 0.88 * g - hp.x, c.y - 0.47 * g - hp.y, z + c.z - uz * 0.88 * g - hp.z);
          const l = hyp(sh.x, sh.z), lim = p!.st === 'dhead' ? 1.1 : 0.75; if (l > lim) { sh.x *= lim / l; sh.z *= lim / l; } sh.y = clamp(sh.y, -0.5, 1.1); sh.multiplyScalar(w);
        } else {
          const d = hyp(c.x, c.z) || 1, l = clamp(d - 0.74, d < 0.3 ? -0.2 : 0, 0.7) * w; sh.set((c.x / d) * l, 0, (c.z / d) * l);
          if (p!.st === 'over') sh.y = clamp(c.y - 1.75 - y, -0.4, 0.9) * w;
        }
      }
      chase(v.sh, sh, dt * (p?.st === 'dhead' || p?.st === 'kick' ? 9 : 5.5)); sh.copy(v.sh);
      if (sh.lengthSq() > 1e-8) for (const M of [B, T, A, C]) { const E = M.elements; E[12] += sh.x; E[13] += sh.y; E[14] += sh.z; }
      bone(i, 'pelvis', B); bone(i, 'torso', T); bone(i, 'neck', A); bone(i, 'head', C);
      const stand = !p || ['run', 'kick', 'feint', 'cut', 'stagger', 'jump', 'volley'].includes(p.st);
      if (v.reach > 0.02) inv.copy(T).invert();
      for (let j = 0; j < 2; j++) {
        const s = j ? -1 : 1, u = `uarm${j}`, f = `farm${j}`, t = `thigh${j}`, h = `shin${j}`;
        let bend = o.elbow[j];
        if (v.reach > 0.02) { // 手のひらがボールに届くよう、肩とひじの角度を逆算する
          const a = -len(u, f), c = -len(f, `hand${j}`) + 0.07, sx = off('torso', u, 'x'), sy = off('torso', u, 'y'), sz = off('torso', u, 'z');
          tg.set(v.hx, v.hy, v.hz).applyMatrix4(inv); tg.x += s * 0.115; tg.x -= sx; tg.y -= sy; tg.z -= sz; // ボールの両わき
          const D = clamp(tg.length(), 0.12, a + c - 0.005); tg.normalize();
          const th = Math.acos(clamp((D * D - a * a - c * c) / (2 * a * c), -1, 1)), hy = -(a + c * Math.cos(th)) / D, hz = (c * Math.sin(th)) / D;
          up.set(s * 0.75, -0.8, -0.35).addScaledVector(tg, -(s * 0.75 * tg.x - 0.8 * tg.y - 0.35 * tg.z)).normalize(); // ひじの向き：外・下
          ax.crossVectors(tg, up);
          M1.makeBasis(ax, tg, up); M2.set(1, 0, 0, 0, 0, hy, hz, 0, 0, -hz, hy, 0, 0, 0, 0, 1);
          qk.setFromRotationMatrix(M1.multiply(M2));
          q.setFromEuler(e.set(-o.arm[j], 0, s * o.abd[j])).slerp(qk, v.reach);
          A.multiplyMatrices(T, L.compose(pv.set(sx, sy, sz), q, one)); bend += (th - bend) * v.reach;
        } else node(A, T, off('torso', u, 'x'), off('torso', u, 'y'), off('torso', u, 'z'), -o.arm[j], 0, s * o.abd[j]);
        bone(i, u, A);
        node(C, A, 0, len(u, f), 0, -bend, 0, 0); bone(i, f, C);
        node(A, C, 0, len(f, `hand${j}`), 0, 0, 0, 0); bone(i, `hand${j}`, A);
        // 脚：まず姿勢どおりに置き、球と地面に合わせて足首の場所を直す
        const a = -len(t, h), k = -len(h, `foot${j}`), hx = off('pelvis', t, 'x'), hy = off('pelvis', t, 'y');
        node(TH[j], B, hx, hy, 0, -o.leg[j] - (p?.st === 'down' ? 0 : o.pitch), 0, s * (0.045 + o.out[j]));
        node(SH[j], TH[j], 0, -a, 0, o.knee[j], 0, 0);
        node(F[j], SH[j], 0, -k, 0, 0.05, 0, -s * 0.045);
        const fe = F[j].elements; an.set(fe[12], fe[13], fe[14]); const raw = sc2.copy(an); let moved = false;
        if (c && c.kind === 'foot' && w > 0 && j === v.leg) { // 足の甲を球の後ろへ当てる
          const d = hyp(c.x, c.z) || 1, ux = d > 0.1 ? c.x / d : Math.cos(v.face), uz = d > 0.1 ? c.z / d : Math.sin(v.face), g = BALL_R + 0.155 * S;
          an.lerp(hp.set(x + c.x - ux * g, c.y + 0.02, z + c.z - uz * g), w);
          F[j].decompose(hp, q2, sc); q.setFromEuler(e.set(p!.st === 'over' ? -1.2 : 0.42, Math.PI / 2 - Math.atan2(uz, ux), 0, 'YXZ')); e.order = 'XYZ'; F[j].compose(an, q2.slerp(q, w), sc); moved = true;
        }
        if (stand && ball.distanceTo(an) < 0.8) { // 足が球にめり込まないようにする
          const toe = tg.set(0, -0.055, 0.13).transformDirection(F[j]).multiplyScalar(0.141 * S), u = clamp(((ball.x - an.x) * toe.x + (ball.y - an.y) * toe.y + (ball.z - an.z) * toe.z) / toe.lengthSq(), 0, 1);
          hp.set(an.x + toe.x * u - ball.x, an.y + toe.y * u - ball.y, an.z + toe.z * u - ball.z); const gap = hp.length() - BALL_R - 0.05 * S;
          if (gap < 0) { const fl = hyp(hp.x, hp.z) || 1e-3; if (hp.y > BALL_R * 0.8) an.y -= gap; else { an.x -= (hp.x / fl) * gap; an.z -= (hp.z / fl) * gap; } moved = true; }
        }
        an.sub(raw); chase(v.fix[j], an, dt * (p?.st === 'kick' || air ? 30 : ball.distanceTo(raw) < 0.6 ? 16 : 9)); an.copy(raw).add(v.fix[j]); moved ||= v.fix[j].lengthSq() > 1e-6;
        if (!air && sh.y <= 0.02 && y < 0.02) { // 靴の底を地面より下げない
          const E = F[j].elements, low = Math.min(E[5] * -0.062 + E[9] * 0.14, E[5] * -0.062 + E[9] * -0.045) + an.y;
          if (low < 0) { an.y -= low; moved = true; }
        }
        if (moved) {
          inv.copy(B).invert(); tg.copy(an).applyMatrix4(inv); tg.x -= hx; tg.y -= hy;
          const D = clamp(tg.length(), 0.25, a + k - 0.004); tg.normalize();
          const th = Math.acos(clamp((D * D - a * a - k * k) / (2 * a * k), -1, 1)), cy = -(a + k * Math.cos(th)) / D, cz = -(k * Math.sin(th)) / D;
          up.set(-s * 0.12, 0, -1); if (tg.z > 0.9) up.set(0, -1, 0); up.addScaledVector(tg, -up.dot(tg)).normalize(); // ひざは前へ
          ax.crossVectors(tg, up); M1.makeBasis(ax, tg, up); M2.set(1, 0, 0, 0, 0, cy, cz, 0, 0, -cz, cy, 0, 0, 0, 0, 1);
          TH[j].multiplyMatrices(B, L.compose(pv.set(hx, hy, 0), qk.setFromRotationMatrix(M1.multiply(M2)), one));
          node(SH[j], TH[j], 0, -a, 0, th, 0, 0); pv.set(0, -k, 0).applyMatrix4(SH[j]); fe[12] = pv.x; fe[13] = pv.y; fe[14] = pv.z;
        }
        bone(i, t, TH[j]); bone(i, h, SH[j]); bone(i, `foot${j}`, F[j]);
      }
    }
    this.body.data.needsUpdate = true;
    this.blobs.instanceMatrix.needsUpdate = true;
  }
}

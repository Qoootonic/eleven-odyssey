import * as THREE from 'three';
import { HL, HW } from '../sim/const.ts';
import type { Match } from '../sim/match.ts';
import { clamp, hyp } from '../sim/util.ts';
import { PlayersView } from './players.ts';
import { buildStadium, disposeTree } from './stadium.ts';

const BALL_R = 0.17;
export const CURSOR_COLORS = ['#ffe03a', '#ff6f91'];

export class View {
  gl: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(33, 16 / 9, 1, 260);
  private sun = new THREE.DirectionalLight('#fff3dc', 2.7);
  private players = new PlayersView();
  private ball: THREE.Mesh;
  private blob: THREE.Mesh;
  private land: THREE.Mesh;
  private rings: THREE.Mesh[] = [];
  private stadium: THREE.Group | null = null;
  private look = new THREE.Vector3();
  private zoom = 0;
  private match: Match | null = null;
  private time = 0;
  /** タイトル画面などでゆっくり回り込む */
  attract = false;

  constructor(canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.toneMapping = THREE.NoToneMapping;
    this.scene.background = new THREE.Color('#9fd0f2');
    this.scene.fog = new THREE.Fog('#a9d3ef', 90, 230);
    this.scene.add(new THREE.HemisphereLight('#dcecff', '#5d8a55', 1.75));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const c = this.sun.shadow.camera;
    c.left = -42; c.right = 42; c.top = 32; c.bottom = -32; c.near = 10; c.far = 130;
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target, this.players.group);

    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#1c2c66';
    for (const [x, y, r] of [[30, 40, 13], [94, 88, 13], [158, 40, 13], [222, 88, 13], [62, 8, 11], [190, 120, 11], [126, 8, 9], [0, 100, 11], [256, 100, 11]]) {
      g.beginPath();
      for (let i = 0; i < 5; i++) g.lineTo(x + Math.cos(i * 1.2566 - 1.57) * r, y + Math.sin(i * 1.2566 - 1.57) * r);
      g.fill();
    }
    const bt = new THREE.CanvasTexture(cv); bt.colorSpace = THREE.SRGBColorSpace;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 20, 14), new THREE.MeshLambertMaterial({ map: bt, emissive: '#444444' }));
    this.ball.castShadow = true;
    const flat = (geo: THREE.BufferGeometry, color: string, opacity: number, y: number) => {
      const m = new THREE.Mesh(geo.rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      m.position.y = y; this.scene.add(m); return m;
    };
    this.blob = flat(new THREE.CircleGeometry(0.24, 20), '#04180a', 0.5, 0.03);
    this.land = flat(new THREE.RingGeometry(0.62, 0.78, 28), '#ffffff', 0.65, 0.03);
    for (const col of CURSOR_COLORS) {
      const r = flat(new THREE.RingGeometry(0.6, 0.78, 32), col, 0.95, 0.035);
      const tri = new THREE.Mesh(new THREE.CircleGeometry(0.34, 3).rotateX(-Math.PI / 2), r.material as THREE.Material);
      tri.position.x = 1.02; tri.scale.set(0.8, 1, 0.8);
      r.add(tri); this.rings.push(r);
    }
    this.scene.add(this.ball);
  }

  setMatch(m: Match) {
    this.match = m;
    if (this.stadium) { this.scene.remove(this.stadium); disposeTree(this.stadium); }
    this.stadium = buildStadium([m.teams[0].data.kit.shirt, (m.opts.useAway ? m.teams[1].data.away : m.teams[1].data.kit).shirt]);
    this.scene.add(this.stadium);
    this.look.set(m.ball.x, 0, m.ball.z * 0.5);
  }

  resize(w: number, h: number) {
    this.gl.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.gl.setSize(w, h, false);
    this.cam.aspect = w / h;
    // 縦長・正方形に近い画面では画角を広げ、横に見える範囲を保つ
    this.cam.fov = clamp(33 * Math.max(1, 1.62 / this.cam.aspect) ** 0.8, 33, 60);
    this.cam.updateProjectionMatrix();
  }

  render(alpha: number, dt: number) {
    const m = this.match;
    if (!m) return;
    this.time += dt;
    const b = m.ball, cut = m.phase === 'ready' && m.phaseT < 0.05;
    this.players.update(m, alpha, dt, this.time);
    const bx = b.ox + (b.x - b.ox) * alpha, by = b.oy + (b.y - b.oy) * alpha, bz = b.oz + (b.z - b.oz) * alpha;
    const mx = bx - this.ball.position.x, mz = bz - this.ball.position.z, d = hyp(mx, mz);
    this.ball.position.set(bx, by + BALL_R, bz);
    if (d > 0.001 && d < 3) this.ball.rotateOnWorldAxis(new THREE.Vector3(mz / d, 0, -mx / d), Math.min(1.1, d / BALL_R / 1.6));
    this.blob.position.x = bx; this.blob.position.z = bz;
    this.blob.scale.setScalar(1 + by * 0.12);
    // 浮き球の落下点
    let showLand = false;
    if (b.owner < 0 && b.shotBy < 0 && by > 1.2 && m.phase === 'play') {
      const i = m.path.findIndex((q, k) => k > 0 && q.y <= 0.05);
      if (i > 0) { showLand = true; this.land.position.x = m.path[i].x; this.land.position.z = m.path[i].z; }
    }
    this.land.visible = showLand;
    for (const t of [0, 1]) {
      const r = this.rings[t], c = m.p[m.ctrl[t].cur];
      r.visible = m.teams[t].human && !!c && !c.off && m.phase !== 'goal' && !this.attract;
      if (r.visible) { const q = this.players.pos[c.id]; r.position.x = q.x; r.position.z = q.z; r.rotation.y = -c.face; }
    }

    // カメラ
    const sc = m.phase === 'goal' && m.phaseT > 0.9 ? m.p[m.scorer] : null;
    const lead = m.phase === 'play' ? clamp(b.vx * 0.18, -4, 4) + m.dir[m.poss] * 2 : 0;
    let tx = sc ? sc.x : clamp(bx + lead, -HL + 13, HL - 13), tz = sc ? sc.z : clamp(bz * 0.7 - 1, -HW, 21);
    // セットプレーではキッカーとゴール前を一緒に映す
    const r = m.phase === 'ready' ? m.restart : null, gx = r ? HL * m.dir[r.team] : 0;
    const wide = !!r && (r.type === 'corner' || (r.type === 'freekick' && Math.abs(gx - r.x) < 36));
    if (wide) { tx = clamp((bx + gx) / 2, -HL + 12, HL - 12); tz = bz * 0.42 + 1; }
    const k = cut ? 1 : 1 - Math.exp(-(sc ? 3 : 4.2) * dt);
    this.look.x += (tx - this.look.x) * k; this.look.z += (tz - this.look.z) * k;
    this.zoom += ((sc ? 1 : wide ? -0.32 : 0) - this.zoom) * (cut ? 1 : 1 - Math.exp(-2.5 * dt));
    const h = 24 - this.zoom * 12, dist = 34 - this.zoom * 17;
    const sway = this.attract ? Math.sin(this.time * 0.12) * 14 : 0;
    this.cam.position.set(this.look.x + sway, h, this.look.z + dist);
    this.cam.lookAt(this.look.x, 0.8, this.look.z);
    this.sun.target.position.set(this.look.x, 0, this.look.z - 3);
    this.sun.position.set(this.look.x - 26, 56, this.look.z + 14);
    this.gl.render(this.scene, this.cam);
  }

  /** 選手の頭上の画面座標（0〜1）。画面外なら端に寄せる */
  screenOf(id: number, up = 2.75): { x: number; y: number; edge: boolean } {
    const v = this.players.pos[id].clone(); v.y += up;
    v.project(this.cam);
    const x = (v.x + 1) / 2, y = (1 - v.y) / 2;
    const cx = clamp(x, 0.04, 0.96), cy = clamp(y, 0.12, 0.94);
    return { x: cx, y: cy, edge: cx !== x || cy !== y };
  }
}

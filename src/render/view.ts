import { settings } from '../settings.ts';
import * as THREE from 'three';
import { HL, HW } from '../sim/const.ts';
import type { Match } from '../sim/match.ts';
import { clamp, hyp } from '../sim/util.ts';
import { BALL_R, PlayersView } from './players.ts';
import { landing } from '../sim/ball.ts';
import { flagUrl } from '../data/flags.ts';
import type { DayTime } from '../save.ts';
import type { Restart, Weather } from '../sim/types.ts';
import type { Level } from './quality.ts';
import type { ReplayPlayer } from './replay.ts';
import type { Nets } from './net.ts';
import { Fall, Fx, lookOf, skyTex } from './sky.ts';
import { buildStadium, crowdMotion, turfSnow, disposeTree, SUN, VENUES, type GrassId } from './stadium.ts';

export const CURSOR_COLORS = ['#ffe03a', '#ff6f91'];

/** 後ろへ細く消えていく光の尾 */
function trailTex() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 32;
  const g = c.getContext('2d')!, l = g.createLinearGradient(0, 0, 128, 0);
  l.addColorStop(0, 'rgb(255 206 46 / 0)'); l.addColorStop(1, 'rgb(255 236 160 / 1)'); g.fillStyle = l;
  for (const [y, h, x] of [[2, 5, 40], [12, 8, 0], [25, 5, 30]]) { g.beginPath(); g.moveTo(x, y + h / 2); g.lineTo(128, y); g.lineTo(128, y + h); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/** 選手の大きさの設定（1〜10）から、カメラの寄り具合を出す。一番引いた時と比べて1は約1.2倍、5は1.75倍、10は約2.6倍 */
export const nearOf = (n: number) => 2 - 2 / (1.75 * (n < 5 ? 1.1 : 1.08) ** (n - 5));
export class View {
  gl: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(33, 16 / 9, 1, 480);
  private hemi = new THREE.HemisphereLight('#dcecff', '#5d8a55', 1.75);
  private fall = new Fall();
  private fx = new Fx();
  private weather: Weather = 'sunny';
  private time0: DayTime = 'day';
  private wasGoal = false;
  /** 再生中のリプレイ */
  show: ReplayPlayer | null = null;
  private shown: ReplayPlayer | null = null;
  private sun = new THREE.DirectionalLight('#fff3dc', 2.7);
  private players = new PlayersView();
  private ball: THREE.Mesh;
  private blob: THREE.Mesh;
  private land: THREE.Mesh;
  private rings: THREE.Mesh[] = [];
  /** ダッシュ中の足元の光の尾と、その強さ（0〜1） */
  private trails: THREE.Mesh[] = [];
  private dash = [0, 0];
  private stadium: THREE.Group | null = null;
  nets: Nets | null = null;
  private look = new THREE.Vector3();
  private zoom = 0;
  private match: Match | null = null;
  /** フリーキック・PK・コーナーキック・ゴールキックで、キッカーの後ろから見る視点。k は切り替わり具合（0〜1） */
  private back = { k: 0, r: null as Restart | null, x: 0, z: 0, d: 1, on: false, t: 0, p: new THREE.Vector3(), to: new THREE.Vector3(), a: 0 };
  /** キッカーの後ろから見ている間の、画面の奥の向き（角度）。ふつうの視点なら null */
  get turned() { return this.back.on && !this.show ? this.back.a : null; }
  private time = 0;
  /** タイトル画面などでゆっくり回り込む */
  attract = false;
  /** 練習で目指す場所 */
  mark: { x: number; z: number } | null = null;
  private markMesh!: THREE.Mesh;
  private level: Level = 'high';
  private crowd = 0.2;
  /** 1=会場全体を見渡す、0=試合の視点 */
  wide = 0;
  /** ダッシュの光を出しておく残り秒 */
  private fast = [0, 0];
  /** 操作する選手が替わった時の、印のずれ */
  private glide = [{ id: -1, x: 0, z: 0 }, { id: -1, x: 0, z: 0 }];

  constructor(canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.toneMapping = THREE.NoToneMapping;
    this.scene.fog = new THREE.Fog('#bcd9ec', 130, 460);
    this.scene.add(this.hemi, this.fall.group, this.fx.group);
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
      m.position.y = y; m.renderOrder = -10 + y * 100; this.scene.add(m); return m; // 重なる順をいつも同じにする（網などと入れ替わって、ちらつかないように）
    };
    this.blob = flat(new THREE.CircleGeometry(0.24, 20), '#04180a', 0.5, 0.03);
    this.land = flat(new THREE.RingGeometry(0.62, 0.78, 28), '#ffffff', 0.65, 0.03);
    this.markMesh = flat(new THREE.RingGeometry(1.1, 1.6, 36), '#ffce2e', 0.95, 0.035);
    for (const col of CURSOR_COLORS) {
      const r = flat(new THREE.RingGeometry(0.6, 0.78, 32), col, 0.95, 0.035);
      const tri = new THREE.Mesh(new THREE.CircleGeometry(0.34, 3).rotateX(-Math.PI / 2), r.material as THREE.Material);
      tri.position.x = 1.02; tri.scale.set(0.8, 1, 0.8);
      r.add(tri); this.rings.push(r);
      const tr = flat(new THREE.PlaneGeometry(1, 1).translate(-0.5, 0, 0), '#ffffff', 1, 0.032);
      Object.assign(tr.material as THREE.MeshBasicMaterial, { map: trailTex() }); tr.visible = false; this.trails.push(tr);
    }
    this.scene.add(this.ball);
  }

  setMatch(m: Match, venue: number, grass: GrassId, time: DayTime = 'day') {
    this.match = m; this.show = this.shown = null; this.wasGoal = false; this.fx.stop();
    this.weather = m.opts.weather ?? 'sunny'; this.time0 = time;
    this.setVenue(venue, grass);
    this.look.set(m.ball.x, 0, m.ball.z * 0.5);
  }

  /** 天候と時間帯。色と明るさ、雨や雪を変える */
  setSky(w: Weather, t: DayTime) {
    this.weather = w; this.time0 = t;
    const l = lookOf(w, t), night = t === 'night';
    (this.scene.background as THREE.Texture | null)?.dispose();
    this.scene.background = skyTex(l, night && w === 'sunny');
    (this.scene.fog as THREE.Fog).color.set(l.fog);
    this.sun.color.set(l.sun); this.sun.intensity = l.sunK; this.sun.shadow.intensity = l.shade; this.hemi.intensity = l.hemi;
    turfSnow.value = w === 'snow' ? 1 : 0;
    this.fall.set(w);
    (this.ball.material as THREE.MeshLambertMaterial).color.set(w === 'snow' ? '#ff9a3c' : '#ffffff'); // 雪では見やすい色の球
    this.stadium?.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if (o.name === 'roof') m!.color.set(o.userData.color).multiplyScalar(l.dim);
      else if (o.name === 'lamp') m!.color.set(night || t === 'evening' || w === 'rain' ? '#fffdf0' : '#9aa6b5');
      else if (o.name === 'dark') m!.color.set(o.userData.color ?? '#ffffff').multiplyScalar(night ? 0.3 : l.dim);
      else if (o.name === 'shade') o.castShadow = w === 'sunny' && !night;
      else if (o.name === 'turf') m!.color.setScalar(w === 'rain' ? 0.8 : 1);
    });
  }
  /** 会場はそのままで、試合の中身だけを入れ替える（オンライン対戦のそろえ直し） */
  swap(m: Match) { this.match = m; }
  setVenue(venue: number, grass: GrassId) {
    const m = this.match!;
    if (this.stadium) { this.scene.remove(this.stadium); disposeTree(this.stadium); }
    this.stadium = buildStadium([m.teams[0].data.kit.shirt, (m.opts.useAway ? m.teams[1].data.away : m.teams[1].data.kit).shirt], m.teams.map((t) => flagUrl(t.data.id)), VENUES[venue], grass);
    this.scene.add(this.stadium);
    this.nets = this.stadium.getObjectByName('goals')!.userData.nets as Nets;
    this.setSky(this.weather, this.time0);
    this.thinCrowd();
  }
  /** 軽い=影なし・観客少なめ、標準=足元だけの影、きれい=本物の影と動く観客 */
  setQuality(q: Level) {
    this.level = q;
    this.sun.castShadow = q === 'high';
    this.players.blobs.visible = q === 'mid'; this.players.rough(q === 'low');
    this.thinCrowd();
    this.resize(this.size[0], this.size[1]);
  }
  private size: [number, number] = [1, 1];
  private thinCrowd() {
    this.fall.density({ low: 0.35, mid: 0.65, high: 1 }[this.level]);
    this.stadium?.traverse((o) => { if (o.userData.crowd) (o as THREE.InstancedMesh).count = Math.floor(o.userData.crowd * (this.level === 'low' ? 0.45 : this.level === 'mid' ? 0.75 : 1)); });
  }

  resize(w: number, h: number) {
    this.size = [w, h];
    this.gl.setPixelRatio(Math.min(devicePixelRatio, { low: 1, mid: 1.5, high: 2 }[this.level]));
    this.gl.setSize(w, h, false);
    this.cam.aspect = w / h;
    // 縦長・正方形に近い画面では画角を広げ、横に見える範囲を保つ
    this.cam.fov = clamp(33 * Math.max(1, 1.62 / this.cam.aspect) ** 0.8, 33, 60);
    this.cam.updateProjectionMatrix();
  }

  render(alpha: number, dt: number) {
    const show = this.show, m = show ? show.clip.m : this.match;
    if (!m) return;
    if (show) alpha = show.k;
    this.time += dt;
    this.crowd += ((m.phase === 'goal' ? 1 : 0.16) - this.crowd) * Math.min(1, dt * 4);
    crowdMotion.time.value = this.time * 2; crowdMotion.wave.value = this.level === 'high' ? this.crowd : 0;
    this.markMesh.visible = !!this.mark;
    if (this.mark) { this.markMesh.position.x = this.mark.x; this.markMesh.position.z = this.mark.z; this.markMesh.scale.setScalar(1 + Math.sin(this.time * 6) * 0.08); }
    const b = m.ball, cut = m.phase === 'ready' && m.phaseT < 0.05;
    this.players.update(m, alpha, dt, this.time);
    const of = this.players.off, bx = b.ox + (b.x - b.ox) * alpha + of.x, by = b.oy + (b.y - b.oy) * alpha + of.y, bz = b.oz + (b.z - b.oz) * alpha + of.z;
    const mx = bx - this.ball.position.x, mz = bz - this.ball.position.z, d = hyp(mx, mz);
    this.ball.position.set(bx, by + BALL_R, bz);
    if (d > 0.001 && d < 3) this.ball.rotateOnWorldAxis(new THREE.Vector3(mz / d, 0, -mx / d), Math.min(1.1, d / BALL_R / 1.6));
    this.nets?.update(dt, bx, by + BALL_R, bz, cut || this.shown !== show);
    this.blob.position.x = bx; this.blob.position.z = bz;
    this.blob.scale.setScalar(1 + by * 0.12);
    // 浮き球の落下点
    let showLand = false;
    if (b.owner < 0 && b.shotBy < 0 && by > (this.land.visible ? 0.35 : 1.2) && m.phase === 'play') {
      const q = landing(b);
      if (q) { showLand = true; this.land.position.x = q.x; this.land.position.z = q.z; }
    }
    this.land.visible = showLand && !show;
    const goal = m.phase === 'goal';
    if (goal && !this.wasGoal && !show && !m.noClock) { const t = m.goals[m.goals.length - 1]?.team ?? 0, k = t && m.opts.useAway ? m.teams[1].data.away : m.teams[t].data.kit; this.fx.burst(Math.sign(b.x) * (HL - 12), [k.shirt, k.shorts], this.level === 'low' ? 0.4 : 1); }
    if (!show) this.wasGoal = goal;
    const charge = !show && b.owner >= 0 && m.p[b.owner].st === 'kick' && m.p[b.owner].kick?.sup ? m.p[b.owner] : null;
    this.fx.update(dt, this.time, this.ball.position, show ? 0 : b.sup, charge ? this.players.pos[charge.id] : null, charge?.kick?.sup ?? 1);
    for (const t of [0, 1]) {
      const r = this.rings[t], c = m.p[m.ctrl[t].cur], tr = this.trails[t];
      tr.visible = false;
      if (m.hideCursor || show) { r.visible = false; continue; }
      r.visible = m.teams[t].human && !!c && !c.off && m.phase !== 'goal' && !this.attract && this.wide < 0.3;
      if (r.visible) { // 選手が替わった時は、ぱっと飛ばずに素早く滑って移る
        const q = this.players.pos[c.id], g = this.glide[t], k = Math.exp(-16 * dt), f = -this.players.faceOf(c.id);
        if (g.id !== c.id) { const far = g.id < 0 || cut || hyp(r.position.x - q.x, r.position.z - q.z) > 45; g.x = far ? 0 : r.position.x - q.x; g.z = far ? 0 : r.position.z - q.z; g.id = c.id; }
        g.x *= k; g.z *= k; r.position.x = q.x + g.x; r.position.z = q.z + g.z;
        r.rotation.y += Math.atan2(Math.sin(f - r.rotation.y), Math.cos(f - r.rotation.y)) * (1 - Math.exp(-14 * dt));
      } else this.glide[t].id = -1;
      // ダッシュ中は足元の輪が大きくなり、後ろに光の尾が伸びる
      const sp = c ? hyp(c.vx, c.vz) : 0, now = r.visible && c.sprint && sp > (this.fast[t] > 0 ? 6 : 6.8) && m.phase === 'play';
      this.fast[t] = !r.visible ? 0 : now ? 0.35 : this.fast[t] - dt; // 一瞬だけ緩めた時は、消さずに続ける
      const on = this.fast[t] > 0;
      const f = this.dash[t] += ((on ? 1 : 0) - this.dash[t]) * Math.min(1, dt * (on ? 9 : 6));
      r.scale.setScalar(1 + f * 0.22);
      if (r.visible && f > 0.04) {
        tr.visible = true; tr.position.x = r.position.x; tr.position.z = r.position.z; if (sp > 2) tr.rotation.y = -Math.atan2(c.vz, c.vx);
        tr.scale.set(f * 4, 1, 1.5); (tr.material as THREE.MeshBasicMaterial).opacity = f;
      }
    }

    // カメラ
    const sc = m.phase === 'goal' && m.phaseT > 1.5 ? m.p[m.scorer] : null;
    const hitNet = m.phase === 'goal' && !sc && Math.abs(bx) > HL - 3; // 入った瞬間は、ゴールに寄ってネットの揺れを見せる
    const lead = m.phase === 'play' ? clamp(b.vx * 0.18, -4, 4) + m.dir[m.poss] * 2 : 0;
    // 近いカメラほど映る範囲が狭いので、手前と奥への動きに大きめについていく
    const near = this.attract ? 0 : nearOf(settings.cam);
    let tx = sc ? sc.x : clamp(bx + lead, -HL + 13 - near * 7, HL - 13 + near * 7), tz = sc ? sc.z : clamp(bz * (0.7 + near * 0.4) - 1, -HW, 21 + near * 14);
    if (hitNet) { tx = Math.sign(bx) * (HL - 3); tz = bz * 0.6 + 0.5; }
    // セットプレーではキッカーとゴール前を一緒に映す
    const r = m.phase === 'ready' ? m.restart : null, gx = r ? HL * m.dir[r.team] : 0;
    this.behind(m, r, dt);
    const wide = !!r && (r.type === 'corner' || (r.type === 'freekick' && Math.abs(gx - r.x) < 36));
    if (wide) { tx = clamp((bx + gx) / 2, -HL + 12, HL - 12); 
      // 手前のサイドから蹴る時も、キッカーが画面の下に隠れないようにする
      const h = 24 - this.zoom * 12, D = 34 - this.zoom * 17, low = D - h / Math.tan(Math.min(1.5, Math.atan((h - 0.8) / D) + (this.cam.fov * Math.PI) / 360));
      tz = Math.max(bz * 0.42 + 1, bz - low + 4); }
    const k = cut || m.noClock && !m.noOffside ? 1 : 1 - Math.exp(-(sc ? 3 : hitNet ? 5 : 4.2 + Math.max(0, near - 0.86) * 8) * dt);
    this.look.x += (tx - this.look.x) * k; this.look.z += (tz - this.look.z) * k;
    const me = m.solo[0] >= 0 && m.phase === 'play' && !m.p[m.solo[0]].off ? m.p[m.solo[0]] : null;
    if (me) { tx += clamp((me.x - bx) * 0.3, -9, 9); tz += clamp((me.z - bz) * 0.2, -4, 4); }
    const pk = m.noClock && !m.noOffside; // PK戦はゴール前に寄る
    if (pk) { tx = HL - 9; tz = 0; }
    this.zoom += ((pk ? 0.5 : hitNet ? 1.15 : sc ? Math.max(1, near) : charge ? Math.min(1.3, Math.max(0.55, near + 0.15)) : wide ? -0.32 + near * 0.4 : me ? near - 0.18 : near) - this.zoom) * (cut ? 1 : 1 - Math.exp(-(hitNet ? 4.5 : 2.5) * dt));
    const h = 24 - this.zoom * 12, dist = 34 - this.zoom * 17;
    const sway = this.attract ? Math.sin(this.time * 0.12) * 14 : 0;
    // 奥のサイドではほんの少し視線を上げ、スタンドも画面に入れる
    const up = 0.8 + clamp((-this.look.z - 6) / 18, 0, 1) * 4.5 * Math.max(0, 1 - this.zoom);
    const w = this.wide * this.wide * (3 - 2 * this.wide), mix = (a: number, c: number) => a + (c - a) * w;
    this.cam.position.set(mix(this.look.x + sway, Math.sin(this.time * 0.2) * 9), mix(h, 31), mix(this.look.z + dist, 82));
    this.cam.lookAt(mix(this.look.x, 0), mix(up, 5), mix(this.look.z, -22));
    if (this.back.k > 0.001 && !show && w < 0.01) {
      const q = this.back, e = q.k * q.k * (3 - 2 * q.k), from = new THREE.Vector3(this.look.x, up, this.look.z);
      this.cam.position.lerp(q.p, e); this.cam.lookAt(from.lerp(q.to, e));
    }
    if (show) this.replayCam(show, bx, by, bz, dt); else if (this.shown) { this.shown = null; this.look.set(tx, 0, tz); }
    this.fall.update(this.time, this.look, this.gl.domElement.height, this.cam.fov);
    // 会場を見渡す時は影の範囲も広げる
    const wide2 = this.wide > 0.02 ? 1.75 : 1, sc2 = this.sun.shadow.camera;
    if (sc2.right !== 42 * wide2) { sc2.left = -42 * wide2; sc2.right = 42 * wide2; sc2.top = 32 * wide2; sc2.bottom = -32 * wide2; sc2.updateProjectionMatrix(); }
    const sx = wide2 > 1 ? 0 : this.look.x, sz = wide2 > 1 ? 0 : this.look.z - 3;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx + SUN[0], SUN[1], sz + SUN[2]);
    this.gl.render(this.scene, this.cam);
  }

  private behind(m: Match, r: Restart | null, dt: number) {
    const q = this.back, on = !!r && !this.attract && !this.show && (r.type === 'penalty' || r.type === 'freekick' || r.type === 'corner' || r.type === 'goalkick');
    if (on) {
      if (q.r !== r || q.k < 0.5) { Object.assign(q, { r, x: r!.x, z: r!.z, d: m.dir[r!.team], k: 1 }); this.aimBack(r!); }
      q.on = true; q.k = 1; q.t = 0;
      return;
    }
    // 打った後は、止まるか入るまで後ろから見せる。パスやクロスなら、すぐ元の視点へ戻す
    q.t += dt; // 蹴ってからの時間
    const type = q.r?.type, far = type === 'corner' && q.z < 0;
    if (type === 'corner' || type === 'goalkick') { // 蹴る瞬間まで見せて、落ちる所が見えるふつうの視点へ
      if (q.on && (q.t > 0.3 || m.phase === 'ready')) { q.on = false; if (far) q.k = 0; } // 奥のコーナーは向きが逆なので、回り込まずに切り替える
      if (!q.on) q.k = m.phase === 'ready' ? 0 : Math.max(0, q.k - dt / 0.6);
      return;
    }
    const pk = type === 'penalty', fly = m.phase === 'play' && m.ball.shotBy >= 0 && m.ball.owner < 0 && q.t < 2.2;
    if (q.on && !fly && !(m.phase === 'goal' && m.phaseT < 0.9) && !(pk && m.phase !== 'ready' && q.t < 1.3)) q.on = false;
    if (!q.on) q.k = m.phase === 'ready' ? 0 : Math.max(0, q.k - dt / 0.6);
  }
  /** キッカーの後ろのカメラの位置と、見る所を決める */
  private aimBack(r: Restart) {
    const q = this.back, d = q.d, gx = HL * d, D = hyp(gx - q.x, q.z), fx = (gx - q.x) / D, fz = -q.z / D;
    if (r.type === 'corner') { // コーナーの外から、キッカーとゴール前を一緒に見る
      const s = Math.sign(q.z) || 1;
      q.p.set(q.x + d * 1.5, 6, q.z + s * 10.5); q.to.set(d * (HL - 2.5), 0, s * 5);
    } else if (r.type === 'goalkick') { // キーパーの斜め後ろから、前の味方まで見る
      q.p.set(q.x - d * 11, 9.5, q.z + 12); q.to.set(q.x + d * 17, 0, q.z - 5);
    } else {
      const long = clamp((D - 34) / 30, 0, 1), B = 11.5 + long * 2, h = 4.6 + long * 1.8; // 遠いほど少し高く、広く見る
      q.p.set(q.x - fx * B - fz * 2.2, h, q.z - fz * B + fx * 2.2); q.to.set(q.x + fx * D * 0.8, 0, q.z + fz * D * 0.8);
    }
    if (r.type !== 'goalkick') { // 手前のボールが画面の下の方に必ず映り、奥のゴールまで入る上下の角度
      const near = hyp(q.x - q.p.x, q.z - q.p.z), t = (r.type === 'corner' ? 0.8 : 0.7) * Math.tan(this.cam.fov * Math.PI / 360), g = q.p.y / near;
      q.to.y = q.p.y - hyp(q.to.x - q.p.x, q.to.z - q.p.z) * (g - t) / (1 + g * t);
    }
    q.a = r.type === 'corner' || r.type === 'goalkick' || (r.type === 'freekick' && D > 38) ? Math.atan2(q.to.z - q.p.z, q.to.x - q.p.x) : d > 0 ? 0 : Math.PI;
  }
  private rl = new THREE.Vector3();
  private rp = new THREE.Vector3();
  /** リプレイの視点。タッチライン際、ゴール裏、シュートの後ろを順に使う */
  private replayCam(s: ReplayPlayer, x: number, y: number, z: number, dt: number) {
    const last = s.clip.f[s.clip.at], side = Math.sign(last[0]) || 1, v = s.cam % 3, tmp = new THREE.Vector3();
    if (v === 0) tmp.set(side * (HL - 15) + (x - side * (HL - 15)) * 0.45, 5.5, 31);
    else if (v === 1) tmp.set(side * (HL + 6.5), 6.2, clamp(z * 0.35, -9, 9) + 4);
    else tmp.set(clamp(x - side * 15, -HL, HL), 4.6, z + 6.5);
    if (this.shown !== s) { this.shown = s; this.rl.set(x, 1 + y * 0.5, z); this.rp.copy(tmp); }
    const k = 1 - Math.exp(-7 * dt);
    this.rp.lerp(tmp, k); this.rl.lerp(tmp.set(x, 0.9 + y * 0.6, z), k * 1.2 > 1 ? 1 : k * 1.2);
    this.look.set(clamp(x, -HL + 13, HL - 13), 0, clamp(z * 0.7, -HW, 21));
    this.cam.position.copy(this.rp); this.cam.lookAt(this.rl);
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

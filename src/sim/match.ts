import { atan2, cos, exp, sin } from './dmath.ts';
import { BOX_D, BOX_HW, CHARGE_TIME, CIRCLE, CROSS, DT, GOAL_H, GOAL_HW, HL, HW, MAX_SUBS, ROLL, SPOT } from './const.ts';
import { newBall, predict, stepBall, type PathPt } from './ball.ts';
import { fitness, FORMATIONS, reassign, type Slot } from './formations.ts';
import { DEFAULT_TACTICS, emptyPad } from './types.ts';
import type { Air, Trick, Ball, Btn, GoalRec, Kick, KickKind, MatchEvent, Pad, Phase, Player, PlayerData, PStat, Restart, Stats, Tactics, TeamData, TeamId, Weather } from './types.ts';
import { angDiff, clamp, hyp, lerp, Rng } from './util.ts';
import { aiTeam, aiRestart, anchor, laneSafety, aiSubs } from './ai.ts';
import { performKick, pickTarget } from './kick.ts';
import { keeperStep, tryKeeper } from './keeper.ts';

/** 天候の影響：転がり、キックの乱れ、走る速さ、GKのつかみやすさ */
const WX: Record<Weather, { roll: number; err: number; speed: number; grip: number }> = {
  sunny: { roll: 1, err: 1, speed: 1, grip: 1 }, cloudy: { roll: 1, err: 1, speed: 1, grip: 1 },
  rain: { roll: 0.8, err: 1.15, speed: 0.985, grip: 0.85 }, snow: { roll: 1.3, err: 1.1, speed: 0.965, grip: 0.93 },
};
/** 必殺シュートの名前。選手ごとに1つ持つ */
export const SUPERS = ['流星ストライク', '落花ドライブ', '雷光バレット', '三日月カーブ'];
/** 浮き球に合わせるシュートの名前 */
export const AIRS: Record<Air, string> = { volley: 'ボレーシュート', dhead: 'ダイビングヘッド', over: 'オーバーヘッド' };
const AIR_LEN: Record<Air, number> = { volley: 0.75, dhead: 1.15, over: 1.25 }, AIR_HIT = 0.2;
const TRICK_LEN: Record<Trick, number> = { feint: 0.44, cut: 0.4 }, FAKE = 0.17;
/** ダッシュの踏み出しの勢いが続く秒数 */
const DASH_LEN = 2.2;
export const superOf = (p: { no: number; name: string }) => ((p.no * 3 + p.name.length) % 4) + 1;

/** CPUの強さ。画面では、弱い方から1〜5 */
export interface Skill { think: number; err: number; press: number; speed: number; react: number; steal: number; /** 人のパスを読んで動き出すまでの秒数と、足を伸ばしてカットする確かさ */ read: number; cut: number }
export const SKILLS: Record<'easy' | 'normal' | 'hard' | 'pro' | 'max', Skill> = {
  easy: { think: 0.36, err: 1.7, press: 0.55, speed: 0.92, react: 0.09, steal: 0.6, read: 0.6, cut: 0.3 },
  normal: { think: 0.24, err: 1, press: 0.85, speed: 0.97, react: 0.03, steal: 0.9, read: 0.42, cut: 0.48 },
  hard: { think: 0.14, err: 0.7, press: 1, speed: 1.02, react: 0, steal: 1.15, read: 0.22, cut: 0.72 },
  pro: { think: 0.125, err: 0.62, press: 1, speed: 1.035, react: -0.01, steal: 1.25, read: 0.18, cut: 0.78 },
  max: { think: 0.1, err: 0.52, press: 1, speed: 1.052, react: -0.02, steal: 1.4, read: 0.13, cut: 0.85 },
};

export interface TeamState {
  data: TeamData;
  formation: string;
  slots: Slot[];
  tactics: Tactics;
  bench: PlayerData[];
  pending: { out: number; in: number }[]; // out=選手id, in=背番号
  subs: number;
  stats: Stats;
  human: boolean;
  skill: Skill;
  /** CPUが、ゴール前で続けて回したパスの数 */
  chain?: number;
  gk: number;
  /** AIの役割 */
  chaser: number;
  cover: number;
  think: number;
  line: number; // 最終ラインの位置（攻める向きが＋）
}
export interface Ctrl {
  cur: number;
  prev: Pad;
  charge: { btn: Btn; t: number; mod?: number } | null;
  buf: { btn: Btn; c: number; t: number; mod?: number } | null;
  swCool: number;
  /** ヘディングダッシュを押してからの受付時間と、次に使えるまでの時間 */
  headWait: number;
  /** 必殺ボタンを押した後、打てる体勢になるのを待つ残り秒数 */
  supWait?: number;
  /** 最近0.2秒にスティックを倒していた向きと、倒していない秒数 */
  dirs?: number[];
  rest?: number;
  headCool: number;
  idle: number;
}
export interface PassInfo { from: number; to: number; team: TeamId; kind: KickKind; x: number; z: number; t: number }

export interface MatchOpts {
  teams: [TeamData, TeamData];
  halfMinutes: number;
  humans: [boolean, boolean];
  seed?: number;
  skill?: keyof typeof SKILLS;
  useAway?: boolean;
  /** 同点なら延長（前後半15分ずつ）に入る */
  extra?: boolean;
  weather?: Weather;
  /** 必殺シュートのゲージを使う */
  special?: boolean;
  /** チーム0で操作する1人の背番号（マイ選手モード） */
  solo?: number;
  /** チーム0をCPUが動かし、作戦と交代だけ人が決める（監督モード） */
  coach?: boolean;
}
/** 前半・後半・延長前半・延長後半が終わる時刻（分） */
export const HALF_END = [0, 45, 90, 105, 120];

const newStats = (): Stats => ({ goals: 0, shots: 0, onTarget: 0, passes: 0, passOk: 0, fouls: 0, corners: 0, offsides: 0, yellow: 0, red: 0, saves: 0, poss: 0 });
const BTNS: Btn[] = ['pass', 'shoot', 'through', 'long'];

export class Match {
  opts: MatchOpts;
  rng: Rng;
  teams: [TeamState, TeamState];
  p: Player[] = [];
  ball: Ball = newBall();
  dir: [number, number] = [1, -1];
  half = 1;
  phase: Phase = 'ready';
  phaseT = 0;
  /** 試合の時計（45分換算の秒） */
  clock = 0;
  stoppage = 0;
  added = -1;
  restart: Restart | null = null;
  next: Restart | null = null;
  wiped = false;
  ctrl: [Ctrl, Ctrl];
  pass: PassInfo | null = null;
  offside: number[] = [];
  /** 直前のキックでゴールを直接決められない（スローイン・間接FK） */
  noDirect: TeamId | -1 = -1;
  /** 練習やPK戦で使う切り替え */
  noClock = false;
  noOffside = false;
  noSubs = false;
  /** 操作中の選手の目印を出さない（PK戦でGKとして守る間） */
  hideCursor = false;
  /** 最後に通ったパス */
  donePass: { n: number; kind: string } = { n: 0, kind: '' };
  /** GKが手で持っている時間 */
  holdT = 0;
  poss: TeamId = 0;
  /** いまのチームがボールを持ってからの秒数 */
  possT = 0;
  goals: GoalRec[] = [];
  events: MatchEvent[] = [];
  path: PathPt[] = [];
  lastPassBy: number = -1;
  scorer = -1;
  /** 直前に通ったパスの出し手と受け手（アシストの記録用） */
  assist: { by: number; to: number } | null = null;
  tick = 0;
  /** 必殺シュートのゲージ（0〜1） */
  sp: [number, number] = [0, 0];
  /** 1人だけを操作するときの、その選手の id。使わなければ -1 */
  solo: [number, number] = [-1, -1];
  /** 操作する1人がパスを呼んでいる残り時間 */
  callT: [number, number] = [0, 0];
  /** 個人成績。「チーム:背番号」ごと */
  ps: Record<string, PStat> = {};

  constructor(o: MatchOpts) {
    this.opts = o;
    this.rng = new Rng(o.seed ?? (Math.random() * 2 ** 32));
    const mk = (team: TeamId): TeamState => {
      const data = o.teams[team], slots = FORMATIONS[data.formation];
      slots.forEach((_, slot) => {
        const info = data.players.find((q) => q.no === data.lineup[slot]);
        if (!info) throw new Error(`${data.name}: 背番号${data.lineup[slot]}がいません`);
        this.p.push(this.newPlayer(team * 11 + slot, team, slot, info));
      });
      return {
        data, slots, formation: data.formation, tactics: { ...DEFAULT_TACTICS, ...data.tactics }, bench: data.players.filter((q) => !data.lineup.includes(q.no)), pending: [], subs: 0, stats: newStats(),
        human: o.humans[team], skill: o.humans[team] || (o.coach && team === 0) ? SKILLS.normal : SKILLS[o.skill ?? 'normal'],
        gk: team * 11, chaser: -1, cover: -1, think: 0, line: -20,
      };
    };
    this.teams = [mk(0), mk(1)];
    const mc = (team: number): Ctrl => ({ cur: team * 11 + 10, prev: emptyPad(), charge: null, buf: null, swCool: 0, headWait: 0, headCool: 0, idle: 0 });
    this.ctrl = [mc(0), mc(1)];
    this.ball.roll = ROLL * this.wx.roll;
    if (o.solo !== undefined) this.solo[0] = this.p.find((p) => p.team === 0 && p.info.no === o.solo)?.id ?? -1;
    this.kickoff(0);
  }
  get wx() { return WX[this.opts.weather ?? 'sunny']; }
  /** 操作する選手を変える。1人だけを操作する試合では変わらない */
  setCur(t: TeamId, id: number) { this.ctrl[t].cur = this.solo[t] >= 0 ? this.solo[t] : id; }
  stat(p: Player): PStat { return (this.ps[`${p.team}:${p.info.no}`] ??= { g: 0, a: 0, pass: 0, steal: 0, shot: 0, save: 0, foul: 0, card: 0 }); }
  gauge(t: TeamId, v: number) { if (this.opts.special) this.sp[t] = Math.min(1, this.sp[t] + v); }
  /** 必殺シュートを打てる位置と体勢か */
  canSuper(p: Player) {
    const D = hyp(HL * this.dir[p.team] - p.x, p.z);
    return !!this.opts.special && this.sp[p.team] >= 1 && !this.isGK(p) && this.phase === 'play' && D < 33 && D > 5 && (HL - p.x * this.dir[p.team]) / D > 0.35;
  }
  /** aim は -1〜1（ゴールの奥〜手前） */
  startSuper(p: Player, aim: number) {
    const mv = superOf(p.info);
    this.sp[p.team] = 0; p.grace = 0.8;
    this.dropHead();
    this.startKick(p, { kind: 'shot', c: 0.8, dx: this.dir[p.team], dz: 0, t: 0.42, aimZ: aim, sup: mv });
    p.face = atan2(-p.z, HL * this.dir[p.team] - p.x);
    this.events.push({ type: 'super', team: p.team, name: p.info.name, move: mv });
  }

  newPlayer(id: number, team: TeamId, slot: number, info: PlayerData): Player {
    return {
      id, team, slot, info, x: 0, z: 0, y: 0, vx: 0, vz: 0, ox: 0, oz: 0, face: 0, st: 'run', t: 0, dur: 0, kick: null, tx: 0, tz: 0, sprint: false, pace: 1,
      stamina: 1, yellow: 0, off: false, cool: 0, grace: 0, contact: 0, slid: false, think: 0, run: 0, offX: 0, offZ: 0, diveZ: 0, diveY: 0, react: -1, used: false,
    };
  }

  // ───────── 小道具 ─────────
  attr(p: Player, k: 'spd' | 'sht' | 'pas' | 'def' | 'sta') { return clamp((p.info[k] * fitness(p.info.pos, this.slotOf(p).pos) - 45) / 50, 0, 1); }
  maxSpeed(p: Player, sprint: boolean) {
    const a = this.attr(p, 'spd');
    const base = sprint ? 8.1 + 1.7 * a : 6 + 0.7 * a;
    const sk = this.teams[p.team].human ? 1 : this.teams[p.team].skill.speed;
    return base * sk * this.wx.speed * (0.86 + 0.14 * Math.min(1, p.stamina * 1.4));
  }
  slotOf(p: Player) { return this.teams[p.team].slots[p.slot]; }
  /** 陣形の変更。選手は近い枠へ移る */
  setFormation(t: TeamId, name: string) {
    const ts = this.teams[t], to = FORMATIONS[name];
    if (!to || name === ts.formation) return;
    const by = ts.slots.map((_, i) => this.p.find((p) => p.team === t && p.slot === i)!);
    const r = reassign(ts.slots, to, by.map((p) => p.info.pos));
    by.forEach((p, i) => { p.slot = r[i]; });
    ts.slots = to; ts.formation = name;
  }
  /** 出場中の2人の位置を入れ替える。GKの枠は動かさない */
  swapSlots(a: Player, b: Player) {
    if (a.team !== b.team || this.isGK(a) || this.isGK(b)) return;
    [a.slot, b.slot] = [b.slot, a.slot];
  }
  isGK(p: Player) { return this.teams[p.team].gk === p.id; }
  free(p: Player) { return !p.off && p.st === 'run'; }
  owner() { return this.ball.owner >= 0 ? this.p[this.ball.owner] : null; }
  mates(team: TeamId) { return this.p.filter((q) => q.team === team && !q.off); }
  isHuman(p: Player) { return this.teams[p.team].human && this.ctrl[p.team].cur === p.id; }
  inBox(team: TeamId, x: number, z: number) { return -x * this.dir[team] > HL - BOX_D && Math.abs(z) < BOX_HW && Math.abs(x) <= HL; }
  nearest(team: TeamId, x: number, z: number, skipGK = false): [Player | null, number] {
    let best: Player | null = null, bd = 1e9;
    for (const q of this.p) {
      if (q.team !== team || q.off || (skipGK && this.isGK(q))) continue;
      const d = hyp(q.x - x, q.z - z);
      if (d < bd) (bd = d), (best = q);
    }
    return [best, bd];
  }
  pressure(p: Player) {
    const d = this.nearest(p.team === 0 ? 1 : 0, p.x, p.z)[1];
    return clamp((2.6 - d) / 2, 0, 1);
  }
  /** オフサイドライン（攻める向きが＋の座標） */
  offsideLine(att: TeamId) {
    const d = this.dir[att];
    let a = -99, b = -99;
    for (const q of this.p) {
      if (q.team === att || q.off) continue;
      const v = q.x * d;
      if (v > a) (b = a), (a = v); else if (v > b) b = v;
    }
    return Math.max(0, b, this.ball.x * d);
  }
  /** この選手がフリーのボールに追いつく時刻 */
  reachTime(p: Player, maxY = 1.9) {
    const v = this.maxSpeed(p, true) * 0.93;
    const wait = p.st === 'run' || p.st === 'kick' ? 0 : p.dur - p.t;
    for (let i = 0; i < this.path.length; i++) {
      const q = this.path[i], t = i * 0.1;
      if (q.y > maxY) continue;
      if (hyp(q.x - p.x, q.z - p.z) - 0.6 <= v * Math.max(0, t - wait)) return { t, x: q.x, z: q.z };
    }
    const q = this.path[this.path.length - 1];
    return { t: 3.6 + hyp(q.x - p.x, q.z - p.z) / v, x: q.x, z: q.z };
  }
  /** 自分へのスルーパスか */
  isThrough(p: Player) { const a = this.pass; return !!a && a.to === p.id && a.kind === 'through' && this.ball.owner < 0; }
  /** 受け手がボールに会いに行く場所。スルーパスなら戻らず、狙った場所の近くまで走り込んで受ける */
  meet(p: Player, maxY = 1.7) {
    const q = this.reachTime(p, maxY);
    if (!this.isThrough(p)) return q;
    const a = this.pass!, d = this.dir[p.team], v = this.maxSpeed(p, true) * 0.93;
    if (q.x * d >= a.x * d - 3) return q;
    for (let i = 0; i < this.path.length; i++) {
      const w = this.path[i], t = i * 0.1;
      if (w.y > maxY || w.x * d < a.x * d - 3) continue;
      if (hyp(w.x - p.x, w.z - p.z) - 0.6 <= v * t) return { t, x: w.x, z: w.z };
    }
    return this.path[this.path.length - 1].x * d < a.x * d - 3 ? q : { t: Math.max(0.3, hyp(a.x - p.x, a.z - p.z) / v), x: a.x, z: a.z };
  }
  /** スルーパスの途中で受け手の横を通る球は、近くに相手がいなければ前へ流して追いかける */
  letRun(p: Player) {
    if (!this.isThrough(p)) return false;
    const b = this.ball, d = this.dir[p.team];
    return b.x * d < this.pass!.x * d - 4 && b.vx * d > 5 && this.pass!.t < 2.5 && this.nearest((1 - p.team) as TeamId, b.x, b.z)[1] > 1.6;
  }
  setState(p: Player, st: Player['st'], dur: number) { p.st = st; p.t = 0; p.dur = dur; if (st !== 'kick') p.kick = null; }
  label() {
    const m = Math.floor(this.clock / 60), base = HALF_END[this.half];
    return m >= base ? `${base}+${m - base + 1}` : `${m + 1}`;
  }

  // ───────── 1ステップ ─────────
  step(pads: [Pad | null, Pad | null]) {
    this.tick++;
    const b = this.ball, poss = this.poss;
    b.ox = b.x; b.oy = b.y; b.oz = b.z;
    for (const p of this.p) { p.ox = p.x; p.oz = p.z; }
    if (this.phase === 'halftime' || this.phase === 'fulltime') { this.phaseT += DT; return; }
    this.phaseT += DT;
    for (const t of [0, 1]) this.callT[t] -= DT;
    if (!this.noClock) this.runClock();

    if (b.owner < 0) this.path = predict(b);
    for (const t of [0, 1] as TeamId[]) {
      const pad = pads[t];
      if (this.teams[t].human && pad) this.control(t, pad);
    }
    if (this.phase === 'play' || this.phase === 'ready') {
      if (this.phase === 'ready') aiRestart(this);
      for (const t of [0, 1] as TeamId[]) aiTeam(this, t);
    }
    if (this.phase === 'play') for (const t of [0, 1] as TeamId[]) keeperStep(this, this.p[this.teams[t].gk]);
    this.movePlayers();
    this.moveBall();
    if (this.phase === 'play') {
      this.tackles();
      if (b.owner < 0) { this.airs(); if (b.owner < 0 && this.phase === 'play') this.contacts(); }
      this.teams[this.poss].stats.poss += DT;
      this.possT = this.poss === poss ? this.possT + DT : 0;
      if (this.pass && (this.pass.t += DT) > 4) this.pass = null;
      if (this.phase === 'play') this.watchAdv();
    }
    if (this.assist && b.owner >= 0 && b.owner !== this.assist.to) this.assist = null;
    this.holdT = b.held ? this.holdT + DT : 0;
    this.phases();
  }

  runClock() {
    const T = 45 * 60;
    this.clock += DT * (T / (this.opts.halfMinutes * 60));
    const base = HALF_END[this.half] * 60;
    if (this.added < 0 && this.clock >= base) {
      this.added = clamp(Math.round(this.stoppage / 60), 1, this.half > 2 ? 3 : 8);
      this.events.push({ type: 'added', min: this.added });
    }
    if (this.added >= 0 && this.clock >= base + this.added * 60 && this.phase !== 'goal') {
      // 攻撃の途中では少しだけ待つ
      const over = this.clock - base - this.added * 60;
      const hot = (this.phase === 'play' && this.ball.x * this.dir[this.poss] > 24) || this.restart?.type === 'penalty' || this.next?.type === 'penalty' || this.ball.shotBy >= 0 || !!this.adv;
      if (hot && over < 90) return;
      if (this.next?.type === 'penalty' || this.restart?.type === 'penalty') return;
      const [a, b] = this.teams.map((t) => t.stats.goals), more = this.half === 1 || this.half === 3 || (this.half === 2 && !!this.opts.extra && a === b);
      this.phase = more ? 'halftime' : 'fulltime'; this.adv = null; this.book();
      this.phaseT = 0;
      this.events.push({ type: 'whistle', kind: more ? 'half' : 'full' });
    }
  }
  /** 後半、または延長の前半・後半を始める */
  nextHalf() {
    this.half++;
    this.clock = HALF_END[this.half - 1] * 60; this.stoppage = 0; this.added = -1;
    this.dir = this.half % 2 ? [1, -1] : [-1, 1];
    for (const p of this.p) p.stamina = Math.min(1, p.stamina + 0.12);
    this.applySubs();
    this.kickoff(this.half % 2 ? 0 : 1);
  }

  /** 攻撃の操作になる場面か（守備ならボタンの意味が変わる） */
  attacking(t: TeamId) {
    const own = this.owner(), r = this.phase === 'ready' ? this.restart : null, p = this.p[this.ctrl[t].cur];
    if (r) return r.team === t;
    if (own) return own.team === t;
    return (this.pass ? this.pass.team === t : this.poss === t) || hyp(this.ball.x - p.x, this.ball.z - p.z) < 3;
  }

  // ───────── 人の操作 ─────────
  control(t: TeamId, pad: Pad) {
    const c = this.ctrl[t], b = this.ball, prev = c.prev, solo = this.solo[t] >= 0;
    c.prev = { ...pad };
    c.swCool -= DT; c.headWait -= DT; c.headCool -= DT;
    if (c.buf && (c.buf.t -= DT) <= 0) c.buf = null;
    if (this.phase === 'dead' || this.phase === 'goal') { c.charge = c.buf = null; return; }
    const own = this.owner();
    if (own && own.team === t && c.cur !== own.id) { this.setCur(t, own.id); c.swCool = 0.3; }
    if (this.p[c.cur].off) { if (solo) return; c.cur = this.bestDefender(t, -1); }
    let p = this.p[c.cur];
    const stick = hyp(pad.mx, pad.mz) > 0.25;
    const r = this.phase === 'ready' ? this.restart : null;
    const setPiece = !!r && r.team === t && (!solo || r.taker === c.cur);
    const loose = b.owner < 0;
    const mine = setPiece || (own ? own.team === t : this.pass ? this.pass.team === t : this.poss === t);
    const pressed = (k: Btn) => pad[k] && !prev[k];

    if (solo && ((own && own.team === t && own !== p) || (r && r.team === t && !setPiece))) { // 味方が持っているときは、パスを呼ぶ
      c.charge = c.buf = null;
      if (pressed('pass') || pressed('through') || pressed('long')) { this.callT[t] = 1.6; if (own) own.think = Math.min(own.think, 0.1); }
    } else if (this.attacking(t)) {
      for (const k of BTNS) if (pressed(k)) {
        c.charge = null; c.buf = null;
        if (pad.power !== undefined) c.buf = { btn: k, c: pad.power, t: 1.1 }; else c.charge = { btn: k, t: 0 };
      }
      if (c.charge) {
        c.charge.t += DT;
        if (pad.mod && pad[c.charge.btn]) c.charge.mod = pad.mod;
        if (!pad[c.charge.btn] || c.charge.t >= CHARGE_TIME) {
          const { btn, mod = 0 } = c.charge, up = btn === 'pass' && (mod === 1 || mod === 2); // パスを上下にはじくと浮き球
          c.buf = { btn: up ? 'long' : btn, c: clamp((c.charge.t - 0.06) / (CHARGE_TIME - 0.06), 0, 1), t: 1.1, ...(mod && !up && { mod }) };
          c.charge = null;
        }
      }
    } else {
      c.charge = c.buf = null;
      if (r) { if (pressed('pass')) this.switchPlayer(t, pad); }
      else {
        if (pressed('pass')) { this.switchPlayer(t, pad); p = this.p[c.cur]; }
        if (pressed('shoot') && this.free(p) && !this.isGK(p)) {
          const a = stick ? atan2(pad.mz, pad.mx) : p.face;
          this.slide(p, a);
        }
      }
    }

    // セットプレーと、ボールを持っている時のキック
    if (setPiece && r) {
      const k = this.p[r.taker];
      this.setCur(t, k.id);
      if (stick) k.face += clamp(angDiff(atan2(pad.mz, pad.mx), k.face), -4 * DT, 4 * DT);
      if (c.buf && this.phaseT > 0.25 && k.st === 'run') {
        const { btn, c: pow, mod } = c.buf;
        c.buf = null;
        const dx = cos(k.face), dz = sin(k.face);
        if (r.type === 'penalty') this.startKick(k, { kind: 'shot', c: pow, dx, dz, t: 0.3, mod, aimZ: stick ? pad.mz * 3.3 : 0 });
        else if (r.type === 'throwin') this.startKick(k, { kind: btn === 'long' || btn === 'shoot' ? 'long' : 'pass', c: pow, dx, dz, t: 0.15 });
        else if (r.type === 'goalkick' && btn === 'shoot') this.startKick(k, { kind: 'long', c: pow, dx, dz, t: 0.18 }); // シュートボタンでも大きく蹴る
        else this.kickBtn(k, btn, pow, dx, dz, stick ? pad.mz : 0, mod, 0.18);
      }
      return;
    }
    // ヘディングダッシュ：もう一度押すか、時間がたつと足元へ戻す
    const heading = this.heading(p);
    if (pad.head && !prev.head) { if (heading) this.dropHead(); else c.headWait = 1; }
    if (own === p && c.headWait > 0 && this.phase === 'play') this.startHead(p);
    const from = this.flick(c, pad);
    if (from !== null && own === p && !this.heading(p) && !c.charge && !c.buf && this.phase === 'play' && this.trick(p, atan2(pad.mz, pad.mx), from)) return;
    // 必殺ボタン：押すだけで、GKから遠い側を自動で狙う
    c.supWait = pad.sup ? 0.5 : (c.supWait ?? 0) - DT;
    if (own === p && c.supWait > 0 && this.free(p) && this.canSuper(p)) {
      c.supWait = 0; c.charge = c.buf = null;
      this.startSuper(p, this.p[this.teams[1 - t].gk].z > 0 ? -1 : 1);
      return;
    }
    if (own === p && this.free(p) && c.buf) {
      const { btn, c: pow, mod } = c.buf;
      c.buf = null;
      const a = stick ? atan2(pad.mz, pad.mx) : p.face;
      if (this.heading(p)) { // シュートは落として強いボレー、ほかは頭でつなぐ
        const shot = btn === 'shoot';
        b.y = shot ? 0.9 : b.y;
        performKick(this, p, { kind: shot ? 'shot' : btn, c: pow, dx: cos(a), dz: sin(a), t: 0, aimZ: shot && stick && pad.mz ? pad.mz * 3.25 : undefined }, !shot);
        this.setState(p, shot ? 'volley' : 'jump', shot ? AIR_LEN.volley : 0.4);
        if (shot) { p.t = AIR_HIT; p.air = null; b.air = 'volley'; }
        return;
      }
      if (btn === 'shoot' && pow >= 1 && mod !== 1 && mod !== 2 && this.canSuper(p)) {
        const g = this.p[this.teams[1 - t].gk];
        this.startSuper(p, stick && Math.abs(pad.mz) > 0.3 ? Math.sign(pad.mz) : g.z > 0 ? -1 : 1);
        return;
      }
      this.kickBtn(p, btn, pow, cos(a), sin(a), stick ? pad.mz : 0, mod, undefined, stick && cos(a) * this.dir[t] < -0.5);
    }

    // 移動
    if (p.st === 'run' || p.st === 'kick') {
      const m = Math.min(1, hyp(pad.mx, pad.mz));
      let gx = stick ? pad.mx / (m || 1) : 0, gz = stick ? pad.mz / (m || 1) : 0;
      let sprint = pad.dash;
      if (this.isGK(p) && b.held && b.owner === p.id) { sprint = false; gx *= 0.6; gz *= 0.6; }
      const coming = loose && ((this.pass?.to === p.id && this.pass.team === t) || (!this.pass && this.poss === t));
      if (this.phase === 'play' && coming) {
        // 受け手はボールへ寄る。スティックで行き先を足せる
        const thr = this.isThrough(p), q = this.meet(p), dx = q.x - p.x, dz = q.z - p.z, d = hyp(dx, dz);
        const along = d > 0.1 ? (gx * dx + gz * dz) / d : 0;
        const w = !stick ? 1 : thr ? 0.92 : along < 0 ? 0.88 : 0.75; // 前に倒したままでもボールを迎えに行く
        if (d > 0.15) { gx = lerp(gx, dx / d, w); gz = lerp(gz, dz / d, w); }
        else if (!stick) gx = gz = 0;
        const need = d / Math.max(0.15, q.t);
        sprint = sprint || (thr && d > 1.5) || need > this.maxSpeed(p, false) * 0.9;
        if (!stick && need < 3.5 && d < 1) { gx *= 0.4; gz *= 0.4; }
      } else if (this.phase === 'play' && pad.long && own && own.team !== t && !b.held) {
        // 体を寄せる：相手とゴールの間から自動で詰める
        const lead = 0.25;
        let tx = b.x + own.vx * lead, tz = b.z + own.vz * lead;
        if (pad.mod === 3) { // マッチアップ：奪いに行かず、ゴールとの間で待ち構える
          const hx = -HL * this.dir[t] - tx, hz = -tz, h = hyp(hx, hz) || 1, k = Math.min(2.4, h * 0.5) / h;
          tx += hx * k; tz += hz * k;
        }
        const dx = tx - p.x, dz = tz - p.z, d = hyp(dx, dz) || 1;
        const w = stick ? 0.65 : 1;
        gx = lerp(gx, dx / d, w); gz = lerp(gz, dz / d, w);
        sprint = sprint || d > 2.2;
      }
      if (this.heading(p)) { sprint = true; if (hyp(gx, gz) < 0.12) { gx = cos(p.face); gz = sin(p.face); } }
      p.tx = p.x + gx * 4; p.tz = p.z + gz * 4;
      if (hyp(gx, gz) < 0.12) { p.tx = p.x; p.tz = p.z; }
      p.sprint = sprint;
      if (stick && this.phase === 'play' && !coming && !pad.long) p.pace = sprint ? 1.06 : 0.88;
      if (sprint && p.pace > 1) p.dashT = Math.min(DASH_LEN, (p.dashT ?? 0) + DT * 1.6 + DT); // 休んだ分だけ戻る（下で毎回少しずつ減らす）
      if (solo && !stick && own !== p && !(this.phase === 'play' && coming) && !pad.long && !r) { // 1人だけの操作では、手を離すと持ち場へ戻る
        const a = anchor(this, p);
        p.tx = a.x; p.tz = a.z; p.sprint = hyp(a.x - p.x, a.z - p.z) > 12;
      }
    }
    if (solo) return;

    // 自動の選手切替（相手ボールで明らかに別の選手が近いとき）
    if (this.phase === 'play' && !mine && c.swCool <= 0 && !pad.long && p.st === 'run') {
      const n = this.bestDefender(t, -1);
      if (n !== c.cur && this.defCost(this.p[n]) + 7.5 < this.defCost(p)) { c.cur = n; c.swCool = 1.2; }
    }
    if (this.phase === 'play' && loose && mine && c.swCool <= 0) {
      let n = this.pass && this.pass.team === t ? this.pass.to : -1;
      const to = n >= 0;
      if (!to) n = this.fastest(t);
      // こぼれ球では、はっきり先に着ける選手がいる時だけ替える（印が行ったり来たりしないように）
      if (n >= 0 && n !== c.cur && !this.p[n].off && (to || this.reachTime(this.p[n]).t + 0.3 < this.reachTime(p).t)) { c.cur = n; c.swCool = to ? 0.35 : 0.7; }
    }
  }
  heading(p: Player) { return this.ball.head === p.id && this.ball.owner === p.id; }
  /** スティックを、0.2秒前までの向きから急に横や逆へ倒したら、前の向きを返す。指をいったん離してはじいた時も数える */
  flick(c: Ctrl, pad: Pad): number | null {
    const h = c.dirs ??= [];
    if (hyp(pad.mx, pad.mz) < 0.6) { if ((c.rest = (c.rest ?? 0) + DT) > 0.25) h.length = 0; return null; }
    const a = atan2(pad.mz, pad.mx), hit = h.length > 0 && Math.abs(angDiff(a, h[0])) > 0.9 ? h[0] : null;
    c.rest = 0;
    if (hit !== null) h.length = 0;
    h.push(a);
    if (h.length > 12) h.shift();
    return hit;
  }
  /** 抜き技。a は進みたい向き、from はそれまでの向き。近くに相手がいない時は出ない（ふつうに曲がる） */
  trick(p: Player, a: number, from = p.face) {
    const b = this.ball, turn = angDiff(a, from), v = hyp(p.vx, p.vz);
    if ((p.trickCool ?? 0) > 0 || this.isGK(p) || !this.free(p) || b.held || v < 2.5 || Math.abs(turn) < 0.85) return false;
    // 速くすれ違う時ほど、少し手前から間に合うように見る
    const gap = (q: Player) => { const d = hyp(q.x - p.x, q.z - p.z) || 1; return d - 0.1 * Math.max(0, ((p.vx - q.vx) * (q.x - p.x) + (p.vz - q.vz) * (q.z - p.z)) / d - 5); };
    const near = this.p.filter((q) => q.team !== p.team && !q.off && !this.isGK(q) && (q.st === 'run' || (q.st === 'slide' && !q.slid)) && gap(q) < 3 && (q.x - p.x) * cos(p.face) + (q.z - p.z) * sin(p.face) > -0.5);
    if (!near.length) return false;
    const kind: Trick = Math.abs(turn) > 2.1 ? 'cut' : 'feint', keep = (this.attr(p, 'pas') + this.attr(p, 'spd')) / 2;
    this.setState(p, kind, TRICK_LEN[kind]);
    p.trickA = a; p.trickCool = 1.5; p.diveZ = turn < 0 ? -1 : 1; p.grace = 0.12;
    p.stamina = Math.max(0.1, p.stamina - 0.008);
    let ok = false;
    for (const q of near) {
      const d = gap(q), at = d < 0.8 ? -0.2 : d < 2.3 ? 0.15 : -0.25; // 早すぎても近すぎても、かかりにくい
      const rate = q.st === 'slide' ? 0.75 : 0.36 + at + 0.45 * (keep - this.attr(q, 'def')) - (this.isHuman(q) ? 0.12 : 0);
      if (this.rng.next() >= clamp(rate, 0.08, 0.85)) continue;
      ok = true;
      if (q.st === 'slide') q.slid = true; else this.setState(q, 'stagger', 0.5);
    }
    if (ok) p.grace = 0.55;
    this.events.push({ type: 'trick', kind, team: p.team, ok });
    return true;
  }
  startHead(p: Player) {
    const b = this.ball, c = this.ctrl[p.team];
    if (this.isGK(p) || !this.free(p) || c.headCool > 0 || this.heading(p)) return;
    c.headWait = 0;
    b.head = p.id; b.headT = 0;
  }
  dropHead() {
    const b = this.ball;
    if (b.head >= 0) this.ctrl[this.p[b.head].team].headCool = 1.2;
    b.head = -1;
  }
  kickBtn(p: Player, btn: Btn, pow: number, dx: number, dz: number, aim: number, mod?: number, t?: number, back = false) {
    const kind: KickKind = btn === 'shoot' ? 'shot' : btn, d = this.dir[p.team];
    // サイドの深い所では、パスの長押しとロングパスがセンタリングになる。後ろへ倒している時はふつうのパス
    if ((kind === 'long' || (kind === 'pass' && pow >= CROSS && mod !== 3)) && p.x * d > 22 && Math.abs(p.z) > 11 && !back) {
      this.startKick(p, { kind: 'long', cross: true, c: pow, dx, dz, t: t ?? 0.08 });
      return;
    }
    this.startKick(p, { kind, c: pow, dx, dz, t: t ?? (kind === 'shot' ? 0.12 : 0.05), aimZ: kind === 'shot' && aim ? aim * 3.25 : undefined, ...(mod && { mod }) });
  }
  startKick(p: Player, k: Kick) {
    this.setState(p, 'kick', k.t + 0.2);
    p.kick = k;
  }
  /** 守備で操作すべき選手の近さ（小さいほど良い） */
  defCost(p: Player) {
    const b = this.ball, t = p.team, own = this.owner();
    if (b.owner < 0) return this.reachTime(p).t * 8;
    const goalX = -HL * this.dir[t];
    const lead = own ? 0.4 : 0;
    const bx = b.x + (own?.vx ?? 0) * lead, bz = b.z + (own?.vz ?? 0) * lead;
    const behind = (p.x - bx) * this.dir[t]; // ＋ならボールより前に出てしまっている
    return hyp(p.x - bx, p.z - bz) + (behind > 1 ? Math.min(8, behind * 1.2) : 0) + (hyp(bx - goalX, bz) < 6 ? 0 : 0) + (p.st !== 'run' ? 6 : 0);
  }
  bestDefender(t: TeamId, except: number) {
    let best = -1, bc = 1e9;
    for (const q of this.mates(t)) {
      if (this.isGK(q) || q.id === except) continue;
      const v = this.defCost(q);
      if (v < bc) (bc = v), (best = q.id);
    }
    return best;
  }
  fastest(t: TeamId, gk = false) {
    let best = -1, bt = 1e9;
    for (const q of this.mates(t)) {
      if (!gk && this.isGK(q)) continue;
      const v = this.reachTime(q).t;
      if (v < bt) (bt = v), (best = q.id);
    }
    return best;
  }
  /** 選手切替。はじいたときは、その向きにいる選手へ */
  switchPlayer(t: TeamId, pad?: Pad) {
    const cur = this.ctrl[t].cur, c = this.p[cur];
    let n = -1, bs = 1e9;
    if (pad?.mod && hyp(pad.mx, pad.mz) > 0.25) for (const q of this.mates(t)) {
      if (q === c || this.isGK(q)) continue;
      const D = hyp(q.x - c.x, q.z - c.z), da = Math.abs(angDiff(atan2(q.z - c.z, q.x - c.x), atan2(pad.mz, pad.mx))), s = D * (1 + da * 1.5);
      if (da < 1 && s < bs) (bs = s), (n = q.id);
    }
    if (n < 0) n = this.bestDefender(t, cur);
    if (n >= 0 && this.solo[t] < 0) { this.ctrl[t].cur = n; this.ctrl[t].swCool = 1.6; }
  }
  slide(p: Player, a: number) {
    this.setState(p, 'slide', 0.78);
    p.face = a; p.slid = false;
    const v = Math.max(9.2, hyp(p.vx, p.vz) + 1.5);
    p.vx = cos(a) * v; p.vz = sin(a) * v;
    p.stamina = Math.max(0, p.stamina - 0.004);
  }

  // ───────── 移動 ─────────
  movePlayers() {
    const b = this.ball;
    for (const p of this.p) {
      if (p.off) continue;
      p.t += DT; p.cool -= DT; p.grace -= DT; p.trickCool = Math.max(0, (p.trickCool ?? 0) - DT); p.run -= DT;
      const has = b.owner === p.id;
      if (p.st !== 'run' && p.t >= p.dur && p.st !== 'celebrate' && p.st !== 'dejected') this.setState(p, 'run', 0);
      if (p.kick) {
        p.kick.t -= DT;
        if (p.kick.t <= 0) {
          const k = p.kick; p.kick = null;
          if (has) performKick(this, p, k);
        }
      }
      let wx = 0, wz = 0, acc = 30;
      const locked = this.restart?.taker === p.id;
      if (p.st === 'run' || p.st === 'kick' || p.st === 'celebrate') {
        const dx = p.tx - p.x, dz = p.tz - p.z, d = hyp(dx, dz);
        let v = this.maxSpeed(p, p.sprint) * (p.pace || 1);
        const heads = this.heading(p); // 足元で運ぶより速いが、曲がりにくく疲れやすい
        // 人のダッシュは、踏み出しの約1秒で一気に加速し、その後は少し落ち着く
        const burst = p.pace > 1 ? 1 - clamp(((p.dashT ?? 0) - 1) / (DASH_LEN - 1), 0, 1) : 0;
        if (has) v *= heads ? 1.06 + 0.06 * burst : p.sprint ? (p.pace > 1 ? 0.97 + 0.12 * burst : 0.9) : 0.95;
        else v *= 1 + 0.05 * burst;
        if (this.isGK(p) && !has && this.inBox(p.team, p.x, p.z)) { acc = 24; if (!p.sprint) v = Math.min(v, 5.2); } // 球へ体を向けたまま、足を交差させずに動く
        if (p.st === 'kick') v *= 0.6;
        if (d < 1.6) v = Math.min(v, d * 5);
        if (d > 0.06 && !locked) { wx = (dx / d) * v; wz = (dz / d) * v; }
        if (has && p.sprint) acc = heads ? 13 : 21 + 9 * burst;
      } else if (p.st === 'feint' || p.st === 'cut') { // 一度だましてから、行きたい向きへ飛び出す
        const a = p.trickA ?? p.face, go = p.t >= FAKE, v = go ? this.maxSpeed(p, true) * 1.04 : p.st === 'cut' ? 0 : 4;
        wx = cos(go ? a : p.face) * v; wz = sin(go ? a : p.face) * v; acc = go ? 42 : 34;
        if (go) p.face += clamp(angDiff(a, p.face), -20 * DT, 20 * DT);
      } else if (p.st === 'slide') { acc = p.t < 0.42 ? 3 : 26; }
      else if (p.st === 'dive') acc = p.t < 0.45 ? 1 : 22;
      else if (p.st === 'volley' || p.st === 'dhead' || p.st === 'over') acc = p.t < AIR_HIT ? 1 : p.st === 'dhead' && p.t < 0.5 ? 6 : 14;
      else acc = 16;
      const ax = wx - p.vx, az = wz - p.vz, a = hyp(ax, az), k = a > 0 ? Math.min(1, (acc * DT) / a) : 0;
      p.vx += ax * k; p.vz += az * k;
      p.x += p.vx * DT; p.z += p.vz * DT;
      const sp = hyp(p.vx, p.vz);
      if (!locked && (p.st === 'run' || p.st === 'celebrate')) {
        let want = p.face;
        if (sp > 1.2) want = atan2(p.vz, p.vx);
        else if (!has) want = atan2(b.z - p.z, b.x - p.x);
        // GKは常にボールを向く
        if (this.isGK(p) && !has && sp < 6) want = atan2(b.z - p.z, b.x - p.x);
        p.face += clamp(angDiff(want, p.face), -13 * DT, 13 * DT);
      }
      // 振り足をゴールへ向ける。オーバーヘッドだけは背中を向けたまま
      if ((p.st === 'volley' || p.st === 'dhead') && p.t < AIR_HIT) p.face += clamp(angDiff(atan2(-p.z, HL * this.dir[p.team] - p.x), p.face), -12 * DT, 12 * DT);
      // 高さ（ジャンプ・ダイブ）
      if (p.st === 'jump') p.y = Math.max(0, sin((p.t / p.dur) * Math.PI) * 0.55);
      else if (p.st === 'dive') p.y = Math.max(0, sin(Math.min(1, p.t / 0.55) * Math.PI) * 0.35 * p.diveY);
      else if (p.st === 'over') p.y = Math.max(0, sin(Math.min(1, p.t / 0.55) * Math.PI) * 0.34);
      else if (p.st === 'dhead') p.y = Math.max(0, sin(Math.min(1, p.t / 0.45) * Math.PI) * 0.08);
      else p.y = 0;
      // 体力
      if (this.phase === 'play') {
        const sta = this.attr(p, 'sta'), scale = 5 / this.opts.halfMinutes;
        p.stamina = clamp(p.stamina - (this.heading(p) ? 0.006 : sp > 7 ? (p.pace > 1 ? 0.0027 : 0.0021) : 0.0004) * (1.35 - 0.7 * sta) * scale * DT * 1.2, 0.1, 1);
      }
      p.pace = 1; p.dashT = Math.max(0, (p.dashT ?? 0) - DT * 1.6);
      p.x = clamp(p.x, -HL - 3.5, HL + 3.5); p.z = clamp(p.z, -HW - 3, HW + 3);
    }
    // 体のぶつかり
    for (let i = 0; i < 22; i++) for (let j = i + 1; j < 22; j++) {
      const p = this.p[i], q = this.p[j];
      if (p.off || q.off || p.st === 'down' || q.st === 'down') continue;
      const dx = q.x - p.x, dz = q.z - p.z;
      if (Math.abs(dx) > 0.72 || Math.abs(dz) > 0.72) continue;
      const d = hyp(dx, dz) || 0.01, o = 0.72 - d;
      if (o <= 0) continue;
      const lp = this.restart?.taker === i ? 0 : this.restart?.taker === j ? 1 : 0.5;
      p.x -= (dx / d) * o * lp; p.z -= (dz / d) * o * lp;
      q.x += (dx / d) * o * (1 - lp); q.z += (dz / d) * o * (1 - lp);
    }
  }

  moveBall() {
    const b = this.ball, o = this.owner();
    if (this.phase === 'ready') {
      const r = this.restart!, k = this.p[r.taker];
      if (b.owner !== r.taker) return;
      const thr = r.type === 'throwin', gap = thr ? 0 : k.kick ? 0.45 : 0.9;
      k.x = r.x - cos(k.face) * gap; k.z = r.z - sin(k.face) * gap;
      b.x = r.x; b.z = r.z; b.y = thr ? 2.1 : 0; b.vx = b.vy = b.vz = 0;
      return;
    }
    if (b.head >= 0 && (b.owner !== b.head || (b.headT += DT) > 3.2)) this.dropHead();
    if (o && b.head === o.id) { // 頭の上で小さく弾ませる
      const k = 1 - exp(-22 * DT);
      b.vx = o.vx; b.vz = o.vz; b.vy = 0;
      b.x += o.vx * DT + (o.x + cos(o.face) * 0.34 - b.x) * k;
      b.z += o.vz * DT + (o.z + sin(o.face) * 0.34 - b.z) * k;
      const y = 1.68 + 0.5 * Math.abs(sin(b.headT * 7.5));
      b.y += (y - b.y) * (b.headT < 0.25 ? 1 - exp(-14 * DT) : 1);
      return;
    }
    if (o) {
      const sp = hyp(o.vx, o.vz), fx = cos(o.face), fz = sin(o.face);
      if (b.held) {
        // 胸の前で抱える。横に飛んで捕った時は、伸ばした手の先から、起き上がりながら胸へ引き寄せる
        const lie = o.st === 'dive' ? clamp((o.dur - o.t) / 0.25, 0, 1) * Math.min(1, Math.abs(o.diveZ) * 1.15) : 0, k = 1 - exp(-20 * DT);
        const hx = lerp(fx * 0.43, fx * 0.3, lie), hz = lerp(fz * 0.43, Math.sign(o.diveZ || 1) * 1.45, lie);
        b.x = o.x + lerp(b.x - o.x, hx, k); b.z = o.z + lerp(b.z - o.z, hz, k); b.y += (lerp(1.4, 0.3, lie) + o.y - b.y) * k; b.vx = b.vy = b.vz = 0;
        return;
      }
      // 足が前へ出た時に押し出し、転がった球に追いつく。小走りは1歩ごと、ダッシュは2歩ごとに触る
      b.drib = ((b.drib ?? 0) + (sp > 0.3 ? (3.4 + sp * 1.32) * DT : 0)) % (Math.PI * 2);
      const cyc = (off: number, len: number) => { const u = (b.drib! + Math.PI * 2 - off) % len / len; return 4 * u * (1 - u); };
      const trick = o.st === 'feint' || o.st === 'cut', fast = trick ? 0 : clamp((sp - 5.8) / 1.8, 0, 1);
      const dist = trick ? 0.5 : lerp(0.42 + (sp > 0.3 ? 0.3 * cyc(Math.PI / 2, Math.PI) : 0.12), 0.5 + 0.72 * cyc(Math.PI * 1.5, Math.PI * 2), fast);
      const side = trick || sp < 0.3 ? 0 : 0.1 * lerp(-sin(b.drib), 1, fast); // 触る足の側へ少し寄る
      const k = 1 - exp(-24 * DT);
      b.vx = o.vx; b.vz = o.vz; b.vy = 0;
      b.x += o.vx * DT + (o.x + fx * dist - fz * side - b.x) * k;
      b.z += o.vz * DT + (o.z + fz * dist + fx * side - b.z) * k;
      b.y *= 0.8;
    } else if (stepBall(b, DT)) {
      this.events.push({ type: 'post' });
      b.kickId++;
    }
  }

  // ───────── 奪い合い ─────────
  tackles() {
    const b = this.ball, o = this.owner();
    for (const p of this.p) {
      if (p.st !== 'slide' || p.slid || p.t > 0.5) continue;
      const fx = p.x + cos(p.face) * 0.8, fz = p.z + sin(p.face) * 0.8;
      const db = hyp(fx - b.x, fz - b.z);
      if (o && o.team !== p.team && !b.held) {
        const behind = cos(angDiff(p.face, o.face)) > 0.55 && (p.x - o.x) * cos(o.face) + (p.z - o.z) * sin(o.face) < 0;
        const body = hyp(fx - o.x, fz - o.z);
        if (db < 0.95 && b.y < 0.8) {
          p.slid = true;
          const def = this.attr(p, 'def');
          const foul = this.rng.next() < (behind ? 0.5 : 0.09) * (1.15 - 0.4 * def);
          if (foul) { this.foul(p, o, behind ? 1 : 0.4); return; }
          if (this.rng.next() < 0.62 + 0.33 * def) {
            this.setState(o, 'stagger', 0.55);
            this.release(p, cos(p.face) * 5 + this.rng.range(-2, 2), 0.6, sin(p.face) * 5 + this.rng.range(-2, 2));
            b.lastTouch = p.id; b.lastTeam = p.team;
            o.cool = 0.6; p.cool = 0.35;
            this.poss = p.team;
            this.events.push({ type: 'kick', power: 0.4 });
          }
          return;
        }
        if (this.heading(o) && body < 0.95) { // 頭で運んでいる相手には、足元へ入れば崩せる
          p.slid = true;
          if (this.rng.next() < (behind ? 0.55 : 0.18)) { this.foul(p, o, behind ? 1 : 0.4); return; }
          this.setState(o, 'stagger', 0.55); o.cool = 0.6;
          this.release(o, o.vx * 0.7 + this.rng.range(-2, 2), 1.5, o.vz * 0.7 + this.rng.range(-2, 2));
          return;
        }
        if (body < 0.62) {
          p.slid = true;
          if (this.rng.next() < (behind ? 0.9 : 0.6)) { this.foul(p, o, behind ? 1.2 : 0.7); return; }
          this.setState(o, 'stagger', 0.3);
        }
      } else if (!o && db < 1 && b.y < 0.9 && p.cool <= 0) {
        p.slid = true;
        this.touch(p);
        if (this.phase !== 'play') return;
        this.release(p, cos(p.face) * 9 + b.vx * 0.1, 1, sin(p.face) * 9 + b.vz * 0.1);
        p.cool = 0.3; b.shotBy = -1;
        this.events.push({ type: 'kick', power: 0.4 });
      }
    }
    const c = this.owner();
    if (!c || b.held || c.grace > 0) return;
    const t = (1 - c.team) as TeamId, ts = this.teams[t];
    for (const p of this.p) {
      if (p.team !== t || !this.free(p)) continue;
      const d = hyp(p.x - b.x, p.z - b.z);
      if (d > 1.05) continue;
      const gk = this.isGK(p) && this.inBox(t, b.x, b.z);
      const human = this.isHuman(p), push = human && this.ctrl[t].prev.long && this.ctrl[t].prev.mod !== 3;
      const front = -((p.x - c.x) * cos(c.face) + (p.z - c.z) * sin(c.face)) / (hyp(p.x - c.x, p.z - c.z) || 1); // 1=真後ろ
      const def = this.attr(p, 'def'), keep = (this.attr(c, 'pas') + this.attr(c, 'spd')) / 2;
      let rate = 1.5 + 2.2 * def - 1.1 * keep;
      if (front > 0.4) rate *= 0.3;
      if (c.sprint && hyp(c.vx, c.vz) > 7) rate *= this.isHuman(c) ? 1.1 : 1.35;
      rate *= human ? (push ? 2 : 1.25) : ts.skill.steal;
      if (this.isHuman(c)) rate *= 0.85;
      if (this.heading(c)) rate *= 0.6; // 高い所にある球は取りにくい
      if (c.st === 'feint' || c.st === 'cut') rate *= 1.6; // 読まれた抜き技は取られやすい
      if (gk) rate = 6;
      if (this.rng.next() < rate * DT) {
        this.setState(c, 'stagger', 0.38);
        c.cool = 0.5;
        this.gain(p);
        return;
      }
      const fr = (push ? 0.16 : 0.045) * (front > 0.4 ? 1.6 : 0.6) * (1.3 - def);
      if (!gk && this.rng.next() < fr * DT * 3) { this.foul(p, c, 0.3); return; }
    }
  }

  /** 浮き球に、足や頭で直接合わせてシュートする。少し先の球の位置を読んで振り始め、当たる瞬間に打つ */
  airs() {
    const b = this.ball;
    for (const p of this.p) {
      if (!p.air) continue;
      if (p.st !== 'volley' && p.st !== 'dhead' && p.st !== 'over') { p.air = null; continue; }
      if ((p.air.t -= DT) > 0) continue;
      const { c } = p.air, kind = p.st, dur = p.dur, t = p.t, face = p.face;
      p.air = null;
      if (hyp(b.x - p.x, b.z - p.z) > 1.7 || b.y > 2.9 || b.y < 0.25) continue; // 先に触られて空振り
      this.touch(p);
      if (this.phase !== 'play') return;
      const pad = this.ctrl[p.team].prev, aim = this.isHuman(p) && Math.abs(pad.mz) > 0.25 ? pad.mz * 3.25 : undefined;
      b.owner = p.id;
      performKick(this, p, { kind: 'shot', c, dx: this.dir[p.team], dz: 0, t: 0, aimZ: aim, air: kind }, kind === 'dhead');
      p.st = kind; p.dur = dur; p.t = t; b.air = kind;
      if (kind === 'over') p.face = face;
      this.events.push({ type: 'air', kind, team: p.team, name: p.info.name });
      return;
    }
    if (b.y < 0.3 && b.vy <= 0 || b.shotBy >= 0 || this.noDirect === b.lastTeam) return;
    const at = (t: number) => ({ x: b.x + b.vx * t, y: b.y + b.vy * t - 6.25 * t * t, z: b.z + b.vz * t }), q = at(AIR_HIT), q2 = at(AIR_HIT + 0.1), team = b.lastTeam, d = this.dir[team];
    if (q.y < 0.42 || q.y > 2.5) return;
    for (const p of this.p) {
      if (p.team !== team || p.off || p.st !== 'run' || p.cool > 0 || p.contact === b.kickId || p.id === b.lastTouch || this.isGK(p) || this.offside.includes(p.id)) continue;
      const D = hyp(HL * d - p.x, p.z);
      if (D > 22 || D < 2.5 || p.x * d > HL - 1) continue;
      const px = p.x + p.vx * AIR_HIT, pz = p.z + p.vz * AIR_HIT, r = hyp(q.x - px, q.z - pz);
      if (r > 1.9) continue;
      const away = Math.abs(angDiff(atan2(-p.z, HL * d - p.x), p.face));
      const pull = this.isHuman(p) && this.ctrl[p.team].prev.mx * d < -0.35; // ゴールと逆へ倒しながらなら、向きによらず狙える
      let kind: Air | null = null;
      if ((away > 1.75 || pull) && q.y > 1.2 && r < 1 && D < 17) kind = 'over';
      else if (r < 0.95 && q.y < 1.5) kind = 'volley';
      else if (r > 0.75 && q.y > 0.5 && q.y < 1.7 && D < 17 && away < 1.9 && hyp(p.vx, p.vz) > 2.8 && ((q.x - px) * d) / r > -0.4 && hyp(q2.x - px - p.vx * 0.1, q2.z - pz - p.vz * 0.1) > r - 0.45) kind = 'dhead'; // 走っても届かない球へ飛び込む
      if (!kind) continue;
      const c = this.ctrl[p.team];
      let pow = 0.4;
      if (this.isHuman(p)) { // 操作中の選手は、シュートを押しておいた時だけ
        if (c.buf?.btn !== 'shoot') continue;
        pow = clamp(c.buf.c, 0.3, 0.75); c.buf = null;
      } else {
        if (p.airTry === b.kickId) continue;
        p.airTry = b.kickId;
        if (this.rng.next() > (kind === 'over' ? 0.03 + this.attr(p, 'sht') * 0.12 : kind === 'dhead' ? 0.5 : 0.12 + this.attr(p, 'sht') * 0.28)) continue;
      }
      if (kind === 'over' && pull) p.face = atan2(p.z * 0.3, -d);
      this.setState(p, kind, AIR_LEN[kind]);
      p.air = { t: AIR_HIT, c: pow };
      const k = kind === 'dhead' ? 1 : 0.6, vx = p.vx + ((q.x - px) / AIR_HIT) * k, vz = p.vz + ((q.z - pz) / AIR_HIT) * k, v = hyp(vx, vz), lim = kind === 'dhead' ? 10.5 : 8;
      p.vx = v > lim ? (vx / v) * lim : vx; p.vz = v > lim ? (vz / v) * lim : vz;
      return;
    }
  }
  /** フリーのボールに触れる */
  contacts() {
    const b = this.ball;
    if (tryKeeper(this)) return;
    if (this.phase !== 'play') return;
    const v = hyp(b.vx, b.vz);
    const near: { p: Player; d: number }[] = [];
    for (const p of this.p) {
      if (b.shotBy >= 0 && this.offside.includes(p.id)) continue; // 味方のシュートは、オフサイドの位置の選手がよけて通す
      if (p.off || p.cool > 0 || (p.contact === b.kickId && v > 9) || !(p.st === 'run' || p.st === 'kick' || p.st === 'jump') || this.letRun(p)) continue;
      // 1ステップの移動線分との距離
      const sx = b.x - b.ox, sz = b.z - b.oz, L = sx * sx + sz * sz;
      const u = L > 0 ? clamp(((p.x - b.ox) * sx + (p.z - b.oz) * sz) / L, 0, 1) : 1;
      const d = hyp(p.x - (b.ox + sx * u), p.z - (b.oz + sz * u));
      if (d < (b.y > 1.5 ? 1.05 : 0.95)) near.push({ p, d });
    }
    if (!near.length) return;
    if (b.y > 1.45) {
      if (b.y > 2.65 || b.vy > 3) return;
      const h = near.find(({ p }) => this.isHuman(p) && this.ctrl[p.team].headWait > 0);
      if (h && near.every(({ p }) => p.team === h.p.team)) { // 浮き球をそのまま頭で受けて走る
        this.gain(h.p);
        if (this.phase === 'play' && b.owner === h.p.id) { this.startHead(h.p); if (this.heading(h.p)) b.headT = 0.25; }
        return;
      }
      this.header(near.map((n) => n.p));
      return;
    }
    near.sort((a, c) => a.d - c.d);
    for (const { p } of near) {
      const mate = p.team === b.lastTeam && b.shotBy < 0;
      const to = this.pass?.to === p.id;
      const a = mate ? this.attr(p, 'pas') : this.attr(p, 'def');
      const ok = b.sup ? 0.03 : to ? 0.99 - Math.max(0, v - 24) * 0.05 : b.shotBy >= 0 ? 0.12 : mate ? 1.3 - v / 40 : (1.12 + a * 0.25 - v / 21) * (this.pass && v > 9 && this.teams[this.pass.team].human ? this.teams[p.team].skill.cut : 1);
      if (this.rng.next() < ok) { this.gain(p); return; }
      p.contact = b.kickId;
      if (this.rng.next() < (b.sup ? 0.15 : b.shotBy >= 0 ? 0.6 : 0.4)) { // 当たってこぼれる
        this.touch(p);
        if (this.phase !== 'play') return;
        const keep = this.rng.range(0.15, 0.45), side = this.rng.range(-0.5, 0.5) * v;
        const back = this.rng.next() < 0.35 ? -1 : 1;
        const nx = b.vx / (v || 1), nz = b.vz / (v || 1);
        this.release(p, nx * v * keep * back - nz * side, this.rng.range(0, 4), nz * v * keep * back + nx * side);
        b.shotBy = -1; p.cool = 0.25;
        return;
      }
    }
  }

  header(list: Player[]) {
    const b = this.ball;
    let win: Player | null = null, bs = -1;
    for (const p of list) {
      const c = this.ctrl[p.team], hb = this.isHuman(p) && !!c.buf;
      // 人の操作選手はボタンを押した時だけ競る。押さなければ落として収める
      if (this.isHuman(p) && !hb && !list.some((q) => q.team !== p.team)) continue;
      const s = this.rng.next() * 0.7 + (this.attr(p, 'def') + this.attr(p, 'sht')) * 0.2 + (hb ? 0.25 : 0);
      if (s > bs) (bs = s), (win = p);
    }
    if (!win) return;
    for (const p of list) { p.contact = b.kickId; if (p !== win || b.y > 1.8) this.setState(p, 'jump', 0.45); }
    const p = win, d = this.dir[p.team];
    if (this.isGK(p)) return;
    this.touch(p);
    if (this.phase !== 'play') return;
    const c = this.ctrl[p.team], hb = this.isHuman(p) ? c.buf : null;
    const gx = HL * d, dist = hyp(gx - p.x, p.z);
    let kind: KickKind = 'pass';
    if (hb) { kind = hb.btn === 'shoot' ? (dist < 22 ? 'shot' : 'clear') : hb.btn === 'long' ? 'clear' : 'pass'; c.buf = null; }
    else if (dist < 15) kind = 'shot';
    else if (p.x * d < -22) kind = 'clear';
    const pad = c.prev, st = this.isHuman(p) && hyp(pad.mx, pad.mz) > 0.25;
    b.owner = p.id;
    performKick(this, p, {
      kind, c: hb ? hb.c : 0.3, dx: st ? pad.mx : d, dz: st ? pad.mz : 0, t: 0, aimZ: st && pad.mz ? pad.mz * 3 : undefined,
      target: st ? undefined : pickTarget(this, p, d, 0, 12, 1.6, false),
    }, true);
  }

  /** ボールに触った記録とオフサイド判定 */
  touch(p: Player) {
    const b = this.ball;
    if (this.offside.includes(p.id)) { this.callOffside(p); return; }
    if (this.pass && p.team === this.pass.team && p.id !== this.pass.from) { this.teams[p.team].stats.passOk++; this.donePass = { n: this.donePass.n + 1, kind: this.pass.kind }; this.assist = { by: this.pass.from, to: p.id }; this.stat(this.p[this.pass.from]).pass++; this.gauge(p.team, 0.006); }
    b.lastTouch = p.id; b.lastTeam = p.team;
    this.noDirect = -1;
    this.pass = null;
  }
  /** 味方が狙って戻したパスを、キーパーが足で受けている間 */
  backPass = false;
  inGoalArea(p: Player) { return this.inBox(p.team, p.x, p.z) && HL - Math.abs(p.x) < 5.8 && Math.abs(p.z) < 9.5; }
  handOK(p: Player) { return this.isGK(p) && this.inBox(p.team, p.x, p.z); }
  /** ボールを足元（GKは手）に収める */
  gain(p: Player) {
    const b = this.ball, was = b.lastTouch, wasTeam = b.lastTeam;
    const kicked = this.lastPassBy === was, back = !!this.pass && this.pass.to === p.id && this.pass.from === was;
    this.touch(p);
    if (this.phase !== 'play') return;
    this.offside = [];
    if (this.poss !== p.team) { p.grace = 0.45; if (!this.isGK(p)) { this.stat(p).steal++; this.gauge(p.team, 0.012); } } else p.grace = Math.max(p.grace, 0.2);
    this.poss = p.team;
    b.owner = p.id; b.shotBy = -1;
    b.ax = b.az = 0;
    p.think = 0.08;
    // キーパーは手で捕る。味方が足で狙って戻したパスだけは手を使えない（ゴールエリアの中では、遊びやすさのため手を使ってよい）
    b.held = this.handOK(p) && !(back && kicked && wasTeam === p.team && !this.inGoalArea(p));
    this.backPass = this.isGK(p) && !b.held && back && kicked;
    if (this.isGK(p)) p.think = b.held ? 1.1 : 0.15;
    if (this.teams[p.team].human) this.setCur(p.team, p.id);
    if (p.st === 'jump') this.setState(p, 'run', 0);
  }
  /** ボールを離す */
  release(p: Player, vx: number, vy: number, vz: number) {
    const b = this.ball;
    b.owner = -1; b.held = false; b.kickId++; b.head = -1; b.sup = 0; b.air = null;
    b.vx = vx; b.vy = vy; b.vz = vz; b.ax = b.az = 0;
    p.contact = b.kickId;
    this.path = predict(b);
  }

  // ───────── 反則 ─────────
  stop(r: Restart, wait: number) {
    if (this.phase !== 'play' && this.phase !== 'ready') return;
    this.adv = null; this.book();
    this.phase = 'dead'; this.phaseT = -wait; this.next = r; this.wiped = false;
    this.pass = null; this.offside = [];
    this.stoppage += 6;
  }
  /** 流している反則。team は反則を受けた側、x・z は起きた場所、t はそれからの秒数 */
  adv: { team: TeamId; name: string; by: TeamId; x: number; z: number; t: number } | null = null;
  /** 流した反則のカード。次に止まった時に出す */
  late: number[] = [];
  book() { const l = this.late; if (!l?.length) return; this.late = []; for (const i of l) if (!this.p[i].off) this.card(this.p[i], 'yellow'); }
  /** 反則を受けた側がそのまま攻められるなら、笛を吹かずに続ける。続けたら true */
  advantage(p: Player, on: Player, sev: number): boolean {
    const b = this.ball, t = on.team, d = this.dir[t];
    if (this.noClock || this.phase !== 'play' || this.adv || on.x * d < -12) return false;
    const near = (team: TeamId, skip: Player) => { let k: Player | null = null, m = 99; for (const q of this.mates(team)) if (q !== skip && !this.isGK(q) && q.st === 'run') { const e = hyp(q.x - b.x, q.z - b.z); if (e < m) (m = e), (k = q); } return [k, m] as const; };
    const [, foe] = near(p.team, p), [mate, D] = near(t, on);
    if (sev <= 0.4 && foe > 3 && b.owner === on.id) on.grace = 0.9; // 踏ん張って、自分で運び続ける
    else if (mate && D < 7 && D < foe - 1.2) {
      this.setState(on, 'down', 1.3); on.cool = 1.3;
      const a = atan2(mate.z - b.z, mate.x - b.x), v = Math.min(9, 3 + D);
      this.release(on, cos(a) * v, 0.4, sin(a) * v);
      b.lastTouch = on.id; b.lastTeam = t; b.shotBy = -1; this.pass = null;
      if (this.teams[t].human) { this.setCur(t, mate.id); this.ctrl[t].swCool = 0.6; }
    } else return false;
    if (p.st !== 'slide') this.setState(p, 'stagger', 0.7);
    p.cool = Math.max(p.cool, 1);
    this.poss = t;
    this.adv = { team: t, name: p.info.name, by: p.team, x: on.x, z: on.z, t: 0 };
    this.events.push({ type: 'advantage', team: t, name: on.info.name });
    return true;
  }
  /** 流した後の見きわめ。すぐに相手へ渡ったら、元の反則に戻す */
  watchAdv() {
    const a = this.adv, b = this.ball;
    if (!a) return;
    a.t += DT;
    if (b.shotBy >= 0) { this.adv = null; return; } // シュートまで行けた
    const lost = b.owner >= 0 && this.p[b.owner].team !== a.team;
    if (lost) this.recall(); else if (a.t > 1.8 && b.lastTeam === a.team) this.adv = null; // 持ち続けたか、味方へつないだ
  }
  /** 流した反則の場所へ戻して、フリーキックにする */
  recall() {
    const a = this.adv!;
    this.ball.owner = -1; this.ball.held = false; this.ball.vx *= 0.3; this.ball.vz *= 0.3;
    this.events.push({ type: 'whistle', kind: 'foul' }, { type: 'foul', team: a.by, name: a.name });
    this.stop({ type: 'freekick', team: a.team, x: clamp(a.x, -HL + 0.5, HL - 0.5), z: clamp(a.z, -HW + 0.5, HW - 0.5), indirect: false, taker: -1 }, 1.4);
  }
  foul(p: Player, on: Player, sev: number) {
    const t = this.teams[p.team], opp = on.team, d = this.dir[opp];
    t.stats.fouls++; this.stat(p).foul++;
    // 決定機の阻止
    const ahead = this.p.filter((q) => q.team === p.team && q !== p && !q.off && !this.isGK(q) && q.x * d > on.x * d - 0.5).length;
    const dogso = ahead === 0 && on.x * d > 16 && Math.abs(on.z) < 18;
    const box = this.inBox(p.team, on.x, on.z);
    const roll = this.rng.next();
    if (!box && !dogso && roll >= 0.03 * sev * sev && this.advantage(p, on, sev)) { if (roll < 0.42 * sev) this.late.push(p.id); this.stoppage += 4; return; }
    this.adv = null;
    this.setState(on, 'down', 1.3);
    this.ball.owner = -1; this.ball.held = false;
    this.ball.vx *= 0.3; this.ball.vz *= 0.3;
    this.events.push({ type: 'whistle', kind: 'foul' }, { type: 'foul', team: p.team, name: p.info.name });
    if ((dogso && !box) || roll < 0.03 * sev * sev) this.card(p, 'red');
    else if (dogso || roll < 0.42 * sev) this.card(p, 'yellow');
    this.stoppage += 14;
    const x = clamp(on.x, -HL + 0.5, HL - 0.5), z = clamp(on.z, -HW + 0.5, HW - 0.5);
    this.stop(box ? { type: 'penalty', team: opp, x: (HL - SPOT) * d, z: 0, indirect: false, taker: -1 }
      : { type: 'freekick', team: opp, x, z, indirect: false, taker: -1 }, box ? 2 : 1.4);
  }
  card(p: Player, color: 'yellow' | 'red') {
    const s = this.teams[p.team].stats;
    this.stoppage += 20; this.stat(p).card += color === 'red' ? 3 : 1;
    if (color === 'yellow') {
      s.yellow++; p.yellow++;
      this.events.push({ type: 'card', color: 'yellow', team: p.team, name: p.info.name });
      if (p.yellow < 2) return;
    }
    s.red++;
    this.events.push({ type: 'card', color: 'red', team: p.team, name: p.info.name });
    p.off = true; // 実際に消えるのは次の再開時（描画側で退場させる）
  }
  callOffside(p: Player) {
    if (this.adv?.team === p.team) { this.recall(); return; }
    const t = this.teams[p.team];
    t.stats.offsides++;
    this.events.push({ type: 'whistle', kind: 'foul' }, { type: 'offside', team: p.team, name: p.info.name });
    this.stop({ type: 'freekick', team: (1 - p.team) as TeamId, x: clamp(p.x, -HL + 1, HL - 1), z: clamp(p.z, -HW + 1, HW - 1), indirect: true, taker: -1 }, 1.1);
  }

  // ───────── 進行 ─────────
  phases() {
    const b = this.ball;
    if (this.phase === 'play') { this.checkOut(); return; }
    if (this.phase === 'goal') {
      const s = this.p[this.scorer];
      if (s && s.st === 'run') this.setState(s, 'celebrate', 99);
      if (s && s.st === 'celebrate') {
        const cx = HL * Math.sign(b.x || 1) - 6 * Math.sign(b.x || 1), cz = (s.z >= 0 ? 1 : -1) * (HW - 5);
        s.tx = cx; s.tz = cz; s.sprint = true;
        for (const q of this.mates(s.team)) if (q !== s && !this.isGK(q)) {
          const a = q.id * 0.8; q.tx = s.x + cos(a) * 1.7; q.tz = s.z + sin(a) * 1.7; q.sprint = false;
        }
      }
      if (this.phaseT > 3.6 && !this.wiped) { this.wiped = true; this.events.push({ type: 'wipe' }); }
      if (this.phaseT > 3.85) this.setup(this.next!);
      return;
    }
    if (this.phase === 'dead') {
      for (const p of this.p) { p.tx = p.x + p.vx * 0.12; p.tz = p.z + p.vz * 0.12; p.sprint = false; }
      if (this.phaseT > -0.25 && !this.wiped) { this.wiped = true; this.events.push({ type: 'wipe' }); }
      if (this.phaseT >= 0) this.setup(this.next!);
    }
  }
  checkOut() {
    const b = this.ball;
    const kick = this.p[b.lastTouch];
    if (Math.abs(b.x) > HL + 0.11) {
      const s = Math.sign(b.x), def: TeamId = this.dir[0] === s ? 1 : 0, att = (1 - def) as TeamId; // 守る側・攻める側
      const u = clamp((s * HL - b.ox) / (b.x - b.ox || 1), 0, 1);
      const zc = b.ox * s > HL ? b.z : lerp(b.oz, b.z, u), yc = lerp(b.oy, b.y, u);
      const isGoal = Math.abs(zc) < GOAL_HW && yc < GOAL_H;
      if (isGoal && this.noDirect !== b.lastTeam) { this.goal(att, kick); return; }
      if (this.adv && !isGoal) { this.recall(); return; }
      this.events.push({ type: 'whistle', kind: 'out' });
      const own = isGoal ? false : b.lastTeam === def;
      const side = b.z >= 0 ? 1 : -1;
      if (own || (isGoal && b.lastTeam === def)) {
        this.teams[att].stats.corners++;
        this.stop({ type: 'corner', team: att, x: s * (HL - 0.3), z: side * (HW - 0.3), indirect: false, taker: -1 }, 1.1);
      } else this.stop({ type: 'goalkick', team: def, x: s * (HL - 5.5), z: side * 6, indirect: false, taker: this.teams[def].gk }, 1.1);
      return;
    }
    if (Math.abs(b.z) > HW + 0.11) {
      if (this.adv) { this.recall(); return; }
      this.events.push({ type: 'whistle', kind: 'out' });
      this.stop({ type: 'throwin', team: (1 - b.lastTeam) as TeamId, x: clamp(b.x, -HL + 1, HL - 1), z: Math.sign(b.z) * (HW + 0.15), indirect: false, taker: -1 }, 0.7);
    }
  }
  goal(t: TeamId, k: Player | undefined) {
    const own = !!k && k.team !== t;
    this.teams[t].stats.goals++;
    if (!own && this.ball.shotBy >= 0) this.teams[t].stats.onTarget++;
    let s = k;
    // GKや相手に当たって入ったシュートは打った選手の得点
    if (own && this.ball.shotBy >= 0 && this.p[this.ball.shotBy].team === t) s = this.p[this.ball.shotBy];
    const og = !!s && s.team !== t;
    const name = s?.info.name ?? '';
    const as = !og && s && this.assist && this.assist.to === s.id && this.assist.by !== s.id ? this.p[this.assist.by].info : null;
    this.goals.push({ team: t, no: s?.info.no ?? 0, name, min: this.label(), own: og, ...(as && { assist: { no: as.no, name: as.name } }), ...(!og && this.ball.sup && { sup: this.ball.sup }), ...(!og && this.ball.air && { air: this.ball.air }) });
    if (s && !og) this.stat(s).g++;
    if (as) this.stat(this.p[this.assist!.by]).a++;
    this.gauge((1 - t) as TeamId, 0.18); this.gauge(t, 0.05);
    this.assist = null;
    this.events.push({ type: 'goal', team: t, name, own: og, ...(!og && this.ball.air && { air: this.ball.air }) }, { type: 'whistle', kind: 'start' });
    this.phase = 'goal'; this.phaseT = 0; this.wiped = false; this.adv = null; this.book();
    this.stoppage += 30;
    this.pass = null; this.offside = [];
    this.ball.owner = -1; this.ball.shotBy = -1; this.ball.held = false;
    this.scorer = og || !s ? this.nearest(t, this.ball.x, this.ball.z, true)[0]!.id : s.id;
    for (const p of this.p) {
      if (p.off) continue;
      p.tx = p.x; p.tz = p.z; p.sprint = false;
      if (p.st === 'dive' || p.st === 'slide' || p.st === 'down' || p.st === 'over' || p.st === 'dhead') continue;
      this.setState(p, p.team === t ? 'celebrate' : 'dejected', 99);
    }
    const by = this.p[this.scorer];
    if (by.st !== 'over' && by.st !== 'dhead') this.setState(by, 'celebrate', 99); // 倒れている時は、起き上がってから喜ぶ
    this.next = { type: 'kickoff', team: (1 - t) as TeamId, x: 0, z: 0, indirect: false, taker: -1 };
  }
  kickoff(t: TeamId) {
    this.setup({ type: 'kickoff', team: t, x: 0, z: 0, indirect: false, taker: -1 });
    this.events.push({ type: 'whistle', kind: 'start' });
  }

  applySubs() {
    if (this.noSubs) return;
    for (const t of [0, 1] as TeamId[]) {
      const ts = this.teams[t];
      if (this.solo[t] >= 0 || (!ts.human && !(this.opts.coach && t === 0))) aiSubs(this, t);
      for (const s of ts.pending) {
        const p = this.p[s.out], i = ts.bench.findIndex((q) => q.no === s.in);
        if (ts.subs >= MAX_SUBS || p.off || i < 0) continue;
        this.events.push({ type: 'sub', team: t, out: p.info.name, in: ts.bench[i].name });
        p.info = ts.bench.splice(i, 1)[0];
        p.stamina = 1; p.yellow = 0; p.used = true;
        ts.subs++; this.stoppage += 20;
      }
      ts.pending = [];
      // GKが退場したら、控えGKかフィールドの選手がゴールを守る
      if (this.p[ts.gk].off) {
        const field = this.mates(t).filter((q) => q.id !== this.solo[t]).sort((a, b) => ts.slots[b.slot].d - ts.slots[a.slot].d);
        const i = ts.bench.findIndex((q) => q.pos === 'GK');
        const p = field[0];
        if (i >= 0 && ts.subs < MAX_SUBS) {
          this.events.push({ type: 'sub', team: t, out: p.info.name, in: ts.bench[i].name });
          p.info = ts.bench.splice(i, 1)[0]; p.stamina = 1; p.yellow = 0; p.used = true; ts.subs++;
        }
        const old = this.p[ts.gk], sl = old.slot;
        old.slot = p.slot; p.slot = sl; ts.gk = p.id;
      }
    }
  }

  /** 再開の位置に並べる */
  setup(r: Restart) {
    const b = this.ball, t = r.team, o = (1 - t) as TeamId, d = this.dir[t];
    if (r.type !== 'kickoff' || this.clock > 1) this.applySubs();
    this.phase = 'ready'; this.phaseT = 0; this.restart = r; this.next = null;
    b.x = b.ox = r.x; b.z = b.oz = r.z; b.y = b.oy = 0; b.vx = b.vy = b.vz = b.ax = b.az = 0;
    b.held = false; b.shotBy = -1; b.kickId++; b.head = -1; b.sup = 0;
    this.poss = t; this.pass = null; this.offside = []; this.noDirect = -1;
    for (const p of this.p) {
      this.setState(p, 'run', 0);
      p.vx = p.vz = 0; p.cool = 0; p.grace = 0; p.run = 0; p.offX = p.offZ = 0; p.react = -1; p.sprint = false;
      if (p.off) { p.x = 0; p.z = -HW - 30; continue; }
      const a = anchor(this, p);
      p.x = a.x; p.z = a.z;
    }
    for (const q of [0, 1] as TeamId[]) this.p[this.teams[q].gk].x = -this.dir[q] * (HL - 1.2), (this.p[this.teams[q].gk].z = 0);
    const f = (q: TeamId) => this.mates(q).filter((p) => !this.isGK(p));
    const byDist = (l: Player[], x: number, z: number) => l.sort((p, q) => hyp(p.x - x, p.z - z) - hyp(q.x - x, q.z - z));
    const best = (l: Player[], k: 'pas' | 'sht') => l.reduce((m, p) => (p.info[k] > m.info[k] ? p : m));
    const ats = f(t), des = f(o);
    if (r.taker < 0 || this.p[r.taker].off) {
      if (r.type === 'corner') r.taker = best(ats.filter((p) => this.slotOf(p).pos !== 'DF').length ? ats.filter((p) => this.slotOf(p).pos !== 'DF') : ats, 'pas').id;
      else if (r.type === 'penalty') r.taker = best(ats, 'sht').id;
      else if (r.type === 'kickoff') r.taker = ats.reduce((m, p) => (this.slotOf(p).d > this.slotOf(m).d ? p : m)).id;
      else if (r.type === 'freekick') r.taker = r.x * d > 22 ? best(ats, 'sht').id : (r.x * d < -38 ? this.teams[t].gk : byDist(ats, r.x, r.z)[0].id);
      else if (r.type === 'goalkick') r.taker = this.teams[t].gk;
      else r.taker = byDist(ats, r.x, r.z)[0].id;
    }
    const k = this.p[r.taker], rest = ats.filter((p) => p !== k);
    const put = (p: Player | undefined, x: number, z: number) => { if (p) { p.x = x; p.z = z; } };
    /** 相手の近い選手をゴール側に付ける */
    const mark = (l: Player[], targets: Player[], gap: number) => {
      const pool = [...l];
      for (const a of targets) {
        const m = byDist(pool, a.x, a.z).shift();
        put(m, a.x + d * gap, a.z * 0.97);
      }
      return pool;
    };
    k.x = r.x; k.z = r.z; k.face = d > 0 ? 0 : Math.PI;
    const side = Math.sign(r.z) || 1;
    switch (r.type) {
      case 'kickoff': {
        for (const p of this.p) if (!p.off && p !== k) {
          const pd = this.dir[p.team];
          p.x = Math.min(p.x * pd, -1.5) * pd;
          if (p.team === o && hyp(p.x, p.z) < CIRCLE + 0.5) p.x = -pd * (CIRCLE + 0.8);
        }
        put(byDist(rest, 0, 0)[0], -d * 6, 3);
        k.face = atan2(3, -d * 6);
        break;
      }
      case 'throwin': {
        const l = byDist([...rest], r.x, r.z);
        put(l[0], r.x + d * 6, side * (HW - 5)); put(l[1], r.x - d * 7, side * (HW - 7)); put(l[2], r.x + d * 1, side * (HW - 13));
        mark(des, l.slice(0, 3), 2.2);
        k.face = side > 0 ? -Math.PI / 2 : Math.PI / 2;
        break;
      }
      case 'corner': {
        const l = [...rest].sort((p, q) => this.slotOf(q).d + q.info.def * 0.002 - this.slotOf(p).d - p.info.def * 0.002);
        const sp: [number, number][] = [[46, 3], [44, -2.5], [42.5, 1], [45, -6], [41, 7], [35, -3]];
        const inb = l.slice(0, 6);
        inb.forEach((p, i) => put(p, d * sp[i][0], side * sp[i][1]));
        put(l[6], d * 40, side * 24);
        l.slice(7).forEach((p, i) => put(p, -d * 2, (i - 1) * 12));
        const pool = [...des].sort((p, q) => this.slotOf(p).d - this.slotOf(q).d);
        const up = pool.pop();
        const left = mark(pool, inb, 1.1);
        put(left[0], d * (HL - 0.8), side * 3.2); put(left[1], d * 45, side * 9); put(left[2], d * 36, side * 6); put(left[3], d * 40, side * 20);
        put(up, d * 14, -side * 8);
        this.p[this.teams[o].gk].z = -side * 0.4;
        k.face = atan2(-side, d * 0.35 * -1);
        break;
      }
      case 'freekick': {
        const gx = d * HL, gd = hyp(gx - r.x, r.z);
        k.face = atan2(-r.z, gx - r.x);
        if (r.x * d > 12) {
          const l = [...rest].sort((p, q) => this.slotOf(q).d - this.slotOf(p).d);
          const line = Math.max(r.x * d + 1, Math.min(42, r.x * d + 10));
          const zs = [-3, 4, -9, 9, 0];
          const inb = l.slice(0, 5);
          inb.forEach((p, i) => put(p, d * (line - 0.8 - (i % 2) * 2), zs[i]));
          let pool = mark([...des], inb, 1);
          const n = gd < 34 ? (gd < 26 ? 4 : 3) : 0;
          if (n) {
            const near = Math.sign(r.z) * 1.9, a = atan2(near - r.z, gx - r.x);
            pool = byDist(pool, r.x, r.z);
            for (let i = 0; i < n; i++) put(pool.shift(), r.x + cos(a) * CIRCLE - sin(a) * (i - (n - 1) / 2) * 0.75, r.z + sin(a) * CIRCLE + cos(a) * (i - (n - 1) / 2) * 0.75);
            this.p[this.teams[o].gk].z = -Math.sign(r.z) * 0.8;
          }
        }
        break;
      }
      case 'goalkick': {
        for (const p of des) if (this.inBox(t, p.x, p.z) || -p.x * d > HL - BOX_D - 4) p.x = -d * (HL - BOX_D - 5);
        const cb = rest.filter((p) => this.slotOf(p).pos === 'DF').sort((p, q) => Math.abs(this.slotOf(p).w) - Math.abs(this.slotOf(q).w));
        put(cb[0], -d * (HL - 9), 13); put(cb[1], -d * (HL - 9), -13);
        break;
      }
      case 'penalty': {
        let i = 0;
        for (const p of [...rest, ...des]) {
          p.x = d * (HL - BOX_D - 1.5 - (i % 3) * 1.6); p.z = -15 + (i * 30) / Math.max(1, rest.length + des.length - 1);
          if (hyp(p.x - r.x, p.z) < CIRCLE + 0.6) p.x = d * (HL - SPOT - CIRCLE - 1.2 - (i % 2));
          i++;
        }
        const g = this.p[this.teams[o].gk]; g.x = d * (HL - 0.3); g.z = 0;
        break;
      }
    }
    // 相手は規定の距離だけ離れる
    const min = r.type === 'throwin' ? 2.2 : CIRCLE;
    for (const p of des) {
      const dx = p.x - r.x, dz = p.z - r.z, q = hyp(dx, dz);
      if (q < min) { p.x = r.x + (dx / (q || 1)) * min; p.z = r.z + (dz / (q || 1)) * min; if (Math.abs(p.z) > HW) p.z = Math.sign(p.z) * (HW - 1); if (Math.abs(p.x) > HL - 0.5) p.x = Math.sign(p.x) * (HL - 0.6); }
    }
    b.owner = k.id;
    for (const p of this.p) {
      if (!p.off && p !== k) p.face = atan2(b.z - p.z, b.x - p.x);
      p.ox = p.x; p.oz = p.z; p.tx = p.x; p.tz = p.z;
    }
    for (const q of [0, 1] as TeamId[]) {
      const c = this.ctrl[q];
      c.buf = c.charge = null; c.swCool = 0;
      this.setCur(q, q === t ? k.id : r.type === 'penalty' ? this.teams[q].gk : this.bestDefender(q, -1));
    }
    this.events.push({ type: 'restart', kind: r.type, team: t });
  }
}
export { laneSafety };

/** 採点（3〜10）。成績と勝敗から決める */
export function rating(m: Match, team: TeamId, no: number): number {
  const s = m.ps[`${team}:${no}`], d = m.teams[team].stats.goals - m.teams[1 - team].stats.goals;
  const v = 5.8 + clamp(d, -2, 2) * 0.25 + (s ? s.g * 1.2 + s.a * 0.8 + Math.min(1, s.pass * 0.05) + Math.min(1.2, s.steal * 0.13) + Math.min(0.5, s.shot * 0.1) + s.save * 0.3 - s.foul * 0.15 - s.card * 0.4 : 0);
  return Math.round(clamp(v, 3, 10) * 10) / 10;
}
/** この試合の最優秀選手 */
export function mvp(m: Match) {
  let best: { team: TeamId; no: number; name: string; v: number } | null = null;
  for (const k of Object.keys(m.ps)) {
    const [t, no] = k.split(':').map(Number), v = rating(m, t as TeamId, no);
    if (!best || v > best.v) best = { team: t as TeamId, no, name: m.teams[t].data.players.find((q) => q.no === no)?.name ?? '', v };
  }
  return best;
}

/** 試合の途中を、そのまま保存できる形にする */
export function freeze(m: Match): string { return JSON.stringify({ ...m, events: [] }); }
export function thaw(s: string): Match {
  const d = JSON.parse(s) as Match, m = Object.assign(Object.create(Match.prototype) as Match, d);
  m.rng = new Rng(d.rng.s);
  // 前の版で保存した試合には無い項目
  m.sp ??= [0, 0]; m.solo ??= [-1, -1]; m.callT ??= [0, 0]; m.ps ??= {}; m.adv ??= null; m.late ??= []; m.ball.roll ??= ROLL; m.ball.sup ??= 0;
  return m;
}

import { freeze, thaw, type Match } from '../sim/match.ts';
import type { MatchEvent, Phase, Player as SimPlayer } from '../sim/types.ts';

/** リプレイ用の録画。描画に使う値だけを1秒30コマで残す */
const P = 10, HEAD = 9, SIZE = HEAD + 22 * P, HZ = 30, KEEP = HZ * 9;
const ST: SimPlayer['st'][] = ['run', 'kick', 'slide', 'stagger', 'down', 'jump', 'dive', 'celebrate', 'dejected', 'volley', 'dhead', 'over', 'feint', 'cut'];
const PH: Phase[] = ['play', 'dead', 'ready', 'goal', 'halftime', 'fulltime'];
export interface Clip { m: Match; f: Float32Array[]; /** ゴールなどの瞬間のコマ */ at: number; goal: boolean; title: string; note: string; /** 再生中に鳴らす音と、そのコマ */ /** 決まる瞬間までの見出し */ pre?: { title: string; note: string }; ev?: { at: number; e: MatchEvent }[] }

export class Recorder {
  private buf: Float32Array[] = [];
  private n = 0;
  clips: Clip[] = [];
  reset() { this.buf = []; this.clips = []; this.n = 0; }
  push(m: Match) {
    if (this.n++ % 2) return;
    const a = this.buf.length >= KEEP ? this.buf.shift()! : new Float32Array(SIZE), b = m.ball;
    a.set([b.x, b.y, b.z, b.owner, +b.held, b.head, b.headT, PH.indexOf(m.phase), b.drib ?? 0]);
    m.p.forEach((p, i) => { const o = HEAD + i * P; a[o] = p.x; a[o + 1] = p.y; a[o + 2] = p.z; a[o + 3] = p.face; a[o + 4] = p.vx; a[o + 5] = p.vz; a[o + 6] = Math.max(0, ST.indexOf(p.st)); a[o + 7] = p.t; a[o + 8] = p.dur; a[o + 9] = p.diveZ; });
    this.buf.push(a);
  }
  /** 直前の場面を切り出す。ago は瞬間が何秒前か */
  cut(m: Match, ago: number, goal: boolean, title: string, note: string): Clip {
    const at = Math.max(0, this.buf.length - 1 - Math.round(ago * HZ));
    let from = Math.max(0, at - Math.round(5 * HZ));
    // 位置についた直後の瞬間移動はまたがない
    for (let i = at; i > from; i--) if (Math.hypot(this.buf[i][0] - this.buf[i - 1][0], this.buf[i][2] - this.buf[i - 1][2]) > 3.5) from = i;
    const c: Clip = { m: thaw(freeze(m)), f: this.buf.slice(from).map((x) => x.slice()), at: at - from, goal, title, note };
    c.m.restart = null; c.m.hideCursor = true;
    this.clips.push(c);
    // 惜しい場面は新しい3つまで。ゴールはすべて残す
    const near = this.clips.filter((q) => !q.goal);
    if (near.length > 3) this.clips.splice(this.clips.indexOf(near[0]), 1);
    return c;
  }
}

/** 切り出した場面を再生する。瞬間の前後はゆっくり */
export class ReplayPlayer {
  clip: Clip;
  cam: number;
  /** 次のコマまでの割合 */
  k = 0;
  private i: number;
  constructor(clip: Clip, cam: number, before = 3) {
    this.clip = clip; this.cam = cam;
    this.i = this.from = Math.max(0, clip.at - before * HZ);
    this.apply();
  }
  get done() { return this.i >= this.clip.f.length - 1.01; }
  private from = -1;
  /** 前に呼んでから今までに鳴らす音 */
  heard(): MatchEvent[] {
    const l = (this.clip.ev ?? []).filter((q) => q.at > this.from && q.at <= this.i).map((q) => q.e);
    this.from = this.i;
    return l;
  }
  /** 進めて、画面の中で経った時間を返す */
  step(dt: number) {
    const left = this.clip.at / HZ - this.i / HZ, s = left < 0.8 && left > -0.25 ? 0.42 : 1, d = dt * s;
    this.i = Math.min(this.clip.f.length - 1.01, this.i + d * HZ);
    this.apply();
    return d;
  }
  private apply() {
    const { f, m } = this.clip, n = Math.max(0, Math.floor(this.i)), a = f[n], b = f[Math.min(f.length - 1, n + 1)], q = m.ball;
    this.k = this.i - n;
    [q.ox, q.oy, q.oz] = [a[0], a[1], a[2]]; [q.x, q.y, q.z] = [b[0], b[1], b[2]]; [q.vx, q.vy, q.vz] = [(b[0] - a[0]) * HZ, (b[1] - a[1]) * HZ, (b[2] - a[2]) * HZ];
    q.owner = b[3]; q.held = !!b[4]; q.head = b[5]; q.headT = b[6]; m.phase = PH[b[7]]; q.drib = b[8];
    m.p.forEach((p, j) => {
      const o = HEAD + j * P;
      p.ox = a[o]; p.oz = a[o + 2]; p.x = b[o]; p.y = b[o + 1]; p.z = b[o + 2]; p.face = b[o + 3]; p.vx = b[o + 4]; p.vz = b[o + 5]; p.st = ST[b[o + 6]]; p.t = b[o + 7]; p.dur = b[o + 8]; p.diveZ = b[o + 9];
    });
  }
}

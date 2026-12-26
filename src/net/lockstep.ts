import { emptyPad, type Pad, type TeamId } from '../sim/types.ts';
import { clamp } from '../sim/util.ts';

/**
 * 2台で同じ試合を同時に計算するための、操作のやり取り。
 * 試合の状態は送らず、「何コマ目にどう操作したか」だけを送る。両方の操作がそろったコマだけを進めるので、
 * 2台の試合は必ず同じになる。自分の操作は delay コマ先の分として送り、届くまでの時間を隠す。
 */
export type Cmd = { k: string } & Record<string, unknown>;
export interface Frame { f: number; pads: [Pad, Pad]; cmds: { by: TeamId; c: Cmd }[] }
const FT = 1000 / 60;
const PRE = 6; // 最初の数コマは、両者とも何も押していないことにする
const MAX = 240; // 1回に送るコマ数の上限
const HEAD = 34;
const BITS = ['dash', 'pass', 'shoot', 'through', 'long', 'head'] as const;

export function pack(p: Pad): number {
  const b = BITS.reduce((a, k, i) => a | (p[k] ? 1 << i : 0), 0) | ((p.mod ?? 0) << 6);
  return (((Math.round(clamp(p.mx, -1, 1) * 100) & 255) << 24) | ((Math.round(clamp(p.mz, -1, 1) * 100) & 255) << 16) | (b << 8) | (p.sup ? 254 : p.power === undefined ? 255 : Math.round(clamp(p.power, 0, 1) * 200))) >>> 0;
}
export function unpack(v: number): Pad {
  const p = emptyPad(), pw = v & 255;
  p.mx = clamp((v >> 24) / 100, -1, 1); p.mz = clamp(((v << 8) >> 24) / 100, -1, 1);
  BITS.forEach((k, i) => { p[k] = !!((v >> (8 + i)) & 1); });
  const mod = (v >> 14) & 3;
  if (mod) p.mod = mod as 1 | 2 | 3;
  if (pw === 254) p.sup = true; // 強さの欄の空き番号を使う
  else if (pw !== 255) p.power = Math.min(1, pw / 200);
  return p;
}
const NONE = pack(emptyPad());

export class Lockstep {
  me: TeamId;
  /** 試合の番号。前の試合の遅れて届いた通信を捨てるため */
  id: number;
  /** 次に進めるコマ */
  frame = 0;
  delay: number;
  /** 往復にかかる時間（ミリ秒） */
  rtt = 60;
  /** 相手より進みすぎているコマ数 */
  ahead = 0;
  /** 最後に相手から届いた時刻 */
  heard = 0;
  desync = false;
  private inp: [number[], number[]];
  private cmds: [Map<number, Cmd[]>, Map<number, Cmd[]>] = [new Map(), new Map()];
  private waiting: Cmd[] = [];
  private acked = PRE;
  private peak = 60;
  private echo = 0;
  private echoAt = -1;
  private ease = 0;
  private hash: [Map<number, number>, Map<number, number>] = [new Map(), new Map()];
  private last: [number, number] = [0, 0];
  private from = 0;

  constructor(me: TeamId, id = 1, rtt = 60) {
    this.me = me; this.id = id & 255; this.rtt = this.peak = rtt;
    this.inp = [Array(PRE).fill(NONE), Array(PRE).fill(NONE)];
    this.delay = clamp(Math.ceil(rtt / 2 / FT) + 3, 3, 24);
  }
  private get you() { return 1 - this.me; }
  /** 作戦の変更や一時停止も、操作と同じように「何コマ目か」を付けて送る */
  command(c: Cmd) { this.waiting.push(c); }
  /** 送る分の操作を先のコマまで用意する */
  sample(read: () => Pad) {
    const l = this.inp[this.me];
    let first = true, v = NONE;
    while (l.length <= this.frame + this.delay) {
      if (this.waiting.length) { this.cmds[this.me].set(l.length, this.waiting); this.waiting = []; }
      // 一度に何コマも足すときは同じ操作を続ける。はじく操作は1回だけにする
      if (first) v = pack(read()); else if ((v & 255) !== 255) v = ((v & 0xffff0000) | 255) >>> 0;
      first = false;
      l.push(v);
    }
  }
  ready() { return this.inp[0].length > this.frame && this.inp[1].length > this.frame; }
  take(): Frame {
    const f = this.frame++, cmds: Frame['cmds'] = [];
    for (const by of [0, 1] as TeamId[]) for (const c of this.cmds[by].get(f) ?? []) cmds.push({ by, c });
    this.cmds[this.you].delete(f);
    return { f, pads: [unpack(this.inp[0][f]), unpack(this.inp[1][f])], cmds };
  }
  /** 試合の状態を短い数にしたもの。相手と比べて、ずれていないかを確かめる */
  check(f: number, h: number) { this.last = [f, h]; this.hash[0].set(f, h); this.compare(f); }
  /** 状態をそろえ直した後は、それより前の照合をしない */
  resynced(f: number) { this.from = f; this.last = [0, 0]; this.hash[0].clear(); this.hash[1].clear(); this.desync = false; }
  private compare(f: number) {
    const [a, b] = this.hash;
    if (a.has(f) && b.has(f)) { if (a.get(f) !== b.get(f) && f >= this.from) this.desync = true; for (const m of this.hash) for (const k of m.keys()) if (k <= f) m.delete(k); }
  }
  /** 進める速さ。相手より先に進んでいたら少しだけゆっくりにして、待ち時間が片方に偏らないようにする */
  rate() { return this.ahead > 0.6 ? 1 - Math.min(0.08, this.ahead * 0.02) : 1; }

  packet(now: number): Uint8Array<ArrayBuffer> {
    const l = this.inp[this.me], n = Math.min(MAX, l.length - this.acked), cs: [number, Cmd[]][] = [];
    for (const [f, c] of this.cmds[this.me]) if (f >= this.acked && f < this.acked + n) cs.push([f, c]);
    const js = cs.length ? new TextEncoder().encode(JSON.stringify(cs)) : new Uint8Array(0);
    const u = new Uint8Array(HEAD + n * 4 + js.length), d = new DataView(u.buffer);
    d.setUint8(0, 1); d.setUint8(1, this.id); d.setUint32(2, this.acked); d.setUint16(6, n); d.setUint32(8, this.inp[this.you].length); d.setUint32(12, this.frame);
    d.setUint32(16, now >>> 0); d.setUint32(20, this.echoAt < 0 ? 0 : (this.echo + (now - this.echoAt)) >>> 0); d.setUint8(24, this.echoAt < 0 ? 0 : 1);
    d.setUint32(26, this.last[0]); d.setUint32(30, this.last[1]);
    for (let i = 0; i < n; i++) d.setUint32(HEAD + i * 4, l[this.acked + i]);
    u.set(js, HEAD + n * 4);
    return u;
  }
  recv(u: Uint8Array, now: number) {
    if (u.length < HEAD) return;
    const d = new DataView(u.buffer, u.byteOffset, u.length);
    if (d.getUint8(0) !== 1 || d.getUint8(1) !== this.id) return;
    const from = d.getUint32(2), n = d.getUint16(6), ack = d.getUint32(8), l = this.inp[this.you], had = l.length;
    if (u.length < HEAD + n * 4 || from > had || ack > this.inp[this.me].length) return;
    let cs: [number, Cmd[]][] = [];
    if (u.length > HEAD + n * 4) try { cs = JSON.parse(new TextDecoder().decode(u.subarray(HEAD + n * 4))); } catch { return; }
    if (!Array.isArray(cs)) return;
    for (const e of cs) if (Array.isArray(e) && Number.isInteger(e[0]) && e[0] >= had && Array.isArray(e[1])) this.cmds[this.you].set(e[0], e[1].filter((c) => typeof c?.k === 'string'));
    for (let i = had - from; i < n; i++) l.push(d.getUint32(HEAD + i * 4));
    if (ack > this.acked) { this.acked = ack; }
    this.heard = now;
    const t = d.getUint32(16);
    // 順番が入れ替わって届いた古い通信では、時間を測らない
    if (this.echoAt < 0 || t >= this.echo) { this.echo = t; this.echoAt = now; }
    if (d.getUint8(24)) {
      const r = clamp(now - d.getUint32(20), 0, 2000);
      this.rtt += (r - this.rtt) * 0.1; this.peak = Math.max(r, this.peak - 0.4, this.rtt);
    }
    const gap = this.frame - (d.getUint32(12) + this.rtt / 2 / FT);
    this.ahead += (clamp(gap, -20, 20) - this.ahead) * 0.1;
    const hf = d.getUint32(26);
    if (hf && hf >= this.from) { this.hash[1].set(hf, d.getUint32(30)); this.compare(hf); }
  }
  /** 回線に合わせて、先送りするコマ数を決め直す。gap は送る間隔（ミリ秒） */
  tune(gap: number, dt: number) {
    const want = clamp(Math.ceil((this.peak / 2 + gap) / FT) + 1, 3, 30);
    if (want > this.delay) { this.delay = Math.min(want, this.delay + 2); this.ease = 0; }
    else if (want < this.delay) { this.ease += dt; if (this.ease > 1.5) { this.delay--; this.ease = 0; } } else this.ease = 0;
  }
}

import { afterMatch, freezePk, thawPk, type Shootout } from '../modes/pk.ts';
import { MAX_SUBS } from '../sim/const.ts';
import { FORMATIONS } from '../sim/formations.ts';
import { freeze, Match, thaw, type MatchOpts } from '../sim/match.ts';
import type { Tactics, TeamId } from '../sim/types.ts';
import { Lockstep, type Cmd, type Frame } from './lockstep.ts';

export type NetTie = 'draw' | 'extra' | 'pk';
const INTRO = 192, LIMIT = 60 * 60; // 会場紹介のコマ数と、一時停止などで待つ上限（1分）
const OK: { [K in keyof Tactics]: readonly unknown[] } = { mind: [-1, 0, 1], line: [-1, 0, 1], press: [-1, 0, 1], style: ['balance', 'side', 'center', 'counter'] };

/** オンライン対戦の1試合。画面には触れず、同じ順番の操作からは必ず同じ結果になる */
export class NetGame {
  ls: Lockstep;
  match: Match;
  pk: Shootout | null = null;
  /** PK戦の前の試合 */
  before: Match | null = null;
  tie: NetTie;
  /** 一時停止を開いている側 */
  busy: [boolean, boolean] = [false, false];
  /** ハーフタイムなどで「次へ」を押した側 */
  ready: [boolean, boolean] = [false, false];
  wait = 0;
  /** 試合の内容が進んだコマか（録画や演出のため） */
  moved = false;
  /** そろえ直しの途中。相手から状態が届くまで進めない */
  holding = false;
  resyncs = 0;
  private syncing = false;
  private snap: { f: number; s: string } | null = null;
  /** 状態を相手へ送る（部屋を作った側だけが使う） */
  sendSnap: (f: number, s: string) => void = () => {};
  /** 試合が入れ替わったとき（PK戦の開始や、そろえ直し） */
  onSwap: (why: 'pk' | 'sync') => void = () => {};
  onCmd: (by: TeamId, c: Cmd) => void = () => {};

  constructor(me: TeamId, id: number, o: MatchOpts, tie: NetTie, rtt = 60) {
    this.ls = new Lockstep(me, id, rtt); this.tie = tie;
    this.match = new Match({ ...o, humans: [true, true], extra: tie === 'extra' });
  }
  get intro() { return Math.max(0, INTRO - this.ls.frame) / 60; }
  get paused() { return this.busy[0] || this.busy[1]; }
  get over() { return this.pk ? this.pk.winner >= 0 : this.match.phase === 'fulltime' && !this.needPk; }
  private get needPk() { const [a, b] = this.match.teams; return this.tie !== 'draw' && a.stats.goals === b.stats.goals; }
  /** 両者が「次へ」を押すのを待つ場面か */
  get waiting() { return !this.pk && (this.match.phase === 'halftime' || (this.match.phase === 'fulltime' && this.needPk)); }
  canStep() { return !this.holding && this.ls.ready(); }

  step() {
    const fr = this.ls.take();
    this.moved = false;
    let sync = false;
    for (const { by, c } of fr.cmds) { if (c.k === 'sync') sync = by === 0; else this.apply(by, c); this.onCmd(by, c); }
    this.advance(fr);
    if (fr.f % 30 === 0) this.ls.check(fr.f, this.hash());
    if (this.ls.desync && this.ls.me === 0 && !sync && !this.syncing) { this.syncing = true; this.ls.command({ k: 'sync' }); }
    if (sync) this.sync(fr.f);
  }
  private advance(fr: Frame) {
    const m = this.match;
    if (fr.f < INTRO || this.over) return;
    if (this.paused) { if (++this.wait >= LIMIT) { this.busy = [false, false]; this.wait = 0; } return; }
    if (this.waiting) {
      if (!(this.ready[0] && this.ready[1]) && ++this.wait < LIMIT) return;
      this.ready = [false, false]; this.wait = 0;
      if (m.phase === 'halftime') m.nextHalf(); else { this.before = m; this.pk = afterMatch(m); this.match = this.pk.m; this.onSwap('pk'); }
      return;
    }
    this.moved = true;
    if (this.pk) this.pk.step(fr.pads); else m.step(fr.pads);
  }
  /** 作戦や交代。届いた内容は信用せず、できることだけを通す */
  private apply(by: TeamId, c: Cmd) {
    const m = this.match, t = m.teams[by], mine = (id: unknown) => (typeof id === 'number' ? m.p.find((p) => p.id === id && p.team === by && !p.off) : undefined);
    if (c.k === 'busy') { const v = c.v === true; if (this.busy[by] !== v) { if (!this.paused) this.wait = 0; this.busy[by] = v; } }
    else if (c.k === 'ready') { if (this.waiting) this.ready[by] = true; }
    else if (this.pk || this.over) return;
    else if (c.k === 'tac') { const x = c.x as Partial<Tactics> | null; if (x && typeof x === 'object') for (const k of ['mind', 'line', 'press', 'style'] as const) if (OK[k].includes(x[k])) Object.assign(t.tactics, { [k]: x[k] }); }
    else if (c.k === 'form') { if (typeof c.f === 'string' && Object.hasOwn(FORMATIONS, c.f)) m.setFormation(by, c.f); }
    else if (c.k === 'swap') { const a = mine(c.a), b = mine(c.b); if (a && b) m.swapSlots(a, b); }
    else if (c.k === 'sub') { const p = mine(c.out), q = t.bench.find((x) => x.no === c.in); if (p && q && t.subs + t.pending.length < MAX_SUBS && !t.pending.some((x) => x.out === p.id || x.in === q.no)) t.pending.push({ out: p.id, in: q.no }); }
    else if (c.k === 'unsub') t.pending = t.pending.filter((x) => x.out !== c.out);
  }
  hash(): number {
    const m = this.match, b = m.ball, v = [m.rng.s, m.clock, m.phaseT, b.x, b.y, b.z, b.owner, ...m.teams.map((t) => t.stats.goals), ...m.sp, this.wait, this.pk?.winner ?? -2], f = new Float64Array(v.length + m.p.length * 4);
    f.set(v);
    m.p.forEach((p, i) => f.set([p.x, p.z, p.face, p.stamina], v.length + i * 4));
    let h = 2166136261;
    for (let i = 0; i < f.length; i++) if (f[i] === 0) f[i] = 0; // -0 と 0 を同じに扱う
    for (const x of new Uint32Array(f.buffer)) h = Math.imul(h ^ x, 16777619);
    return h >>> 0;
  }
  // ───────── ずれたときのそろえ直し ─────────
  private sync(f: number) {
    this.resyncs++;
    if (this.ls.me === 0) { const s = JSON.stringify({ m: this.pk ? '' : freeze(this.match), pk: this.pk && freezePk(this.pk), b: this.before && freeze(this.before), w: this.wait, busy: this.busy, ready: this.ready }); this.sendSnap(f, s); this.load(f, s); return; }
    this.holding = true;
    if (this.snap?.f === f) this.load(f, this.snap.s);
  }
  gotSnap(f: number, s: string) { this.snap = { f, s }; if (this.holding && f === this.ls.frame - 1) this.load(f, s); }
  private load(f: number, s: string) {
    const d = JSON.parse(s) as { m: string; pk: string | null; b: string | null; w: number; busy: [boolean, boolean]; ready: [boolean, boolean] };
    this.pk = d.pk ? thawPk(d.pk) : null; this.match = this.pk ? this.pk.m : thaw(d.m); this.before = d.b ? thaw(d.b) : null;
    this.wait = d.w; this.busy = d.busy; this.ready = d.ready;
    this.holding = this.syncing = false; this.snap = null; this.ls.resynced(f + 1); this.onSwap('sync');
  }
}

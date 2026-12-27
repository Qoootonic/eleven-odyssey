import { cos } from '../sim/dmath.ts';
import { TEAMS } from '../data/teams/index.ts';
import { DT, HL } from '../sim/const.ts';
import { Match, SKILLS } from '../sim/match.ts';
import type { Pad } from '../sim/types.ts';
import { hyp } from '../sim/util.ts';

interface At { id: number; x: number; z: number }
export interface DrillDef {
  id: string; name: string; goal: number;
  /** 操作の説明。device で書き分ける */
  how: Record<'key' | 'puni' | 'pad' | 'flick', string>;
  ball: number; // 最初に持つ選手
  on: At[];
  check: (d: Drill) => 'ok' | 'ng' | null;
  freekick?: boolean;
}
const H = -HL + 1.5;
const key = (k: string, p: string, puni: string, flick: string) => ({ key: k, pad: p, puni, flick });
export const DRILLS: DrillDef[] = [
  { id: 'run', name: '走る・ダッシュ', goal: 5, ball: 8, on: [{ id: 8, x: -10, z: 0 }],
    how: key('矢印キーで黄色い印まで走ろう。Shiftを押している間はダッシュ', 'スティックで黄色い印まで走ろう。RB（ダッシュ）を押すと速くなる', '左半分をなぞって黄色い印まで走ろう。指をさっとはじくと、離すまでダッシュ', '左半分をなぞって黄色い印まで走ろう。指をさっとはじくか「ダッシュ」を押すと速くなる'),
    check: (d) => { const p = d.m.p[8]; return d.mark && hyp(p.x - d.mark.x, p.z - d.mark.z) < 1.6 ? 'ok' : null; } },
  { id: 'pass', name: 'パス', goal: 5, ball: 6, on: [{ id: 6, x: -8, z: 6 }, { id: 8, x: 4, z: -7 }, { id: 9, x: 5, z: 10 }, { id: 5, x: -16, z: -6 }],
    how: key('味方の方へ矢印キーを倒してZ。長押しで遠くの味方へ', '味方の方へ倒してA。長押しで遠くの味方へ', '味方の方へ左を倒して、右半分をタップ', '味方の方へ倒して「パス」。長押しで遠くへ、横へはじくと速いパス'),
    check: (d) => d.passed(['pass', 'through', 'long']) },
  { id: 'long', name: 'ロングパス', goal: 3, ball: 5, on: [{ id: 5, x: -20, z: 18 }, { id: 4, x: 2, z: -24 }, { id: 7, x: 12, z: 20 }],
    how: key('遠くの味方の方へ倒してV。長押しで強くなる', '遠くの味方の方へ倒してB。長押しで強くなる', '遠くの味方の方へ左を倒して、右半分を横へはじく', '遠くの味方の方へ倒して、「パス」を押したまま上か下へはじく'),
    check: (d) => d.passed(['long']) },
  { id: 'through', name: 'スルーパス', goal: 3, ball: 8, on: [{ id: 8, x: 2, z: 0 }, { id: 10, x: 17, z: 5 }, { id: 13, x: 20, z: -5 }, { id: 14, x: 20, z: 5 }, { id: 11, x: HL - 1.5, z: 0 }],
    how: key('相手の裏へ走る味方に向けてC', '相手の裏へ走る味方に向けてY', '味方の方へ左を倒して、右半分を上へはじく', '相手の裏へ走る味方に向けて「スルー」。上下へはじくと浮き球になる'),
    check: (d) => d.passed(['through']) },
  { id: 'head', name: 'ヘディングダッシュ', goal: 3, ball: 8, on: [{ id: 8, x: -14, z: 0 }],
    how: key('走りながらD。頭で弾ませて、ふつうのドリブルより速く走れる。もう一度Dで足元へ', '走りながらLB。頭で弾ませて、ふつうのドリブルより速く走れる。もう一度LBで足元へ', '左で走りながら、右半分を下へはじく。頭で弾ませて速く走れる。もう一度下で足元へ', '走りながら、「ダッシュ」を押したまま上へはじく。頭で弾ませて速く走れる。もう一度で足元へ'),
    check: (d) => (d.m.heading(d.m.p[8]) && d.m.ball.headT > 1.5 ? 'ok' : d.m.phase === 'dead' ? 'ng' : null) },
  { id: 'feint', name: '抜き技', goal: 3, ball: 8, on: [{ id: 8, x: -12, z: 0 }, { id: 14, x: 5, z: 0 }],
    how: key('相手に向かって走り、2歩くらい手前で上か下（逆もOK）の矢印に切り替える。引っかかると相手がよろける', '相手に向かって走り、2歩くらい手前でスティックを急に横か逆へ倒す。引っかかると相手がよろける', '相手に向かって走り、2歩くらい手前で左の指をさっと横か逆へはじく。引っかかると相手がよろける', '相手に向かって走り、2歩くらい手前で左の指をさっと横か逆へはじく。引っかかると相手がよろける'),
    check: (d) => { const p = d.m.p[8], o = d.m.owner(); return (p.st === 'feint' || p.st === 'cut') && d.m.p[14].st === 'stagger' ? 'ok' : (o && o.team === 1) || d.m.phase !== 'play' || p.x > d.m.p[14].x + 6 ? 'ng' : null; } },
  { id: 'shoot', name: 'シュート', goal: 3, ball: 10, on: [{ id: 10, x: 28, z: 6 }, { id: 11, x: HL - 1.5, z: 0 }],
    how: key('GKの手前でX。長押しで強く、上下の矢印で狙う。近づきすぎるとGKに止められる', 'GKの手前でX。長押しで強く、スティックの上下で狙う', 'GKの手前で右半分を長押しし、離して打つ。左の上下で狙う', 'GKの手前で「シュート」。押したまま横へはじくと強く、下は巻くシュート、上はループ。左の上下で狙う'),
    check: (d) => (d.m.phase === 'goal' && d.m.teams[0].stats.goals > d.goals0 ? 'ok' : d.keeperHas() || d.m.phase === 'dead' ? 'ng' : null) },
  { id: 'fk', name: 'フリーキック', goal: 2, ball: 8, freekick: true, on: [{ id: 8, x: 30, z: -7 }, { id: 9, x: 34, z: 8 }, { id: 11, x: HL - 1.2, z: 0 }, { id: 12, x: 40, z: 0 }, { id: 13, x: 40, z: 1 }, { id: 14, x: 40, z: 2 }, { id: 15, x: 40, z: 3 }],
    how: key('壁を越えて決めよう。Xを半分くらい長押し。左右の矢印で狙う', '壁を越えて決めよう。Xを半分くらい長押し。スティックの左右で狙う', '壁を越えて決めよう。右半分を少し長めに押して離す。左半分を左右になぞって狙う', '壁を越えて決めよう。「シュート」を半分くらい長押し。下へはじくと大きく曲がる'),
    check: (d) => (d.m.phase === 'goal' ? 'ok' : d.keeperHas() || d.m.phase === 'dead' || (d.m.phase === 'play' && d.t > 5) ? 'ng' : null) },
  { id: 'defend', name: 'ボールを奪う', goal: 3, ball: 20, on: [{ id: 5, x: -14, z: 2 }, { id: 0, x: H, z: 0 }, { id: 20, x: 10, z: -3 }],
    how: key('Vを押し続けて体を寄せる。近づいたらXでスライディング（後ろからは反則になりやすい）', 'Bを押し続けて体を寄せる。近づいたらXでスライディング', '右半分を長押しで体を寄せる。近づいたらはじいてスライディング', '「プレス」を押し続けて寄せる。横へずらすと待ち構え、上は味方も呼ぶ。近づいたら「スライド」'),
    check: (d) => { const o = d.m.owner(); return o && o.team === 0 && !d.m.isGK(o) ? 'ok' : (o && o.team === 0) || d.m.phase !== 'play' ? 'ng' : null; } },
  { id: 'free', name: '自由に練習', goal: 0, ball: 8, on: [{ id: 8, x: 5, z: 0 }, { id: 6, x: -6, z: 4 }, { id: 7, x: 14, z: 20 }, { id: 4, x: 14, z: -20 }, { id: 10, x: 24, z: 0 }, { id: 11, x: HL - 1.5, z: 0 }],
    how: key('GKだけを相手に、好きなように試せる', 'GKだけを相手に、好きなように試せる', 'GKだけを相手に、好きなように試せる', 'GKだけを相手に、好きなように試せる'),
    check: (d) => (d.m.phase === 'goal' ? 'ok' : d.keeperHas() || d.m.phase === 'dead' ? 'ng' : null) },
];

/** 操作練習。少人数で並べ、成功するか失敗したら並べ直す */
export class Drill {
  m: Match;
  def: DrillDef;
  count = 0;
  t = 0;
  mark: { x: number; z: number } | null = null;
  goals0 = 0;
  last: 'ok' | 'ng' | null = null;
  clear = false;
  private passes0 = 0;
  private wait = -1;
  constructor(def: DrillDef, seed?: number) {
    this.def = def;
    this.m = new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 5, humans: [true, false], seed, skill: 'easy' });
    this.m.noClock = this.m.noOffside = this.m.noSubs = true;
    this.m.teams[1].skill = { ...SKILLS.easy };
    this.arrange();
  }
  keeperHas() { const o = this.m.owner(); return !!o && this.m.isGK(o) && o.team === 1; }
  passed(kinds: string[]): 'ok' | 'ng' | null {
    const m = this.m, n = m.donePass;
    if (n.n > this.passes0) { this.passes0 = n.n; return kinds.includes(n.kind) ? 'ok' : null; }
    const o = m.owner();
    return m.phase !== 'play' || (o && o.team === 1) ? 'ng' : null;
  }
  private arrange() {
    const m = this.m, d = this.def, b = m.ball;
    for (const p of m.p) p.off = !d.on.some((q) => q.id === p.id);
    this.t = 0; this.wait = -1; this.last = null;
    this.goals0 = m.teams[0].stats.goals; this.passes0 = m.donePass.n;
    if (d.freekick) {
      const a = d.on.find((q) => q.id === d.ball)!;
      const z = m.rng.range(-9, 9);
      m.setup({ type: 'freekick', team: 0, x: a.x + m.rng.range(-2, 2), z, indirect: false, taker: d.ball });
      m.events.length = 0;
      return;
    }
    m.phase = 'play'; m.phaseT = 0; m.restart = m.next = null; m.pass = null; m.offside = []; m.noDirect = -1;
    for (const q of d.on) {
      const p = m.p[q.id];
      m.setState(p, 'run', 0);
      p.x = p.ox = p.tx = q.x; p.z = p.oz = p.tz = q.z; p.vx = p.vz = 0; p.face = p.team ? Math.PI : 0;
      p.cool = p.grace = 0; p.run = 0; p.think = 0.4; p.offX = p.offZ = 0; p.stamina = 1; p.yellow = 0;
    }
    const o = m.p[d.ball];
    b.x = b.ox = o.x + cos(o.face) * 0.6; b.z = b.oz = o.z; b.y = b.oy = b.vx = b.vy = b.vz = b.ax = b.az = 0;
    b.owner = o.id; b.held = false; b.head = -1; b.shotBy = -1; b.kickId++; b.lastTouch = o.id; b.lastTeam = o.team; m.poss = o.team;
    m.ctrl[0].cur = o.team === 0 ? o.id : d.on.find((q) => q.id < 11 && q.id > 0)!.id;
    m.ctrl[0].buf = m.ctrl[0].charge = null; m.ctrl[0].headCool = m.ctrl[0].headWait = 0;
    if (d.id === 'run') this.nextMark();
  }
  private nextMark() {
    const p = this.m.p[8];
    // 画面に収まる範囲で、近すぎない所に出す
    do this.mark = { x: p.x + this.m.rng.range(-14, 14), z: this.m.rng.range(-12, 12) }; while (hyp(p.x - this.mark.x, p.z - this.mark.z) < 9 || Math.abs(this.mark.x) > 30);
  }
  step(pad: Pad) {
    const m = this.m;
    this.t += DT;
    m.step([pad, null]);
    if (m.phase === 'dead') m.phaseT = -9;
    if (m.phase === 'goal') m.phaseT = Math.min(m.phaseT, 2);
    if (this.wait >= 0) {
      this.wait -= DT;
      if (this.wait < 0.25 && this.wait + DT >= 0.25) m.events.push({ type: 'wipe' });
      if (this.wait < 0) this.arrange();
      return;
    }
    if (this.clear) return;
    const r = this.def.check(this);
    if (!r) { if (m.phase === 'dead') this.wait = 1; return; }
    this.last = r;
    if (r === 'ok') { this.count++; if (this.def.goal && this.count >= this.def.goal) { this.clear = true; return; } }
    if (this.def.id === 'run') this.nextMark();
    else if (r === 'ng' || m.phase === 'goal' || this.def.id === 'through' || this.def.id === 'defend' || this.def.id === 'long' || this.def.id === 'head' || this.def.id === 'feint') this.wait = m.phase === 'goal' ? 2 : 1.1;
  }
}

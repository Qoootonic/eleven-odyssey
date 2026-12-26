import { atan2, cos, sin } from '../sim/dmath.ts';
import { DT, HL } from '../sim/const.ts';
import { anchor } from '../sim/ai.ts';
import { AIRS, Match, type MatchOpts } from '../sim/match.ts';
import type { MatchEvent, Player, TeamData, TeamId } from '../sim/types.ts';
import { angDiff, clamp, hyp, Rng } from '../sim/util.ts';
import { Recorder, type Clip } from '../render/replay.ts';
import type { Goal, Result } from './cup.ts';

/** 結果だけで決めた試合の、1つの場面。who は得点者か、惜しいシュートを打った選手の背番号 */
export interface Beat { min: number; team: TeamId; who: number; by?: number; goal: boolean; score: [number, number] }

/** 得点の順番と時間を決め、惜しい場面を足す。得点の数と得点者は、決まった結果のまま変えない */
export function timeline(teams: [TeamData, TeamData], goals: Goal[], r: Result, seed: number): Beat[] {
  const rng = new Rng(seed), l: Beat[] = [], reg = r.extra ? Math.min(...r.g) : 99, used = new Set<number>();
  const minute = (lo: number, hi: number) => { let m = 0; do m = Math.floor(rng.range(lo, hi + 1)); while (used.has(m)); used.add(m); return m; };
  ([0, 1] as TeamId[]).forEach((t) => goals.filter((g) => g.team === teams[t].id && !g.own).forEach((g, i) => {
    // 延長で決まった試合は、90分では同点だったことにする。控えの選手は後半の途中から出る
    const sub = !teams[t].lineup.includes(g.no) || (g.assist && !teams[t].lineup.includes(g.assist.no));
    l.push({ min: i < reg ? minute(sub ? 60 : 3, 90) : minute(91, 120), team: t, who: g.no, ...(g.assist && { by: g.assist.no }), goal: true, score: [0, 0] });
  }));
  for (let n = goals.length > 3 ? 1 : 3 - Math.min(2, goals.length); n > 0; n--) {
    const t = (rng.next() < 0.5 ? 0 : 1) as TeamId, on = teams[t].lineup.map((no) => teams[t].players.find((p) => p.no === no)!).filter((p) => p.pos === 'FW' || p.pos === 'MF');
    l.push({ min: minute(3, 90), team: t, who: on[Math.floor(rng.next() * on.length)].no, goal: false, score: [0, 0] });
  }
  l.sort((a, b) => a.min - b.min);
  const s: [number, number] = [0, 0];
  for (const b of l) { if (b.goal) s[b.team]++; b.score = [...s]; }
  return l;
}

/** 先発にいない選手を、同じ位置の選手と入れ替える */
function withPlayers(t: TeamData, need: number[]): TeamData {
  const lineup = [...t.lineup], pos = (no: number) => t.players.find((p) => p.no === no)?.pos;
  for (const no of need) {
    if (lineup.includes(no) || !pos(no)) continue;
    const free = lineup.map((q, i) => i).filter((i) => i > 0 && !need.includes(lineup[i]));
    lineup[free.find((i) => pos(lineup[i]) === pos(no)) ?? free[free.length - 1]] = no;
  }
  return { ...t, lineup };
}

/**
 * 決まった結果に合う場面を、実際の試合の計算で作る。
 * 攻めの形を並べて動かし、狙った選手が決めるまで少しずつ条件を変えて試す
 */
export class SceneMaker {
  clips: Clip[] = [];
  /** 試した回数（調整用） */
  tries = 0;
  private n = 0;
  private miss = 0;
  /** この場面は、クロスに直接合わせる形で作る */
  private air = false;
  private run: { m: Match; rec: Recorder; ev: { at: number; e: MatchEvent }[]; t: number; k: number; hold: number; end: number; hit: number; post: boolean } | null = null;
  private rng: Rng;
  beats: Beat[];
  private o: Omit<MatchOpts, 'halfMinutes' | 'humans'>;
  constructor(o: Omit<MatchOpts, 'halfMinutes' | 'humans'>, beats: Beat[], seed: number) { this.o = o; this.beats = beats; this.rng = new Rng(seed); }
  get done() { return this.n >= this.beats.length; }
  /** steps 回だけ計算を進める */
  work(steps: number) { for (let i = 0; i < steps && !this.done; i++) this.step(); }

  private begin() {
    const b = this.beats[this.n], rng = this.rng;
    if (!this.miss) this.air = b.by !== undefined && rng.next() < 0.3;
    else if (this.miss > 90) this.air = false; // 合わなければ、ふつうの形に戻す
    const t = b.team, o = (1 - t) as TeamId;
    const teams = this.o.teams.map((d, i) => (i === t ? withPlayers(d, [b.who, ...(b.by !== undefined ? [b.by] : [])]) : d)) as [TeamData, TeamData];
    const m = new Match({ ...this.o, teams, halfMinutes: 5, humans: [false, false], seed: Math.floor(rng.next() * 2 ** 31), special: false });
    m.noClock = m.noSubs = true; m.hideCursor = true;
    if (b.min > 105 || (b.min > 45 && b.min <= 90)) m.dir = [-1, 1];
    m.clock = (b.min - 1) * 60; m.events.length = 0;
    // 何度も止められたら、相手のGKの反応を少しずつ遅くする
    m.teams[o].skill = { ...m.teams[o].skill, steal: 0.35, press: 0.6, react: m.teams[o].skill.react + (b.goal ? Math.min(0.5, this.miss * 0.02) : 0) };
    const me = m.p.find((p) => p.team === t && p.info.no === b.who)!, by = m.p.find((p) => p.team === t && p.info.no === b.by), d = m.dir[t];
    const first = by ?? me, wide = this.air || rng.next() < 0.45, z = (rng.next() < 0.5 ? -1 : 1) * (wide ? rng.range(16, 27) : rng.range(1, 12)), x = by ? rng.range(8, wide ? 32 : 22) : rng.range(10, 22), a = m.ball;
    m.phase = 'play'; m.phaseT = 0; m.restart = m.next = null; m.poss = t;
    a.x = a.ox = x * d; a.z = a.oz = z;
    for (const p of m.p) {
      const q = anchor(m, p);
      m.setState(p, 'run', 0);
      p.x = q.x + (m.isGK(p) ? 0 : rng.range(-2, 2)); p.z = q.z + (m.isGK(p) ? 0 : rng.range(-2, 2));
      p.vx = m.dir[t] * (m.isGK(p) ? 0 : 2.5); p.face = p.team === t ? (d > 0 ? 0 : Math.PI) : d > 0 ? Math.PI : 0;
    }
    first.x = a.x; first.z = z;
    if (by) { me.x = d * (x + rng.range(wide ? 2 : 4, 12)); me.z = clamp(wide ? -Math.sign(z) * rng.range(-3, 8) : z + rng.range(-13, 13), -20, 20); }
    // オフサイドの位置から始めない
    for (const p of m.p) if (p.team === t && p !== first) p.x = Math.min(p.x * d, m.offsideLine(t) - 0.8) * d;
    for (const p of m.p) { p.ox = p.tx = p.x; p.oz = p.tz = p.z; }
    a.x = a.ox = first.x + cos(first.face) * 0.6; a.z = a.oz = first.z + sin(first.face) * 0.6; a.y = a.oy = 0; a.owner = first.id; a.held = false; a.head = -1; a.shotBy = -1; a.kickId++; a.lastTouch = first.id; a.lastTeam = t;
    first.vx = d * 5; first.grace = 1;
    this.tries++;
    this.run = { m, rec: new Recorder(), ev: [], t: 0, k: 0, hold: 0, end: -1, hit: 0, post: false };
  }
  private fail() {
    this.run = null; this.miss++;
    if (this.miss === 200) delete this.beats[this.n].by; // どうしても合わなければ、1人で持ち込んだ形にする
    if (this.miss > 400) { this.miss = 0; this.n++; }
  }
  private step() {
    if (!this.run) this.begin();
    const r = this.run!, b = this.beats[this.n], { m } = r, me = m.p.find((p) => p.team === b.team && p.info.no === b.who)!, d = m.dir[b.team];
    const c = m.owner();
    if (r.end < 0 && m.phase === 'play' && c && c.team === b.team && (c === me || c.info.no === b.by)) this.lead(m, c);
    if (this.air && !c && m.ball.shotBy < 0) for (const q of m.p) if (q !== me && !m.isGK(q)) q.cool = Math.max(q.cool, 0.05); // クロスは狙った選手まで届く
    if (!c && b.by !== undefined) me.airTry = -1; // 浮き球のパスには、直接合わせやすくする
    m.step([null, null]); r.t += DT; r.k++; r.rec.push(m);
    for (const e of m.events) {
      r.ev.push({ at: r.t, e });
      if (e.type === 'post') r.post = true;
      if ((e.type === 'save' || e.type === 'post') && !b.goal && r.end < 0) { r.hit = r.t; r.end = r.t + 1.3; }
    }
    m.events.length = 0;
    const title = `${m.teams[0].data.code} ${b.score[0]} - ${b.score[1]} ${m.teams[1].data.code}`, clock = `${b.min > 90 ? '延長' : ''}${b.min}分`;
    if (m.phase === 'goal') {
      const g = m.goals[0];
      if (!b.goal || g.own || (this.air && !g.air) || g.team !== b.team || g.no !== b.who || g.assist?.no !== b.by || r.t < 2.2 + m.phaseT) { this.fail(); return; }
      if (m.phaseT < 2.6) return;
      this.keep(r.rec.cut(m, m.phaseT, true, title, `${clock}　${g.name}${g.assist ? `（アシスト ${g.assist.name}）` : ''}${g.air ? `　${AIRS[g.air]}` : ''}`));
      return;
    }
    if (r.end > 0 && r.t >= r.end) {
      if (r.hit < 2.2) { this.fail(); return; }
      const air = r.ev.map((q) => q.e).find((e) => e.type === 'air');
      this.keep(r.rec.cut(m, r.t - r.hit, false, r.post ? '惜しい！' : 'ナイスセーブ！', `${clock}　${me.info.name}の${air?.type === 'air' ? AIRS[air.kind] : 'シュート'}`));
      return;
    }
    if (r.end > 0) return;
    if (r.t > 8.5 || m.phase !== 'play') { this.fail(); return; }
    const own = m.owner();
    if (own && own.team !== b.team) { this.fail(); return; }
    if (!own) { if (m.ball.shotBy >= 0 && m.ball.shotBy !== me.id) this.fail(); return; }
    // 出し手は狙った選手へ、狙った選手はゴールへ
    const by = b.by === undefined ? null : m.p.find((p) => p.team === b.team && p.info.no === b.by)!;
    if (own === by || own === me) own.grace = Math.max(own.grace, 0.2); // 決まる場面なので、奪われずに運べる
    r.hold = own.st === 'run' ? r.hold + DT : 0;
    if (own === by && r.hold > 0.9) {
      const far = hyp(me.x - by.x, me.z - by.z), ahead = (me.x - by.x) * d, kind = far > (this.air ? 9 : 19) ? 'long' : ahead > 5 && Math.abs(by.z) < 17 ? 'through' : 'pass';
      m.startKick(by, { kind, c: kind === 'long' ? 0.5 : 0.35, dx: me.x - by.x, dz: me.z - by.z, t: 0.07, target: me.id }); r.hold = 0;
    } else if (own === me && r.hold > 0.3 && (!by || m.assist?.to === me.id)) {
      const D = hyp(HL - me.x * d, me.z);
      if (D < 21 && (HL - me.x * d) / D > 0.4) { const G = m.p[m.teams[1 - b.team].gk]; m.startKick(me, { kind: 'shot', c: clamp(0.3 + D * 0.014, 0.3, 0.7), dx: d, dz: 0, t: 0.12, aimZ: (G.z > me.z * 0.1 ? -1 : 1) * m.rng.range(1.7, 3.1) }); r.hold = 0; }
    }
  }
  /** ボールを持つ選手を、相手をよけながらゴールへ向かわせる */
  private lead(m: Match, p: Player) {
    const d = m.dir[p.team], to = atan2(clamp(p.z * 0.55, -14, 14) - p.z, HL * d - p.x);
    let best = -1e9, dir = to;
    for (let i = -3; i <= 3; i++) {
      const a = to + i * 0.32, cx = cos(a), cz = sin(a); let sp = 8;
      for (const q of m.p) if (q.team !== p.team && !q.off) {
        const rx = q.x + q.vx * 0.2 - p.x, rz = q.z + q.vz * 0.2 - p.z, f = rx * cx + rz * cz;
        if (f > -0.4 && f < 8 && Math.abs(rx * cz - rz * cx) < 1.2 + f * 0.15) sp = Math.min(sp, Math.max(0, f));
      }
      const v = sp / 8 - Math.abs(i) * 0.11 - Math.abs(angDiff(a, p.face)) * 0.12;
      if (v > best) { best = v; dir = a; }
    }
    p.think = 1; p.tx = p.x + cos(dir) * 5; p.tz = p.z + sin(dir) * 5; p.sprint = true;
  }
  private keep(c: Clip) {
    const b = this.beats[this.n], s = [...b.score], code = this.o.teams.map((t) => t.code);
    if (b.goal) s[b.team]--;
    c.pre = { title: `${code[0]} ${s[0]} - ${s[1]} ${code[1]}`, note: c.note.split('　')[0] };
    // 切り出した範囲で鳴る音を、コマの番号に直して残す
    const r = this.run!, off = r.t * 30 - c.f.length;
    c.ev = r.ev.map((q) => ({ at: q.at * 30 - off, e: q.e })).filter((q) => q.at >= 0);
    this.clips.push(c); this.run = null; this.miss = 0; this.n++;
  }
}

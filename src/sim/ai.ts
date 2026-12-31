import { atan2, cos, exp, pow, sin } from './dmath.ts';
import { DT, HL, HW } from './const.ts';
import type { Match } from './match.ts';
import type { Kick, Player, TeamId } from './types.ts';
import { angDiff, clamp, hyp, lerp } from './util.ts';

/** 陣形の中での持ち場 */
export function anchor(m: Match, p: Player): { x: number; z: number } {
  const t = p.team, d = m.dir[t], s = m.slotOf(p), b = m.ball;
  if (m.isGK(p)) return { x: -d * (HL - 1.2), z: 0 };
  const bx = b.x * d, att = m.poss === t, tc = m.teams[t].tactics, quick = tc.style === 'counter';
  const line = m.offsideLine(t);
  let lo: number, hi: number, w: number, zs: number;
  if (att) {
    lo = clamp(bx * 0.72 - 15 + tc.line * 3 + tc.mind * 4, -38, 6 + tc.mind * 4);
    hi = clamp(Math.max(bx + 14, lo + 34) + tc.mind * 1.5 + (quick && m.possT < 7 ? 9 : 0), -8, Math.min(47, line - 0.6));
    w = tc.style === 'side' ? 30.5 : tc.style === 'center' ? 25 : 29; zs = 0.18;
  } else {
    lo = clamp(bx * 0.78 - 13 + tc.line * 5 + tc.mind * 2.5 - (quick ? 2 : 0), -41, 4 * Math.max(0, tc.line));
    hi = Math.min(lo + 33 + tc.mind * 1.5 + (quick ? 3 : 0), bx + 16 + tc.mind * 1.5);
    w = 24; zs = 0.36;
  }
  const x = lerp(lo, Math.max(hi, lo + 12), s.d);
  const z = clamp(s.w * w * d + b.z * zs, -HW + 2.5, HW - 2.5);
  return { x: x * d, z };
}

/** パスコースの安全度 0〜1 */
export function laneSafety(m: Match, team: TeamId, x0: number, z0: number, x1: number, z1: number, v0: number, lofted = false): number {
  const D = hyp(x1 - x0, z1 - z0) || 1, R = m.ball.roll;
  let worst = 9;
  for (const q of m.p) {
    if (q.team === team || q.off) continue;
    for (let i = 1; i <= 7; i++) {
      const u = i / 7;
      if (lofted && u > 0.12 && u < 0.85) continue;
      const s = D * u;
      const t = lofted ? (0.85 + D * 0.026) * u : (v0 - Math.sqrt(Math.max(4, v0 * v0 - 2 * R * s))) / R;
      const dist = hyp(x0 + (x1 - x0) * u - q.x - q.vx * 0.12, z0 + (z1 - z0) * u - q.z - q.vz * 0.12) - 0.95;
      const mg = dist / 7.6 + 0.1 - t;
      if (mg < worst) worst = mg;
    }
  }
  return clamp(0.45 + worst * 1.7, 0, 1);
}
const value = (m: Match, t: TeamId, x: number, z: number) => {
  const u = (x * m.dir[t] + HL) / (2 * HL);
  return pow(u, 1.5) * 0.75 + Math.max(0, u - 0.7) * (1 - Math.abs(z) / HW) * 1.1;
};
const xg = (m: Match, t: TeamId, x: number, z: number) => {
  const gx = HL * m.dir[t], D = hyp(gx - x, z), ang = Math.abs(gx - x) / (D || 1);
  return exp(-Math.max(0, D - 7) / 9.5) * pow(ang, 1.2);
};

export function aiTeam(m: Match, t: TeamId) {
  const ts = m.teams[t], b = m.ball, own = m.owner(), d = m.dir[t];
  ts.think -= DT;
  const refresh = ts.think <= 0;
  if (refresh) ts.think = 0.1;
  const human = ts.human ? m.ctrl[t].cur : -1;
  const ready = m.phase === 'ready';
  const att = own ? own.team === t : m.poss === t;
  if (!att) ts.chain = 0;

  if (refresh && !ready) {
    ts.chaser = ts.cover = -1;
    if (!own) {
      // 人が出したパスには、読んでから動き出す
      ts.chaser = m.pass && m.pass.team !== t && m.teams[m.pass.team].human && m.pass.t < ts.skill.read ? -1 : m.fastest(t);
      if (m.pass && m.pass.team === t && m.pass.to >= 0 && !m.p[m.pass.to].off) ts.chaser = m.pass.to;
    } else if (own.team !== t && !b.held) {
      const l = m.mates(t).filter((q) => !m.isGK(q)).map((q) => ({ q, c: m.defCost(q) })).sort((a, c) => a.c - c.c);
      ts.chaser = l[0]?.q.id ?? -1; ts.cover = l[1]?.q.id ?? -1;
    }
  }
  const marked = new Set<number>();
  for (const p of m.mates(t)) {
    if (m.isGK(p)) { if (own === p && m.phase === 'play' && (p.id !== human || m.holdT > 6)) carrier(m, p); continue; } // 人が持ち続けても6秒で放す
    if (p.id === human || !(p.st === 'run' || p.st === 'kick')) continue;
    if (ready) continue; // 並んだ位置で待つ
    if (own === p) { carrier(m, p); continue; }
    if (!own && p.id === ts.chaser && !m.offside.includes(p.id)) {
      const q = m.meet(p), need = hyp(q.x - p.x, q.z - p.z) / Math.max(0.1, q.t);
      p.tx = q.x; p.tz = q.z; p.sprint = need > m.maxSpeed(p, false) * 0.8;
      continue;
    }
    const a = anchor(m, p);
    if (att) offBall(m, p, a, refresh);
    else {
      // プレスの強さ：弱いと敵陣では待ち構え、強いと2人目も敵陣から奪いに行く
      const pz = ts.tactics.press;
      if (own && p.id === ts.chaser && !(pz < 0 && b.x * d > 18)) { press(m, p, own); continue; }
      const call = human >= 0 && m.ctrl[t].prev.long && m.ctrl[t].prev.mod === 1; // 人が味方も呼んでいる
      if (own && p.id === ts.cover && (call || (pz > 0 && b.x * d > -8)) && !m.isGK(own)) { press(m, p, own); continue; }
      if (own && p.id === ts.cover) {
        const gx = -HL * d, D = hyp(gx - b.x, b.z) || 1, k = Math.min(5.5, D * 0.5) / D;
        p.tx = b.x + (gx - b.x) * k + own.vx * 0.3; p.tz = b.z - b.z * k + own.vz * 0.3;
        p.sprint = hyp(p.tx - p.x, p.tz - p.z) > 4;
        continue;
      }
      // 持ち場の近くの相手に付く
      let tx = a.x, tz = a.z, bd = m.slotOf(p).pos === 'FW' ? 0 : 11, mk: Player | null = null;
      for (const q of m.mates((1 - t) as TeamId)) {
        if (q === own || m.isGK(q) || marked.has(q.id)) continue;
        const e = hyp(q.x - a.x, q.z - a.z);
        if (e < bd) (bd = e), (mk = q);
      }
      if (mk) {
        marked.add(mk.id);
        const danger = clamp((-b.x * d + 12) / 30, 0, 1), w = lerp(0.35, 0.92, danger);
        const df = m.slotOf(p).pos === 'DF';
        let mx = mk.x + mk.vx * 0.25 - d * 1.6;
        const mz = mk.z * 0.95 + mk.vz * 0.25;
        if (df && danger < 0.5) mx = Math.max(mx * d, a.x * d - 3) * d; // ラインを保つ
        tx = lerp(tx, mx, w); tz = lerp(tz, mz, w);
      }
      p.tx = tx; p.tz = tz;
      const gap = hyp(tx - p.x, tz - p.z);
      p.sprint = gap > (b.x * d < 0 ? 4 : 8);
    }
  }
}

function press(m: Match, p: Player, o: Player) {
  const b = m.ball, d = m.dir[p.team], sk = m.teams[p.team].skill, gx = -HL * d;
  const D = hyp(p.x - b.x, p.z - b.z);
  const lead = clamp(D / 14, 0.05, 0.6);
  let tx = b.x + o.vx * lead, tz = b.z + o.vz * lead;
  // 少しゴール側から入る。強いCPUほど近くまで寄せる
  const G = hyp(gx - tx, tz) || 1, stand = D < 6 ? lerp(1.9, 0.2, clamp(sk.press + m.teams[p.team].tactics.press * 0.2, 0, 1)) : 1.6;
  tx += ((gx - tx) / G) * stand; tz += (-tz / G) * stand;
  p.tx = tx; p.tz = tz;
  p.sprint = D > 2.4 || hyp(o.vx, o.vz) > 6;
  p.think -= DT;
  if (p.think <= 0) {
    p.think = 0.2;
    const box = m.inBox(p.team, b.x, b.z);
    if (D > 1.2 && D < 2.5 && !b.held && o.grace <= 0 && p.yellow === 0 && m.rng.next() < (box ? 0.012 : 0.05) * sk.press) {
      m.slide(p, atan2(b.z + o.vz * 0.18 - p.z, b.x + o.vx * 0.18 - p.x));
    }
  }
}

function offBall(m: Match, p: Player, a: { x: number; z: number }, refresh: boolean) {
  const b = m.ball, t = p.team, d = m.dir[t], s = m.slotOf(p), own = m.owner();
  const bx = b.x * d, line = m.offsideLine(t);
  // クロスに入る
  if (bx > 30 && Math.abs(b.z) > 11 && s.d > 0.6) {
    const sd = Math.sign(b.z), l = m.mates(t).filter((q) => q !== own && m.slotOf(q).d > 0.6 && !m.isGK(q)).sort((q, r) => hyp(q.x - HL * d, q.z) - hyp(r.x - HL * d, r.z));
    const i = l.indexOf(p);
    const sp: [number, number][] = [[46.5, 1.5], [44, -5], [38, 2], [40, -13]];
    if (i >= 0 && i < 4) {
      const max = Math.max(line - 0.4, bx - 0.5);
      p.tx = Math.min(sp[i][0], max) * d; p.tz = sp[i][1] * sd; p.sprint = hyp(p.tx - p.x, p.tz - p.z) > 3;
      return;
    }
  }
  // 裏への飛び出し
  if (p.run > 0) {
    if (own || m.pass?.to === p.id) {
      const waiting = own && m.isHuman(own) ? line + 0.1 : line - 0.1;
      p.tx = (m.pass?.to === p.id ? HL - 6 : Math.min(HL - 4, Math.max(waiting, p.x * d))) * d;
      p.tz = p.z + clamp(-p.z * 0.1, -2, 2); p.sprint = true;
      if (!m.pass && p.x * d > line - 0.2) p.run = 0;
      return;
    }
    p.run = 0;
  }
  if (refresh && own && s.d > 0.65 && m.rng.next() < (m.teams[t].tactics.style === 'counter' && m.possT < 7 ? 0.2 : 0.09) && p.x * d < line - 1 && p.x * d > bx - 4 && hyp(p.x - b.x, p.z - b.z) < 38) { p.run = 1.4; return; }
  // 空いた場所へ少し動いてパスコースを作る
  if (refresh && m.rng.next() < 0.22 && own) {
    let bs = -1e9;
    for (let i = 0; i < 6; i++) {
      const ox = i ? m.rng.range(-7, 7) : p.offX, oz = i ? m.rng.range(-6, 6) : p.offZ;
      const x = a.x + ox, z = clamp(a.z + oz, -HW + 1.5, HW - 1.5);
      const open = Math.min(8, m.nearest((1 - t) as TeamId, x, z)[1]) / 8;
      const D = hyp(x - b.x, z - b.z);
      const sc = open * 1.1 + laneSafety(m, t, b.x, b.z, x, z, 17) * 0.8 - hyp(ox, oz) * 0.03 - (D < 7 ? 0.8 : 0) - (x * d > line - 0.3 ? 2 : 0) + (i ? 0 : 0.12);
      if (sc > bs) (bs = sc), (p.offX = ox), (p.offZ = oz);
    }
  }
  p.tx = clamp((a.x + p.offX) * d, -HL + 3, Math.max(line - 0.5, -HL + 3)) * d;
  p.tz = clamp(a.z + p.offZ, -HW + 1.5, HW - 1.5);
  const gap = hyp(p.tx - p.x, p.tz - p.z);
  p.sprint = gap > 7 && (s.d > 0.4 || p.x * d > bx);
}

/** ボールを持ったCPUの判断 */
function carrier(m: Match, p: Player) {
  if (p.st !== 'run') return;
  const b = m.ball, t = p.team, d = m.dir[t], o = (1 - t) as TeamId, sk = m.teams[t].skill, gk = m.isGK(p);
  p.think -= DT;
  if (p.think > 0) return;
  p.think = sk.think * m.rng.range(0.7, 1.3);
  const pr = m.pressure(p), bx = p.x * d, ts = m.teams[t];
  // ゴール前で回し続けない：自陣では早く前へ運ぶか蹴り出し、相手ゴール前では思い切って打つ
  const deep = clamp((-bx - 24) / 10, 0, 1), fin = Math.abs(p.z) < 22 ? clamp((bx - 24) / 12, 0, 1) : 0;
  if (!deep && !fin) ts.chain = 0;
  const n = Math.min(4, ts.chain ?? 0), pass = (k: Kick) => { if (deep || fin) ts.chain = n + 1; m.startKick(p, k); };
  const noise = 0.1 * sk.err;
  let best = -1e9, act: () => void = () => {};
  const opt = (u: number, f: () => void) => { const v = u + m.rng.range(-noise, noise); if (v > best) (best = v), (act = f); };

  if (!gk) {
    // シュート
    const g = xg(m, t, p.x, p.z);
    if (g > 0.09 && m.sp[t] >= 1 && m.canSuper(p)) opt(0.55 + g * 2.75, () => m.startSuper(p, (m.rng.next() < 0.5 ? -1 : 1) * m.rng.range(0.6, 1)));
    if (g > 0.05) {
      let blk = 0;
      const gx = HL * d, D = hyp(gx - p.x, p.z);
      for (const q of m.p) if (q.team === o && !q.off && !m.isGK(q)) {
        const u = clamp(((q.x - p.x) * (gx - p.x) - (q.z - p.z) * p.z) / (D * D), 0, 1);
        if (u > 0.03 && u < 0.7 && hyp(p.x + (gx - p.x) * u - q.x, p.z * (1 - u) - q.z) < 0.9) blk++;
      }
      const G = m.p[m.teams[o].gk], side = G.z > p.z * 0.1 ? -1 : 1;
      opt(g * 2.75 * (blk ? 0.6 : 1) + fin * 0.07 * n + (g > 0.42 ? 0.25 : 0) + pr * g * 0.3, () => {
        const pow = clamp(0.28 + D * 0.014 + m.rng.range(-0.1, 0.12), 0.2, 0.8);
        m.startKick(p, { kind: 'shot', c: pow, dx: d, dz: 0, t: 0.12, aimZ: side * m.rng.range(1.7, 3.1) });
      });
    }
    // ドリブル
    let ba = 0, bs = -1e9, space = 0;
    for (let i = -4; i <= 4; i++) {
      const a = (d > 0 ? 0 : Math.PI) + i * 0.42, cx = cos(a), cz = sin(a);
      let sp = 12;
      for (const q of m.p) if (q.team === o && !q.off) {
        const rx = q.x + q.vx * 0.25 - p.x, rz = q.z + q.vz * 0.25 - p.z, f = rx * cx + rz * cz, l = Math.abs(rx * cz - rz * cx);
        if (f > -0.5 && f < 12 && l < 1.3 + f * 0.22) sp = Math.min(sp, Math.max(0, f));
      }
      const ex = p.x + cx * 6, ez = p.z + cz * 6;
      const out = Math.abs(ez) > HW - 2 || Math.abs(ex) > HL - 2 ? 0.6 : 0;
      const wing = Math.abs(m.slotOf(p).w) > 0.7 && bx < 36;
      const sc = (sp / 12) * 0.6 + value(m, t, ex, wing ? 0 : ez) * 1.5 - out - Math.abs(angDiff(a, p.face)) * 0.06 - (bx > 38 && Math.abs(ez) > Math.abs(p.z) ? 0.25 : 0);
      if (sc > bs) (bs = sc), (ba = a), (space = sp);
    }
    opt(0.2 + 0.36 * (space / 12) - pr * 0.24 - (bx < -25 ? (pr < 0.35 ? 0.04 : 0.18) : 0) + deep * 0.05 * n, () => {
      p.tx = p.x + cos(ba) * 5; p.tz = clamp(p.z + sin(ba) * 5, -HW + 1, HW - 1);
      p.sprint = space > 5 || pr > 0.4;
    });
  }
  // 抜き技：前から寄せてくる相手がいれば、ときどき空いている側へかわす
  if (!gk && (p.trickCool ?? 0) <= 0 && hyp(p.vx, p.vz) > 3 && m.rng.next() < 0.1 + 0.25 * (m.attr(p, 'pas') + m.attr(p, 'spd')) / 2) {
    const [q, D] = m.nearest(o, p.x, p.z);
    if (q && D > 0.9 && D < 2.4 && !m.isGK(q) && (q.x - p.x) * cos(p.face) + (q.z - p.z) * sin(p.face) > 0.4 * D) {
      const at = (s: number) => p.face + s * 1.15, open = (s: number) => m.nearest(o, p.x + cos(at(s)) * 4, p.z + sin(at(s)) * 4)[1] - (Math.abs(p.z + sin(at(s)) * 4) > HW - 1 ? 9 : 0), s = open(1) > open(-1) ? 1 : -1;
      opt(0.34 + (bx > 0 ? 0.12 : -0.15), () => { m.trick(p, at(s)); });
    }
  }
  // パス
  const v0 = value(m, t, p.x, p.z), line = m.offsideLine(t), tc = m.teams[t].tactics, quick = tc.style === 'counter' && m.possT < 7;
  for (const q of m.mates(t)) {
    if (q === p) continue;
    const D = hyp(q.x - p.x, q.z - p.z);
    if (D < 4 || D > 52) continue;
    if (q.x * d > line + m.rng.range(-0.4, 1.5) * sk.err) continue; // たまに見誤る
    const open = Math.min(6, m.nearest(o, q.x, q.z)[1]) / 6;
    const gain = value(m, t, q.x, q.z) - v0;
    const qgk = m.isGK(q);
    if (qgk && (D > 28 || bx > -8)) continue;
    const want = q.id === m.solo[t] ? (m.callT[t] > 0 ? 0.6 : 0.05) : 0; // 操作する1人がパスを呼んでいる
    const own3 = bx < -18 ? 0.35 : 0, qs = m.slotOf(q);
    // 攻め方に合う受け手を少し優先する
    const like = (tc.style === 'side' && Math.abs(qs.w) > 0.7 && qs.d > 0.05) || (tc.style === 'center' && Math.abs(qs.w) < 0.5 && qs.d > 0.3) ? (tc.style === 'side' ? 0.045 : 0.07) : 0;
    if (D < 34) {
      const s = laneSafety(m, t, b.x, b.z, q.x + q.vx * 0.5, q.z + q.vz * 0.5, 13 + D * 0.32);
      opt(-0.02 + s * (0.3 + gain * 1.7 + open * 0.2) - (1 - s) * (0.42 + own3) + pr * 0.1 - (qgk ? 0.22 : 0) - (D < 8 ? 0.06 : 0) + like + want + (quick ? gain * 0.5 : 0)
        - deep * (q.x * d < -30 ? 0.12 + 0.12 * n : 0.03 * n) - fin * (gain < 0.04 ? 0.06 + 0.09 * n : 0.02 * n),
        () => pass({ kind: 'pass', c: 0.4, dx: q.x - p.x, dz: q.z - p.z, t: 0.06, target: q.id }));
    }
    const cross = bx > 27 && Math.abs(p.z) > 11 && q.x * d > 34 && Math.abs(q.z) < 13;
    if ((D > 20 && !qgk) || cross) {
      const s = laneSafety(m, t, b.x, b.z, q.x + q.vx, q.z + q.vz, 0, true);
      opt((cross ? 0.5 : -0.04) + s * (0.24 + gain * 0.85 + open * 0.24) - (1 - s) * (cross ? 0.16 : 0.34) + (gk ? 0.05 : 0) + like + want * 0.8 + (quick && !cross ? 0.08 : 0) + deep * (0.04 + 0.06 * n),
        () => pass({ kind: 'long', c: 0.5, dx: q.x - p.x, dz: q.z - p.z, t: 0.1, target: q.id }));
    }
    // 裏へのスルーパス
    if (!qgk && !gk && q.x * d > bx - 3 && q.x * d > line - 9 && D < 32 && bx > -20) {
      const tx = clamp(q.x * d + 10, -HL, HL - 5) * d, room = m.nearest(o, tx, q.z)[1];
      const s = laneSafety(m, t, b.x, b.z, tx, q.z, 20);
      const u = -0.05 + s * (0.36 + (value(m, t, tx, q.z) - v0) * 1.15) - (1 - s) * 0.34 + (q.run > 0 ? 0.2 : 0) + Math.min(1, room / 9) * 0.1 + like + want * 0.7 + (quick ? 0.12 : 0);
      opt(u, () => m.startKick(p, { kind: 'through', c: 0.25, dx: q.x - p.x, dz: q.z - p.z, t: 0.07, target: q.id }));
    }
  }
  // 逃げのクリア
  if (bx < -26) opt(-0.02 + pr * 0.3 + deep * (gk ? 0.04 : 0.07) * n, () => m.startKick(p, { kind: 'clear', c: 0.6, dx: d, dz: Math.sign(p.z) * 0.6, t: 0.06 }));
  act();
}

/** セットプレーのキッカー */
export function aiRestart(m: Match) {
  const r = m.restart!, t = r.team, k = m.p[r.taker], d = m.dir[t];
  const human = m.teams[t].human && (m.solo[t] < 0 || m.solo[t] === r.taker);
  const wait = human ? 15 : r.type === 'penalty' ? 1.7 : r.type === 'throwin' ? 0.7 : r.type === 'kickoff' ? 0.8 : 1.15;
  if (m.phaseT < wait || k.st !== 'run' || (human && m.ctrl[t].charge)) return;
  const o = (1 - t) as TeamId;
  const mates = m.mates(t).filter((q) => q !== k);
  const pickBest = (f: (q: Player) => number) => mates.reduce((a, q) => (f(q) > f(a) ? q : a));
  const go = (kind: 'pass' | 'long' | 'shot', q: Player | null, c = 0.35, aimZ?: number) =>
    m.startKick(k, { kind, c, dx: q ? q.x - k.x : d, dz: q ? q.z - k.z : 0, t: r.type === 'throwin' ? 0.15 : 0.25, target: q?.id, aimZ });
  const line = m.offsideLine(t);
  const safe = (q: Player, lofted: boolean) => laneSafety(m, t, r.x, r.z, q.x, q.z, 14 + hyp(q.x - r.x, q.z - r.z) * 0.3, lofted) + Math.min(6, m.nearest(o, q.x, q.z)[1]) * 0.08 + (m.isGK(q) ? -0.6 : 0) + m.rng.range(0, 0.25);
  switch (r.type) {
    case 'penalty': return go('shot', null, m.rng.range(0.3, 0.65), m.rng.range(1.6, 3.2) * (m.rng.next() < 0.5 ? -1 : 1));
    case 'corner': return go('long', pickBest((q) => (q.x * d > 38 && Math.abs(q.z) < 10 ? 1 : 0) + m.rng.next()), 0.5);
    case 'kickoff': return go('pass', pickBest((q) => (q.x * d < 0 ? 1 : 0) + safe(q, false) - hyp(q.x, q.z) * 0.02), 0.3);
    case 'throwin': return go('pass', pickBest((q) => safe(q, true) - hyp(q.x - r.x, q.z - r.z) * 0.05), 0.2);
    case 'goalkick': {
      const q = pickBest((c) => safe(c, false) - hyp(c.x - r.x, c.z - r.z) * 0.015);
      // 近くが空いていればつなぎ、そうでなければ前へ大きく蹴る
      if (m.rng.next() < (m.nearest(o, q.x, q.z)[1] > 9 ? 0.45 : 0.1)) return go('pass', q);
      const f = pickBest((c) => (hyp(c.x - r.x, c.z - r.z) > 36 ? 0.5 : -1) + safe(c, true));
      return go('long', f, clamp((hyp(f.x - r.x, f.z - r.z) - 36) / 32, 0.15, 0.95));
    }
    case 'freekick': {
      const D = hyp(HL * d - r.x, r.z);
      if (!r.indirect && D < 29 && Math.abs(r.z) < 16) return go('shot', null, m.rng.range(0.45, 0.7), -Math.sign(r.z || 1) * m.rng.range(1.5, 3));
      const ok = (q: Player) => (q.x * d > line + 0.2 ? -2 : 0);
      if (r.x * d > 14) return go('long', pickBest((q) => (q.x * d > 30 && Math.abs(q.z) < 14 ? 1 : 0) + ok(q) + m.rng.next()), 0.5);
      return go('pass', pickBest((q) => safe(q, false) + ok(q) + (q.x * d - r.x * d) * 0.008 - hyp(q.x - r.x, q.z - r.z) * 0.015));
    }
  }
}

/** CPUの交代：後半に疲れた選手から */
export function aiSubs(m: Match, t: TeamId) {
  const ts = m.teams[t], min = m.clock / 60;
  if (min < 58 || ts.subs >= 5 || ts.pending.length) return;
  const limit = min < 70 ? 2 : min < 80 ? 4 : 5;
  const l = m.mates(t).filter((p) => !m.isGK(p) && !p.used && p.id !== m.solo[t]).sort((a, b) => a.stamina - b.stamina);
  for (const p of l) {
    if (ts.subs + ts.pending.length >= limit) break;
    if (p.stamina > 0.72 && p.yellow === 0) continue;
    const c = ts.bench.filter((q) => q.pos === m.slotOf(p).pos && !ts.pending.some((s) => s.in === q.no));
    const q = c.sort((a, b) => b.spd + b.sht + b.pas + b.def - (a.spd + a.sht + a.pas + a.def))[0];
    if (q) ts.pending.push({ out: p.id, in: q.no });
  }
}

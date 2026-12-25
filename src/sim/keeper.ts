import { BOX_D, DT, GOAL_HW, HL, HW } from './const.ts';
import type { Match } from './match.ts';
import type { Player, TeamId } from './types.ts';
import { clamp, hyp } from './util.ts';

/** 毎ステップの位置取りと反応 */
export function keeperStep(m: Match, g: Player) {
  if (g.off || !(g.st === 'run')) return;
  const b = m.ball, d = m.dir[g.team], gx = -HL * d, own = m.owner();
  const c = m.ctrl[g.team], human = m.teams[g.team].human && m.solo[g.team] < 0;
  if (own === g) {
    // 足元にあるボールは、手を使える所なら拾い上げる
    if (!b.held && b.y < 1.2 && m.phase === 'play' && m.handOK(g) && (!m.backPass || m.inGoalArea(g))) { b.held = true; m.backPass = false; g.think = Math.max(g.think, 1); }
    if (!(human && c.cur === g.id)) { g.tx = g.x + (b.held ? d * 0.5 : 0); g.tz = g.z; g.sprint = false; }
    // エリアの外へは手で持ち出せない
    if (b.held) { g.tx = clamp(g.tx * -d, HL - BOX_D + 1.5, HL - 0.5) * -d; g.tz = clamp(g.tz, -18, 18); }
    return;
  }
  // シュートへの反応
  const v = -b.vx * d;
  if (!own && b.lastTeam !== g.team && v > 7) {
    const t = ((b.x - g.x) * d) / v;
    if (t > 0 && t < 1.6) {
      const zc = b.z + b.vz * t + 0.5 * b.az * t * t, yc = Math.max(0, b.y + b.vy * t - 6.25 * t * t);
      const tg = ((b.x - gx) * d) / v, zg = b.z + b.vz * tg + 0.5 * b.az * tg * tg;
      if (Math.abs(zg) < GOAL_HW + 1.3 && yc < 3.4) {
        const a = m.attr(g, 'def'), sk = human ? 0.02 : m.teams[g.team].skill.react;
        if (g.react < 0) {
          g.react = 0.2 - 0.09 * a + sk + m.rng.range(0, 0.07);
          if (g.think === -9) { // PK：読みで飛ぶ
            g.think = 0; g.react = 0.05;
            const pad = c.prev;
            const guess = human && Math.abs(pad.mz) > 0.3 ? Math.sign(pad.mz) * 2.4 : m.rng.next() < 0.34 + a * 0.12 ? clamp(zc, -2.8, 2.8) : m.rng.range(-2.8, 2.8);
            g.diveZ = guess; g.diveY = 0.6; g.offX = 1;
          } else g.offX = 0;
        }
        g.react -= DT;
        const dz = (g.offX ? g.diveZ : zc) - g.z, need = Math.abs(dz);
        if (g.react <= 0) {
          const left = Math.max(0.12, t);
          if (g.offX || need > 0.75 || yc > 2.1) {
            if (need / left > 3.2 || left < 0.42 || g.offX) {
              const sp = clamp(need / left, 2, 5.6 + 1.9 * a);
              m.setState(g, 'dive', 1.05);
              g.vz = Math.sign(dz) * sp; g.vx = 0;
              g.diveZ = Math.sign(dz) * Math.min(1, need / 1.4); g.diveY = clamp(yc, 0.2, 2);
              g.react = -1; g.offX = 0;
              return;
            }
          }
          g.tx = g.x; g.tz = g.z + dz; g.sprint = true;
        } else { g.tx = g.x; g.tz = g.z; }
        return;
      }
    }
  }
  g.react = -1;
  if (human && c.cur === g.id) return;
  // 前に出る判断
  const opp = (1 - g.team) as TeamId;
  const rush = human && c.prev.through && m.poss !== g.team;
  if (own && own.team === opp) {
    const dist = hyp(own.x - gx, own.z);
    const cover = m.mates(g.team).some((q) => q !== g && (q.x - gx) * d < (own.x - gx) * d + 0.5 && hyp(q.x - own.x, q.z - own.z) < 9);
    if (rush || (!cover && dist < 21 && Math.abs(own.z) < 17)) { g.tx = b.x + own.vx * 0.15; g.tz = b.z + own.vz * 0.15; g.sprint = true; return; }
  } else if (!own && b.shotBy < 0) {
    const me = m.reachTime(g, 2.5);
    if (m.inBox(g.team, me.x, me.z) || rush) {
      const f = m.fastest(opp), t2 = f >= 0 ? m.reachTime(m.p[f]).t : 9;
      if (rush || m.pass?.to === g.id || me.t + 0.12 < t2 || (me.t < 1.1 && me.t < t2 + 0.3 && Math.abs(me.z) < 9.5 && (me.x - gx) * d < 6.5)) { g.tx = me.x; g.tz = me.z; g.sprint = true; return; }
    }
  }
  // 基本位置：ボールとゴール中央を結ぶ線上
  const D = hyp(b.x - gx, b.z), out = clamp(D > 40 ? 5 + (D - 40) * 0.16 : 1 + (D - 6) * 0.11, 0.7, 13);
  const k = out / Math.max(out, D);
  g.tx = gx + (b.x - gx) * k; g.tz = clamp(b.z * k * 1.05, -GOAL_HW + 0.5, GOAL_HW - 0.5);
  if (D < 30) g.tz = clamp(b.z * k * 1.15, -3, 3);
  g.sprint = hyp(g.tx - g.x, g.tz - g.z) > 2.5;
}

/** GKが触れるか。触れたら true */
export function tryKeeper(m: Match): boolean {
  const b = m.ball;
  for (const t of [0, 1] as TeamId[]) {
    const g = m.p[m.teams[t].gk];
    if (g.off || g.cool > 0 || g.st === 'down' || g.st === 'stagger' || g.st === 'slide' || g.contact === b.kickId || !m.inBox(t, g.x, g.z)) continue;
    const dive = g.st === 'dive';
    if (dive && g.t > 0.75) continue;
    // 移動線分との距離
    const sx = b.x - b.ox, sz = b.z - b.oz, L = sx * sx + sz * sz;
    const u = L > 0 ? clamp(((g.x - b.ox) * sx + (g.z - b.oz) * sz) / L, 0, 1) : 1;
    const dx = Math.abs(g.x - b.ox - sx * u), dz = Math.abs(g.z - b.oz - sz * u);
    const top = dive ? 2.45 : 2.75;
    if (b.y > top || dx > 0.95 || dz > (dive ? 1.35 : 0.95)) continue;
    const mate = b.lastTeam === t;
    const v = hyp(b.vx, b.vz), a = m.attr(g, 'def');
    if (mate && b.shotBy < 0) { if (v < 24) { m.gain(g); return true; } continue; }
    const stretch = clamp(dz / 1.35, 0, 1);
    const shot = b.shotBy >= 0;
    const ok = shot ? 0.99 - stretch * (0.42 - 0.2 * a) - Math.max(0, v - 22) * (0.032 - 0.014 * a) - (b.y > 1.9 ? 0.12 : 0) : 0.97;
    g.contact = b.kickId;
    if (m.rng.next() > (b.sup ? 0.6 + 0.25 * a - stretch * 0.4 : ok)) continue; // 必殺シュートは止めにくい
    if (shot) {
      const st = m.p[b.shotBy], ts = m.teams[t].stats;
      if (st.team !== t) {
        ts.saves++; m.stat(g).save++; m.gauge(t, 0.08); m.gauge(st.team, 0.1); m.teams[st.team].stats.onTarget++;
        m.events.push({ type: 'save', name: g.info.name });
      }
    }
    const hold = !b.sup && m.rng.next() < m.wx.grip * (shot ? 0.95 - stretch * 0.6 - Math.max(0, v - 17) * 0.05 + a * 0.15 : 0.95 - stretch * 0.3);
    if (hold) {
      m.gain(g);
      if (dive && m.phase === 'play') m.setState(g, 'dive', 1.05), (g.t = 0.6);
      return true;
    }
    // 弾く：横か枠の外へ
    m.touch(g);
    if (m.phase !== 'play') return true;
    const d = m.dir[t], side = Math.sign(b.z - g.z || m.rng.next() - 0.5) || 1;
    const wide = m.rng.next() < 0.72;
    m.release(g, wide ? -d * m.rng.range(3, 7) : d * m.rng.range(3, 9), m.rng.range(1.5, 5), side * m.rng.range(5, 10));
    if (Math.abs(b.z) > HW) b.z = Math.sign(b.z) * HW;
    b.shotBy = -1; g.cool = 0.5;
    m.poss = t;
    m.events.push({ type: 'kick', power: 0.5 });
    return true;
  }
  return false;
}

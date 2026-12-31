import { atan2, cos, pow, sin, sq } from './dmath.ts';
import { CROSS, GOAL_H, GRAV, HL, HW } from './const.ts';
import { laneSafety } from './ai.ts';
import type { Match } from './match.ts';
import type { Kick, Player } from './types.ts';
import { angDiff, clamp, hyp } from './util.ts';

/** スティックの方向と強さから、いちばん自然な受け手を選ぶ */
export function pickTarget(m: Match, p: Player, dx: number, dz: number, want: number, maxAng: number, deep: boolean, safe = false): number {
  const a = atan2(dz, dx), d = m.dir[p.team], line = m.offsideLine(p.team);
  let best = -1, bs = -1e9;
  for (const q of m.mates(p.team)) {
    if (q === p) continue;
    const gk = m.isGK(q);
    const lead = deep ? 6 * d : 0;
    const x = q.x + q.vx * 0.3 + lead - p.x, z = q.z + q.vz * 0.3 - p.z, dist = hyp(x, z);
    if (dist < 2) continue;
    const da = Math.abs(angDiff(atan2(z, x), a));
    if (da > maxAng) continue;
    let s = -(sq(da / 0.42)) - sq((dist - want) / 22) * (dist > want ? 1 : 0.55);
    s += Math.min(1, m.nearest(p.team === 0 ? 1 : 0, q.x, q.z)[1] / 6) * 0.35;
    if (q.x * d > line + 0.2) s -= 1.5; // オフサイドにならない味方を優先
    if (gk) s -= 1.6;
    if (safe) s += (laneSafety(m, p.team, m.ball.x, m.ball.z, p.x + x, p.z + z, 17) - 1) * 0.9; // 間に相手がいる味方は後回し
    if (s > bs) (bs = s), (best = q.id);
  }
  return best;
}

/** スルーパスを置く場所。受け手が相手より先に着けて、途中で切られにくく、守備の裏になる所を探す */
export function throughSpot(m: Match, p: Player, q: Player, c: number, loftOn: boolean) {
  const b = m.ball, d = m.dir[p.team], R = b.roll, pref = loftOn ? 8 + Math.max(0, c - 0.6) * 12 : 7 + c * 13, line = m.offsideLine(p.team), fast = m.maxSpeed(q, true) * 0.94;
  const ra = atan2(q.vz * 0.35 + (Math.abs(q.z) > 24 ? 0 : -q.z * 0.03), d * 8), foes = m.mates(p.team === 0 ? 1 : 0);
  const best = { score: -1e9, x: q.x, z: q.z, run: 1 };
  for (const lead of [4.5, pref - 3, pref, pref + 4]) for (const o of [0, 0.35, -0.35, 0.75, -0.75]) {
    const x = clamp(q.x + cos(ra + o) * lead, -HL + 2, HL - 4), z = clamp(q.z + sin(ra + o) * lead, -HW + 2, HW - 2);
    const L = hyp(x - q.x, z - q.z), ahead = L > 0 ? (q.vx * (x - q.x) + q.vz * (z - q.z)) / L : 0;
    const t = Math.max(0.5, L / fast + 0.32 - clamp(ahead, 0, 8) * 0.03), D = hyp(x - b.x, z - b.z);
    let first = 9; for (const f of foes) first = Math.min(first, hyp(x - f.x - f.vx * 0.2, z - f.z - f.vz * 0.2) / 8 + (m.isGK(f) ? 0.2 : 0.3));
    const score = clamp(first - t, -1, 0.2) * 0.9 + Math.min(0.6, laneSafety(m, p.team, b.x, b.z, x, z, clamp(D / t + (R * t) / 2, 9, 27), loftOn || D > 34)) * 2.6 // 十分に安全なら、それ以上は深さを優先する
      + (x * d > line + 1 ? 0.45 : 0) - Math.abs(lead - pref) * 0.03 - Math.abs(o) * 0.15;
    if (score > best.score) Object.assign(best, { score, x, z, run: t });
  }
  return best;
}
/** スルーパスの受け手。倒した方向の近くで、いちばん裏へ抜けられそうな味方 */
function throughTarget(m: Match, p: Player, dx: number, dz: number, c: number, loftOn: boolean): number {
  const a = atan2(dz, dx), d = m.dir[p.team], line = m.offsideLine(p.team); let best = -1, bs = -1e9;
  for (const q of m.mates(p.team)) {
    if (q === p || m.isGK(q)) continue;
    const da = Math.abs(angDiff(atan2(q.z - p.z, q.x + 6 * d - p.x), a)), D = hyp(q.x - p.x, q.z - p.z);
    if (da > 1.1 || D > 42) continue;
    const s = throughSpot(m, p, q, c, loftOn).score * 0.9 - sq(da / 0.5) - (q.x * d > line + 0.2 ? 2 : 0) - Math.max(0, D - 26) * 0.03;
    if (s > bs) (bs = s), (best = q.id);
  }
  return best;
}

/** センタリングの相手。押す長さが短いほど近い側、長いほど遠い側の、空いている味方。ゴール前に誰もいなければ -1 */
function crossTarget(m: Match, p: Player, c: number): number {
  const d = m.dir[p.team], line = m.offsideLine(p.team), sd = Math.sign(p.z) || 1; let best = -1, bs = -1e9;
  for (const q of m.mates(p.team)) {
    if (q === p || m.isGK(q) || q.x * d < HL - 21 || Math.abs(q.z) > 15 || hyp(q.x - p.x, q.z - p.z) < 8) continue;
    const far = clamp((9 - q.z * sd) / 18, 0, 1);
    const s = Math.min(1, m.nearest(p.team === 0 ? 1 : 0, q.x, q.z)[1] / 4) * 0.7 - Math.abs(far - clamp((c - CROSS) / (1 - CROSS), 0, 1)) * 0.7 - Math.max(0, HL - 13 - q.x * d) * 0.05 - Math.max(0, q.x * d + 6.5 - HL) * 0.12 - (q.x * d > Math.max(line, p.x * d) + 0.2 ? 2 : 0);
    if (s > bs) (bs = s), (best = q.id);
  }
  return best;
}

/** 大きなゴールキックが落ちる所へ、一番早く行ける味方。遠すぎれば -1 */
function bigTarget(m: Match, p: Player, x: number, z: number): number {
  let best = -1, bd = 16;
  for (const q of m.mates(p.team)) { const D = hyp(q.x - x, q.z - z); if (q !== p && !m.isGK(q) && D < bd) (bd = D), (best = q.id); }
  return best;
}

/** (tx,tz) へ time 秒で落ちる浮き球 */
function loft(m: Match, tx: number, tz: number, time: number, ty = 0.3): [number, number, number] {
  const b = m.ball;
  return [(tx - b.x) / time, (ty - b.y + 0.5 * GRAV * time * time) / time, (tz - b.z) / time];
}

export function performKick(m: Match, p: Player, k: Kick, head = false) {
  const b = m.ball, d = m.dir[p.team], r = m.phase === 'ready' ? m.restart : null, R = b.roll;
  const roll = (len: number, va: number) => clamp(Math.sqrt(va * va + 2 * R * len), 8, 30);
  const thr = r?.type === 'throwin';
  const err = m.teams[p.team].human ? 0.8 : m.teams[p.team].skill.err;
  const pas = m.attr(p, 'pas'), pr = r ? 0 : m.pressure(p);
  const pressed = 1 + pr * 0.8;
  if (r) {
    m.phase = 'play'; m.restart = null;
    m.noDirect = r.indirect || thr ? p.team : -1;
  }
  // オフサイドの位置にいる味方を記録
  m.offside = [];
  if (!m.noOffside && (!r || r.type === 'freekick' || r.type === 'penalty' || r.type === 'kickoff')) {
    const line = m.offsideLine(p.team);
    for (const q of m.mates(p.team)) if (q !== p && q.x * d > line + 0.25) m.offside.push(q.id);
  }
  m.poss = p.team;
  b.lastTouch = p.id; b.lastTeam = p.team; b.shotBy = -1;
  m.lastPassBy = head || thr ? -1 : p.id;
  p.cool = 0.32;

  if (k.kind === 'shot') { if (k.sup) superShot(m, p, k); else shot(m, p, k, head, r?.type === 'penalty', r?.type === 'freekick'); return; }
  const st = m.teams[p.team].stats;
  let { kind } = k;
  if (kind === 'clear') {
    const a = atan2(k.dz * 0.6 + m.rng.range(-0.4, 0.4), d), v = head ? 11 : 21;
    m.release(p, cos(a) * v, head ? 5.5 : 9.5, sin(a) * v);
    m.pass = null;
    m.events.push({ type: 'kick', power: 0.8 });
    return;
  }

  const len = hyp(k.dx, k.dz) || 1, dx = k.dx / len, dz = k.dz / len;
  const human = m.teams[p.team].human;
  let to = k.target ?? -1;
  // ゴールキック：押した長さで、ハーフラインの手前から相手の陣地まで大きく飛ばす
  const big = r?.type === 'goalkick' && kind === 'long' ? 36 + k.c * 32 : 0;
  if (big) to = bigTarget(m, p, b.x + dx * big, b.z + dz * big);
  else if (k.cross) to = crossTarget(m, p, k.c);
  else if (to < 0) {
    if (kind === 'pass') to = pickTarget(m, p, dx, dz, (thr ? 6 : 9) + k.c * 28, 1.15, false, human);
    else if (kind === 'through') to = throughTarget(m, p, dx, dz, k.c, !!k.mod || k.c > 0.72);
    else to = pickTarget(m, p, dx, dz, (thr ? 14 : 24) + k.c * 32, 0.95, false);
  }
  const q = to >= 0 ? m.p[to] : null;
  let vx = 0, vy = 0, vz = 0, tx: number, tz: number;
  if (big) { // 落ちる所に近い味方がいれば、少しだけそちらへ寄せる
    tx = b.x + dx * big; tz = b.z + dz * big;
    if (q) { const D = hyp(q.x - tx, q.z - tz) || 1, g = Math.min(D, 5) / D; tx += (q.x - tx) * g; tz += (q.z - tz) * g; }
    tx = clamp(tx, -HL + 3, HL - 3); tz = clamp(tz, -HW + 2.5, HW - 2.5);
    [vx, vy, vz] = loft(m, tx, tz, 0.9 + hyp(tx - b.x, tz - b.z) * 0.031);
  } else if (!q && k.cross) { // 誰もいなければ、ゴール前の空いた所へ
    tx = (HL - 9) * d; tz = -Math.sign(b.z) * (k.c - 0.5) * 8;
    [vx, vy, vz] = loft(m, tx, tz, 0.85 + hyp(tx - b.x, tz - b.z) * 0.024, 1.6);
  } else if (!q) { // 受け手がいなければ、その方向のスペースへ
    const L = kind === 'long' ? 24 + k.c * 30 : 10 + k.c * 20;
    tx = b.x + dx * L; tz = b.z + dz * L;
    if (kind === 'long' || (kind === 'through' && k.mod)) [vx, vy, vz] = loft(m, tx, tz, 1 + L * 0.026);
    else { const v = roll(L, 3); vx = dx * v; vz = dz * v; }
  } else if (kind === 'through') {
    const loftOn = !!k.mod || k.c > 0.72, w = throughSpot(m, p, q, k.c, loftOn), { run } = w; tx = w.x; tz = w.z;
    const D = hyp(tx - b.x, tz - b.z);
    if (loftOn || D > 34) [vx, vy, vz] = loft(m, tx, tz, Math.max(run, 1.15 + D * 0.026)); // 高く上げて、落ちた後に転がりすぎないようにする
    else {
      const v = clamp(D / run + (R * run) / 2, 9, 27);
      vx = ((tx - b.x) / D) * v; vz = ((tz - b.z) / D) * v;
    }
    q.run = 1.4;
  } else {
    tx = q.x; tz = q.z;
    let T = 0;
    const va = 9.2 + k.c * 6 + (k.mod === 3 ? 5 : 0);
    for (let i = 0; i < 3; i++) {
      const D = hyp(tx - b.x, tz - b.z);
      if (kind === 'long' || thr) T = thr ? 0.35 + D * 0.04 : 0.85 + D * 0.026;
      else { const v = roll(D, va); T = (v - Math.sqrt(Math.max(0, v * v - 2 * R * D))) / R; }
      const f = kind === 'long' ? 0.85 : 0.75;
      tx = clamp(q.x + q.vx * T * f, -HL + 1, HL - 1); tz = clamp(q.z + q.vz * T * f, -HW + 1, HW - 1);
    }
    // 折り返し（クロス）は少し前に落とす
    const cross = k.cross || kind === 'long' && b.x * d > 26 && Math.abs(b.z) > 12 && q.x * d > 32;
    if (k.cross) { tx = Math.min(tx * d, HL - 8.5) * d; tz = clamp(tz, -11, 11); T = Math.max(0.7, 0.62 + hyp(tx - b.x, tz - b.z) * 0.021); } // キーパーが出にくい所へ、速めに
    else if (cross) { tx = clamp(tx + d * 1, -HL + 3, HL - 3); T = Math.max(0.75, T * 0.85); }
    let D = hyp(tx - b.x, tz - b.z) || 1;
    if (kind === 'long' || thr) [vx, vy, vz] = loft(m, tx, tz, T, thr ? 0.9 : cross ? k.cross ? 1.7 : 1.9 : 0.6);
    else {
      if (human && !head && !r) { // 相手の間を抜けるように、受け手が追いつける範囲で送る場所をずらす
        const X = tx - b.x, Z = tz - b.z; let bs = -1;
        for (const w of [0, 0.05, -0.05, 0.1, -0.1, 0.15, -0.15]) {
          const o = Math.min(w * D, 2.4), g = Math.max(o, -2.4) / D, ax = clamp(b.x + X - Z * g, -HL + 1, HL - 1), az = clamp(b.z + Z + X * g, -HW + 1, HW - 1);
          const sc = laneSafety(m, p.team, b.x, b.z, ax, az, 17) - Math.abs(w) * 0.8;
          if (sc > bs) (bs = sc), (tx = ax), (tz = az);
        }
        D = hyp(tx - b.x, tz - b.z) || 1;
      }
      const v = roll(D, va) * (head ? 0.75 : 1);
      vx = ((tx - b.x) / D) * v; vz = ((tz - b.z) / D) * v; vy = head ? 1.5 : 0;
    }
  }
  // 誤差
  const back = Math.abs(angDiff(atan2(vz, vx), p.face)) > 1.9 ? 1.35 : 1;
  const e = m.rng.gauss() * (0.018 + (1 - pas) * 0.055) * err * pressed * back * m.wx.err * (head ? 1.8 : 1) * (kind === 'long' ? 0.8 : 1);
  const s = 1 + m.rng.gauss() * (0.02 + (1 - pas) * 0.05) * err;
  const ca = cos(e), sa = sin(e);
  if (!r) p.face = atan2(vz, vx);
  m.release(p, (vx * ca - vz * sa) * s, vy, (vx * sa + vz * ca) * s);
  st.passes++;
  if (!q) st.passOk += 0;
  m.pass = { from: p.id, to, team: p.team, kind, x: tx, z: tz, t: 0 };
  if (q && m.teams[p.team].human) { m.setCur(p.team, q.id); m.ctrl[p.team].swCool = 0.35; }
  m.events.push({ type: 'kick', power: thr ? 0 : kind === 'long' ? 0.7 : 0.4 });
}

function shot(m: Match, p: Player, k: Kick, head: boolean, pk: boolean, fk: boolean) {
  const b = m.ball, d = m.dir[p.team], gx = HL * d;
  const D = hyp(gx - b.x, b.z), a = m.attr(p, 'sht');
  const human = m.teams[p.team].human, err = human ? 0.8 : m.teams[p.team].skill.err;
  if (D > 46 && !pk) { k.kind = 'clear'; m.release(p, d * 24, 9, k.dz * 9); m.events.push({ type: 'kick', power: 0.9 }); return; }
  const volley = !head && b.y > 0.35, mod = head ? 0 : k.mod ?? 0, loop = mod === 1, curl = mod === 2;
  if (mod === 3) k.c = Math.max(k.c, 0.6); else if (curl) k.c = clamp(k.c, 0.4, 0.7);
  const v = (curl ? 0.94 : 1) * (head ? 14 + 5 * k.c + 3 * a : (mod === 3 ? 4 : 0) + (pk ? 21 : 20) + 11 * k.c + 6 * a + (volley ? 2 : 0) + (k.air === 'dhead' ? 3 : k.air === 'over' ? -3 : 0));
  let aim = k.aimZ;
  if (aim === undefined) {
    // スティックを上下に倒していない時は、GKから遠い側へ
    const g = m.p[m.teams[1 - p.team].gk];
    aim = (g.z > 0.15 ? -1 : g.z < -0.15 ? 1 : b.z > 0 ? -1 : 1) * (1.9 + a * 0.9 + (curl ? 0.45 : 0));
  }
  aim = clamp(aim, -3.35, 3.35);
  const facing = Math.abs(angDiff(atan2(-b.z, gx - b.x), p.face));
  const sg = pk ? 0.22 + (1 - a) * 0.35 + Math.max(0, k.c - 0.75) * 1.6
    : (0.3 + (1 - a) * 1.05) * (D / 17) * (0.75 + 0.75 * k.c) * (1 + (fk ? 0 : m.pressure(p)) * 0.7) * (facing > 1.2 && !head ? 1.5 : 1) * (volley ? 1.2 : 1) * (head ? 1.15 : 1) + (k.air ? /* 浮き球に合わせるのは、近くても散りやすい */ { volley: 1.15, dhead: 0.55, over: 2.8 }[k.air] : 0);
  const wide = curl ? 0.75 : mod === 3 ? 2 : 1; // 巻くと正確に、強く打つと散る
  const z = aim + m.rng.gauss() * sg * wide * err;
  let y = head ? 0.5 + m.rng.next() * 1.4 : 0.12 + 2.15 * pow(k.c, 1.5) * (fk ? 1.05 : 1);
  y = Math.max(0.05, y + m.rng.gauss() * sg * (k.air ? 0.6 : 0.38) * err);
  if (loop) y = clamp(1.5 + m.rng.gauss() * sg * 0.5 * err, 0.6, 3.4); // GKの頭を越して落とす
  else if (mod === 3 && !fk) y *= 0.8;
  if (fk && y < 1.2) y = 1.2 + m.rng.next() * 0.8;
  if (pk) y = Math.min(y, GOAL_H + 0.7);
  const T = loop ? clamp(D / 14, 0.95, 2.1) : (D / v) * (fk ? 1.25 : 1);
  // カーブ：ファーへ巻く
  const cv = head || pk || loop ? 0 : (curl ? 2.6 : 1) * (fk ? 9 : 4.5) * (0.4 + 0.6 * a) * Math.sign(z - b.z || 1) * (Math.abs(b.z) > 4 || fk ? 1 : 0.4);
  const X = gx - b.x, Z = z - b.z;
  const vx = X / T, vz = Z / T - (cv * T) / 2;
  const vy = (y - b.y + 0.5 * 12.5 * T * T) / T;
  p.face = atan2(vz, vx);
  m.release(p, vx, vy, vz);
  b.az = cv; b.shotBy = p.id;
  m.pass = null;
  m.teams[p.team].stats.shots++; m.stat(p).shot++;
  const g = m.p[m.teams[1 - p.team].gk];
  g.react = -1;
  if (pk) g.think = -9; // PKはGKの読みを別に決める
  m.events.push({ type: 'kick', power: 1 });
}

/** 必殺シュート。種類ごとに軌道が違う：1 高めへ一直線、2 落ちる球、3 低い弾丸、4 大きく曲がる球 */
function superShot(m: Match, p: Player, k: Kick) {
  const b = m.ball, d = m.dir[p.team], gx = HL * d, D = hyp(gx - b.x, b.z), a = m.attr(p, 'sht'), mv = k.sup!;
  const err = m.teams[p.team].human ? 0.8 : m.teams[p.team].skill.err, sg = (0.16 + (1 - a) * 0.3) * (0.6 + D / 40) * err;
  const z = clamp((k.aimZ ?? 0) * 3 + m.rng.gauss() * sg, -4.2, 4.2), y = Math.max(0.1, [1.95, 0.9, 0.3, 1.5][mv - 1] + m.rng.gauss() * sg * 0.5);
  const v = 33 + 6 * a, T = (D / v) * [1, 1.2, 0.95, 1.2][mv - 1], cv = mv === 4 ? 30 * Math.sign(z - b.z || 1) : 0;
  const vx = (gx - b.x) / T, vz = (z - b.z) / T - (cv * T) / 2, vy = (y - b.y + 0.5 * GRAV * T * T) / T;
  p.face = atan2(vz, vx);
  m.release(p, vx, vy, vz);
  b.az = cv; b.shotBy = p.id; b.sup = mv;
  m.pass = null;
  m.teams[p.team].stats.shots++; m.stat(p).shot++;
  m.p[m.teams[1 - p.team].gk].react = -1;
  m.events.push({ type: 'kick', power: 1 });
}

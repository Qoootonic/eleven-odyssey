import { describe, expect, it } from 'vitest';
import { TEAMS } from '../src/data/teams/index.ts';
import { NetGame, type NetTie } from '../src/net/game.ts';
import { Lockstep, pack, unpack } from '../src/net/lockstep.ts';
import { atan2, cos, exp, pow, sin } from '../src/sim/dmath.ts';
import { DT } from '../src/sim/const.ts';
import { emptyPad, type Pad } from '../src/sim/types.ts';
import { Rng } from '../src/sim/util.ts';

describe('端末によらない計算', () => {
  it('三角関数などが標準の計算とほぼ同じ答えになる', () => {
    const r = new Rng(3);
    for (let i = 0; i < 20000; i++) {
      const x = r.range(-40, 40), y = r.range(-40, 40), a = r.range(0, 3), b = r.range(0.5, 2);
      for (const [p, q] of [[sin(x), Math.sin(x)], [cos(x), Math.cos(x)], [atan2(y, x), Math.atan2(y, x)], [pow(a, b), a ** b]]) expect(Math.abs(p - q)).toBeLessThan(1e-13);
      expect(Math.abs(exp(x / 4) / Math.exp(x / 4) - 1)).toBeLessThan(1e-13);
    }
    for (const [y, x] of [[0, 0], [0, -1], [1, 0], [-1, 0], [0, 1], [1, 1], [-1, -1]]) expect(atan2(y, x)).toBeCloseTo(Math.atan2(y, x), 14);
    expect(pow(0, 1.5)).toBe(0);
  });
  it('試合の計算に、端末で答えが変わる関数を使っていない', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    for (const f of [...readdirSync('src/sim').map((n) => `src/sim/${n}`), 'src/modes/pk.ts', 'src/net/game.ts']) {
      const s = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').replace('Math.random() * 2 ** 32', '');
      expect(s.match(/Math\.(sin|cos|tan|a?tan2?|asin|acos|exp|log\w*|pow|hypot|cbrt|random)\b|\*\*/g), f).toBeNull();
    }
  });
});

/** 決まった乱数で動き回り、ときどきボタンを押す人 */
function bot(seed: number) {
  const r = new Rng(seed); let p = emptyPad(), t = 0;
  return (): Pad => {
    if (t-- <= 0) { t = 5 + r.next() * 30; const a = r.next() * 6.28, b = r.next(); p = { ...emptyPad(), mx: Math.cos(a), mz: Math.sin(a), dash: r.next() < 0.5, pass: b < 0.2, shoot: b > 0.2 && b < 0.4, through: b > 0.4 && b < 0.5, long: b > 0.5 && b < 0.6 }; if (b > 0.9) { p.head = true; p.power = 0.4; } }
    return p;
  };
}
interface Line { lat: number; jit: number; loss: number; dup?: number }
/** 2台と、遅れたり消えたりする回線を模した場 */
function pair(line: Line, tie: NetTie = 'draw', half = 0.25) {
  const o = { teams: [TEAMS[0], TEAMS[5]] as [typeof TEAMS[0], typeof TEAMS[0]], halfMinutes: half, humans: [true, true] as [boolean, boolean], seed: 77, special: true };
  const g = [0, 1].map((i) => new NetGame(i as 0 | 1, 1, o, tie)), net = new Rng(9), wire: { at: number; to: number; u: Uint8Array }[] = [], bots = [bot(1), bot(2)];
  const acc = [0, 0], start = [0, 90], stall = [0, 0]; let now = 1000, cut = false;
  g[0].sendSnap = (f, s) => setSnap.push({ at: now + 200, f, s });
  const setSnap: { at: number; f: number; s: string }[] = [], hashes: Map<number, number>[] = [new Map(), new Map()];
  const tick = (ms: number) => {
    now += ms;
    for (let k = wire.length - 1; k >= 0; k--) if (wire[k].at <= now) { const w = wire.splice(k, 1)[0]; g[w.to].ls.recv(w.u, now); }
    for (let k = setSnap.length - 1; k >= 0; k--) if (setSnap[k].at <= now) { const q = setSnap.splice(k, 1)[0]; g[1].gotSnap(q.f, q.s); }
    g.forEach((q, i) => {
      if (now < 1000 + start[i]) return;
      acc[i] = Math.min(0.1, acc[i] + (ms / 1000) * q.ls.rate());
      while (acc[i] >= DT) {
        q.ls.sample(bots[i]);
        if (!q.canStep()) { stall[i]++; acc[i] = Math.min(acc[i], DT); break; }
        acc[i] -= DT; q.step(); q.match.events.length = 0;
        if (q.ls.frame % 20 === 0) hashes[i].set(q.ls.frame, q.hash());
      }
      q.ls.tune(16, ms / 1000);
      if (!cut && net.next() >= line.loss) wire.push({ at: now + line.lat + net.next() * line.jit, to: 1 - i, u: q.ls.packet(now) });
    });
  };
  const same = () => { let n = 0; for (const [f, h] of hashes[0]) if (hashes[1].has(f)) { expect(hashes[1].get(f), `${f}コマ目`).toBe(h); n++; } return n; };
  return { g, tick, same, stall, hashes, run: (ms: number, dt = 16) => { for (let t = 0; t < ms; t += dt) tick(dt); }, cut: (v: boolean) => { cut = v; } };
}
const next = (p: ReturnType<typeof pair>) => p.g.forEach((q) => { if (q.waiting && !q.ready[q.ls.me]) q.ls.command({ k: 'ready' }); });

describe('オンライン対戦', () => {
  it('操作を小さくまとめて元に戻せる', () => {
    const p = { ...emptyPad(), mx: -0.71, mz: 1, dash: true, head: true, power: 0.35 };
    expect(unpack(pack(p))).toEqual({ ...p });
    expect(unpack(pack({ ...emptyPad(), long: true, mod: 3 }))).toMatchObject({ long: true, mod: 3 });
    expect(unpack(pack({ ...emptyPad(), sup: true, dash: true }))).toMatchObject({ sup: true, dash: true }); expect(unpack(pack({ ...emptyPad(), power: 1 })).sup).toBeUndefined();
    expect(unpack(pack(emptyPad()))).toEqual({ ...emptyPad(), head: false });
  });
  it('遅れや取りこぼしのある回線でも、2台の試合が最後まで同じ', () => {
    const p = pair({ lat: 45, jit: 40, loss: 0.08 });
    for (let i = 0; i < 160 && !(p.g[0].over && p.g[1].over); i++) { p.run(500); next(p); }
    expect(p.g.map((q) => q.over)).toEqual([true, true]);
    expect(p.same()).toBeGreaterThan(80);
    expect(p.g[0].resyncs).toBe(0);
    expect(p.g[0].match.teams.map((t) => t.stats)).toEqual(p.g[1].match.teams.map((t) => t.stats));
  });
  it('普通の回線では、ほとんど止まらない', () => {
    const p = pair({ lat: 30, jit: 10, loss: 0.01 }, 'draw', 3);
    p.run(8000); p.stall[0] = p.stall[1] = 0; p.run(20000);
    expect(Math.max(...p.stall)).toBeLessThan(12);
    expect(p.g[0].ls.delay).toBeLessThanOrEqual(6);
    expect(Math.abs(p.g[0].ls.frame - p.g[1].ls.frame)).toBeLessThan(5);
    expect(p.g[0].ls.frame).toBeGreaterThan(27 * 60);
  });
  it('一時停止、作戦、交代が両方の同じ時点で反映される', () => {
    const p = pair({ lat: 60, jit: 20, loss: 0.05 }, 'draw', 3), [a, b] = p.g;
    p.run(6000); b.ls.command({ k: 'busy', v: true }); p.run(500);
    expect([a.paused, b.paused]).toEqual([true, true]);
    const tick = a.match.tick; p.run(1000); expect(a.match.tick).toBe(tick); expect(b.match.tick).toBe(tick);
    const t = b.match.teams[1], no = t.bench.find((q) => q.pos !== 'GK')!.no;
    b.ls.command({ k: 'tac', x: { mind: 1, line: 9 } }); b.ls.command({ k: 'form', f: '4-3-3' }); b.ls.command({ k: 'sub', out: 21, in: no });
    b.ls.command({ k: 'sub', out: 3, in: no }); b.ls.command({ k: 'swap', a: 2, b: 15 }); b.ls.command({ k: 'form', f: 'constructor' }); // できない指示は無視する
    p.run(500);
    for (const g of p.g) { expect(g.match.teams[1].tactics.mind).toBe(1); expect(g.match.teams[1].tactics.line).not.toBe(9); expect(g.match.teams[1].formation).toBe('4-3-3'); expect(g.match.teams[1].pending).toEqual([{ out: 21, in: no }]); expect(g.match.teams[0].pending).toEqual([]); }
    b.ls.command({ k: 'busy', v: false }); p.run(3000);
    expect(a.match.tick).toBeGreaterThan(tick + 100); p.same();
  });
  it('一時停止したままでも1分で再開する', () => {
    const p = pair({ lat: 20, jit: 0, loss: 0 }, 'draw', 3);
    p.run(4000); p.g[0].ls.command({ k: 'busy', v: true }); p.run(1000); expect(p.g[1].paused).toBe(true);
    p.run(61000); expect(p.g.map((g) => g.paused)).toEqual([false, false]); p.same();
  });
  it('数秒とぎれても、つながれば続きから同じ試合になる', () => {
    const p = pair({ lat: 40, jit: 10, loss: 0 }, 'draw', 3);
    p.run(8000); const f = p.g[0].ls.frame; p.cut(true); p.run(5000);
    expect(p.g[0].ls.frame).toBeLessThan(f + 40);
    p.cut(false); p.run(5000);
    expect(p.g[0].ls.frame).toBeGreaterThan(f + 200); p.same(); expect(p.g[0].resyncs).toBe(0);
  });
  it('万一ずれても、気づいて元にそろえる', () => {
    const p = pair({ lat: 40, jit: 20, loss: 0.03 }, 'draw', 3);
    p.run(8000); p.g[1].match.ball.x += 3; p.run(4000);
    expect(p.g[0].resyncs).toBe(1); expect(p.g[1].resyncs).toBe(1);
    p.hashes.forEach((h) => h.clear()); p.run(4000); expect(p.same()).toBeGreaterThan(5);
    expect(p.g[0].resyncs).toBe(1);
  });
  it('同点ならPK戦まで同じ結果になる', () => {
    const p = pair({ lat: 40, jit: 20, loss: 0.03 }, 'pk');
    p.run(4000);
    for (const g of p.g) { g.match.half = 2; g.match.phase = 'fulltime'; for (const t of g.match.teams) t.stats.goals = 1; }
    p.hashes.forEach((h) => h.clear());
    for (let i = 0; i < 400 && !(p.g[0].over && p.g[1].over); i++) { p.run(500); next(p); }
    expect(p.g.map((q) => !!q.pk && q.over)).toEqual([true, true]);
    expect(p.g[0].pk!.results).toEqual(p.g[1].pk!.results); expect(p.g[0].pk!.winner).toBe(p.g[1].pk!.winner);
  });
  it('前の試合の通信や壊れた通信は受け取らない', () => {
    const a = new Lockstep(0, 1), old = new Lockstep(1, 2), b = new Lockstep(1, 1);
    old.sample(emptyPad); a.recv(old.packet(5), 5); expect(a.heard).toBe(0);
    b.sample(emptyPad); const u = b.packet(9); a.recv(u.subarray(0, 20), 9); expect(a.heard).toBe(0);
    a.recv(u, 9); expect(a.heard).toBe(9);
  });
});

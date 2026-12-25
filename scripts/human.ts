// 単純な操作ボットに人の側を操作させて、操作系と難しさを確かめる: node scripts/human.ts 8
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { TEAMS } from '../src/data/teams/index.ts';
import { HL } from '../src/sim/const.ts';
import { Match } from '../src/sim/match.ts';
import { emptyPad, type Btn, type Pad } from '../src/sim/types.ts';

function play(seed: number) {
  const m = new Match({ teams: [TEAMS[0], TEAMS[1 + (seed % 2)]], halfMinutes: 5, humans: [true, false], seed, skill: 'normal' });
  let hold: { b: Btn; n: number } | null = null, cool = 0, stuck = 0, worst = 0, lx = 0, lz = 0;
  for (let i = 0; i < 60 * 60 * 14 && m.phase !== 'fulltime'; i++) {
    const p = m.p[m.ctrl[0].cur], b = m.ball, d = m.dir[0], pad: Pad = emptyPad();
    const own = m.owner(), mine = own ? own.team === 0 : m.poss === 0;
    cool--;
    let press: [Btn, number] | null = null;
    if (mine) {
      const dx = HL * d - p.x, dz = -p.z, D = Math.hypot(dx, dz);
      pad.mx = dx / D; pad.mz = dz / D; pad.dash = m.pressure(p) < 0.3;
      if (m.phase === 'ready' && m.phaseT > 0.6) press = [m.restart!.type === 'penalty' ? 'shoot' : m.restart!.type === 'corner' ? 'long' : 'pass', 10];
      else if (own === p && D < 21) press = ['shoot', 20];
      else if (own === p && m.pressure(p) > 0.35) press = [m.rng.next() < 0.3 ? 'through' : 'pass', 6];
    } else {
      const dx = b.x - d * 1 - p.x, dz = b.z - p.z, D = Math.hypot(dx, dz) || 1;
      pad.mx = dx / D; pad.mz = dz / D; pad.dash = D > 3; pad.long = D < 7;
    }
    if (hold) { pad[hold.b] = true; if (--hold.n <= 0) { hold = null; cool = 25; } }
    else if (press && cool <= 0) { hold = { b: press[0], n: press[1] }; }
    m.step([pad, null]);
    if (m.phase === 'halftime') m.startSecondHalf();
    // 誰も触れないまま止まっていないか
    stuck = m.phase === 'play' && Math.hypot(b.x - lx, b.z - lz) < 0.02 ? stuck + 1 : 0; worst = Math.max(worst, stuck); lx = b.x; lz = b.z;
    m.events.length = 0;
  }
  const s = m.teams.map((t) => t.stats);
  return `${s[0].goals}-${s[1].goals} シュート${s[0].shots}-${s[1].shots} 支配${Math.round((s[0].poss / (s[0].poss + s[1].poss)) * 100)}% パス${s[0].passOk}/${s[0].passes} 最長停止${(worst / 60).toFixed(1)}秒 ${m.phase}`;
}
if (isMainThread) {
  const n = +(process.argv[2] ?? 8), w = Math.min(n, availableParallelism());
  await Promise.all(Array.from({ length: w }, (_, k) => new Promise((ok, ng) => new Worker(new URL(import.meta.url), { workerData: { k, w, n } }).on('message', (l: string[]) => { console.log(l.join('\n')); ok(0); }).on('error', ng))));
} else {
  const { k, w, n } = workerData as { k: number; w: number; n: number }, l: string[] = [];
  for (let i = k; i < n; i += w) l.push(play(i + 1));
  parentPort!.postMessage(l);
}

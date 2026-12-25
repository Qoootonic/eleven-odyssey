// 戦術の違いが試合に出るかを、CPU同士の試合で比べる: node scripts/tactics.ts 24 [ふつう,攻撃的]
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { TEAMS } from '../src/data/teams/index.ts';
import { Match } from '../src/sim/match.ts';
import { DEFAULT_TACTICS, type Tactics } from '../src/sim/types.ts';

const CASES: [string, Partial<Tactics>][] = [['ふつう', {}], ['攻撃的', { mind: 1 }], ['守備的', { mind: -1 }], ['ライン高', { line: 1 }], ['ライン低', { line: -1 }], ['プレス強', { press: 1 }], ['プレス弱', { press: -1 }], ['サイド', { style: 'side' }], ['中央', { style: 'center' }], ['速攻', { style: 'counter' }]];
const FORMS = ['4-3-3', '4-2-3-1', '3-4-2-1', '4-1-4-1', '3-5-2', '5-3-2', '5-4-1'];
interface R { k: number; gf: number; ga: number; sf: number; sa: number; poss: number; x: number; w: number; dead: number }
function play(k: number, seed: number): R {
  const base = { ...TEAMS[1], tactics: DEFAULT_TACTICS };
  const m = new Match({ teams: [{ ...base }, { ...base }], halfMinutes: 5, humans: [false, false], seed });
  if (k < CASES.length) Object.assign(m.teams[0].tactics, CASES[k][1]); else m.setFormation(0, FORMS[k - CASES.length]);
  let n = 0, x = 0, w = 0;
  for (let i = 0; i < 60 * 60 * 14 && m.phase !== 'fulltime'; i++) {
    m.step([null, null]); m.events.length = 0;
    if (m.phase === 'halftime') m.startSecondHalf();
    if (i % 30 === 0 && m.phase === 'play') { n++; for (const p of m.p) if (!p.team && !m.isGK(p) && !p.off) x += (p.x * m.dir[0]) / 10; if (m.poss === 0) w += Math.abs(m.ball.z); }
  }
  const [a, b] = m.teams.map((t) => t.stats);
  return { k, gf: a.goals, ga: b.goals, sf: a.shots, sa: b.shots, poss: a.poss / (a.poss + b.poss), x: x / n, w: w / n / (a.poss / (a.poss + b.poss)), dead: +(m.phase !== 'fulltime') };
}
if (isMainThread) {
  const names = [...CASES.map((c) => c[0]), ...FORMS], only = process.argv[3]?.split(',');
  const use = names.map((_, i) => i).filter((i) => !only || only.includes(names[i]));
  const n = +(process.argv[2] ?? 24), w = availableParallelism(), all: R[] = [];
  await Promise.all(Array.from({ length: w }, (_, k) => new Promise((ok, ng) => new Worker(new URL(import.meta.url), { workerData: { k, w, n, use } }).on('message', (l: R[]) => { all.push(...l); ok(0); }).on('error', ng))));
  use.forEach((k) => {
    const name = names[k];
    const l = all.filter((r) => r.k === k), a = (f: (r: R) => number) => l.reduce((s, r) => s + f(r), 0) / l.length;
    console.log(`${name.padEnd(8, '　')} 得点${a((r) => r.gf).toFixed(2)} 失点${a((r) => r.ga).toFixed(2)} シュート${a((r) => r.sf).toFixed(1)}-${a((r) => r.sa).toFixed(1)} 支配${(a((r) => r.poss) * 100).toFixed(0)}% 平均の高さ${a((r) => r.x).toFixed(1)}m 攻めの幅${a((r) => r.w).toFixed(1)}m 未終了${a((r) => r.dead)}`);
  });
} else {
  const { k, w, n, use } = workerData as { k: number; w: number; n: number; use: number[] }, l: R[] = [], tot = use.length;
  for (let i = k; i < n * tot; i += w) l.push(play(use[i % tot], Math.floor(i / tot) + 1));
  parentPort!.postMessage(l);
}

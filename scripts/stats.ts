// CPU同士の試合を画面なしで並列に回して、数字のバランスを見る: npm run stats -- 20 normal
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { TEAMS } from '../src/data/teams/index.ts';
import { Match } from '../src/sim/match.ts';

type Skill = 'easy' | 'normal' | 'hard';
interface Res { score: string; done: boolean; ticks: number; n: Record<string, number> }

function play(i: number, skill: Skill): Res {
  const m = new Match({ teams: [TEAMS[i % 3], TEAMS[(i + 1) % 3]], halfMinutes: 5, humans: [false, false], seed: i * 77 + 5, skill, special: process.argv.includes('super'), weather: (['sunny', 'rain', 'snow'] as const).find((w) => process.argv.includes(w)) });
  const n: Record<string, number> = {};
  const add = (k: string, v = 1) => { n[k] = (n[k] ?? 0) + v; };
  let ticks = 0;
  while (m.phase !== 'fulltime' && ticks < 60 * 60 * 15) {
    m.step([null, null]); ticks++;
    if (m.phase === 'halftime') m.nextHalf();
    for (const e of m.events) if (e.type === 'restart') add(`再開:${e.kind}`); else if (e.type === 'post' || e.type === 'sub' || e.type === 'super') add(e.type);
    m.events.length = 0;
  }
  for (const t of m.teams) for (const [k, v] of Object.entries(t.stats)) add(k, v);
  return { score: m.teams.map((t) => t.stats.goals).join('-'), done: m.phase === 'fulltime', ticks, n };
}

if (isMainThread) {
  const n = +(process.argv[2] ?? 20), skill = (process.argv[3] ?? 'normal') as Skill;
  const w = Math.min(n, Math.max(1, availableParallelism()));
  const t0 = performance.now();
  const all = (await Promise.all(Array.from({ length: w }, (_, k) => new Promise<Res[]>((ok, ng) => {
    new Worker(new URL(import.meta.url), { argv: process.argv.slice(2), workerData: { k, w, n, skill } }).on('message', ok).on('error', ng);
  })))).flat();
  const sum: Record<string, number> = {};
  for (const r of all) for (const [k, v] of Object.entries(r.n)) sum[k] = (sum[k] ?? 0) + v;
  console.log(`${skill} ${n}試合・1試合あたり（両チーム合計）`, Object.entries(sum).map(([k, v]) => `${k}=${(v / n).toFixed(2)}`).join(' '));
  console.log(all.map((r) => r.score).join(' '), '| パス成功率', (sum.passOk / sum.passes).toFixed(2), '| 未終了', all.filter((r) => !r.done).length, '|', ((performance.now() - t0) / 1000).toFixed(1), '秒');
} else {
  const { k, w, n, skill } = workerData as { k: number; w: number; n: number; skill: Skill };
  const out: Res[] = [];
  for (let i = k; i < n; i += w) out.push(play(i, skill));
  parentPort!.postMessage(out);
}

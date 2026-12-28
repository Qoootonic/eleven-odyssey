import { expect, it, vi } from 'vitest';
vi.hoisted(() => {
  const g: unknown = new Proxy(() => {}, { get: (_, k) => (k === 'getImageData' || k === 'createImageData' ? (...a: number[]) => ({ data: new Uint8ClampedArray(a[a.length - 2] * a[a.length - 1] * 4) }) : k === Symbol.toPrimitive ? () => 0 : g), apply: () => g, set: () => true });
  const el = () => ({ width: 1, height: 1, style: {}, getContext: () => g, addEventListener: () => {} });
  Object.assign(globalThis, { document: { createElement: el, createElementNS: el, addEventListener: () => {} } });
});
import * as THREE from 'three';
import { teamOf } from '../src/data/teams/index.ts';
import { HUMAN } from '../src/render/human.data.ts';
import { BALL_R, PlayersView } from '../src/render/players.ts';
import { Match } from '../src/sim/match.ts';

/** 描いている骨の、今の場所（human.ts の骨データを読む） */
function joint(v: PlayersView, i: number, name: string) {
  const body = (v as unknown as { body: { data: THREE.DataTexture; at: Record<string, THREE.Vector3> } }).body, { data, width } = body.data.image as { data: Float32Array; width: number };
  const k = (i * width + (HUMAN.bones as readonly string[]).indexOf(name) * 3) * 4, a = body.at[name];
  return new THREE.Vector3(...([0, 1, 2].map((r) => data[k + r * 4] * a.x + data[k + r * 4 + 1] * a.y + data[k + r * 4 + 2] * a.z + data[k + r * 4 + 3]) as [number, number, number]));
}

it('蹴る瞬間に足が球へ届き、靴が地面に沈まず、体が急に飛ばない', () => {
  const m = new Match({ teams: [teamOf('norway'), teamOf('japan')], halfMinutes: 3, humans: [false, false], seed: 5 }), v = new PlayersView();
  const gaps: number[] = [], hip = new Map<number, THREE.Vector3>(), jumps: number[] = []; let low = 9, was = new THREE.Vector3(), t = 0;
  for (let f = 0; f < 5000; f++) {
    const ev = m.ball.kickId;
    m.step([null, null]); m.events.length = 0; t += 1 / 60; v.update(m, 1, 1 / 60, t);
    const b = m.ball, now = new THREE.Vector3(b.x, b.y + BALL_R, b.z).add(v.off), k = m.p[b.lastTouch];
    if (b.kickId !== ev && k?.st === 'kick' && b.y < 0.6 && !m.isGK(k)) gaps.push(Math.min(...[0, 1].map((j) => { const q = joint(v, k.id, `foot${j}`); return Math.min(q.distanceTo(was), q.distanceTo(now)) - BALL_R; })));
    was = now;
    for (const p of m.p) {
      if (p.off) continue;
      const q = joint(v, p.id, 'pelvis').sub(new THREE.Vector3(p.x, 0, p.z)), o = hip.get(p.id);
      if (o && m.phase === 'play' && p.st !== 'dive' && p.st !== 'dhead') jumps.push(q.distanceTo(o));
      hip.set(p.id, q);
      if (p.st === 'run' || p.st === 'kick' || p.st === 'slide') for (const j of [0, 1]) low = Math.min(low, joint(v, p.id, `foot${j}`).y);
    }
  }
  gaps.sort((a, b) => a - b);
  if (process.env.SHOW) console.log(gaps.length, gaps.at(-1), low, Math.max(...jumps));
  expect(gaps.length).toBeGreaterThan(20);
  expect(gaps[Math.floor(gaps.length * 0.9)]).toBeLessThan(0.36); // 足首から球の表面まで。足の長さと同じくらい
  expect(low).toBeGreaterThan(0.02); expect(Math.max(...jumps)).toBeLessThan(0.3);
}, 60000);

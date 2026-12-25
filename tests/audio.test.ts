import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BasicMIDI } from 'spessasynth_core';
import { TEAMS } from '../src/data/teams/index.ts';
import { RATE, renderSong } from '../src/audio/render.ts';
import { SFX, synth } from '../src/audio/sfx.ts';
import { line } from '../src/audio/voice.ts';
import { CLIPS } from '../src/audio/voice.clips.ts';
import type { MatchEvent } from '../src/sim/types.ts';
import { Match } from '../src/sim/match.ts';

const file = (f: string) => { const b = readFileSync(`src/audio/assets/${f}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
const no = async () => {};
describe('BGM', () => {
  for (const s of ['menu', 'ready', 'match', 'half', 'win', 'lose', 'result']) it(`${s} が途切れなく鳴り、繰り返しのつなぎ目が目立たない`, async () => {
    const midi = file(`${s}.mid`), [l, r] = await renderSong(midi, file('odyssey.sf3'), no);
    expect(l.length / RATE).toBeCloseTo(BasicMIDI.fromArrayBuffer(midi).duration, 2);
    let peak = 0;
    for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
    expect(peak).toBeGreaterThan(0.8); expect(peak).toBeLessThanOrEqual(0.9);
    for (let i = 0; i + RATE * 2 <= l.length; i += RATE * 2) { let q = 0; for (let j = i; j < i + RATE * 2; j++) q += l[j] ** 2; expect(Math.sqrt(q / RATE / 2)).toBeGreaterThan(0.02); }
    expect(Math.abs(l[0] - l[l.length - 1])).toBeLessThan(0.06);
  });
  it('サウンドフォントでないファイルは失敗として分かる', async () => { await expect(renderSong(file('menu.mid'), new Uint8Array(500).buffer, no)).rejects.toThrow(); });
});
describe('効果音', () => {
  it('どれも鳴り、割れるほど大きくない', () => {
    for (const n of SFX) for (const c of synth(n, 22050)) { const p = c.reduce((a, v) => Math.max(a, Math.abs(v)), 0); expect(Number.isFinite(p), n).toBe(true); expect(p, n).toBeGreaterThan(0.1); expect(p, n).toBeLessThan(1.6); }
  });
  it('ボールの音は、低音の出ないスマホのスピーカーでも残る', () => {
    for (const n of ['kick', 'shot', 'trap', 'bounce', 'net', 'save', 'fanfare'] as const) {
      const [x] = synth(n, 44100), k = 1 / (1 + (2 * Math.PI * 350) / 44100); let y = 0, z = 0, px = 0, py = 0, hi = 0, all = 0;
      for (const v of x) { y = k * (y + v - px); z = k * (z + y - py); px = v; py = y; hi += z * z; all += v * v; } // 350Hzより下を2段で削る
      expect(hi / all, n).toBeGreaterThan(0.12);
    }
  });
});
describe('実況', () => {
  it('得点の状況に合った言葉になり、選手名は話さない', () => {
    const m = new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 5, humans: [true, false], seed: 1 }), g = m.teams[0].stats, o = m.teams[1].stats;
    const say = () => line({ type: 'goal', team: 0, name: '選手名', own: false }, m)![0];
    g.goals = 1; expect(say()[0]).toMatch(/^goal/); expect(say()).toContain('first'); expect(say()).toContain(`t:${TEAMS[0].id}`);
    o.goals = 1; expect(say()).toContain('equal'); g.goals = 2; expect(say()).toContain('lead'); g.goals = 3; expect(say()).toContain('more'); o.goals = 5; expect(say()).toContain('back');
    expect(line({ type: 'whistle', kind: 'full' }, m)![0]).toEqual(['full', `t:${TEAMS[1].id}`, 'win']);
  });
  it('どの出来事の言葉も、録音がそろっている', () => {
    const m = new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 5, humans: [true, false], seed: 1 }), t = 0 as const, name = '';
    const ev: MatchEvent[] = [{ type: 'super', move: 1, name, team: t } as MatchEvent, { type: 'post' }, { type: 'save', name }, { type: 'kick', power: 1 }, { type: 'card', color: 'red', team: t, name } as MatchEvent, { type: 'card', color: 'yellow', team: t, name } as MatchEvent, { type: 'foul', team: t, name }, { type: 'offside', team: t, name },
      ...(['throwin', 'goalkick', 'corner', 'freekick', 'penalty'] as const).map((kind) => ({ type: 'restart', kind, team: t }) as MatchEvent), { type: 'sub', team: t, out: '', in: '' }, ...[1, 5, 14].map((min) => ({ type: 'added', min }) as MatchEvent), { type: 'whistle', kind: 'half' }, { type: 'whistle', kind: 'full' }, { type: 'goal', team: t, name, own: true }];
    for (const e of ev) for (let i = 0; i < 20; i++) { const l = line(e, m)!; expect(l, JSON.stringify(e)).not.toBeNull(); for (const k of l[0]) expect(CLIPS, k).toHaveProperty([k]); }
    for (const q of TEAMS) expect(CLIPS).toHaveProperty([`t:${q.id}`]);
  });
});

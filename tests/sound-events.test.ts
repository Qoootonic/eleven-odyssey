import { expect, it, vi } from 'vitest';
vi.hoisted(() => { Object.assign(globalThis, { addEventListener: () => {}, document: { addEventListener: () => {} } }); });
vi.mock('../src/audio/voice.ts', () => ({ announce: () => {}, hush: () => {}, prepare: () => {}, line: () => null }));
import { sound } from '../src/audio/audio.ts';
import { TEAMS } from '../src/data/teams/index.ts';
import { Match } from '../src/sim/match.ts';
import type { MatchEvent } from '../src/sim/types.ts';

it('笛や歓声が、必要な場面で必ず鳴る', () => {
  const m = new Match({ teams: [TEAMS[0], TEAMS[1]], halfMinutes: 3, humans: [true, false], seed: 1 }), l: string[] = [];
  const spy = vi.spyOn(sound, 'play').mockImplementation((n) => { l.push(n); });
  const of = (e: MatchEvent, shot = -1) => { l.length = 0; m.ball.shotBy = shot; sound.event(e, m); return [...l]; };
  const re = (kind: 'kickoff' | 'throwin' | 'goalkick' | 'corner' | 'freekick' | 'penalty') => of({ type: 'restart', kind, team: 0 });
  expect(of({ type: 'whistle', kind: 'out' })).toEqual(['whistleShort']);
  expect(of({ type: 'whistle', kind: 'out' }, 9)).toEqual(['whistleShort', 'groan']);
  expect(of({ type: 'whistle', kind: 'foul' })).toEqual(['whistle']);
  expect(of({ type: 'whistle', kind: 'half' })).toEqual(['whistleLong']);
  expect(of({ type: 'whistle', kind: 'full' })).toEqual(['whistleEnd']);
  expect(re('kickoff')).toEqual(['whistleLong']); expect(re('penalty')).toEqual(['whistle']); expect(re('freekick')).toEqual(['whistle']);
  for (const k of ['throwin', 'goalkick', 'corner'] as const) expect(re(k)).toEqual([]); // ラインを割った時に吹いている
  expect(of({ type: 'card', color: 'red', team: 0, name: '' })).toEqual(['groan']);
  expect(of({ type: 'air', kind: 'volley', team: 0, name: '' })).toEqual(['cheer']);
  spy.mockRestore();
});

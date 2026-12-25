import { describe, expect, it } from 'vitest';
import { ALL } from '../src/data/teams/index.ts';
import { careerTeam, newCareer } from '../src/modes/career.ts';
import { HUMAN } from '../src/render/human.data.ts';
import { HINTS, lookOf } from '../src/render/looks.ts';
import { exportText, parse, save } from '../src/save.ts';
import { LOOKS } from '../src/ui/kit.ts';
import { teamOf } from '../src/data/teams/index.ts';

describe('選手の見た目', () => {
  it('肌と髪の色は、全員が用意した色の中にある', () => {
    for (const t of ALL) for (const p of t.players) { expect(LOOKS.skin[p.skin ?? 1], `${t.id} ${p.name}`).toBeTruthy(); expect(LOOKS.hair[p.hair ?? 0], `${t.id} ${p.name}`).toBeTruthy(); }
  });
  it('特徴を決めた選手は、実際にそのチームにいる', () => {
    for (const [id, l] of Object.entries(HINTS)) for (const no of Object.keys(l)) expect(teamOf(id).players.some((p) => p.no === +no), `${id} ${no}`).toBe(true);
  });
  it('同じ選手はいつも同じ見た目で、自分で作った分がいちばん優先される', () => {
    const a = lookOf('norway', 9, 0, 2, 12345), b = lookOf('norway', 9, 0, 2, 12345, { hair: 3 });
    expect(a).toEqual(lookOf('norway', 9, 0, 2, 12345)); expect(a.hair).toBe(4); expect(b.hair).toBe(3); expect(b.beard).toBe(a.beard);
    for (let s = 0; s < 400; s++) for (const skin of [0, 3]) { const l = lookOf('x', 1, skin, 0, s * 7919); expect(l.hair).toBeGreaterThanOrEqual(-1); expect(l.hair).toBeLessThanOrEqual(5); expect(Object.values(l).every((v) => typeof v === 'string' || Number.isFinite(v))).toBe(true); }
  });
  it('人体データの大きさと、面が指す点がそろっている', () => {
    const b = Buffer.from(HUMAN.data, 'base64'), at = HUMAN.n * (20 + 3 * HUMAN.morph.length);
    expect(b.length).toBe(at + HUMAN.tris * 6); expect(HUMAN.fine).toBeLessThan(HUMAN.tris); expect(HUMAN.morph.length).toBe(6);
    for (let i = 0; i < HUMAN.tris * 3; i++) if (b.readUInt16LE(at + i * 2) >= HUMAN.n) throw new Error('面の番号');
    for (let i = 0; i < HUMAN.n; i++) expect(b[HUMAN.n * 13 + i * 4] + b[HUMAN.n * 13 + i * 4 + 1] + b[HUMAN.n * 13 + i * 4 + 2] + b[HUMAN.n * 13 + i * 4 + 3]).toBe(255); // 骨の重みの合計
    for (let i = 0; i < HUMAN.n; i++) for (let k = 0; k < 4; k++) if (b[HUMAN.n * 9 + i * 4 + k] >= HUMAN.bones.length) throw new Error('骨の番号');
  });
  it('マイ選手の顔が保存でき、試合の選手に引き継がれ、おかしな値は断る', () => {
    save.career = newCareer({ name: '花', pos: 'FW', type: 'speed', country: 'japan', club: 'club0', no: 10, skin: 5, hair: 1, look: { hair: 5, beard: 'goatee', jaw: 1.2 }, half: 3, skill: 'easy' }, 1);
    const text = exportText(), s = parse(text), me = careerTeam(s.career!, teamOf('club0')).team.players.at(-1)!;
    expect(me.look).toEqual({ hair: 5, beard: 'goatee', jaw: 1.2 }); expect(me.from).toBe('japan');
    for (const look of [{ hair: 9 }, { beard: 'x' }, { jaw: 50 }, { nazo: 1 }, { hairCol: 'red;' }, 3]) { const d = JSON.parse(text); d.career.look = look; expect(() => parse(JSON.stringify(d)), JSON.stringify(look)).toThrow(); }
    save.career = null;
  });
});

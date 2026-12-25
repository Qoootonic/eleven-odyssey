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
    const t = teamOf('norway'), p = t.players.find((q) => q.no === 9)!, a = lookOf(t.id, p, t.players), b = lookOf(t.id, { ...p, look: { hair: 3 } }, t.players);
    expect(a).toEqual(lookOf(t.id, p, [...t.players])); expect(a.hair).toBe(4); expect(a.tall).toBe(195); expect(b.hair).toBe(3); expect(b.beard).toBe(a.beard);
  });
  it('どのチームも、髪型・ひげ・色がほとんど重ならず、身長と顔つきも1人ずつ違う', () => {
    for (const t of ALL) {
      const l = t.players.map((p) => ({ p, l: lookOf(t.id, p, t.players) })), kind = new Map<string, number>();
      for (const { p, l: q } of l) {
        const k = [q.hair, q.beard, p.skin, q.hairCol ?? p.hair].join(); kind.set(k, (kind.get(k) ?? 0) + 1);
        expect(q.hair).toBeGreaterThanOrEqual(-1); expect(q.hair).toBeLessThanOrEqual(12); expect(q.tall).toBeGreaterThan(155); expect(q.tall).toBeLessThan(206);
        expect(Object.values(q).every((v) => typeof v === 'string' || Number.isFinite(v))).toBe(true);
      }
      expect(Math.max(...kind.values()), t.id).toBeLessThanOrEqual(3);
      expect(new Set(l.map((x) => x.l.tall)).size, t.id).toBeGreaterThan(6);
      expect(new Set(l.map(({ l: q }) => [q.jaw, q.nose, q.eye, q.brow, q.lip, q.long, q.lean].map((v) => v.toFixed(2)).join())).size, t.id).toBe(l.length);
    }
  });
  it('人体データの大きさと、面が指す点がそろっている', () => {
    const b = Buffer.from(HUMAN.data, 'base64'), at = HUMAN.n * (20 + 3 * HUMAN.morph.length);
    expect(b.length).toBe(at + HUMAN.tris * 6); expect(HUMAN.fine).toBeLessThan(HUMAN.tris); expect(HUMAN.morph.length).toBe(9);
    for (let i = 0; i < HUMAN.tris * 3; i++) if (b.readUInt16LE(at + i * 2) >= HUMAN.n) throw new Error('面の番号');
    for (let i = 0; i < HUMAN.n; i++) expect(b[HUMAN.n * 13 + i * 4] + b[HUMAN.n * 13 + i * 4 + 1] + b[HUMAN.n * 13 + i * 4 + 2] + b[HUMAN.n * 13 + i * 4 + 3]).toBe(255); // 骨の重みの合計
    for (let i = 0; i < HUMAN.n; i++) for (let k = 0; k < 4; k++) if (b[HUMAN.n * 9 + i * 4 + k] >= HUMAN.bones.length) throw new Error('骨の番号');
  });
  it('マイ選手の顔が保存でき、試合の選手に引き継がれ、おかしな値は断る', () => {
    save.career = newCareer({ name: '花', pos: 'FW', type: 'speed', country: 'japan', club: 'club0', no: 10, skin: 5, hair: 1, look: { hair: 5, beard: 'goatee', jaw: 1.2 }, half: 3, skill: 'easy' }, 1);
    const text = exportText(), s = parse(text), me = careerTeam(s.career!, teamOf('club0')).team.players.at(-1)!;
    expect(me.look).toEqual({ hair: 5, beard: 'goatee', jaw: 1.2 }); expect(me.from).toBe('japan');
    for (const look of [{ hair: 13 }, { tall: 300 }, { beard: 'x' }, { jaw: 50 }, { nazo: 1 }, { hairCol: 'red;' }, 3]) { const d = JSON.parse(text); d.career.look = look; expect(() => parse(JSON.stringify(d)), JSON.stringify(look)).toThrow(); }
    save.career = null;
  });
});

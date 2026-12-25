import { cost, STAT } from '../custom.ts';
import { CLUBS } from '../data/clubs.ts';
import { LEAGUES } from '../data/leagues.ts';
import { flagImg } from '../data/flags.ts';
import { teamOf } from '../data/teams/index.ts';
import { CALL, canMove, moveClub, newCareer, trainMe, type Career, type CareerPos, type CareerType } from '../modes/career.ts';
import { commit, save } from '../save.ts';
import { settings, type SkillId } from '../settings.ts';
import type { Look, PlayerData, TeamData } from '../sim/types.ts';
import { overall } from '../team.ts';
import { teamLabel } from './comp.ts';
import { esc, type Nav } from './dom.ts';
import { textInput } from './edit.ts';
import { faceScreen } from './face.ts';
import { faceSvg } from './kit.ts';

type H = Record<string, () => void>;
const btn = (id: string, n: string, cls = '', off = false) => `<button class="btn ${cls}" data-nav="${id}" ${off ? 'disabled' : ''}><span>${n}</span></button>`;
const seed = () => Math.floor(Math.random() * 2 ** 31);
const POS: [CareerPos, string][] = [['FW', 'FW 点を取る'], ['MF', 'MF つなぐ'], ['DF', 'DF 守る']];
const TYPE: [CareerType, string][] = [['speed', '速さ'], ['shoot', 'シュート'], ['pass', 'パス'], ['defend', '守備']];
/** 入れるクラブ。各国のリーグと架空のリーグから選ぶ */
const CLUB_LIST = [...CLUBS, ...LEAGUES.flatMap((l) => l.teams)];
const form = { name: '', pos: 'FW' as CareerPos, type: 'speed' as CareerType, country: 'japan', club: CLUBS[0].id, no: 10, skin: 1, hair: 0, look: undefined as Partial<Look> | undefined, half: 5 };
export interface CareerDeps { ui: Nav; choice: <T extends string>(h: H, id: string, label: string, now: T, opts: [T, string][], set: (v: T) => void) => string; pickTeam: (head: string, now: string, l: TeamData[], ok: (t: TeamData) => void, back: () => void) => void; nations: TeamData[]; done: () => void; title: () => void }

/** 選手を作る画面 */
export function careerNew(d: CareerDeps, first = 'go') {
  const redo = () => careerNew(d, ''), h: H = { back: d.title };
  h.country = () => d.pickTeam('めざす代表', form.country, d.nations, (t) => { form.country = t.id; redo(); }, redo);
  h.club = () => d.pickTeam('入るクラブ', form.club, CLUB_LIST, (t) => { form.club = t.id; redo(); }, redo);
  h.go = () => { save.career = newCareer({ ...form, name: form.name || '主人公', skill: settings.skill }, seed()); commit(); d.done(); };
  h.face = () => faceScreen(d.ui, '自分の顔', () => ({ team: form.country, no: 0, name: form.name || '主人公', skin: form.skin, hair: form.hair, look: form.look, from: form.country, pos: form.pos, kit: teamOf(form.club).kit }), (v) => { Object.assign(form, v); }, () => careerNew(d, 'face'));
  h['no-'] = () => { form.no = form.no <= 1 ? 99 : form.no - 1; redo(); }; h['no+'] = () => { form.no = form.no >= 99 ? 1 : form.no + 1; redo(); };
  d.ui.show(`<section class="screen over comp cset"><div class="head"><h2>マイ選手を作る</h2><span class="grow"></span>${btn('back', 'もどる')}${btn('go', 'はじめる', 'primary')}</div><div class="list body conf">
    <div class="ed-head">${faceSvg(form.skin, form.hair, teamOf(form.club).kit.shirt)}<label>名前<input data-in="name" maxlength="14" placeholder="主人公" value="${esc(form.name)}"></label><div class="row"><span>背番号 ${form.no}</span>${btn('no-', '−')}${btn('no+', '＋')}</div>${btn('face', '顔を作る')}</div>
    ${d.choice(h, 'pos', 'ポジション', form.pos, POS, (v) => { form.pos = v; redo(); })}
    ${d.choice(h, 'type', '得意なこと', form.type, TYPE, (v) => { form.type = v; redo(); })}
    <div class="row"><span class="lab">クラブ</span>${btn('club', teamLabel(form.club))}<span class="lab2">めざす代表</span>${btn('country', teamLabel(form.country))}</div>
    ${d.choice(h, 'skill', '相手の強さ', settings.skill, [['easy', '弱い'], ['normal', '普通'], ['hard', '強い']] as [SkillId, string][], (v) => { settings.skill = v; redo(); })}
    ${d.choice(h, 'half', '前後半', String(form.half), [['3', '3分'], ['5', '5分'], ['7', '7分'], ['10', '10分']], (v) => { form.half = +v; redo(); })}
    <p class="note">クラブのリーグ戦で、作った選手だけを操作します。良い働きで代表の評価が${CALL}になると、シーズンの後に代表へ選ばれ、世界大会に出られます。</p></div></section>`, h, d.title, first || undefined);
  textInput(d.ui.root, (_, v) => { form.name = v; }, redo);
}
/** 選手の成長の画面（大会画面の中身） */
export function careerBody(c: Career, h: H, d: CareerDeps, redo: () => void): string {
  const p = { ...c } as unknown as PlayerData, avg = c.apps ? (c.sum / c.apps).toFixed(1) : '－', line = (n: string, v: string | number) => `<div><span>${n}</span><b>${v}</b></div>`;
  const rows = STAT.map(([k, n], i) => { h[`u${i}`] = () => { if (trainMe(c, i)) { commit(); redo(); } }; const q = cost(c[k]); return `<div class="stat"><span>${n}</span><i style="--v:${c[k]}%"></i><b>${c[k]}</b>${btn(`u${i}`, c[k] >= 99 ? '上限' : `＋1　${q}pt`, '', c[k] >= 99 || c.pts < q)}</div>`; }).join('');
  h.face = () => faceScreen(d.ui, `${esc(c.name)}の顔`, () => ({ team: c.country, no: 0, name: c.name, skin: c.skin, hair: c.hair, look: c.look, from: c.country, pos: c.pos, kit: teamOf(c.comp.me).kit }), (v) => { Object.assign(c, v); commit(); }, redo);
  h.move = () => d.pickTeam('移籍先のクラブ', c.club, CLUB_LIST, (t) => { if (t.id !== c.club) { moveClub(c, t.id, seed()); commit(); } redo(); }, redo);
  return `<div class="ed-cols me-cols"><div class="ed-one"><div class="ed-head">${faceSvg(c.skin, c.hair, teamOf(c.comp.me).kit.shirt)}<div><strong>${esc(c.name)}</strong><span>${c.pos}　${c.age}歳　総合${overall(p)}</span></div><div class="pt"><b>${c.pts}</b>pt</div></div>${rows}</div>
    <div class="ed-one"><div class="call"><span>${flagImg(c.country)}代表の評価</span><i style="--v:${c.call}%"></i><b>${c.call}</b></div><p class="note">${c.world ? '代表として世界大会を戦っています。' : c.call >= CALL ? '代表入り決定！ シーズンの後に世界大会があります。' : `シーズンの終わりに${CALL}あれば、代表に選ばれます。`}</p>
    <div class="recs">${line('試合', c.apps)}${line('得点・アシスト', `${c.goals}・${c.assists}`)}${line('平均採点', avg)}${line('代表の試合', c.caps)}${line('優勝', `${c.titles}回`)}</div>
    <div class="row">${btn('face', '顔を変える')}${canMove(c) ? btn('move', 'ほかのクラブへ移る') : ''}</div>${c.log.length ? `<h3>これまで</h3>${c.log.map((l) => `<div class="log">${esc(l)}</div>`).join('')}` : ''}</div></div>`;
}

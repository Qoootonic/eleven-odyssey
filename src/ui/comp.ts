import { flagImg } from '../data/flags.ts';
import { teamOf } from '../data/teams/index.ts';
import { ranking, roundName, strength, table, thirds, winner, type Comp, type Fixture, type Scorer } from '../modes/cup.ts';
import type { TeamData } from '../sim/types.ts';
import { esc } from './dom.ts';

export const teamLabel = (id: string) => `${flagImg(id)}${esc(teamOf(id).name)}`;
export const natBtn = (t: TeamData, id: string, cls = '') => `<button class="btn nat ${t.name.length > 12 ? 'long' : ''} ${cls}" data-nav="${id}"><span>${flagImg(t.id)}${esc(t.name)}</span><small>${Math.round(strength(t))}</small></button>`;

/** zone は、リーグ戦で色の線を付ける上と下の数 */
const tbl = (c: Comp, g: number, name: string, zone?: [number, number]) => {
  const cup = c.kind === 'cup', third = cup && c.fx.filter((f) => f.group !== undefined).every((f) => f.r) ? new Set(thirds(c).slice(0, 8).map((x) => x.g)) : null;
  return `<div class="tbl"><table><thead><tr><th colspan="2">${name}</th><th>試</th><th>勝</th><th>分</th><th>敗</th><th>差</th><th>点</th></tr></thead><tbody>${table(c, g).map((r, i) =>
    `<tr class="${r.id === c.me ? 'mine' : ''} ${cup && (i < 2 || (i === 2 && third?.has(g))) ? 'in' : ''} ${zone && i < zone[0] ? 'in' : zone && i >= c.groups[g].length - zone[1] ? 'out' : ''}"><td>${i + 1}</td><td>${teamLabel(r.id)}</td><td>${r.p}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${r.gf - r.ga > 0 ? '+' : ''}${r.gf - r.ga}</td><td><b>${r.pts}</b></td></tr>`).join('')}</tbody></table></div>`;
};
export function tablesHtml(c: Comp, zone?: [number, number]) {
  if (c.kind === 'league') return `<div class="tbls one">${tbl(c, 0, '順位', zone)}</div>`;
  const mine = c.groups.findIndex((g) => g.includes(c.me)), order = [mine, ...c.groups.map((_, i) => i).filter((i) => i !== mine)];
  return `<p class="note">各組の2位までと、3位のうち成績の良い8チームが決勝トーナメントへ進みます。色の線が進出圏です。</p><div class="tbls">${order.map((g) => tbl(c, g, `${'ABCDEFGHIJKL'[g]}組`)).join('')}</div>`;
}
const score = (f: Fixture) => (f.r ? `<b>${f.r.g[0]} - ${f.r.g[1]}</b>${f.r.pk ? `<small>PK ${f.r.pk[0]}-${f.r.pk[1]}</small>` : f.r.extra ? '<small>延長</small>' : ''}` : '<b>－</b>');
const row = (c: Comp, f: Fixture) => `<div class="fx ${f.h === c.me || f.a === c.me ? 'mine' : ''}"><span>${teamLabel(f.h)}</span><span>${score(f)}</span><span>${teamLabel(f.a)}</span></div>`;
export function fixturesHtml(c: Comp) {
  const rounds = [...new Set(c.fx.map((f) => f.round))], cur = Math.min(c.round, rounds.length - 1);
  // いまの回を先頭に、次に終わった回を新しい順、最後にこれからの回
  const order = [cur, ...rounds.filter((r) => r < cur).reverse(), ...rounds.filter((r) => r > cur)];
  return order.map((r) => `<h3>${roundName(c, r)}</h3>${c.fx.filter((f) => f.round === r).sort((a, b) => +(b.h === c.me || b.a === c.me) - +(a.h === c.me || a.a === c.me)).map((f) => row(c, f)).join('')}`).join('');
}
export function bracketHtml(c: Comp) {
  if (!c.fx.some((f) => f.round === 3)) return '<p class="note">予選が終わると、ここに組み合わせが出ます。</p>';
  const side = (f: Fixture | undefined, k: 'h' | 'a') => { if (!f) return '<span></span>'; const id = f[k], i = k === 'h' ? 0 : 1; return `<span class="${f.r ? (winner(f) === id ? 'w' : 'l') : ''} ${id === c.me ? 'mine' : ''}">${flagImg(id)}${esc(teamOf(id).code)}<b>${f.r ? f.r.g[i] : ''}${f.r?.pk ? `<small>(${f.r.pk[i]})</small>` : ''}</b></span>`; };
  const card = (f?: Fixture) => `<div class="ko">${side(f, 'h')}${side(f, 'a')}</div>`;
  const col = (r: number, n: number, l: (Fixture | undefined)[]) => `<div class="kocol"><h3>${r === 7 ? '決勝' : roundName(c, r)}</h3><div>${Array.from({ length: n }, (_, i) => card(l[i])).join('')}</div></div>`;
  const at = (r: number) => c.fx.filter((f) => f.round === r), fin = at(7);
  return `<div class="bracket">${col(3, 16, at(3))}${col(4, 8, at(4))}${col(5, 4, at(5))}${col(6, 2, at(6))}${col(7, 1, [fin[1]])}<div class="kocol"><h3>3位決定戦</h3><div>${card(fin[0])}</div></div></div>`;
}
export function rankHtml(l: Scorer[], me = '', empty = 'まだ得点がありません。') {
  if (!l.length) return `<p class="note">${empty}</p>`;
  let rank = 0;
  return `<div class="tbls one"><div class="tbl"><table><thead><tr><th></th><th>選手</th><th>チーム</th><th>得点</th><th>アシスト</th></tr></thead><tbody>${l.slice(0, 30).map((s, i) => { if (!i || l[i - 1].goals !== s.goals) rank = i + 1; return `<tr class="${s.team === me ? 'mine' : ''}"><td>${rank}</td><td>${esc(s.name)}</td><td>${teamLabel(s.team)}</td><td><b>${s.goals}</b></td><td>${s.assists}</td></tr>`; }).join('')}</tbody></table></div></div>`;
}
export const compRank = (c: Comp) => rankHtml(ranking(c).filter((s) => s.goals), c.me);

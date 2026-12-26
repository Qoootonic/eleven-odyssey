import { teamOf } from '../data/teams/index.ts';
import { Rng } from '../sim/util.ts';
import { overall } from '../team.ts';
import { nextFor, ranking, table, winner, type Fixture } from './cup.ts';
import { myId, valueOf, yen, type Club, type Man } from './club.ts';

/** 経営モードのニュース。先頭が大見出しで、「種類｜本文」の形。遊びの計算には影響しない */
const NEWS_MAX = 4;
const nm = (id: string) => teamOf(id).name;
const best = (l: Man[]) => [...l].sort((a, b) => valueOf(b) - valueOf(a))[0];

export function roundNews(c: Club, f: Fixture): string[] {
  const r = new Rng(c.comp.seed + f.id * 53 + c.season * 7919), any = <T>(l: T[]) => l[Math.floor(r.next() * l.length)];
  const me = myId(c), home = f.h === me, foe = home ? f.a : f.h, res = f.r!, [a, b] = home ? res.g : [res.g[1], res.g[0]];
  const won = res.pk ? winner(f) === me : a > b, lost = res.pk ? !won : a < b, sc = `${a}-${b}`, l: string[] = [], more: string[] = [];
  l.push(`試合｜${res.pk ? `${c.name}、${nm(foe)}とのPK戦${won ? 'を制す' : 'で涙'}`
    : won ? (a - b >= 3 ? any([`${c.name}が${sc}で大勝！${nm(foe)}を圧倒`, `止まらない${c.name}、${a}得点で快勝`]) : a - b === 1 ? any([`${c.name}、${nm(foe)}との接戦を${sc}で制す`, `${c.name}が${sc}で競り勝つ`]) : any([`${c.name}が${nm(foe)}に${sc}で快勝`, `${c.name}、${sc}で勝利をつかむ`]))
    : lost ? (b - a >= 3 ? `${c.name}、${nm(foe)}に${sc}の大敗` : b - a === 1 ? any([`${c.name}、${nm(foe)}に${sc}で惜敗`, `${c.name}、あと一歩届かず${sc}`]) : `${c.name}、${nm(foe)}に${sc}で敗れる`)
    : a > 1 ? `${c.name}、${nm(foe)}と${sc}の打ち合いも決着つかず` : a ? `${c.name}、${nm(foe)}と${sc}で勝点1を分け合う` : `${c.name}、${nm(foe)}とスコアレスドロー`}`);
  const others = c.comp.fx.filter((q) => q.round === f.round && q.r && q !== f);
  if (!c.world) {
    const t = table(c.comp, 0), at = t.findIndex((q) => q.id === me), left = 13 - f.round;
    if (c.comp.champion) l.push(at === 0 ? `優勝｜${c.name}が${c.season}年目のリーグを制覇！` : `順位｜${nm(t[0].id)}が優勝。${c.name}は${at + 1}位で終える`);
    else if (f.round >= 2) l.push(`順位｜${at === 0 ? `${c.name}が首位。${t[0].pts === t[1].pts ? '2位とは勝点で並ぶ' : `2位と勝点${t[0].pts - t[1].pts}差`}` : at < 2 ? `${c.name}は2位。首位${nm(t[0].id)}を勝点${t[0].pts - t[1].pts}差で追う` : `首位は${nm(t[0].id)}。${c.name}は${at + 1}位、2位まで勝点${t[1].pts - t[at].pts}`}${left <= 4 && left > 0 ? `（残り${left}試合）` : ''}`);
    // 次の相手の調子
    const n = nextFor(c.comp);
    if (n) {
      const id = n.h === me ? n.a : n.h, last = c.comp.fx.filter((q) => q.r && (q.h === id || q.a === id)).slice(-3), w = last.filter((q) => q.r!.g[q.h === id ? 0 : 1] > q.r!.g[q.h === id ? 1 : 0]).length;
      if (last.length === 3 && w === 3) more.push(`ライバル｜次の相手${nm(id)}は3連勝中。勢いに乗る`);
      else if (last.length === 3 && w === 0) more.push(`ライバル｜次の相手${nm(id)}は3試合勝ちなし。立て直せるか`);
    }
  }
  const big = [...others].sort((p, q) => Math.abs(q.r!.g[0] - q.r!.g[1]) - Math.abs(p.r!.g[0] - p.r!.g[1]))[0];
  if (big && Math.abs(big.r!.g[0] - big.r!.g[1]) >= 3) { const h = big.r!.g[0] > big.r!.g[1], [x, y] = [Math.max(...big.r!.g), Math.min(...big.r!.g)]; more.push(`他会場｜${nm(h ? big.h : big.a)}が${nm(h ? big.a : big.h)}に${x}-${y}で大勝`); }
  const top = ranking(c.comp)[0];
  if (top && top.goals >= 4) more.push(`得点王｜${top.name}（${nm(top.team)}）が${top.goals}得点でトップ`);
  // 移籍のうわさ。名前の出た選手は、実際に移籍市場にいる
  if (!c.world) {
    const o = [...c.market].filter((q) => q.from !== 'ユース').sort((p, q) => overall(q.man) - overall(p.man))[0];
    if (o && (f.round + 1) % 3 === 0) l.push(`移籍｜${o.man.pos}の${o.man.name}（${o.man.age}歳）が新天地を探す。${o.price ? `移籍金は${yen(o.price)}か` : '移籍金はかからない見込み'}`);
    else if (o) more.push(`移籍｜${o.man.name}（${o.man.pos}・総合${overall(o.man)}）の行き先に注目集まる`);
  }
  const hot = c.men.filter((m) => m.goals >= 3).sort((p, q) => q.goals - p.goals)[0], kid = best(c.men.filter((m) => m.age <= 21 && overall(m) - m.ov0 >= 2)), star = any([...c.men].sort((p, q) => valueOf(q) - valueOf(p)).slice(0, 4));
  if (hot) more.push(`注目｜${hot.name}が好調。今季${hot.goals}得点`);
  if (kid) more.push(`注目｜${kid.age}歳の${kid.name}が急成長。今季だけで総合力+${overall(kid) - kid.ov0}`);
  if (star && r.next() < 0.35) more.push(`うわさ｜${any(['海外の強豪', '国内の有力クラブ', '複数のクラブ'])}が${star.name}に関心との声`);
  more.push(won ? 'ファン｜「次も勝てる」と期待の声' : lost ? 'ファン｜「次こそは」と前を向く声' : 'ファン｜「内容は悪くない」と評価の声');
  while (l.length < NEWS_MAX && more.length) l.push(more.splice(Math.floor(r.next() * more.length), 1)[0]);
  return l;
}
/** シーズンの始めのニュース。was は前のシーズンの顔ぶれ */
export function seasonNews(c: Club, was: string[][]): string[] {
  const me = myId(c), d = c.divs.findIndex((q) => q.includes(me)), old = was.findIndex((q) => q.includes(me)), l = [`開幕｜${c.season}年目のシーズンへ。${c.name}は${d + 1}部${d < old ? 'に初陣' : d > old ? 'から出直し' : 'で戦う'}`];
  const come = c.divs[d].filter((i) => i !== me && !was[d].includes(i));
  if (come.length) l.push(`リーグ｜${come.map(nm).join('、')}が${d + 1}部に加わる`);
  const o = [...c.market].filter((q) => q.from !== 'ユース').sort((p, q) => overall(q.man) - overall(p.man))[0], y = c.market.filter((q) => q.from === 'ユース').sort((p, q) => overall(q.man) - overall(p.man))[0];
  if (y) l.push(`ユース｜${y.man.age}歳の${y.man.name}（${y.man.pos}）らが、トップチーム入りを目指す`);
  if (o) l.push(`移籍｜${o.man.pos}の${o.man.name}が新天地を探す。${o.price ? `移籍金は${yen(o.price)}か` : '移籍金はかからない見込み'}`);
  return l;
}

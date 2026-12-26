import { flagImg, setFlag } from '../data/flags.ts';
import { ALL, FIXED, teamOf } from '../data/teams/index.ts';
import { nextFor, place, roundName, strength, table } from '../modes/cup.ts';
import { askWage, bidFor, build, buy, canSell, DIVS, divOf, DRILLS, FAC_IDS, FACS, fire, FOUND, haggle, hire, ITEMS, keepCost, MEN_MAX, OFFER_END, myId, newClub, PICKUPS, potRank, renew, ROLE_IDS, ROLES, SEATS, seats, sell, sign, signFee, staffWages, started, syncClub, upCost, valueOf, wages, yen, type Club, type Drill, type Man, type Report, type Role } from '../modes/club.ts';
import { commit, save } from '../save.ts';
import { saveSettings, settings, type SkillId } from '../settings.ts';
import type { PlayerData } from '../sim/types.ts';
import { overall } from '../team.ts';
import { STAT } from '../custom.ts';
import { bracketHtml, compRank, fixturesHtml, tablesHtml, teamLabel } from './comp.ts';
import { esc, type Nav } from './dom.ts';
import { textInput } from './edit.ts';
import { faceSvg, kitSvg } from './kit.ts';

type H = Record<string, () => void>;
export type ClubTab = 'home' | 'men' | 'market' | 'fac' | 'staff' | 'money' | 'league';
export interface ClubDeps {
  ui: Nav; title: () => void;
  choice: <T extends string>(h: H, id: string, label: string, now: T, opts: [T, string][], set: (v: T) => void) => string;
  ask: (q: string, note: string, yes: string, ok: () => void, no: () => void) => void;
  /** 次の試合へ進む、結果だけ決める、編成を開く、大会の残りを進める */
  go: () => void; auto: () => void; board: () => void; rest: () => void; next: () => Report;
  /** やめて作り直す */
  quit: () => void;
}
const btn = (id: string, n: string, cls = '', off = false) => `<button class="btn ${cls}" data-nav="${id}" ${off ? 'disabled' : ''}><span>${n}</span></button>`;
const line = (n: string, v: string) => `<div><span>${n}</span><b>${v}</b></div>`;
const seed = () => Math.floor(Math.random() * 2 ** 31);
const TABS: [ClubTab, string][] = [['home', 'クラブ'], ['men', '選手'], ['market', '移籍'], ['fac', '施設'], ['staff', 'スタッフ'], ['money', 'お金'], ['league', '順位と日程']];
const ORDER = { GK: 0, DF: 1, MF: 2, FW: 3 };
const st = { tab: 'home' as ClubTab, no: -1, offer: -1, league: 'table' as 'table' | 'ko' | 'fx' | 'rank' };
/** クラブの旗と、ゲームに出るチームを今の状態に合わせる */
export function readyClub(c: Club | null) { syncClub(c); if (c) ALL.slice(FIXED).forEach((t, i) => setFlag(t.id, t.kit, t.code, i)); }

// ───────── 始める画面 ─────────
const COLORS = ['#ffffff', '#1a1c22', '#8a94a6', '#d42b2b', '#8c1530', '#f07a1c', '#f3c81e', '#8bd13c', '#1f8a4c', '#19a7c9', '#1f5fd0', '#132a6b', '#6a3fc0', '#f08bb4'];
const form = { how: 'buy' as 'buy' | 'own', at: PICKUPS[0].at, name: '', code: '', part: 'shirt' as 'shirt' | 'shorts' | 'num', shirt: '#1f5fd0', shorts: '#ffffff', num: '#ffffff', half: 5 };
const clean = (s: string) => s.replace(/[<>&"'`]/g, '').trim();
export function clubNew(d: ClubDeps, done: () => void, first = 'go') {
  const redo = () => clubNew(d, done, ''), h: H = { back: d.title };
  h.go = () => {
    const own = form.how === 'own' ? { name: form.name || 'オデッセイFC', code: (form.code || 'ODY').toUpperCase(), shirt: form.shirt, shorts: form.shorts, num: form.num } : undefined;
    save.club = newClub({ at: own ? FOUND.at : form.at, own, half: form.half, skill: settings.skill }, seed());
    readyClub(save.club); commit(); st.tab = 'home'; st.no = st.offer = -1; done();
  };
  let body: string;
  if (form.how === 'buy') {
    body = `<div class="cl-cards">${PICKUPS.map((p) => { h[`b${p.at}`] = () => { form.at = p.at; redo(); }; return `<button class="btn cl-card ${p.at === form.at ? 'on' : ''}" data-nav="b${p.at}"><span><b>${esc(p.name)}</b><small>${p.note}</small><small>資金 ${yen(p.cash)}　ファン ${p.fans.toLocaleString('ja-JP')}人<br>選手の強さ ${p.lv}　スタジアム ${SEATS[p.stadium - 1].toLocaleString('ja-JP')}人</small></span></button>`; }).join('')}</div>`;
  } else {
    COLORS.forEach((c, i) => { h[`c${i}`] = () => { form[form.part] = c; redo(); }; });
    body = `<div class="cl-own"><div>${kitSvg({ shirt: form.shirt, shorts: form.shorts, socks: form.shirt, accent: form.num, num: form.num })}</div><div class="conf">
      <div class="row"><label>クラブ名<input data-in="name" maxlength="12" placeholder="オデッセイFC" value="${esc(form.name)}"></label><label class="short">略称<input data-in="code" maxlength="3" placeholder="ODY" value="${esc(form.code)}"></label></div>
      ${d.choice(h, 'part', '色', form.part, [['shirt', 'シャツ'], ['shorts', 'パンツ'], ['num', '背番号']], (v) => { form.part = v; redo(); })}
      <div class="row sw">${COLORS.map((c, i) => `<button class="swatch ${form[form.part] === c ? 'on' : ''}" data-nav="c${i}" style="--c:${c}" aria-label="色${i + 1}"></button>`).join('')}</div>
      <p class="note">資金 ${yen(FOUND.cash)}、ファン ${FOUND.fans.toLocaleString('ja-JP')}人、無名の選手20人から始めます。</p></div></div>`;
  }
  d.ui.show(`<section class="screen over comp cset club"><div class="head"><h2>経営モード</h2><span class="grow"></span>${btn('back', 'もどる')}${btn('go', 'はじめる', 'primary')}</div><div class="list body conf">
    ${d.choice(h, 'how', 'クラブ', form.how, [['buy', '3部のクラブを買い取る'], ['own', '新しいクラブを作る']], (v) => { form.how = v; redo(); })}${body}
    ${d.choice(h, 'skill', '相手の強さ', settings.skill, [['easy', '弱い'], ['normal', '普通'], ['hard', '強い']] as [SkillId, string][], (v) => { settings.skill = v; saveSettings(); redo(); })}
    ${d.choice(h, 'half', '前後半', String(form.half), [['3', '3分'], ['5', '5分'], ['7', '7分'], ['10', '10分']], (v) => { form.half = +v; redo(); })}
    <p class="note">選手の獲得、契約、育成、お金、施設を任されます。3部から1部へ上がり、1部で2位以内に入ると世界クラブ大会に出られます。試合は、自分で操作する・監督として指示する・結果だけ見る、から毎回選べます。クラブも選手も会社も、すべて架空です。</p></div></section>`, h, d.title, first || undefined);
  textInput(d.ui.root, (k, v) => { if (k === 'name') form.name = clean(v); else form.code = clean(v); }, redo);
}

// ───────── クラブの画面 ─────────
export function clubScreen(c: Club, d: ClubDeps, tab = st.tab, note = '', first?: string) {
  if (tab !== st.tab) first = undefined;
  st.tab = tab;
  const h: H = { back: d.title }, show = (n = '', f?: string) => clubScreen(c, d, st.tab, n, f);
  /** 変えたことを保存して描き直す */
  const done = (n = '', f?: string) => { syncClub(c); commit(); show(n, f); };
  for (const [i] of TABS) h[`t-${i}`] = () => clubScreen(c, d, i);
  h.go = d.go; h.auto = d.auto; h.rest = d.rest; h.board = d.board;
  h.next = () => { const r = d.next(); readyClub(c); commit(); st.no = st.offer = -1; st.tab = 'home'; d.ui.show(`<section class="screen over"><h2>${r.title}</h2><div class="list cl-rep">${r.lines.map((l) => `<p>${l}</p>`).join('')}</div>${btn('ok', r.next === 'world' ? '世界クラブ大会へ' : '次のシーズンへ', 'primary')}</section>`, { ok: () => show() }, null, 'ok'); };
  const f = nextFor(c.comp), over = !!c.comp.champion, me = myId(c), rank = c.world ? 0 : table(c.comp, 0).findIndex((r) => r.id === me) + 1;
  const now = over ? `<span class="nextm">${c.world ? '世界クラブ大会' : DIVS[divOf(c)]}　優勝 ${teamLabel(c.comp.champion)}<em>あなたの成績：${place(c.comp)}</em></span>${btn('next', 'シーズンを終える', 'primary')}`
    : f ? `<span class="nextm">${c.world ? '世界大会 ' : ''}${roundName(c.comp, f.round, f)}${c.world ? '' : f.h === me ? '（ホーム）' : '（アウェイ）'}<em>対　${teamLabel(f.h === me ? f.a : f.h)}　強さ${Math.round(strength(teamOf(f.h === me ? f.a : f.h)))}</em></span>${btn('auto', '結果だけ見る')}${btn('go', '試合へ', 'primary')}`
    : `<span class="nextm">世界クラブ大会　${place(c.comp)}で終了<em>残りの試合の行方を見届けましょう</em></span>${btn('rest', '最後まで進める', 'primary')}`;
  const body = { home, men, market, fac, staff, money, league }[tab]();
  d.ui.show(`<section class="screen over comp club"><div class="head"><h2>${flagImg(me)}${esc(c.name)}</h2>${now}</div>
    <div class="row tabs">${TABS.map(([i, n]) => btn(`t-${i}`, n + badge(i), i === tab ? 'on' : '')).join('')}<span class="grow cash ${c.cash < 0 ? 'minus' : ''}">${yen(c.cash)}</span>${btn('back', 'タイトルへ')}</div>
    ${note ? `<p class="notes">${note}</p>` : ''}${body}</section>`, h, d.title, first ?? (document.querySelector('.club:not(.cset)') ? undefined : over ? 'next' : f ? 'go' : 'rest'));
  if (tab === 'league' && st.league === 'ko') [...document.querySelectorAll('.bracket .mine')].pop()?.scrollIntoView({ block: 'center', inline: 'center' });

  function badge(i: ClubTab) {
    const n = i === 'money' ? +(!c.sponsor && c.offers.length > 0) : i === 'market' ? c.market.filter((o) => o.from === 'ユース').length : 0;
    return n ? `<i class="dot">${n}</i>` : '';
  }
  function home() {
    const todo: string[] = [];
    if (!c.sponsor && c.offers.length) todo.push(`スポンサーが決まっていません（「お金」で第${OFFER_END}節が終わるまで）`);
    const end = c.men.filter((m) => m.years <= 1), hurt = c.men.filter((m) => m.out), tired = c.men.filter((m) => !m.out && m.cond < 60);
    if (end.length) todo.push(`契約が今シーズンで切れる選手 ${end.length}人`);
    if (hurt.length) todo.push(`けが：${hurt.map((m) => `${esc(m.name)}（あと${m.out}試合）`).join('、')}`);
    if (tired.length) todo.push(`疲れている選手 ${tired.length}人。編成で休ませるか、練習を「休養」にしましょう`);
    if (c.build) todo.push(`${FACS[c.build.k].name}の工事中（あと${c.build.left}試合）`);
    const per = Math.round((wages(c) + staffWages(c) + keepCost(c)) / 14);
    return `<div class="list body"><div class="cl-two"><div>
      <div class="recs">${line('シーズン', `${c.season}年目`)}${line('リーグ', c.world ? '世界クラブ大会' : `${DIVS[divOf(c)]} ${started(c) ? `${rank}位` : '開幕前'}`)}${line('チームの強さ', String(Math.round(strength(teamOf(me)))))}${line('ファン', `${c.fans.toLocaleString('ja-JP')}人`)}${line('1試合ごとの支出', yen(per))}</div>
      </div><div>${c.paper.length ? `<div class="paper"><h3>ニュース</h3>${c.paper.map((t, i) => { const [k, s] = t.split('｜'); return `<p class="${i ? '' : 'top'}"><i>${esc(k)}</i><span>${esc(s ?? '')}</span></p>`; }).join('')}</div>` : ''}${todo.length ? `<h3>気にかけること</h3><ul class="cl-list">${todo.map((t) => `<li>${t}</li>`).join('')}</ul>` : ''}
      ${c.news.length ? `<h3>前の試合の後</h3><ul class="cl-list">${c.news.map((t) => `<li>${t}</li>`).join('')}</ul>` : `<p class="note">${c.world ? '世界の強いクラブとの戦いです。大会の賞金は、勝つたびに入ります。' : started(c) ? '' : '開幕の前に、「お金」でスポンサーを決め、「移籍」で選手を補強しましょう。'}</p>`}
      ${c.log.length ? `<h3>これまで</h3>${c.titles || c.worlds ? `<p class="note">リーグ優勝 ${c.titles}回　世界一 ${c.worlds}回</p>` : ''}${c.log.slice(0, 12).map((l) => `<div class="log">${esc(l)}</div>`).join('')}` : ''}</div></div>
      <div class="row">${(h.stop = () => d.ask('このクラブの経営をやめますか？', `${esc(c.name)}の記録は消えます。残したいときは、先に「記録とセーブ」の保存枠へ保存してください。`, 'やめて作り直す', d.quit, () => show())) && btn('stop', '経営をやめる')}</div></div>`;
  }
  /** 左の一覧と右のくわしい表示で共通の、選手の能力 */
  function detail(m: Man, foot: string) {
    const ov = overall(m), up = ov - m.ov0;
    return `<div class="ed-one"><div class="ed-head">${faceSvg(m.skin ?? 1, m.hair ?? 0, m.pos === 'GK' ? '#8bd13c' : c.shirt)}<div><strong>${esc(m.name)}</strong><span>${m.pos}　${m.age}歳　総合${ov}${up > 0 ? `<em class="up">+${up}</em>` : ''}　将来性 ${potRank(m, c.staff.scout?.lv ?? 0)}</span></div></div>
      <div class="cl-stats">${STAT.map(([k, n]) => `<div class="stat"><span>${n}</span><i style="--v:${m[k as keyof PlayerData]}%"></i><b>${m[k as keyof PlayerData]}</b></div>`).join('')}</div>${foot}</div>`;
  }
  function men() {
    const l = [...c.men].sort((a, b) => ORDER[a.pos] - ORDER[b.pos] || overall(b) - overall(a)), m = l.find((q) => q.no === st.no) ?? l[0], on = new Set(teamOf(me).lineup);
    const list = l.map((q) => { h[`m${q.no}`] = () => { st.no = q.no; show(); }; return `<button class="btn ${q === m ? 'sel' : ''}" data-nav="m${q.no}"><span>${q.pos} ${q.no}　${esc(q.name)}${on.has(q.no) ? '<small>先発</small>' : ''}${c.focus.includes(q.no) ? '<small>重点</small>' : ''}</span><span class="cl-r">${q.out ? `<small class="bad">けが${q.out}</small>` : `<i class="cond" style="--v:${q.cond}%;--c:${q.cond < 60 ? '#f0705c' : q.cond < 78 ? '#f3c81e' : '#35d07f'}"></i>`}<b>${overall(q)}</b></span></button>`; }).join('');
    const focus = c.focus.includes(m.no), w = askWage(m);
    h.focus = () => { if (focus) c.focus = c.focus.filter((n) => n !== m.no); else if (c.focus.length < 3) c.focus.push(m.no); done('', 'focus'); };
    h.renew = () => d.ask(`${esc(m.name)}と契約を延ばしますか？`, `契約は${Math.min(4, m.years + 2)}年になり、年俸は ${yen(m.wage)} から ${yen(w)} に変わります。`, '延長する', () => { renew(c, m.no, Math.min(4, m.years + 2)); done(`${esc(m.name)}との契約を延ばしました。`); }, () => show());
    h.sell = () => { const v = bidFor(c, m); commit(); d.ask(`${esc(m.name)}に ${yen(v)} の申し出が届きました`, `値打ちの目安は ${yen(valueOf(m))} です。断っても、申し出は移籍市場が入れ替わるまで変わりません。`, '売却する', () => { sell(c, m.no); st.no = -1; done(`${esc(m.name)}を ${yen(v)} で売却しました。`); }, () => show()); };
    const foot = `<div class="row">${btn('focus', focus ? '重点育成をやめる' : `重点育成（${c.focus.length}/3）`, focus ? 'on' : '', !focus && c.focus.length >= 3)}${btn('renew', '契約を延ばす', '', m.years >= 4)}${btn('sell', '売りに出す', '', !canSell(c, m))}</div>
      <div class="recs cl-c">${line('契約', `あと${m.years}年`)}${line('年俸', yen(m.wage))}${line('値打ち', yen(valueOf(m)))}${line('調子', m.out ? `けが（あと${m.out}試合）` : `${Math.round(m.cond)}`)}${line('今季', `${m.apps}試合 ${m.goals}得点 ${m.assists}アシスト`)}</div>`;
    return `<div class="row cl-bar">${d.choice(h, 'dr', '練習', c.drill, DRILLS, (v: Drill) => { c.drill = v; done(); })}<span class="grow"></span>${btn('board', '編成と戦術')}</div><div class="ed-cols"><div class="list">${list}</div>${detail(m, foot)}</div>`;
  }
  function market() {
    const l = c.market, o = l.find((q) => q.id === st.offer) ?? l[0];
    if (!o) return '<div class="list body"><p class="note">いま移籍市場に選手はいません。3試合ごとに顔ぶれが入れ替わります。</p></div>';
    const list = l.map((q) => { h[`o${q.id}`] = () => { st.offer = q.id; show(); }; return `<button class="btn ${q === o ? 'sel' : ''}" data-nav="o${q.id}"><span>${q.man.pos}　${esc(q.man.name)}<small>${q.man.age}歳</small></span><span class="cl-r"><small>${q.price ? yen(q.price) : '無料'}</small><b>${overall(q.man)}</b></span></button>`; }).join('');
    const same = c.men.filter((m) => m.pos === o.man.pos).map((m) => overall(m)).sort((a, b) => b - a);
    h.buy = () => { const n = o.man.name, r = buy(c, o.id); if (r === 'ok') st.offer = -1; done(r === 'ok' ? `${esc(n)}と契約しました！` : r === 'money' ? 'お金が足りません。' : r === 'full' ? `選手は${MEN_MAX}人までです。だれかを手放してください。` : 'この選手は、もう市場にいません。', 'buy'); };
    h.haggle = () => { const n = esc(o.man.name), r = haggle(c, o.id); done(r === 'ok' ? `値下げに応じてくれました。${yen(o.price)}になりました。` : r === 'gone' ? `<b>交渉が決裂し、${n}は去ってしまいました。</b>` : '値下げは断られました。', 'buy'); };
    const foot = `<div class="row">${btn('buy', '契約する', 'primary', c.cash < o.price || c.men.length >= MEN_MAX)}${o.price ? btn('haggle', o.hard ? '交渉ずみ' : '値切る', '', !!o.hard) : ''}</div>
      <div class="recs cl-c">${line('移籍金', o.price ? yen(o.price) : 'なし')}${line('年俸', yen(o.man.wage))}${line('値打ち', yen(valueOf(o.man)))}${line('所属', o.from)}${line(`今いる${o.man.pos}`, `${same.length}人（${same.slice(0, 5).join('・')}）`)}</div><p class="note">値切るのは1人1回だけ。断られたり、去られたりすることもあります。</p>`;
    return `<div class="ed-cols"><div class="list">${list}</div>${detail(o.man, foot)}</div>`;
  }
  function fac() {
    const say = { stadium: `${seats(c).toLocaleString('ja-JP')}人`, train: '', youth: '', medical: '', shop: '' };
    return `<div class="list body"><p class="note">工事は1度に1か所だけです。終わるまで数試合かかります。段階が上がると維持費も増えます（いま1シーズン ${yen(keepCost(c))}）。</p>${FAC_IDS.map((k) => {
      const n = c.fac[k], cost = upCost(c, k), ing = c.build?.k === k;
      h[`f-${k}`] = () => d.ask(`${FACS[k].name}を段階${n + 1}に広げますか？`, `費用は ${yen(cost)}、工事は${2 + n}試合かかります。`, '工事を始める', () => { build(c, k); done(`${FACS[k].name}の工事を始めました。`); }, () => show());
      return `<div class="cl-row"><span><b>${FACS[k].name}</b><small>${FACS[k].note}${k === 'stadium' && n < 5 ? `（${say.stadium} → ${SEATS[n].toLocaleString('ja-JP')}人）` : ''}</small></span><span class="lv">${'■'.repeat(n)}${'□'.repeat(5 - n)}</span>${btn(`f-${k}`, ing ? `工事中 あと${c.build!.left}試合` : cost ? yen(cost) : '最高', '', !cost || !!c.build || c.cash < cost)}</div>`;
    }).join('')}</div>`;
  }
  function staff() {
    const man = (r: Role) => {
      const s = c.staff[r];
      h[`x-${r}`] = () => d.ask(`${esc(s!.name)}との契約を終えますか？`, `${ROLES[r].name}がいなくなります。`, '契約を終える', () => { fire(c, r); done(); }, () => show());
      return `<div class="cl-row hire"><span><b>${ROLES[r].name}</b><small>${ROLES[r].note}</small></span><span>${s ? `${esc(s.name)}<small>腕前${s.lv}　年俸 ${yen(s.wage)}</small>` : '<small>いません</small>'}</span><span class="row">${s ? btn(`x-${r}`, '終える') : ''}${c.cands[r].map((q, i) => {
        h[`h-${r}${i}`] = () => d.ask(`${esc(q.name)}を${ROLES[r].name}に迎えますか？`, `腕前は${q.lv}、年俸は ${yen(q.wage)} です。契約金 ${yen(signFee(q))} を先に払います。${s ? `いまの${esc(s.name)}とは契約を終えます。` : ''}`, '迎える', () => { hire(c, r, i); done(`${esc(q.name)}が${ROLES[r].name}になりました。`); }, () => show());
        return btn(`h-${r}${i}`, `${esc(q.name)}<small>腕前${q.lv}　${yen(q.wage)}</small>`, '', c.cash < signFee(q));
      }).join('')}</span></div>`;
    };
    return `<div class="list body"><p class="note">右のボタンが、いま迎えられる人です。シーズンの始めと半ばに入れ替わります。腕前は5まであり、3部では3、2部では4までの人が来ます。</p>${ROLE_IDS.map(man).join('')}</div>`;
  }
  function money() {
    const deal = (s: Club['offers'][0]) => [`1シーズン ${yen(s.fix)}`, s.win && `1勝ごとに ${yen(s.win)}`, s.bonus && `${s.goal}位以内で ${yen(s.bonus)}`].filter(Boolean).join('<br>');
    const sp = c.sponsor ? `<div class="cl-row"><span><b>${esc(c.sponsor.name)}</b><small>${deal(c.sponsor)}</small></span></div>` : c.offers.length ? `<div class="cl-cards three">${c.offers.map((s, i) => { h[`s${i}`] = () => d.ask(`${esc(s.name)}と契約しますか？`, `${deal(s)}<br>契約は1シーズンで、途中では変えられません。固定額の4割を先に受け取ります。`, '契約する', () => { sign(c, i); done(`${esc(s.name)}がスポンサーになりました。`); }, () => show()); return `<button class="btn cl-card" data-nav="s${i}"><span><b>${esc(s.name)}</b><small>${deal(s)}</small></span></button>`; }).join('')}</div>` : '<p class="note">申し出はありません。シーズンの始めに3社から届きます。</p>';
    const sum = (q: Club['now'] | null) => (q ? ITEMS.reduce((a, [k]) => a + q[k], 0) : 0), cell = (v: number | undefined) => `<td class="${(v ?? 0) < 0 ? 'minus' : ''}">${v === undefined ? '－' : yen(v)}</td>`;
    return `<div class="list body"><h3>スポンサー</h3>${sp}<h3>収支</h3><div class="tbls one"><div class="tbl cl-money"><table><thead><tr><th></th><th>今シーズン</th><th>昨シーズン</th></tr></thead><tbody>${ITEMS.map(([k, n]) => `<tr><td>${n}</td>${cell(c.now[k])}${cell(c.last?.[k])}</tr>`).join('')}<tr class="mine"><td>合計</td>${cell(sum(c.now))}${cell(c.last ? sum(c.last) : undefined)}</tr></tbody></table></div></div>
      <p class="note">1シーズンの支出の見込み：年俸 ${yen(wages(c))}、スタッフ ${yen(staffWages(c))}、維持費 ${yen(keepCost(c))}。シーズンの終わりに赤字だと、選手を手放すことになります。</p></div>`;
  }
  function league() {
    const subs: [typeof st.league, string][] = [['table', c.world ? '予選の順位' : '順位表'], ...(c.world ? [['ko', '決勝トーナメント'] as [typeof st.league, string]] : []), ['fx', '日程と結果'], ['rank', '得点ランキング']];
    if (!c.world && st.league === 'ko') st.league = 'table';
    for (const [i] of subs) h[`l-${i}`] = () => { st.league = i; show(); };
    const div = divOf(c), k = st.league;
    return `<div class="row cl-bar">${subs.map(([i, n]) => btn(`l-${i}`, n, i === k ? 'on' : '')).join('')}${!c.world && k === 'table' ? `<span class="note">${div ? '緑の線は昇格圏' : '緑の線は世界クラブ大会の出場圏'}${div < 2 ? '、赤の線は降格圏' : ''}</span>` : ''}</div>
      <div class="list body">${k === 'table' ? tablesHtml(c.comp, c.world ? undefined : [2, div < 2 ? 2 : 0]) : k === 'ko' ? bracketHtml(c.comp) : k === 'fx' ? fixturesHtml(c.comp) : compRank(c.comp)}</div>`;
  }
}

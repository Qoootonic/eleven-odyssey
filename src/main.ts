import './ui/style.css';
import { ALL, FIXED, SHELVES, shelfOf, TEAMS, teamOf } from './data/teams/index.ts';
import { ACTIONS, Input, keyName, padName, type Action } from './input/input.ts';
import { GRASSES, VENUES, type GrassId } from './render/stadium.ts';
import { View } from './render/view.ts';
import { DT, MAX_SUBS } from './sim/const.ts';
import { DRILLS, Drill } from './modes/drill.ts';
import { afterMatch, freezePk, Shootout, thawPk } from './modes/pk.ts';
import { advance, alive, isKo, newCup, newLeague, nextFor, place, playAuto, record, roundName, strength, toMyMatch, type Comp, type Fixture, type Goal } from './modes/cup.ts';
import { afterGame, autoGame, CALL, myTeam, nextStage, type Gain } from './modes/career.ts';
import { CHALLENGES, STARS, startChallenge, type Challenge } from './modes/challenge.ts';
import { earn } from './custom.ts';
import { addGoals, afterRound, kno, myId, nextTerm } from './modes/club.ts';
import { clubNew, clubScreen, readyClub, type ClubDeps } from './ui/club.ts';
import { careerBody, careerNew, type CareerDeps } from './ui/career.ts';
import { editScreen } from './ui/edit.ts';
import { Recorder, ReplayPlayer, type Clip } from './render/replay.ts';
import { SceneMaker, timeline } from './modes/scene.ts';
import { TIMES, WEATHERS } from './render/sky.ts';
import { addHistory, addRecord, commit, compOf, exportText, importText, loadSlot, readSlot, save, writeSlot, type CompId, type DayTime, type Mid, type Mode, type Tie } from './save.ts';
import { bracketHtml, compRank, fixturesHtml, natBtn, rankHtml, tablesHtml, teamLabel } from './ui/comp.ts';
import { QualityCtl } from './render/quality.ts';
import { AIRS, freeze, Match, mvp, rating, SUPERS, thaw } from './sim/match.ts';
import { Touch } from './input/touch.ts';
import { DEFAULT_POS, saveSettings, settings, SKILL_NAMES } from './settings.ts';
import { NetGame } from './net/game.ts';
import { DIRECT_GAP, RELAY_GAP } from './net/link.ts';
import { pickKits, swapKit } from './ui/clash.ts';
import { Online, type NetStart } from './ui/online.ts';
import { ballSvg, emblem } from './ui/emblem.ts';
import { layoutStage, stage } from './ui/stage.ts';
import { leagueImg } from './data/crests.ts';
import { flagImg } from './data/flags.ts';
import { emptyPad } from './sim/types.ts';
import type { MatchEvent, Pad, TeamData, Tactics, TeamId, Weather } from './sim/types.ts';
import { Rng } from './sim/util.ts';
import { FORMATIONS } from './sim/formations.ts';
import { sound } from './audio/audio.ts';
import { announceStart, prepare, testVoice } from './audio/voice.ts';
import { bestLineup, changeFormation, planOf, setPlan, teamFor, type Plan } from './team.ts';
import licenses from './licenses.txt?raw';
import { boardHtml, type BoardModel, type BoardState } from './ui/board.ts';
import { lum } from './ui/color.ts';
import { kitSvg } from './ui/kit.ts';
import { esc, Nav } from './ui/dom.ts';
import { Hud } from './ui/hud.ts';
import { WIN, guide, readyWin, winButton, winLabel } from './ui/windows.ts';

const ui = new Nav(document.getElementById('ui')!);
const hud = new Hud(document.getElementById('hud')!);
ui.onAct = (k) => sound.play(k, 0.5);
const input = new Input();
const touch = new Touch(document.getElementById('touch')!);
input.touch = touch;
layoutStage();
let view: View;
try { view = new View(document.getElementById('view') as HTMLCanvasElement); } catch (e) {
  ui.show('<section class="screen over"><h2>3D表示を始められませんでした</h2><p>ブラウザの設定で「ハードウェアアクセラレーション（WebGL）」を有効にしてから、開き直してください。</p></section>', {});
  throw e;
}

const quality = new QualityCtl(view);
let match: Match;
let pk: Shootout | null = null;
let drill: Drill | null = null;
let net: NetGame | null = null; // オンライン対戦の試合
/** 自分が操作する側。オンライン対戦で部屋に入った側だけ 1 になる */
const side = (): TeamId => net?.ls.me ?? 0;
let live = false; // true=自分の試合、false=背景のデモ
let paused = false;
const pick = { home: 0, away: 1, half: 5, venue: Math.floor(Math.random() * VENUES.length), grass: 'stripe' as GrassId, pk: false, tie: 'draw' as Tie, mode: 'play' as Mode, weather: 'sunny' as Weather, time: 'day' as DayTime };
/** いまの試合の扱い。comp があれば大会の試合 */
const plain = () => ({ tie: 'draw' as Tie, comp: null as CompId | null, fx: -1, mode: 'play' as Mode });
let game = plain();
let chal: Challenge | null = null;
let before: Match | null = null; // PK戦の前の試合
let ending: 'win' | 'lose' | 'result' = 'result';
const compFx = () => (game.comp ? compOf(game.comp)!.fx[game.fx] : null);
/** 選んだ服。チームごとに覚え、選んでいなければ、似た色を避けて自動で決める */
const wear: Record<string, boolean> = {};
const kits = () => { const a = ALL[pick.home], b = ALL[pick.away]; return pickKits(a, b, [wear[`home:${a.id}`], wear[`away:${b.id}`]]); };
const dressed = (t: TeamData) => (kits()[0] ? swapKit(t) : t);
const homeTeam = () => dressed(game.comp === 'career' ? myTeam(save.career!).team : teamFor(pick.home, true));
const awayTeam = () => teamFor(pick.away, pick.mode === 'duo');
/** 大会の試合ごとに決まる天気と時間帯 */
function rollSky(seed: number) {
  const r = new Rng(seed), a = r.next(), b = r.next();
  pick.weather = a < 0.5 ? 'sunny' : a < 0.72 ? 'cloudy' : a < 0.93 ? 'rain' : 'snow'; pick.time = b < 0.45 ? 'day' : b < 0.65 ? 'evening' : 'night';
}
pick.grass = VENUES[pick.venue].grass;
const INTRO = 3.2;
let intro = 0; // 試合前に会場を見渡す残り時間

// ───────── 画面 ─────────
function demo() {
  endNet(); live = false; paused = false; pk = null; drill = null; chal = null; view.mark = null; stopShow();
  const vs = TEAMS[1 + Math.floor(Math.random() * (TEAMS.length - 1))];
  match = new Match({ teams: [TEAMS[0], vs], halfMinutes: 5, humans: [false, false], useAway: pickKits(TEAMS[0], vs, [false])[1], special: true });
  intro = 0; view.wide = 0; view.attract = true; view.setMatch(match, pick.venue, pick.grass); hud.clear(); coachBar();
}
function title() {
  online.leave();
  if (live || !match) demo();
  game = plain(); pick.mode = 'play'; pick.pk = false;
  readyClub(save.club);
  if (pick.home >= FIXED || pick.away >= FIXED) { pick.home = 0; pick.away = 1; } // 経営モードのクラブは、ほかの遊び方では使わない
  const m = save.mid, b = (id: string, n: string, cls = '') => `<button class="btn ${cls}" data-nav="${id}"><span>${n}</span></button>`;
  ui.show(`<section class="screen title"><h1 class="logo">ELEVEN<br>ODYSSEY<small>イレブン・オデッセイ</small></h1>
    <div class="menu">${m ? b('mid', `続きから：${esc(m.label)}`, 'primary wide') : ''}${b('play', 'エキシビション', m ? '' : 'primary')}${b('cup', 'トーナメント')}${b('league', 'リーグ戦')}${b('career', 'マイ選手')}${b('club', '経営モード')}${b('more', 'いろいろな試合')}${b('edit', '育成と編集')}${b('data', '記録とセーブ')}${b('config', '設定')}${winLabel(__SW__) ? `<button class="btn winbtn" data-nav="win"><span>${winLabel(__SW__)}</span></button>` : ''}
    <span class="keys" ${input.device === 'touch' ? 'hidden' : ''}>矢印キー／スティックで選び、<kbd>${esc(keyName(input.bind.key.pass))}</kbd><kbd>${esc(padName(input.bind.pad.pass))}</kbd>で決定</span></div></section>`,
  { win: () => winButton(ui, title), mid: () => resumeMid(m!), play: () => { pick.pk = false; setup(); }, career: () => comp('career'), club: () => comp('club'), more, edit: () => editPick(), cup: () => comp('cup'), league: () => comp('league'), data: () => records('rec'), config: () => config(title) }, null, m ? 'mid' : 'play');
}
/** PK戦や2人対戦など */
function more() {
  const l: [string, string, () => void][] = [['net', 'オンライン対戦<small>離れた友達と1対1で対戦する</small>', () => online.menu()], ['duo', '2人対戦<small>同じ画面で2人が対戦。コントローラーを使います</small>', () => { pick.mode = 'duo'; setup(); }], ['chal', 'チャレンジ<small>残り時間と点差のお題に挑む</small>', () => challenges()], ['coach', '監督モード<small>作戦と交代だけを指示する</small>', () => { pick.mode = 'coach'; setup(); }], ['pk', 'PK戦<small>5本ずつ蹴って決着をつける</small>', () => { pick.pk = true; setup(); }], ['drill', '操作練習<small>パスやシュートを1つずつ覚える</small>', drills]];
  ui.show(`<section class="screen over"><h2>いろいろな試合</h2><div class="menu wide more">${l.map(([i, n], k) => `<button class="btn ${k ? '' : 'primary'}" data-nav="${i}"><span>${n}</span></button>`).join('')}<button class="btn" data-nav="back"><span>もどる</span></button></div></section>`, { ...Object.fromEntries(l.map(([i, , f]) => [i, f])), back: title }, title, 'net');
}
function editPick(now = 'japan') {
  pickTeam('育成と編集', now, ALL, (t) => editScreen({ ui, ask }, t, () => { commit(); editPick(t.id); }), title);
}
/** お題の一覧 */
function challenges(first = '') {
  const h: Record<string, () => void> = { back: more };
  const skill = choice(h, 'skill', '敵の強さ', settings.skill, SKILL_NAMES, (v) => { settings.skill = v; saveSettings(); challenges(`skill-${v}`); });
  const got = Object.values(save.stars).reduce((a, b) => a + b, 0);
  ui.show(`<section class="screen over comp"><div class="head"><h2>チャレンジ</h2><span class="grow">★ ${got} / ${CHALLENGES.length * 3}</span>${skill}<button class="btn" data-nav="back"><span>もどる</span></button></div><div class="list body chals">${CHALLENGES.map((d) => {
    h[d.id] = () => challenge(d);
    const s = save.stars[d.id] ?? 0;
    return `<button class="btn chal" data-nav="${d.id}"><span><b>${d.name}</b><small>${d.text}</small></span><span class="vs2">${flagImg(d.me)}<b>${d.score[0]}-${d.score[1]}</b>${flagImg(d.vs)}<em>${'★'.repeat(s)}${'☆'.repeat(3 - s)}</em></span></button>`;
  }).join('')}</div><p class="note">達成したときの敵の強さで、1＝★1個、2＝★2個、3〜5＝★3個がもらえます。</p></section>`, h, more, first || CHALLENGES[0].id);
}
function challenge(d: Challenge) {
  pk = null; before = null; drill = null; game = { ...plain(), mode: 'challenge' }; chal = d; view.mark = null;
  pick.home = ALL.indexOf(teamOf(d.me)); pick.away = ALL.indexOf(teamOf(d.vs)); pick.venue = d.venue; pick.grass = VENUES[d.venue].grass; pick.time = d.night ? 'night' : 'day';
  rec.reset();
  begin(startChallenge(d, dressed(teamFor(pick.home, true)), settings.skill, clash()));
  hud.say(d.name, d.text, '', 2.8);
}
function chalEnd(ok: boolean) {
  const d = chal!, i = CHALLENGES.indexOf(d), next = CHALLENGES[i + 1], s = ok ? STARS[settings.skill] : 0;
  paused = true; ending = ok ? 'win' : 'lose';
  if (s > (save.stars[d.id] ?? 0)) { save.stars[d.id] = s; commit(); }
  const show = () => ui.show(`<section class="screen over"><h2>${ok ? `達成！　${'★'.repeat(s)}` : '失敗…'}</h2><p style="margin:0">${d.name}：${d.text}</p>${statsHtml(true)}<div class="row"><button class="btn" data-nav="list"><span>お題を選ぶ</span></button>${lights()}<button class="btn ${ok ? '' : 'primary'}" data-nav="again"><span>もう一度</span></button>${ok && next ? `<button class="btn primary" data-nav="next"><span>次へ：${next.name}</span></button>` : ''}</div></section>`,
    { list: () => { demo(); challenges(d.id); }, again: () => challenge(d), next: () => challenge(next!), lights: () => highlights(show) }, null, ok && next ? 'next' : 'again');
  show();
}
/** はい・いいえの確認 */
function ask(q: string, note: string, yes: string, ok: () => void, no: () => void) {
  ui.show(`<section class="screen over"><h2>${q}</h2><p>${note}</p><div class="menu"><button class="btn" data-nav="no"><span>やめる</span></button><button class="btn primary" data-nav="yes"><span>${yes}</span></button></div></section>`, { no, yes: ok }, no, 'no');
}
/** 国だけ／すべてのチーム */
const WORLD = SHELVES[0].teams;
/** チームを選ぶ画面。いくつものリーグにまたがる時は、左でリーグ、右でチームを選ぶ */
function pickTeam(head: string, now: string, l: TeamData[], ok: (t: TeamData) => void, back: () => void, shelf = shelfOf(now).id, first: string | undefined = now) {
  const h: Record<string, () => void> = { back }, set = new Set(l), sh = SHELVES.filter((s) => s.teams.some((t) => set.has(t))), cur = sh.find((s) => s.id === shelf) ?? sh[0];
  const show = cur.teams.filter((t) => set.has(t));
  for (const t of show) h[t.id] = () => ok(t);
  for (const s of sh) h[`s-${s.id}`] = () => { if (s !== cur) pickTeam(head, now, l, ok, back, s.id, `s-${s.id}`); };
  const many = sh.length > 1, grid = `<div class="list nats">${show.map((t) => natBtn(t, t.id, t.id === now ? 'on' : '')).join('')}</div>`;
  ui.show(`<section class="screen over"><div class="head"><h2>${head}</h2><span class="grow">数字はチームの強さ</span><button class="btn" data-nav="back"><span>もどる</span></button></div>${many ? `<div class="shelf"><div class="list">${sh.map((s) => `<button class="btn ${s === cur ? 'sel' : ''}" data-nav="s-${s.id}">${leagueImg(s.id)}<span>${s.name.replace(/（(.+)）/, "<small>$1</small>")}</span></button>`).join('')}</div>${grid}</div>` : grid}</section>`, h, back, first);
  if (many && first !== now) document.querySelector('.shelf .nats')!.scrollTop = 0;
}
const avg = (t: TeamData, k: 'spd' | 'sht' | 'pas' | 'def' | 'sta') => {
  const l = t.lineup.map((n) => t.players.find((p) => p.no === n)!).filter((p) => (k === 'sht' ? p.pos !== 'GK' && p.pos !== 'DF' : k === 'def' ? p.pos !== 'FW' : p.pos !== 'GK'));
  return Math.round(l.reduce((s, p) => s + p[k], 0) / l.length);
};
/** 試合の準備で左右に並べるチームの札 */
function sideHtml(id: 'home' | 'away', who: string, t: TeamData, away: boolean, fixed = false) {
    const kit = away ? t.away : t.kit;
    const dark = lum(kit.shirt) > 0.62 ? kit.shorts : kit.shirt;
    return `<button class="side ${id}" ${fixed ? 'disabled' : `data-nav="${id}"`} style="--c:${lum(dark) > 0.62 ? '#3a4660' : dark}"><span class="who">${who}</span>
      <span class="plate"><span>${emblem(t.id, t.code)}
      <span class="bars">${([['spd', '速さ'], ['sht', 'シュート'], ['pas', 'パス'], ['def', '守備'], ['sta', '体力']] as const).map(([k, n], i) => `<span style="--i:${i}">${n}<i style="--v:${(avg(t, k) - 40) * 1.7}%"></i></span>`).join('')}</span></span></span>
      <strong>${flagImg(t.id)}${esc(t.name)}</strong><span class="form">フォーメーション ${esc(t.formation)}</span></button>`;
}
function setup() {
  const side = (id: 'home' | 'away', who: string) => sideHtml(id, who, id === 'home' ? homeTeam() : awayTeam(), id === 'away' && clash());
  const f = compFx(), change = f ? '' : input.device === 'touch' ? '（タップで変更）' : '（決定で変更）';
  const cyc = (id: 'home' | 'away') => () => {
    if (f) return;
    pickTeam(id === 'home' ? 'あなたのチーム' : '相手チーム', ALL[pick[id]].id, ALL, (t) => {
      const o = id === 'home' ? 'away' : 'home', n = ALL.indexOf(t);
      if (n === pick[o]) pick[o] = pick[id]; // 同じ国を選んだら入れ替える
      pick[id] = n; setup();
    }, setup);
  };
  const leave = f ? () => comp(game.comp!) : pick.pk || pick.mode !== 'play' ? more : title;
  const h: Record<string, () => void> = { home: cyc('home'), away: cyc('away'), go: () => (pick.pk ? startPk() : safeKickoff()), back: leave, venue: () => venue(), uni: () => uniform(), team: () => teamBoard(pick.home, setup), team2: () => teamBoard(pick.away, setup) };
  const duo = pick.mode === 'duo', c = game.comp && compOf(game.comp);
  const skill = choice(h, 'skill', '敵の強さ', settings.skill, SKILL_NAMES, (v) => { settings.skill = v; saveSettings(); setup(); });
  const tie = choice(h, 'tie', '同点なら', pick.tie, [['draw', '引き分け'], ['extra', '延長とPK戦'], ['pk', 'PK戦']], (v) => { pick.tie = v; setup(); });
  for (const n of [3, 5, 7, 10]) h[`m${n}`] = () => { pick.half = n; setup(); };
  ui.show(`<section class="screen setup"><h2>${f ? `${KIND[game.comp!]}　${roundName(c!, f.round, f)}` : pick.pk ? 'PK戦の準備' : duo ? '2人対戦' : pick.mode === 'coach' ? '監督モード' : 'エキシビション'}</h2><div class="versus">${side('home', `${duo ? '1P' : 'あなた'}${change}`)}<div class="mid"><div class="vs"><b>VS</b><i>${pick.pk ? 'PK' : `${c ? c.half : pick.half}<small>分</small>`}</i></div>${ballSvg}</div>${side('away', `${duo ? '2P' : '相手'}${change}`)}</div>
    <div class="row opts">${f || duo ? '' : skill}${f && game.comp !== 'career' ? choice(h, 'mode', '遊び方', pick.mode, [['play', '操作する'], ['coach', '監督として指示']] as [Mode, string][], (v) => { pick.mode = v; setup(); }) : ''}${pick.pk || f ? '' : `<div class="row"><span class="lab">前後半</span>${[3, 5, 7, 10].map((n) => `<button class="btn ${pick.half === n ? 'on' : ''}" data-nav="m${n}"><span>${n}分</span></button>`).join('')}</div>${tie}`}
    ${game.comp === 'career' ? '' : `<button class="btn" data-nav="team"><span>${duo ? '1P' : ''}編成${duo ? '' : 'と戦術'}</span></button>`}${duo ? '<button class="btn" data-nav="team2"><span>2P編成</span></button>' : ''}<button class="btn" data-nav="uni"><span>服</span></button><button class="btn" data-nav="venue"><span>会場：${esc(VENUES[pick.venue].name)}</span></button><div class="row end"><button class="btn" data-nav="back"><span>もどる</span></button><button class="btn primary" data-nav="go"><span>${pick.pk ? 'はじめる' : 'キックオフ'}</span></button></div></div></section>`, h, leave, document.querySelector('.setup') ? undefined : 'go');
}
/** 会場と芝を、実際の3D表示を見ながら選ぶ */
function venue(done: () => void = setup) {
  view.wide = 1;
  const v = VENUES[pick.venue], back = () => { view.wide = 0; done(); };
  const h: Record<string, () => void> = { back };
  const redo = () => { view.setVenue(pick.venue, pick.grass); venue(done); };
  view.setSky(pick.weather, pick.time);
  for (const [w] of WEATHERS) h[`w${w}`] = () => { pick.weather = w; venue(done); };
  for (const [t] of TIMES) h[`t${t}`] = () => { pick.time = t; venue(done); };
  VENUES.forEach((q, i) => { h[`v${i}`] = () => { pick.venue = i; pick.grass = q.grass; redo(); }; });
  GRASSES.forEach((q) => { h[`g${q.id}`] = () => { pick.grass = q.id; redo(); }; });
  ui.show(`<section class="screen venue"><div><h2>${esc(v.name)}</h2><span>${esc(v.note)}</span></div><div class="venue-pick">
    <div class="row"><span>会場</span>${VENUES.map((q, i) => `<button class="btn ${i === pick.venue ? 'on' : ''}" data-nav="v${i}"><span>${esc(q.name)}</span></button>`).join('')}</div>
    <div class="row"><span>天気</span>${WEATHERS.map(([w, n]) => `<button class="btn ${w === pick.weather ? 'on' : ''}" data-nav="w${w}"><span>${n}</span></button>`).join('')}<i class="gap"></i>${TIMES.map(([t, n]) => `<button class="btn ${t === pick.time ? 'on' : ''}" data-nav="t${t}"><span>${n}</span></button>`).join('')}</div>
    <div class="row"><span>芝</span>${GRASSES.map((q) => `<button class="btn ${q.id === pick.grass ? 'on' : ''}" data-nav="g${q.id}"><span>${q.name}</span></button>`).join('')}<span class="grow"></span><button class="btn primary" data-nav="back"><span>決定</span></button></div></div></section>`,
  h, back, document.querySelector('.venue') ? undefined : `v${pick.venue}`);
}
/** 相手が2着目を着るか */
const clash = () => kits()[1];
/** 両チームの着る服を選ぶ */
function uniform() {
  const h: Record<string, () => void> = { back: setup, auto: () => { delete wear[`home:${ALL[pick.home].id}`]; delete wear[`away:${ALL[pick.away].id}`]; uniform(); } }, side = (id: 'home' | 'away', who: string) => {
    const t = ALL[pick[id]], k = `${id}:${t.id}`, two = kits()[id === 'home' ? 0 : 1];
    [false, true].forEach((v) => { h[`${id}${+v + 1}`] = () => { wear[k] = v; uniform(); }; });
    return `<div class="uni"><h3>${who}　${flagImg(t.id)}${esc(t.name)}</h3><div class="row">${[t.kit, t.away].map((q, i) => `<button class="btn ${two === !!i ? 'on' : ''}" data-nav="${id}${i + 1}"><span>${kitSvg(q)}<small>${i + 1}着目</small></span></button>`).join('')}</div></div>`;
  };
  ui.show(`<section class="screen over comp unis"><div class="head"><h2>ユニフォーム</h2><span class="grow">似た色は自動で避けます</span><button class="btn" data-nav="auto"><span>自動に戻す</span></button><button class="btn primary" data-nav="back"><span>決定</span></button></div><div class="list body">${side('home', pick.mode === 'duo' ? '1P' : 'あなた')}${side('away', pick.mode === 'duo' ? '2P' : '相手')}</div></section>`, h, setup, document.querySelector('.unis') ? undefined : 'back');
}
/** 途中の試合が残っていれば、消えることを確かめてから始める */
function safeKickoff() {
  if (pick.mode === 'duo' && !input.hasPad()) {
    ui.show('<section class="screen over"><h2>コントローラーをつないでください</h2><p>2台つなぐと、1台ずつで遊べます。1台だけのときは、1Pが画面のタッチかキーボード、2Pがコントローラーです。<br>つないだ後に、コントローラーのボタンを1度押してください。</p><button class="btn primary" data-nav="b"><span>もどる</span></button></section>', { b: setup }, setup);
    return;
  }
  if (!save.mid) { kickoff(); return; }
  ask('途中の試合があります', `「${esc(save.mid.label)}」の続きは、新しい試合を始めると消えます。`, '新しく始める', () => { save.mid = null; commit(); kickoff(); }, setup);
}
function kickoff() {
  const f = compFx(), c = game.comp && compOf(game.comp), mode: Mode = game.comp === 'career' ? 'solo' : pick.mode;
  if (!f) game = { ...plain(), tie: pick.tie }; else game.tie = isKo(c!, f) ? 'extra' : 'draw';
  game.mode = mode; chal = null; rec.reset(); stopShow();
  match = new Match({ teams: [homeTeam(), awayTeam()], halfMinutes: c ? c.half : pick.half, humans: [mode !== 'coach', mode === 'duo'], weather: pick.weather, special: settings.special, ...(mode === 'coach' && { coach: true }), ...(mode === 'solo' && { solo: myTeam(save.career!).no }), skill: c ? c.skill : settings.skill, useAway: clash(), extra: game.tie === 'extra' });
  pk = null; before = null; drill = null; view.mark = null; quality.settle();
  live = true; paused = false; view.attract = false; intro = INTRO; view.wide = 1;
  view.setMatch(match, pick.venue, pick.grass, pick.time); hud.build(match); ui.clear(); coachBar();
  hud.say(f ? roundName(c!, f.round, f) : VENUES[pick.venue].name, `${ALL[pick.home].name}　対　${ALL[pick.away].name}`, '', 2.2, [ALL[pick.home].id, ALL[pick.away].id]);
}
function startPk() {
  before = null; game = plain(); chal = null; rec.reset();
  pk = new Shootout({ teams: [dressed(teamFor(pick.home, true)), ALL[pick.away]], halfMinutes: 5, humans: [true, false], skill: settings.skill, useAway: clash(), weather: pick.weather });
  begin(pk.m);
  hud.say('PK戦', `先に蹴るのは${ALL[pk.team ? pick.away : pick.home].name}`, '', 1.8);
}
/** 同点で終わった試合の決着をPK戦でつける */
function tiePk() {
  before = match; pk = afterMatch(match);
  if (game.mode === 'coach') { pk.m.teams[0].human = true; } // 監督でも、PK戦は自分で蹴る
  begin(pk.m);
  hud.say('PK戦', `先に蹴るのは${match.teams[pk.team].data.name}`, '', 1.8);
  keepMid();
}
/** 会場を見渡す場面なしで始める */
function begin(m: Match) {
  match = m; live = true; paused = false; view.attract = false; intro = 0; view.wide = 0; hold = true; stopShow();
  view.setMatch(m, pick.venue, pick.grass, pick.time); coachBar(); quality.settle(); hud.build(m); ui.clear();
}
function pkEnd() {
  const s = pk!, g = s.results.map((l) => l.filter(Boolean).length) as [number, number];
  ending = s.winner === side() ? 'win' : 'lose';
  if (before) { finish(before, g); return; }
  ui.show(`<section class="screen over"><h2>${s.winner === 0 ? '勝利！' : '敗戦'}</h2><div class="panel"><div class="score"><span>${flagImg(ALL[pick.home].id)}${esc(ALL[pick.home].name)}</span><b>${g[0]} - ${g[1]}</b><span>${flagImg(ALL[pick.away].id)}${esc(ALL[pick.away].name)}</span></div>
    <div class="score pkr"><span>${marks(s.results[0])}</span><span></span><span>${marks(s.results[1])}</span></div></div><div class="row"><button class="btn" data-nav="title"><span>タイトルへ</span></button><button class="btn" data-nav="setup"><span>設定を変える</span></button><button class="btn primary" data-nav="again"><span>もう一度</span></button></div></section>`,
  { title, setup: () => { demo(); setup(); }, again: startPk }, null, 'again');
}
const marks = (l: boolean[], pad = 0) => [...l.map((v) => `<i class="${v ? 'o' : 'x'}"></i>`), ...Array(Math.max(0, pad - l.length)).fill('<i></i>')].join('');
const KEY_OF: Record<string, Action> = { Shift: 'dash', Z: 'pass', X: 'shoot', C: 'through', V: 'long', D: 'head' };
const DASH_HOW = { flick: '指をさっとはじくと、離すまでダッシュ', always: '動かしている間はずっとダッシュ', far: '大きく動かすとダッシュ' };
const TOUCH_OF: Record<string, string> = { A: '「パス」', B: '「ロング」', X: '「シュート」', Y: '「スルー」', RB: '「ダッシュ」', LB: '「ヘッド」' };
function drills() {
  const h: Record<string, () => void> = { back: more };
  DRILLS.forEach((d) => { h[d.id] = () => startDrill(d.id); });
  ui.show(`<section class="screen over"><h2>操作練習</h2><div class="menu wide">${DRILLS.map((d, i) => `<button class="btn ${i ? '' : 'primary'}" data-nav="${d.id}"><span>${d.name}</span></button>`).join('')}</div><button class="btn" data-nav="back"><span>もどる</span></button></section>`, h, more);
}
function startDrill(id: string) {
  pk = null; game = plain(); chal = null; rec.reset(); pick.weather = 'sunny'; pick.time = 'day';
  drill = new Drill(DRILLS.find((d) => d.id === id)!);
  begin(drill.m);
}
function drillEnd() {
  const i = DRILLS.indexOf(drill!.def), next = DRILLS[i + 1];
  ui.show(`<section class="screen over"><h2>クリア！</h2><p>${drill!.def.name}ができるようになりました。</p><div class="menu"><button class="btn primary" data-nav="next"><span>次へ：${next.name}</span></button><button class="btn" data-nav="again"><span>もう一度</span></button><button class="btn" data-nav="list"><span>練習を選ぶ</span></button><button class="btn" data-nav="title"><span>タイトルへ</span></button></div></section>`,
    { next: () => startDrill(next.id), again: () => startDrill(drill!.def.id), list: () => { demo(); drills(); }, title }, null, 'next');
}
function pause() {
  if (view.show) { skipShow(true); return; }
  if (net) { if (!ui.open && !net.over && !net.waiting && !net.paused && !net.intro) net.ls.command({ k: 'busy', v: true }); return; }
  if (live && !ui.open && (pk || drill)) {
    paused = true;
    ui.show(`<section class="screen over"><h2>一時停止</h2><div class="menu"><button class="btn primary" data-nav="go"><span>もどる</span></button>${drill ? '<button class="btn" data-nav="list"><span>練習を選ぶ</span></button>' : ''}${before ? '<button class="btn" data-nav="keep"><span>中断して保存</span></button>' : ''}<button class="btn" data-nav="config"><span>設定</span></button><button class="btn" data-nav="quit"><span>タイトルへ</span></button></div></section>`,
      { go: resume, list: () => { demo(); drills(); }, config: () => config(pause2), keep, quit: before ? quitAsk : title }, resume, 'go');
    return;
  }
  if (!live || ui.open && !paused || match.phase === 'halftime' || match.phase === 'fulltime') return;
  paused = true;
  ui.show(`<section class="screen over"><h2>一時停止</h2><div class="menu"><button class="btn primary" data-nav="go"><span>試合にもどる</span></button>
    ${subBtns()}<button class="btn" data-nav="config"><span>設定</span></button><button class="btn" data-nav="stats"><span>試合データ</span></button>${chal ? '<button class="btn" data-nav="again"><span>最初からやり直す</span></button>' : '<button class="btn" data-nav="keep"><span>中断して保存</span></button>'}<button class="btn" data-nav="quit"><span>試合をやめる</span></button></div></section>`,
  { go: resume, subs: () => subs(pause), subs2: () => subs(pause, 1), again: () => challenge(chal!), config: () => config(pause), stats: () => ui.show(`<section class="screen over"><h2>試合データ</h2>${statsHtml()}<button class="btn" data-nav="b"><span>もどる</span></button></section>`, { b: pause }, pause),
    keep, quit: quitAsk }, resume, 'go');
}
/** 交代画面を開くボタン。マイ選手では監督に任せるので出さない */
const subBtns = () => (game.mode === 'solo' ? '' : game.mode === 'duo' ? '<button class="btn" data-nav="subs"><span>1P 交代と戦術</span></button><button class="btn" data-nav="subs2"><span>2P 交代と戦術</span></button>' : '<button class="btn" data-nav="subs"><span>交代と戦術</span></button>');
function quitAsk() {
  if (chal) { const id = chal.id; demo(); challenges(id); return; }
  if (net) { ask('試合をやめますか？', '相手との対戦が終わります。', '試合をやめる', title, () => { ui.clear(); shown = false; }); return; }
  ask('試合をやめますか？', game.comp ? 'この試合の途中経過は消えます。大会の画面から、最初からやり直せます。' : 'この試合の結果は残りません。', '試合をやめる', () => { save.mid = null; commit(); const k = game.comp; title(); if (k) comp(k); }, () => { ui.clear(); pause(); });
}
/** いまの試合を保存する。続きはタイトルから */
function keepMid(): boolean {
  if (!live || drill || chal || net || (pk ? !before || pk.winner >= 0 : match.phase === 'fulltime')) return false;
  const [a, b] = match.teams, m = before ?? match, g = m.teams.map((t) => t.stats.goals);
  save.mid = { kind: pk ? 'pk' : 'match', data: pk ? freezePk(pk) : freeze(match), ...(before && { base: freeze(before) }), venue: pick.venue, grass: pick.grass, time: pick.time, ...game, label: `${a.data.name} ${g[0]}-${g[1]} ${b.data.name}` };
  return commit();
}
function keep() {
  if (keepMid()) { title(); return; }
  ui.show('<section class="screen over"><h2>保存できませんでした</h2><p>端末の空き容量が足りないか、ブラウザが保存を止めています。</p><button class="btn primary" data-nav="b"><span>もどる</span></button></section>', { b: () => { ui.clear(); pause(); } }, null);
}
function resumeMid(m: Mid) {
  game = { tie: m.tie, comp: m.comp, fx: m.fx, mode: m.mode ?? 'play' }; pick.mode = m.mode === 'coach' || m.mode === 'duo' ? m.mode : 'play'; chal = null; rec.reset();
  pick.venue = Math.min(VENUES.length - 1, Math.max(0, m.venue)); pick.grass = m.grass;
  before = m.base ? thaw(m.base) : null; drill = null; view.mark = null;
  pk = m.kind === 'pk' ? thawPk(m.data) : null;
  const q = pk ? pk.m : thaw(m.data);
  pick.home = ALL.indexOf(teamOf(q.teams[0].data.id)); pick.away = ALL.indexOf(teamOf(q.teams[1].data.id)); pick.weather = q.opts.weather ?? 'sunny'; pick.time = m.time ?? 'day';
  begin(q);
  if (q.phase === 'halftime') halftime(); else pause();
}
const pause2 = () => { ui.clear(); pause(); };
function resume() { paused = false; ui.clear(); }

/** 編成画面。model は開くたびに今の状態から作り直す */
let reboard: (() => void) | null = null;
function board(model: () => BoardModel, back: () => void, st: BoardState = { tab: 'men', sel: -1, look: -1 }, open = true) {
  const h: Record<string, () => void> = { back }, m = model();
  const html = boardHtml(m, st, h, () => board(model, back, st, false));
  reboard = () => board(model, back, st, false);
  ui.show(html, h, st.sel >= 0 || st.look >= 0 ? () => { st.sel = st.look = -1; board(model, back, st, false); } : back, open ? 'back' : undefined);
}
const boardColor = (t: TeamData) => (lum(t.kit.shirt) > 0.62 ? t.kit.shorts : t.kit.shirt);
/** 試合前の編成。変えるたびに保存する */
function teamBoard(i: number, back: () => void) {
  const t = ALL[i], by = (n: number) => t.players.find((q) => q.no === n)!;
  board(() => {
    const p = planOf(t), put = (q: Plan) => setPlan(t, q);
    return {
      title: `${t.name}の編成`, color: boardColor(t), formation: p.formation, slots: FORMATIONS[p.formation], on: p.lineup.map((n) => ({ info: by(n) })),
      bench: t.players.filter((q) => !p.lineup.includes(q.no)), tactics: p.tactics, left: null,
      swap: (a, b) => { [p.lineup[a], p.lineup[b]] = [p.lineup[b], p.lineup[a]]; put(p); },
      sub: (s, no) => { p.lineup[s] = no; put(p); }, cancel: () => {},
      setFormation: (f) => put(changeFormation(t, p, f)), setTactics: (x) => put({ ...p, tactics: { ...p.tactics, ...x } }),
      best: () => put({ ...p, lineup: bestLineup(t, p.formation) }), reset: () => setPlan(t, null),
    };
  }, back);
}
/** 試合中の交代・陣形・戦術 */
function subs(back: () => void, k: TeamId = 0) {
  board(() => {
    const t = match.teams[k], at = t.slots.map((_, i) => match.p.find((p) => p.team === k && p.slot === i && !p.off) ?? null);
    return {
      title: game.mode === 'duo' && !net ? `${k + 1}P 交代と戦術` : '交代と戦術', color: boardColor(t.data), formation: t.formation, slots: t.slots, bench: t.bench, tactics: t.tactics, left: MAX_SUBS - t.subs - t.pending.length,
      on: at.map((p) => p && { info: p.info, stamina: p.stamina, next: t.bench.find((q) => q.no === t.pending.find((s) => s.out === p.id)?.in) }),
      ...(net ? netBoard(at) : { swap: (a: number, b: number) => { if (at[a] && at[b]) match.swapSlots(at[a], at[b]); },
      sub: (s: number, no: number) => { t.pending.push({ out: at[s]!.id, in: no }); }, cancel: (s: number) => { t.pending = t.pending.filter((q) => q.out !== at[s]!.id); },
      setFormation: (f: string) => match.setFormation(k, f), setTactics: (x: Partial<Tactics>) => { Object.assign(t.tactics, x); } }),
    };
  }, back);
}
function statsHtml(slim = false) {
  const [a, b] = match.teams.map((t) => t.stats), poss = a.poss + b.poss || 1;
  const row = (n: string, x: number, y: number, u = '') => { const s = x + y || 1; return `<div><span class="l"><span>${x}${u}</span><i style="--v:${(x / s) * 78}%"></i></span><span>${n}</span><span class="r"><span>${y}${u}</span><i style="--v:${(y / s) * 78}%"></i></span></div>`; };
  const pa = Math.round((a.poss / poss) * 100), rate = (s: typeof a) => Math.round((s.passOk / (s.passes || 1)) * 100);
  const goals = (t: number) => `<div>${match.goals.filter((g) => g.team === t).map((g) => `${esc(g.name)}${g.own ? '（OG）' : ''} ${g.min}分`).join('<br>')}</div>`;
  return `<div class="panel ${slim ? 'slim' : ''}"><div class="score"><span>${flagImg(match.teams[0].data.id)}${esc(match.teams[0].data.name)}</span><b>${a.goals} - ${b.goals}</b><span>${flagImg(match.teams[1].data.id)}${esc(match.teams[1].data.name)}</span></div><div class="scorers">${goals(0)}${goals(1)}</div>
    <div class="stats">${row('ボール支配率', pa, 100 - pa, '%')}${row('シュート', a.shots, b.shots)}${row('枠内シュート', a.onTarget, b.onTarget)}${row('パス成功率', rate(a), rate(b), '%')}${row('コーナーキック', a.corners, b.corners)}${row('ファウル', a.fouls, b.fouls)}${row('オフサイド', a.offsides, b.offsides)}${row('警告', a.yellow, b.yellow)}${row('退場', a.red, b.red)}</div></div>`;
}
function halftime() {
  if (net) { netWait(); return; }
  keepMid();
  const [n, go, say] = match.half === 1 ? ['ハーフタイム', '後半を始める', '後半キックオフ'] : match.half === 2 ? ['90分で決着つかず', '延長戦を始める', '延長前半'] : ['延長前半終了', '延長後半を始める', '延長後半'];
  ui.show(`<section class="screen over"><h2>${n}</h2>${statsHtml()}<div class="row"><button class="btn" data-nav="keep"><span>中断して保存</span></button>${subBtns()}<button class="btn primary" data-nav="go"><span>${go}</span></button></div></section>`,
    { keep, subs: () => subs(halftime), subs2: () => subs(halftime, 1), go: () => { ui.clear(); match.nextHalf(); hud.say(say, '', '', 1.2); } }, null, 'go');
}
function fulltime() {
  const [a, b] = match.teams.map((t) => t.stats.goals);
  if (chal) { chalEnd(chal.ok([a, b], match)); return; }
  if (net?.waiting) { netWait(); return; }
  if (a === b && game.tie !== 'draw') {
    ending = 'result';
    ui.show(`<section class="screen over"><h2>決着はPK戦へ</h2>${statsHtml()}<div class="row"><button class="btn primary" data-nav="go"><span>PK戦を始める</span></button></div></section>`, { go: tiePk }, null, 'go');
    return;
  }
  ending = a === b ? 'result' : a > b === (side() === 0) ? 'win' : 'lose';
  finish(match);
}
/** 試合の決着。記録と大会に結果を入れて保存し、結果画面を出す */
function finish(m: Match, pks?: [number, number]) {
  match = m; before = null; pk = null; if (!net) save.mid = null;
  const g = m.teams.map((t) => t.stats.goals) as [number, number], id = m.teams.map((t) => t.data.id);
  const goals: Goal[] = m.goals.map((q) => ({ team: id[q.team], no: q.no, name: q.name, own: q.own, assist: q.assist }));
  const k = game.comp, f = compFx(), c = k && compOf(k), won = pks && g[0] === g[1] ? pks : g, best = mvp(m), notes: string[] = [];
  if (best) notes.push(`この試合の最優秀選手：${flagImg(id[best.team])}${esc(best.name)}（採点 ${best.v.toFixed(1)}）`);
  if (game.mode === 'solo') {
    const no = m.opts.solo!, s = m.ps[`0:${no}`] ?? { g: 0, a: 0 };
    notes.unshift(gainText(afterGame(save.career!, rating(m, 0, no), s, won[0] > won[1])));
  } else if (game.mode !== 'duo' && !net && k !== 'club') { addRecord(id[0], id[1], g, pks, goals); notes.push(`育成ポイント +${earn(teamOf(id[0]), won, c ? c.skill : settings.skill)}`); }
  const  turn = (v: [number, number]): [number, number] => (f!.h === id[0] ? v : [v[1], v[0]]);
  if (f && c && !f.r) { record(c, f, { g: turn(g), ...(m.half > 2 && { extra: true }), ...(pks && { pk: turn(pks) }) }, goals); step(c); if (k === 'club') clubRound(f, goals, m.p.filter((p) => p.team === 0).map((p) => p.info.no).concat(Object.keys(m.ps).filter((q) => q.startsWith('0:')).map((q) => +q.slice(2)))); }
  if (!net) commit();
  const duo = game.mode === 'duo';
  const b = (i: string, n: string, p = '') => `<button class="btn ${p}" data-nav="${i}"><span>${n}</span></button>`;
  const show = () => ui.show(`<section class="screen over"><h2>${ending === 'result' ? '引き分け' : duo ? `${ending === 'win' ? 1 : 2}Pの勝利！` : ending === 'win' ? '勝利！' : '敗戦'}${pks ? `　PK ${pks[0]}-${pks[1]}` : ''}</h2>${statsHtml(true)}<p class="notes">${notes.map((n) => `<span>${n}</span>`).join('　')}</p><div class="row">${lights()}${net ? b('title', 'タイトルへ') + b('room', '部屋にもどる', 'primary') : k ? b('comp', k === 'club' ? 'クラブへもどる' : '大会へもどる', 'primary') : b('title', 'タイトルへ') + b('setup', 'チームを選び直す') + b('again', 'もう一度対戦', 'primary')}</div></section>`,
    { title, room: () => { demo(); online.back(); }, comp: () => { title(); comp(k!); }, setup: () => { demo(); setup(); }, again: kickoff, lights: () => highlights(show) }, null, net ? 'room' : k ? 'comp' : 'again');
  show();
}
const gainText = (g: Gain) => `<b>あなたの採点 ${g.v.toFixed(1)}</b>　成長 +${g.pts}pt${g.call ? `　代表の評価 ${g.call > 0 ? '+' : ''}${g.call}` : ''}`;

// ───────── 大会 ─────────
/** 自分の次の試合まで進め、大会が終わったら記録する */
function step(c: Comp) {
  // トーナメントで敗退した後は、画面で「最後まで進める」を押すまで止めておく
  while (!c.champion && !nextFor(c) && (c.kind === 'league' || alive(c) || c.round === 2)) advance(c);
  if (c.champion && c !== save.career?.comp && c !== save.club?.comp) addHistory(c);
}
type Tab = 'me' | 'fx' | 'table' | 'ko' | 'rank';
const KIND = { cup: 'トーナメント', league: 'リーグ戦', career: 'マイ選手', club: '経営モード' };
const careerDeps: CareerDeps = { ui, choice, pickTeam, nations: WORLD, done: () => comp('career'), title };
/** 経営モードで、自分の試合が終わった後のことをまとめて進める */
function clubRound(f: Fixture, goals: Goal[], on: number[]) { const q = save.club!; addGoals(q, goals); afterRound(q, f, on); }
const clubDeps: ClubDeps = {
  ui, choice, ask, title,
  go: () => { const c = save.club!, f = nextFor(c.comp)!; game = { ...plain(), comp: 'club', fx: f.id }; atMatch('club', f); view.setVenue(pick.venue, pick.grass); setup(); },
  auto: () => askAuto('club', () => comp('club')),
  board: () => teamBoard(ALL.indexOf(teamOf(myId(save.club!))), () => { readyClub(save.club); commit(); comp('club'); }),
  rest: () => { toMyMatch(save.club!.comp); commit(); comp('club'); },
  next: () => { if (save.mid?.comp === 'club') save.mid = null; return nextTerm(save.club!); },
  quit: () => { if (save.mid?.comp === 'club') save.mid = null; save.club = null; readyClub(null); commit(); comp('club'); },
};
function comp(kind: CompId, tab?: Tab, note = '') {
  if (kind === 'club') { game = plain(); if (save.club) { readyClub(save.club); clubScreen(save.club, clubDeps, undefined, note); } else clubNew(clubDeps, () => comp('club')); return; }
  const c = compOf(kind), me = kind === 'career' ? save.career : null;
  if (!c) { if (kind === 'career') careerNew(careerDeps); else if (kind === 'cup') cupSetup(); else leagueSetup(); return; }
  game = plain();
  const cup = c.kind === 'cup', f = nextFor(c), ko = cup && c.round > 2, t = tab ?? (me ? 'me' : ko ? 'ko' : 'table'), back = title;
  const h: Record<string, () => void> = {
    back,
    go: () => { game = { ...plain(), comp: kind, fx: f!.id }; atMatch(kind, f!); setup(); },
    auto: () => askAuto(kind, () => comp(kind, t)),
    stage: () => { const w = nextStage(me!, seed()); commit(); comp(kind, 'me', w === 'world' ? `${esc(me!.name)}が${teamLabel(me!.country)}代表に選ばれました！` : `${me!.season}年目のシーズンが始まります`); },
    rest: () => { toMyMatch(c); if (!me) addHistory(c); commit(); comp(kind, t); },
    fresh: () => (me ? ask('この選手を引退させますか？', `${esc(me.name)}の記録は消えます。残したいときは、先に「記録とセーブ」の保存枠へ保存してください。`, '引退して作り直す', fresh, () => comp(kind, t)) : c.champion ? fresh() : ask('新しい大会を始めますか？', 'いまの大会の途中経過は消えます。残したいときは、先に「記録とセーブ」の保存枠へ保存してください。', '新しく始める', fresh, () => comp(kind, t))),
  };
  const fresh = () => { if (save.mid?.comp === kind) save.mid = null; save[kind] = null; commit(); comp(kind); };
  const now2 = note ? `<p class="notes">${note}</p>` : '';
  const tabs: [Tab, string][] = [...(me ? [['me', '選手'] as [Tab, string]] : []), ['table', cup ? '予選の順位' : '順位表'], ...(cup ? [['ko', '決勝トーナメント'] as [Tab, string]] : []), ['fx', '日程と結果'], ['rank', '得点ランキング']];
  for (const [i] of tabs) h[`t-${i}`] = () => comp(kind, i);
  const now = c.champion ? `<span class="nextm">優勝　${teamLabel(c.champion)}<em>あなたの成績：${place(c)}</em></span>${me ? `<button class="btn primary" data-nav="stage"><span>${!me.world && me.call >= CALL ? '代表に合流する' : '次のシーズンへ'}</span></button>` : '<button class="btn primary" data-nav="fresh"><span>新しい大会</span></button>'}`
    : f ? `<span class="nextm">${roundName(c, f.round, f)}<em>${teamLabel(c.me)}　対　${teamLabel(f.h === c.me ? f.a : f.h)}</em></span><button class="btn" data-nav="auto"><span>自動で決める</span></button><button class="btn primary" data-nav="go"><span>試合へ</span></button>`
    : `<span class="nextm">${place(c)}で終了<em>残りの試合の行方を見届けましょう</em></span><button class="btn primary" data-nav="rest"><span>最後まで進める</span></button>`;
  ui.show(`<section class="screen over comp"><div class="head"><h2>${KIND[kind]}</h2>${now}</div>
    <div class="row tabs">${tabs.map(([i, n]) => `<button class="btn ${i === t ? 'on' : ''}" data-nav="t-${i}"><span>${n}</span></button>`).join('')}<span class="grow"></span>${me ? '<button class="btn" data-nav="fresh"><span>引退する</span></button>' : c.champion ? '' : '<button class="btn" data-nav="fresh"><span>やり直す</span></button>'}<button class="btn" data-nav="back"><span>タイトルへ</span></button></div>
    ${now2}<div class="list body">${t === 'me' && me ? careerBody(me, h, careerDeps, () => comp(kind, 'me')) : t === 'table' ? tablesHtml(c) : t === 'ko' ? bracketHtml(c) : t === 'fx' ? fixturesHtml(c) : compRank(c)}</div></section>`, h, back, document.querySelector('.comp') ? undefined : f ? 'go' : c.champion ? (me ? 'stage' : 'fresh') : 'rest');
  if (t === 'ko') [...document.querySelectorAll('.bracket .mine')].pop()?.scrollIntoView({ block: 'center', inline: 'center' });
}
/** 大会の試合の、対戦相手と会場と空模様を決める */
function atMatch(kind: CompId, f: Fixture) {
  const c = compOf(kind)!, foe = f.h === c.me ? f.a : f.h, q = kind === 'club' ? save.club : null;
  pick.pk = false; pick.home = ALL.indexOf(teamOf(c.me)); pick.away = ALL.indexOf(teamOf(foe));
  if (q) { pick.venue = (f.h === c.me ? q.at : q.world ? f.id : kno(foe)) % VENUES.length; pick.grass = VENUES[pick.venue].grass; }
  rollSky(c.seed + f.id);
}
function askAuto(kind: CompId, no: () => void) {
  const go = (watch: boolean) => () => { if (save.mid?.comp === kind) save.mid = null; autoPlay(kind, watch); };
  ui.show('<section class="screen over"><h2>試合を飛ばして結果を見ますか？</h2><p>チームの強さをもとに結果を決めます。ハイライトでは、得点と惜しい場面だけを見られます。</p><div class="row"><button class="btn" data-nav="no"><span>やめる</span></button><button class="btn" data-nav="yes"><span>結果だけ見る</span></button><button class="btn primary" data-nav="watch"><span>ハイライトを見る</span></button></div></section>', { no, yes: go(false), watch: go(true) }, no, 'watch');
}
/** 自分の試合を自動で決める。マイ選手では、その試合の働きも決める。watch なら結果の前にハイライトを流す */
function autoPlay(kind: CompId, watch: boolean) {
  const c = compOf(kind)!, f = nextFor(c)!, me = kind === 'career' ? save.career : null, my = me && myTeam(me), home = f.h === c.me;
  game = { ...plain(), comp: kind, fx: f.id }; atMatch(kind, f);
  // 結果を入れると顔ぶれが変わることがあるので、試合の時の姿を先に写しておく
  const on = [...teamOf(c.me).lineup], teams = structuredClone([homeTeam(), awayTeam()]) as [TeamData, TeamData], useAway = clash(), weather = pick.weather;
  const { r, goals } = playAuto(c, f, (id) => (my && id === c.me ? my.team : teamOf(id)));
  const turn = (v: [number, number]) => (home ? v : [v[1], v[0]]), g = turn(r.g), pks = r.pk && turn(r.pk), d = pks ? pks[0] - pks[1] : g[0] - g[1];
  const note = me ? gainText(autoGame(me, goals, my!.no, d, new Rng(seed()))) : '', sd = c.seed + f.id * 31;
  step(c); if (kind === 'club') clubRound(f, goals, on); commit();
  ending = d > 0 ? 'win' : d < 0 ? 'lose' : 'result'; rec.reset(); stopShow();
  const beats = timeline(teams, goals, r, sd);
  const l = (t: TeamId) => beats.filter((b) => b.goal && b.team === t).map((b) => `${esc(teams[t].players.find((p) => p.no === b.who)?.name ?? '')} ${b.min}分`).join('<br>') || '－';
  const show = () => ui.show(`<section class="screen over"><h2>${d > 0 ? '勝利！' : d < 0 ? '敗戦' : '引き分け'}</h2><div class="panel"><div class="score"><span>${flagImg(teams[0].id)}${esc(teams[0].name)}</span><b>${g[0]} - ${g[1]}</b><span>${flagImg(teams[1].id)}${esc(teams[1].name)}</span></div>${pks ? `<p class="notes">PK ${pks[0]}-${pks[1]}</p>` : ''}<div class="scorers"><div>${l(0)}</div><div>${l(1)}</div></div></div>${note ? `<p class="notes">${note}</p>` : ''}<div class="row"><button class="btn" data-nav="lights"><span>ハイライト</span></button><button class="btn primary" data-nav="ok"><span>${kind === 'club' ? 'クラブへもどる' : '大会へもどる'}</span></button></div></section>`,
    { ok: () => { title(); comp(kind); }, lights: () => (rec.clips.length ? highlights(show) : digest()) }, null, 'ok');
  const digest = () => {
    ui.show('<section class="screen over"><h2>ハイライトを準備しています…</h2></section>', {}, null);
    maker = new SceneMaker({ teams, skill: c.skill, useAway, weather }, beats, sd);
    made = () => {
      const clips = maker!.clips; maker = null;
      if (!clips.length) { show(); return; }
      const m = thaw(freeze(clips[0].m)); m.phase = 'fulltime';
      begin(m); rec.clips = clips; highlights(show);
    };
  };
  if (watch) digest(); else show();
}
const plan = { me: 'japan', draw: false, half: 5, legs: 1 as 1 | 2, ids: ['japan'] };
const seed = () => Math.floor(Math.random() * 2 ** 31);
/** 大会の準備で共通の項目 */
function common(h: Record<string, () => void>, redo: () => void, all = false) {
  if (!all && shelfOf(plan.me) !== SHELVES[0]) { plan.me = 'japan'; plan.ids = ['japan']; } // 世界大会は国だけ
  h.me = () => pickTeam('あなたのチーム', plan.me, all ? ALL : WORLD, (t) => {
    const s = shelfOf(t.id), same = s === shelfOf(plan.me);
    // 同じ棚なら顔ぶれを残す。ほかのリーグに移ったら、そのリーグの全チームにする
    plan.ids = same ? [t.id, ...plan.ids.filter((i) => i !== plan.me && i !== t.id)] : s === SHELVES[0] ? [t.id] : [t.id, ...s.teams.filter((q) => q !== t).map((q) => q.id)];
    plan.me = t.id; redo();
  }, redo);
  h.back = title;
  return `<div class="row"><span class="lab">あなたのチーム</span><button class="btn" data-nav="me"><span>${teamLabel(plan.me)}</span></button></div>
    ${choice(h, 'skill', '敵の強さ', settings.skill, SKILL_NAMES, (v) => { settings.skill = v; saveSettings(); redo(); })}
    ${choice(h, 'half', '前後半', String(plan.half), [['3', '3分'], ['5', '5分'], ['7', '7分'], ['10', '10分']], (v) => { plan.half = +v; redo(); })}`;
}
function cupSetup() {
  const h: Record<string, () => void> = {}, rows = common(h, cupSetup);
  h.go = () => { save.cup = newCup(plan.me, plan.half, settings.skill, seed(), plan.draw); commit(); comp('cup'); };
  ui.show(`<section class="screen over comp cset"><div class="head"><h2>トーナメントの準備</h2><span class="grow"></span><button class="btn" data-nav="back"><span>もどる</span></button><button class="btn primary" data-nav="go"><span>大会を始める</span></button></div><div class="list body conf fields">${rows}
    ${choice(h, 'draw', '組み合わせ', plan.draw ? 'y' : 'n', [['n', '決まった組'], ['y', '抽選']], (v) => { plan.draw = v === 'y'; cupSetup(); })}
    <p>48か国が4か国ずつ12組で予選を戦い、32チームが決勝トーナメントへ進みます。決勝トーナメントの同点は、延長とPK戦で決めます。</p></div></section>`, h, title, document.querySelector('.cset') ? undefined : 'go');
}
function leagueSetup() {
  const h: Record<string, () => void> = {}, rows = common(h, leagueSetup, true), n = plan.ids.length, src = shelfOf(plan.me), max = Math.min(20, src.teams.length), ks = [...new Set([4, 8, 12, 16, 20].filter((k) => k < max)), max], u = src === SHELVES[0] ? 'か国' : 'チーム';
  for (const k of ks) h[`n${k}`] = () => {
    // 強さの近い相手を中心に、毎回少し違う顔ぶれにする
    const me = strength(teamOf(plan.me));
    plan.ids = [plan.me, ...src.teams.filter((t) => t.id !== plan.me).map((t) => ({ t, d: Math.abs(strength(t) - me) + Math.random() * 6 })).sort((a, b) => a.d - b.d).slice(0, k - 1).map((x) => x.t.id)];
    leagueSetup();
  };
  h.pick = () => leaguePick();
  h.go = () => { save.league = newLeague(plan.me, plan.ids, plan.legs, plan.half, settings.skill, seed()); step(save.league); /* 初節が休みのこともある */ commit(); comp('league'); };
  ui.show(`<section class="screen over comp cset"><div class="head"><h2>リーグ戦の準備</h2><span class="grow"></span><button class="btn" data-nav="back"><span>もどる</span></button><button class="btn primary" data-nav="go" ${n < 4 ? 'disabled' : ''}><span>リーグ戦を始める</span></button></div><div class="list body conf fields">${rows}
    ${choice(h, 'legs', '対戦の回数', String(plan.legs), [['1', '1回戦総当たり'], ['2', '2回戦総当たり']], (v) => { plan.legs = +v as 1 | 2; leagueSetup(); })}
    <div class="row"><span class="lab">参加${src === SHELVES[0] ? '国' : 'チーム'}</span>${ks.map((k) => `<button class="btn ${n === k ? 'on' : ''}" data-nav="n${k}"><span>${k === src.teams.length ? `全${k}` : k}</span></button>`).join('')}<button class="btn" data-nav="pick"><span>自分で選ぶ</span></button></div>
    <p>${n < 4 ? `4〜${max}${u}を選んでください。` : `${src === SHELVES[0] ? '' : `${leagueImg(src.id)}${src.name}　`}${n}${u}、全${(n % 2 ? n : n - 1) * plan.legs}節：${plan.ids.map((i) => esc(teamOf(i).name)).join('、')}`}</p></div></section>`, h, title, document.querySelector('.cset') ? undefined : n < 4 ? 'n8' : 'go');
}
function leaguePick() {
  const h: Record<string, () => void> = { back: leagueSetup }, n = plan.ids.length, src = shelfOf(plan.me), l = src.teams, max = Math.min(20, l.length);
  for (const t of l) h[t.id] = () => { if (t.id === plan.me) return; const on = plan.ids.includes(t.id); if (on) plan.ids = plan.ids.filter((i) => i !== t.id); else if (n < max) plan.ids.push(t.id); leaguePick(); };
  ui.show(`<section class="screen over"><div class="head"><h2>${src.name}</h2><span class="grow">${n} / ${max}（4チーム以上）</span><button class="btn primary" data-nav="back"><span>決定</span></button></div><div class="list nats">${l.map((t) => natBtn(t, t.id, plan.ids.includes(t.id) ? 'on' : '')).join('')}</div></section>`, h, leagueSetup, document.querySelector('.nats') ? undefined : 'back');
}

// ───────── 記録とセーブ ─────────
const when = (t: number) => new Date(t).toLocaleString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
/** ブラウザに、このゲームのデータを勝手に消さないよう頼む。結果は「セーブ」の画面で伝える */
declare const __SW__: boolean;
let kept: boolean | null = null;
const askKeep = () => { void (async () => { try { kept = !!(await navigator.storage?.persisted?.()) || !!(await navigator.storage?.persist?.()); } catch { kept = false; } })(); };
const home = () => !!WIN || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || (navigator as { standalone?: boolean }).standalone === true;
const keepNote = () => (kept || home() ? '' : '<br><b>ブラウザは、しばらく遊ばないと保存したデータを消すことがあります。</b>ホーム画面に追加するか、ときどきファイルに書き出しておくと安心です。');
function records(tab: 'rec' | 'goal' | 'save', note = '') {
  const r = save.records, h: Record<string, () => void> = { back: title, rec: () => records('rec'), goal: () => records('goal'), save: () => records('save') };
  let body: string;
  if (tab === 'rec') {
    const line = (n: string, v: string) => `<div><span>${n}</span><b>${v}</b></div>`;
    body = `<div class="recs">${line('試合', `${r.played}`)}${line('勝ち・分け・負け', `${r.w}・${r.d}・${r.l}`)}${line('得点・失点', `${r.gf}・${r.ga}`)}${line('トーナメント優勝', `${r.cups}回`)}${line('リーグ戦優勝', `${r.leagues}回`)}${r.best ? line('一番の大勝', `${teamLabel(r.best.me)} ${r.best.g[0]}-${r.best.g[1]} ${teamLabel(r.best.vs)}`) : ''}</div>
      <h3>大会の成績</h3>${r.history.length ? r.history.map((q) => `<div class="hist"><span>${esc(when(q.at))}</span><span>${KIND[q.kind]}</span><span>${teamLabel(q.me)}</span><b>${esc(q.place)}</b></div>`).join('') : '<p class="note">まだ終わった大会がありません。</p>'}`;
  } else if (tab === 'goal') body = rankHtml([...r.scorers].filter((q) => q.goals || q.assists).sort((a, b) => b.goals - a.goals || b.assists - a.assists), '', 'あなたのチームの選手が得点すると、ここに通算の記録が残ります。');
  else {
    const slots = [1, 2, 3].map((i) => {
      const q = readSlot(i), info = q ? `${when(q.at)}<br>${[q.cup && `トーナメント ${esc(teamOf(q.cup.me).name)}`, q.league && `リーグ戦 ${esc(teamOf(q.league.me).name)}`, q.career && `マイ選手 ${esc(q.career.name)}`, q.club && `経営 ${esc(q.club.name)}（${q.club.season}年目）`, q.mid && `途中の試合 ${esc(q.mid.label)}`, `通算${q.records.played}試合`].filter(Boolean).join('、')}` : '空き';
      const put = () => records('save', writeSlot(i) ? `保存枠${i}に保存しました。` : '保存できませんでした。端末の空き容量を確かめてください。');
      h[`w${i}`] = () => (q ? ask(`保存枠${i}に上書きしますか？`, info, '上書きする', put, () => records('save')) : put());
      h[`l${i}`] = () => ask(`保存枠${i}を読み込みますか？`, 'いまの大会、マイ選手、経営モード、途中の試合、記録、編成、編集、育成が、保存枠の内容に置き換わります。', '読み込む', () => records('save', loadSlot(i) ? `保存枠${i}を読み込みました。` : '読み込めませんでした。'), () => records('save'));
      return `<div class="slot"><b>保存枠${i}</b><span>${info}</span><button class="btn" data-nav="w${i}"><span>保存</span></button><button class="btn" data-nav="l${i}" ${q ? '' : 'disabled'}><span>読み込む</span></button></div>`;
    }).join('');
    h.out = () => void exportFile();
    h.in = () => openFile('.json,application/json', async (x) => {
      const t = await x.text().catch(() => '');
      ask('このファイルを読み込みますか？', 'いまの大会、マイ選手、経営モード、途中の試合、記録、編成、編集、育成が、ファイルの内容に置き換わります。', '読み込む', () => { let m = 'ファイルを読み込みました。'; try { importText(t); } catch { m = 'このファイルは読み込めませんでした。今のデータはそのままです。'; } records('save', m); }, () => records('save'));
    });
    body = `<p class="note">大会・マイ選手・経営モード・途中の試合・記録・編成・編集・育成は、進むたびに自動で保存しています。別に残しておきたいときに、保存枠やファイルを使ってください。${keepNote()}</p>${slots}<div class="row"><button class="btn" data-nav="out"><span>ファイルに書き出す</span></button><button class="btn" data-nav="in"><span>ファイルから読み込む</span></button></div><p class="msg" role="status">${note}</p>`;
  }
  const b = (i: string, n: string) => `<button class="btn ${i === tab ? 'on' : ''}" data-nav="${i}"><span>${n}</span></button>`;
  ui.show(`<section class="screen over comp"><div class="head"><h2>記録とセーブ</h2>${b('rec', '記録')}${b('goal', '通算得点')}${b('save', 'セーブ')}<span class="grow"></span><button class="btn primary" data-nav="back"><span>もどる</span></button></div><div class="list body">${body}</div></section>`, h, title, document.querySelector('.comp') ? undefined : 'back');
}
/** 端末のファイル選択を開く */
function openFile(accept: string, ok: (f: File) => void) {
  const f = document.createElement('input');
  f.type = 'file'; f.accept = accept; f.hidden = true; document.body.append(f);
  f.onchange = () => { const x = f.files?.[0]; f.remove(); if (x) ok(x); };
  f.oncancel = () => f.remove();
  f.click();
}
async function exportFile() {
  const d = new Date(), name = `eleven-odyssey-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`, file = new File([exportText()], name, { type: 'application/json' });
  // iPhoneのホーム画面から開いたときは、共有メニューの「"ファイル"に保存」を使う
  if (input.device === 'touch' && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); records('save', '書き出しました。'); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  const a = document.createElement('a'), u = URL.createObjectURL(file);
  a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 10000);
  records('save', `${name} を書き出しました。`);
}
let editing = false;
/** 項目を横に並べた選択肢。押すとその場で反映 */
function choice<T extends string>(h: Record<string, () => void>, id: string, label: string, now: T, opts: [T, string][], set: (v: T) => void) {
  return `<div class="row"><span class="lab">${label}</span>${opts.map(([v, n]) => { h[`${id}-${v}`] = () => set(v); return `<button class="btn ${v === now ? 'on' : ''}" data-nav="${id}-${v}"><span>${n}</span></button>`; }).join('')}</div>`;
}
/** 選手の大きさ。1〜10で、5がふつう */
function camRow(h: Record<string, () => void>, redo: () => void) {
  const set = (d: number) => () => { settings.cam = Math.min(10, Math.max(1, settings.cam + d)); redo(); };
  h['cam-'] = set(-1); h['cam+'] = set(1);
  return `<div class="row vol cam"><span class="lab">選手の大きさ</span><button class="btn" data-nav="cam-"><span>－</span></button><i style="--v:${settings.cam * 10}%"></i><b>${settings.cam}</b><button class="btn" data-nav="cam+"><span>＋</span></button>${settings.cam === 5 ? '<span style="margin-left:12px">ふつう</span>' : ''}</div>`;
}
let cfgTab: 'play' | 'ctrl' | 'view' = 'ctrl';
function config(back: () => void) {
  const h: Record<string, () => void> = { back, 't-play': () => { cfgTab = 'play'; config(back); }, 't-ctrl': () => { cfgTab = 'ctrl'; config(back); }, 't-view': () => { cfgTab = 'view'; config(back); }, keys: () => keys(() => config(back)), edit: () => editPad(() => config(back)), sound: () => sounds(() => config(back)) };
  const redo = () => { saveSettings(); config(back); };
  const how = settings.touch === 'puni' ? `左半分をゆっくりなぞると小走り、${DASH_HOW[settings.dash]}。右半分はタップでパス、長押しでシュート、上へはじくとスルーパス、横へはじくとロングパス、下へはじくとヘディングダッシュ。` : settings.touch === 'flick' ? `左半分をなぞって移動、右のボタンでパスやシュート。ボタンを押したままはじくと、蹴り方が変わります。パスとスルーは上下で浮き球、シュートは上でループ、下で巻く、横で強く。守備のプレスは横で待ち構え、上で味方も呼びます。切替は、はじいた向きの選手へ。` : `左のスティックで移動、右のボタンでパスやシュート。スティックをゆっくり倒すと小走り、${DASH_HOW[settings.dash]}。`;
  const body = cfgTab === 'play' ? [
    choice(h, 'sup', '必殺シュート', settings.special ? 'y' : 'n', [['y', 'あり'], ['n', 'なし']], (v) => { settings.special = v === 'y'; redo(); }),
    choice(h, 'rep', 'ゴールのリプレイ', settings.replay ? 'y' : 'n', [['y', 'あり'], ['n', 'なし']], (v) => { settings.replay = v === 'y'; redo(); }),
    '<p>必殺シュートは、ゲージがたまった時に「必殺」ボタンを押すと打てます。</p>',
  ] : cfgTab === 'ctrl' ? [
    choice(h, 'touch', 'スマホの操作', settings.touch, [['puni', 'なぞり操作'], ['flick', 'はじくボタン'], ['pad', '画面のコントローラー']], (v) => { settings.touch = v; redo(); }),
    choice(h, 'dash', 'ダッシュ', settings.dash, [['flick', 'はじく'], ['always', 'いつも'], ['far', '大きく倒す']], (v) => { settings.dash = v; redo(); }),
    `<p>${how}</p>`,
    `<div class="row"><button class="btn" data-nav="edit" ${settings.touch === 'puni' ? 'disabled' : ''}><span>大きさ・位置・濃さを調整</span></button><button class="btn" data-nav="keys"><span>キーとパッドの割り当て</span></button></div>`,
  ] : [
    choice(h, 'q', '画質', settings.quality, [['auto', '自動'], ['low', '軽い'], ['mid', '標準'], ['high', 'きれい']], (v) => { settings.quality = v; quality.apply(); redo(); }),
    camRow(h, redo),
    choice(h, 'radar', '全体マップ', settings.radar, [['off', 'なし'], ['small', '小さく'], ['big', '大きく']], (v) => { settings.radar = v; redo(); }),
    '<p>動きが重いときは、画質を「軽い」にしてください。試合の速さは変わりません。</p>',
  ];
  const tab = (i: typeof cfgTab, n: string) => `<button class="btn ${cfgTab === i ? 'on' : ''}" data-nav="t-${i}"><span>${n}</span></button>`;
  ui.show(`<section class="screen over comp"><div class="head"><h2>設定</h2>${tab('play', '試合')}${tab('ctrl', '操作')}${tab('view', '画面')}<button class="btn" data-nav="sound"><span>音の設定</span></button><span class="grow"></span><button class="btn primary" data-nav="back"><span>もどる</span></button></div><div class="list body conf fields">${body.join('')}</div></section>`, h, back, document.querySelector('.fields') ? undefined : 'back');
}
/** 音量と、BGMに使うサウンドフォント */
function sounds(back: () => void) {
  const h: Record<string, () => void> = { back: () => { sound.onStatus = () => {}; back(); } };
  const redo = () => sounds(back);
  const vol = (k: 'vBgm' | 'vFx' | 'vVoice', n: string, test?: () => void) => {
    const set = (d: number) => () => { settings[k] = Math.round(Math.min(1, Math.max(0, settings[k] + d)) * 10) / 10; saveSettings(); sound.volumes(); test?.(); redo(); };
    h[`${k}-`] = set(-0.1); h[`${k}+`] = set(0.1);
    return `<div class="row vol"><span class="lab">${n}</span><button class="btn" data-nav="${k}-"><span>－</span></button><i style="--v:${settings[k] * 100}%"></i><b>${Math.round(settings[k] * 10)}</b><button class="btn" data-nav="${k}+"><span>＋</span></button></div>`;
  };
  const rows = vol('vBgm', 'BGM') + vol('vFx', '効果音と歓声', () => sound.play('kick', 0.8)) + vol('vVoice', '実況の声', testVoice);
  const talk = choice(h, 'vo', '実況の声の種類', settings.voice, [['genki', '元気な男性'], ['atsui', '熱血な男性'], ['shibui', '渋い男性'], ['onna', '元気な女性']], (v) => { settings.voice = v; saveSettings(); redo(); void sound.useVoice().then(testVoice); })
    + choice(h, 'vs', '話す速さ', String(settings.vSpeed), [['0.87', 'ゆっくり'], ['1', 'ふつう'], ['1.15', '速い'], ['1.3', 'もっと速い']], (v) => { settings.vSpeed = Number(v); saveSettings(); redo(); prepare(); testVoice(); });
  h.file = () => openFile('', (x) => void sound.useBank(x).then(redo));
  h.lic = () => { sound.onStatus = () => {}; ui.show(`<section class="screen over"><h2>ライセンス</h2><div class="list lic">${esc(licenses)}</div><button class="btn primary" data-nav="b"><span>もどる</span></button></section>`, { b: redo }, redo); };
  h.inner = () => { sound.notice = ''; void sound.useBank(null).then(redo); };
  const info = () => [sound.notice, sound.status].filter(Boolean).join('　');
  ui.show(`<section class="screen over comp"><div class="head"><h2>音の設定</h2><span class="grow"></span><button class="btn" data-nav="lic"><span>ライセンス</span></button><button class="btn primary" data-nav="back"><span>もどる</span></button></div><div class="list body conf fields snd">${rows}${talk}
    <div class="row"><span class="lab">BGMの音色</span><span class="bank">${settings.bankName ? esc(settings.bankName) : '内蔵の音'}</span><button class="btn" data-nav="file"><span>SF2・SF3を読み込む</span></button><button class="btn" data-nav="inner" ${settings.bankName ? '' : 'disabled'}><span>内蔵に戻す</span></button></div>
    <p>読み込んだファイルは、この端末の中だけに保存します。大きいファイルは準備に時間がかかります。</p><p data-status>${esc(info())}</p></div></section>`, h, h.back, document.querySelector('.snd') ? undefined : 'back');
  sound.onStatus = () => { const e = document.querySelector('[data-status]'); if (e) e.textContent = info(); };
}
/** 画面上のコントローラーの調整。実物を指で動かす */
function editPad(back: () => void) {
  editing = true;
  const done = () => { editing = false; saveSettings(); back(); };
  const step = (k: 'size' | 'opacity', d: number, lo: number, hi: number) => () => { settings[k] = Math.round(Math.min(hi, Math.max(lo, settings[k] + d)) * 10) / 10; editPad(back); };
  ui.show(`<section class="screen padedit"><div class="edit-box"><b>指で動かして位置を決めてください</b>
    <div class="row"><span class="lab">大きさ ${Math.round(settings.size * 100)}%</span><button class="btn" data-nav="s-"><span>－</span></button><button class="btn" data-nav="s+"><span>＋</span></button></div>
    <div class="row"><span class="lab">濃さ ${Math.round(settings.opacity * 100)}%</span><button class="btn" data-nav="o-"><span>－</span></button><button class="btn" data-nav="o+"><span>＋</span></button></div>
    <div class="row"><button class="btn" data-nav="reset"><span>初期設定</span></button><button class="btn primary" data-nav="done"><span>決定</span></button></div></div></section>`,
  { 's-': step('size', -0.1, 0.7, 1.4), 's+': step('size', 0.1, 0.7, 1.4), 'o-': step('opacity', -0.1, 0.2, 1), 'o+': step('opacity', 0.1, 0.2, 1),
    reset: () => { settings.size = 1; settings.opacity = 0.6; settings.pos = structuredClone(DEFAULT_POS); editPad(back); }, done }, done, document.querySelector('.padedit') ? undefined : 'done');
}
function keys(back: () => void, wait = '') {
  const h: Record<string, () => void> = { back, reset: () => { input.reset(); keys(back); } };
  const cell = (kind: 'key' | 'pad', a: Action) => {
    const id = `${kind}-${a}`;
    h[id] = () => { if (wait) return; input.rebind(kind, a, () => keys(back)); keys(back, id); };
    const none = kind === 'pad' && !input.hasPad();
    return `<button class="btn" data-nav="${id}" ${none || (wait && wait !== id) ? 'disabled' : ''}><span>${wait === id ? 'ボタンを押す…' : esc(kind === 'key' ? keyName(input.bind.key[a]) : padName(input.bind.pad[a]))}</span></button>`;
  };
  const table = (l: typeof ACTIONS) => l.map((a) => `<div class="row" style="flex-wrap:nowrap"><span class="grow" style="font-size:15px">${a.label}</span>${cell('key', a.id)}${cell('pad', a.id)}</div>`).join('');
  ui.show(`<section class="screen over"><h2>操作とボタン設定</h2><p style="margin:0">変えたい項目を選んで、新しいキーかボタンを押してください。左がキーボード、右がゲームパッド${input.hasPad() ? '' : '（未接続）'}です。パスやシュートは長押しで強くなります。</p>
    <div class="panel two"><div class="list" style="max-height:none">${table(ACTIONS.slice(0, 7))}</div><div class="list" style="max-height:none">${table(ACTIONS.slice(7))}<div class="row"><button class="btn" data-nav="reset" ${wait ? 'disabled' : ''}><span>初期設定にもどす</span></button></div></div></div>
    <button class="btn primary" data-nav="back" ${wait ? 'disabled' : ''}><span>もどる</span></button></section>`, h, () => { if (wait) input.cancelCapture(); else back(); }, wait || (document.querySelector('[data-nav^="key-"]') ? undefined : 'back'));
}

// ───────── リプレイとハイライト ─────────
const rec = new Recorder();
let maker: SceneMaker | null = null, made: () => void = () => {};
/** ハイライトの場面作り。画面が止まらないよう、少しずつ進める */
function making() {
  const end = performance.now() + Math.min(80, Math.max(14, drawDt * 700)); // 描画が重い端末では、1回に多めに進める
  while (maker && !maker.done && performance.now() < end) maker.work(20);
  if (maker?.done) { const f = made; f(); }
}
/** 監督の試合を、終わりまで早送りしている間の記録 */
let rush: { ev: { at: number; e: MatchEvent }[]; clips: Clip[]; near: { left: number; title: string; note: string } | null; cut: boolean } | null = null;
function startRush() {
  ui.show('<section class="screen over"><h2>試合を進めています…</h2><p class="notes" id="rush"></p></section>', {}, null);
  paused = false; chance = null; acc = 0;
  rush = { ev: [], clips: [], near: null, cut: match.phase === 'goal' };
}
/** 描画せずに試合を進める。計算はふつうの試合と同じ */
function rushing(ms: number) {
  const end = performance.now() + ms, r = rush!, m = match;
  const keepClip = (ago: number, goal: boolean, title: string, note: string, pre: string) => {
    const c = rec.cut(m, ago, goal, title, note), off = m.tick / 2 - c.f.length;
    c.pre = { title: pre, note: note.split('　')[0] };
    c.ev = r.ev.map((q) => ({ at: q.at / 2 - off, e: q.e })).filter((q) => q.at >= 0);
    r.clips.push(c);
  };
  const score = (d = [0, 0]) => `${m.teams[0].data.code} ${m.teams[0].stats.goals - d[0]} - ${m.teams[1].stats.goals - d[1]} ${m.teams[1].data.code}`, at = () => `${Math.floor(m.clock / 60) + 1}分`;
  while (performance.now() < end) {
    if (m.phase === 'halftime') m.nextHalf();
    if (m.phase === 'fulltime') {
      const l = r.clips.filter((c) => rec.clips.includes(c));
      rush = null; m.events.length = 0;
      if (l.length) { ui.clear(); wipe(() => play(l, fulltime, 4)); } else fulltime();
      return;
    }
    m.step([null, null]); rec.push(m);
    for (const e of m.events) {
      r.ev.push({ at: m.tick, e });
      if (e.type === 'post') r.near = { left: 1.2, title: '惜しい！', note: `${at()}　ゴールの枠に当たったシュート` };
      if (e.type === 'air' && e.kind === 'over') r.near = { left: 2, title: 'オーバーヘッド！', note: `${at()}　${e.name}` };
      if (e.type === 'super') r.near = { left: 2.6, title: SUPERS[e.move - 1], note: `${at()}　${e.name}` };
      if (e.type === 'goal') { r.near = null; r.cut = false; goalNote = { title: score(), note: `${at()}　${e.name}${e.own ? '（オウンゴール）' : e.air ? `　${AIRS[e.air]}` : ''}` }; }
    }
    m.events.length = 0;
    while (r.ev.length && r.ev[0].at < m.tick - 600) r.ev.shift();
    if (r.near && (r.near.left -= DT) <= 0) { keepClip(1.3, false, r.near.title, r.near.note, score()); r.near = null; }
    if (m.phase === 'goal' && !r.cut && m.phaseT >= 2.2) { r.cut = true; const t = m.goals[m.goals.length - 1].team; keepClip(m.phaseT, true, goalNote.title, goalNote.note, score([+(t === 0), +(t === 1)])); }
  }
  const el = document.getElementById('rush'); if (el) el.textContent = `${at()}　${score()}`;
}
let queue: Clip[] = [], after: () => void = () => {}, cue: { t: number; f: () => void } | null = null, camNo = 0;
/** 必殺シュートの後、得点にならなければ「惜しい場面」として残す */
let chance: { t: number; title: string; note: string } | null = null;
/** 試合の進む速さ。画質やモードによらず全員同じ。1より小さいほどゆっくり */
const PACE = 0.97;
let shownGoal = 0, slow = 0;
const wipe = (f: () => void) => { hud.event({ type: 'wipe' }, match); cue = { t: 0.25, f }; };
function play(l: Clip[], then: () => void, before = 3) {
  queue = l.slice(1); after = then; hold = true;
  view.show = new ReplayPlayer(l[0], camNo++, before);
  caption(l[0], !l[0].pre);
}
/** リプレイの見出し。飛ばした試合のハイライトでは、決まる瞬間まで結果を伏せる */
function caption(c: Clip, open: boolean) {
  const t = open ? c : c.pre!;
  hud.replay(`<b>${c.ev ? 'HIGHLIGHT' : 'REPLAY'}</b><strong>${esc(t.title)}</strong><span>${esc(t.note)}</span><small>${input.device === 'touch' ? 'タップ' : 'ボタン'}で次へ</small>${c.ev ? '<button class="rep-end">結果へ</button>' : ''}`);
}
/** all なら残りも全部とばす */
function skipShow(all = false) {
  if (!view.show || cue) return;
  if (all) queue = [];
  wipe(() => { if (queue.length) play(queue, after); else { const f = after; stopShow(); f(); } });
}
function stopShow() { maker = null; rush = null; view.show = null; queue = []; cue = null; chance = null; slow = 0; hold = true; hud.replay(''); }
const lights = () => (rec.clips.length ? '<button class="btn" data-nav="lights"><span>ハイライト</span></button>' : '');
function highlights(back: () => void) { ui.clear(); wipe(() => play([...rec.clips], back, 4)); }
document.getElementById('app')!.addEventListener('pointerdown', (e) => { if (view.show && !ui.open) { e.preventDefault(); skipShow(!!(e.target as Element).closest?.('.rep-end')); } }, true);

// ───────── オンライン対戦 ─────────
const netEl = document.getElementById('net')!;
let shown = false, waitWas = false, stall = 0, idle = 0, pace = 1 / 60;
const online = new Online({
  ui, title, ask, choice, start: startNet, lost: netLost,
  pickTeam: (now, ok, back) => pickTeam('あなたのチーム', now, ALL, ok, back),
  side: (id, who, t, away, fixed) => sideHtml(id, who, t!, away, fixed),
  board: (i, back) => teamBoard(i, back),
  venue: (o, back) => { Object.assign(pick, { venue: o.venue, grass: o.grass, weather: o.weather, time: o.time }); view.setVenue(pick.venue, pick.grass); venue(() => { Object.assign(o, { venue: pick.venue, grass: pick.grass, weather: pick.weather, time: pick.time }); back(); }); },
});
function startNet(s: NetStart) {
  const l = online.link!, o = s.opts;
  before = null; drill = null; chal = null; pk = null; view.mark = null; rec.reset(); acc = 0; shown = waitWas = false; stall = 0;
  Object.assign(pick, { venue: o.venue, grass: o.grass, weather: o.weather, time: o.time });
  game = { ...plain(), mode: 'net', tie: o.tie };
  net = new NetGame(l.host ? 0 : 1, s.n, { teams: s.teams, halfMinutes: o.half, humans: [true, true], seed: s.seed, special: o.special, weather: o.weather, useAway: s.useAway }, o.tie, 100);
  const g = net;
  net.ls.heard = performance.now(); hud.me = net.ls.me;
  net.sendSnap = (f, x) => { l.send({ k: 'snap', n: s.n, f, s: x }); };
  online.onSnap = (n, f, x) => { if (n === s.n) g.gotSnap(f, x); };
  l.onBin = (u) => g.ls.recv(u, performance.now());
  net.onSwap = (why) => {
    match = g.match; pk = g.pk; before = g.before;
    if (why === 'sync') { view.swap(match); return; }
    ui.clear(); view.setMatch(match, pick.venue, pick.grass, pick.time); hud.build(match); quality.settle(); hold = true;
    hud.say('PK戦', `先に蹴るのは${match.teams[pk!.team].data.name}`, '', 1.8);
  };
  // 作戦の変更は少し遅れて反映されるので、その時に画面を描き直す
  net.onCmd = (by) => { if (by === g.ls.me && document.querySelector('.board')) reboard?.(); else if (document.querySelector('.npause')) netPause(); else if (document.querySelector('.nwait')) netWait(); };
  begin(net.match); view.wide = 1;
  hud.say(VENUES[pick.venue].name, `${s.teams[0].name}　対　${s.teams[1].name}`, '', 2.2, [s.teams[0].id, s.teams[1].id]);
}
function endNet() {
  if (net && online.link) for (let i = 0; i < 3; i++) online.link.sendBin(net.ls.packet(performance.now())); // 最後の操作が相手へ届くように
  net = null; hud.me = -1; netEl.hidden = true; if (online.link) online.link.onBin = () => {};
}
function netLost(why: string) {
  if (!net || net.over) return; // 結果が出た後なら、結果画面はそのまま見られる
  demo(); online.leave();
  ui.show(`<section class="screen over"><h2>対戦が終わりました</h2><p>${esc(why)}</p><div class="row"><button class="btn" data-nav="title"><span>タイトルへ</span></button><button class="btn primary" data-nav="net"><span>オンライン対戦へ</span></button></div></section>`, { title, net: () => online.menu() }, title, 'net');
}
const netSend = () => online.link?.sendBin(net!.ls.packet(performance.now()));
/** 作戦や交代を、相手の端末と同じコマで反映されるように送る */
const netBoard = (at: (Match['p'][number] | null)[]) => {
  const cmd = (c: { k: string } & Record<string, unknown>) => net?.ls.command(c);
  return { swap: (a: number, b: number) => { if (at[a] && at[b]) cmd({ k: 'swap', a: at[a].id, b: at[b].id }); }, sub: (s: number, no: number) => { if (at[s]) cmd({ k: 'sub', out: at[s].id, in: no }); }, cancel: (s: number) => { if (at[s]) cmd({ k: 'unsub', out: at[s].id }); }, setFormation: (f: string) => cmd({ k: 'form', f }), setTactics: (x: object) => cmd({ k: 'tac', x }) };
};
function netPause() {
  const me = side(), mine = net!.busy[me], h: Record<string, () => void> = {
    go: () => net?.ls.command({ k: 'busy', v: false }), config: () => config(netPause), quit: quitAsk,
    subs: () => { if (!net?.busy[me]) net?.ls.command({ k: 'busy', v: true }); subs(netPause, me); },
  };
  ui.show(`<section class="screen over npause"><h2>${mine ? '一時停止' : '相手が一時停止中'}</h2><p class="notes">${online.status}（往復 約${Math.round(net!.ls.rtt)}ミリ秒）　止めておけるのは1分までです</p><div class="menu">${mine ? '<button class="btn primary" data-nav="go"><span>試合にもどる</span></button>' : ''}<button class="btn" data-nav="subs"><span>交代と戦術</span></button><button class="btn" data-nav="config"><span>設定</span></button><button class="btn" data-nav="quit"><span>試合をやめる</span></button></div></section>`, h, mine ? h.go : null, mine ? 'go' : 'subs');
}
/** ハーフタイムとPK戦の前。両方が押すと進む */
function netWait() {
  if (!net?.waiting) return;
  const me = side(), done = net.ready[me], half = match.phase === 'halftime', n = !half ? '決着はPK戦へ' : match.half === 1 ? 'ハーフタイム' : match.half === 2 ? '90分で決着つかず' : '延長前半終了';
  ui.show(`<section class="screen over nwait"><h2>${n}</h2>${statsHtml()}<div class="row">${half ? '<button class="btn" data-nav="subs"><span>交代と戦術</span></button>' : ''}<button class="btn primary" data-nav="go" ${done ? 'disabled' : ''}><span>${done ? '相手を待っています…' : half ? '次を始める' : 'PK戦を始める'}</span></button></div></section>`, { go: () => net?.ls.command({ k: 'ready' }), subs: () => subs(netWait, me) }, null, done ? undefined : 'go');
}
/** オンライン対戦の1画面分。両方の操作がそろったコマだけを進める */
function netFrame(dt: number, now: number) {
  const g = net!, l = online.link;
  slow = 0;
  acc = Math.min(0.25, acc + dt * PACE * g.ls.rate());
  const read = () => (ui.open || g.paused ? emptyPad() : turn(readPad()));
  let moved = false;
  while (acc >= DT) {
    g.ls.sample(read);
    if (!g.canStep()) { acc = Math.min(acc, DT); break; }
    acc -= DT;
    const was = match.phase, m = match, before0 = g.intro;
    g.step(); stall = now;
    if (before0 && !g.intro) { hold = true; hud.say('キックオフ', '', '', 0.9); announceStart(match); sound.play('whistleLong', 0.6); }
    if (g.moved) { moved = true; if (match === m) stepped(was); match.events.length = 0; }
  }
  if (!moved && now - stall > 100) g.moved = false;
  view.wide = Math.min(1, g.intro / 1.3);
  // 画面の書き換えが遅い端末では、その分も先送りに含める
  pace += (dt - pace) * 0.05;
  g.ls.tune(Math.max(l?.direct ? DIRECT_GAP : RELAY_GAP, pace * 1000), dt); netSend();
  if (g.paused !== shown) { shown = g.paused; if (shown) netPause(); else { editing = false; ui.clear(); hold = true; } }
  if (g.waiting !== waitWas) { waitWas = g.waiting; if (!waitWas && !pk) { ui.clear(); hud.say(['', '', '後半キックオフ', '延長前半', '延長後半'][match.half], '', '', 1.2); } }
  // 区切りの瞬間にそろえ直しが入ると、合図の画面が出ないことがあるので、少し待って出す
  idle = (g.waiting || (g.over && !pk)) && !ui.open && !view.show && !cue ? idle + dt : 0;
  if (idle > 2) { idle = 0; if (g.waiting) netWait(); else fulltime(); }
  const quiet = now - g.ls.heard;
  netEl.hidden = g.over || quiet < 800;
  if (!netEl.hidden) { const t = `相手の通信を待っています… ${Math.max(0, Math.ceil((60000 - quiet) / 1000))}`; if (netEl.textContent !== t) netEl.textContent = t; }
  if (quiet > 60000 && !g.over) netLost('相手との接続が切れました。');
}

// ───────── 監督モードの操作 ─────────
const coachEl = document.getElementById('coach')!;
let speed = 1, wasPad = { pass: false, dash: false, side: 0 };
function coachBar() {
  const on = live && game.mode === 'coach' && !pk;
  coachEl.hidden = !on;
  if (!on) { speed = 1; return; }
  const k = (a: Action) => (input.device === 'touch' ? '' : `<kbd>${esc(input.device === 'pad' ? padName(input.bind.pad[a]) : keyName(input.bind.key[a]))}</kbd>`), m = match.teams[0].tactics.mind;
  coachEl.innerHTML = `<div class="row"><button class="btn primary" data-c="subs"><span>${k('pass')}作戦と交代</span></button><button class="btn" data-c="speed"><span>${k('dash')}速さ ×${speed}</span></button><button class="btn" data-c="skip"><span>結果まで飛ばす</span></button></div>
    <div class="row">${([[-1, '守る'], [0, 'ふつう'], [1, '攻める']] as const).map(([v, n]) => `<button class="btn ${m === v ? 'on' : ''}" data-c="${v}"><span>${n}</span></button>`).join('')}<button class="btn" data-c="pause" aria-label="一時停止"><span class="pz"><i></i><i></i></span></button></div>`;
}
function coachDo(c: string) {
  if (c === 'subs') { if (match.phase === 'halftime' || match.phase === 'fulltime') return; paused = true; subs(() => { resume(); coachBar(); }); }
  else if (c === 'pause') pause();
  else if (c === 'skip') { if (match.phase === 'halftime' || match.phase === 'fulltime' || view.show || cue) return; paused = true; ask('結果まで飛ばしますか？', '残りの試合を今の作戦のまま早送りし、得点と惜しい場面だけを見せます。', '飛ばす', startRush, resume); return; }
  else if (c === 'speed') speed = speed >= 4 ? 1 : speed * 2;
  else match.teams[0].tactics.mind = +c as -1 | 0 | 1;
  coachBar();
}
coachEl.onclick = (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-c]'); if (b) { sound.play('ok', 0.5); coachDo(b.dataset.c!); } };
function coachPad() {
  const p = readPad(), side = Math.abs(p.mx) > 0.6 ? Math.sign(p.mx) : 0, m = match.teams[0].tactics.mind;
  if (p.pass && !wasPad.pass) coachDo('subs'); else if (p.dash && !wasPad.dash) coachDo('speed'); else if (side && side !== wasPad.side) coachDo(String(Math.max(-1, Math.min(1, m + side))));
  wasPad = { pass: p.pass, dash: p.dash, side };
}

// ───────── 進行 ─────────
input.onUi = (a) => {
  if (ui.open) {
    if (a === 'up') ui.move(0, -1); else if (a === 'down') ui.move(0, 1); else if (a === 'left') ui.move(-1, 0); else if (a === 'right') ui.move(1, 0);
    else if (a === 'ok') ui.ok(); else ui.onBack?.();
  } else if (a === 'pause') pause();
};
input.onLost = () => { if (live && !ui.open && !view.show) pause(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) { input.onLost(); if (net) { net.ls.sample(emptyPad); netSend(); } keepMid(); } });
addEventListener('pagehide', () => { if (!broken) keepMid(); });
{ // iPhoneなどで、裏に回っている間に3D表示の準備が消されたとき。自動で戻らなければ案内する
  const c = document.querySelector('canvas')!; let t = 0;
  c.addEventListener('webglcontextlost', (e) => { e.preventDefault(); keepMid(); clearTimeout(t); const wait = () => { t = window.setTimeout(() => (document.hidden ? wait() : rescue(new Error('webgl'))), 4000); }; wait(); });
  c.addEventListener('webglcontextrestored', () => clearTimeout(t));
}
const fit = () => { layoutStage(); view.resize(stage.w, stage.h); };
addEventListener('resize', fit);
touch.onPause = () => pause();

let last = performance.now(), acc = 0;
let drawDt = 0;
let hold = false; // メニューで押したボタンが試合に伝わらないよう、離すまで無視する
/** キッカーの後ろから見ている間は、画面で見た向きを、ピッチの向きに読み替える。元の視点に戻った時、倒したままのスティックは離すか倒し直すまで向きを変えない */
const grips = [0, 1].map(() => ({ t: null as number | null, x: 0, z: 0, held: false }));
function turn(p: Pad, i = 0): Pad {
  const g = grips[i], want = view.turned, l = Math.hypot(p.mx, p.mz);
  if (want !== g.t) {
    if (want !== null || l < 0.25 || (g.held && (p.mx * g.x + p.mz * g.z) / l < 0.7)) { g.t = want; g.held = false; }
    else if (!g.held) { g.held = true; g.x = p.mx / l; g.z = p.mz / l; }
  } else g.held = false;
  if (g.t !== null) { const c = Math.cos(g.t), s = Math.sin(g.t); [p.mx, p.mz] = [-p.mx * s - p.mz * c, p.mx * c - p.mz * s]; }
  return p;
}
function readPads(): [Pad, Pad] {
  const l = input.read2(), any = l.some((p) => p.pass || p.shoot || p.through || p.long);
  if (hold && any) for (const p of l) p.pass = p.shoot = p.through = p.long = false; else hold = false;
  return [turn(l[0]), turn(l[1], 1)];
}
let goalNote = { title: '', note: '' };
/** 1ステップごとの録画と、ゴールの後のリプレイ */
function scenes() {
  rec.push(match);
  if (chance && (chance.t -= DT) <= 0) { rec.cut(match, 1.4, false, chance.title, chance.note); chance = null; }
  if (match.phase !== 'goal') { shownGoal = 0; return; }
  if (shownGoal || match.phaseT < 2.2) return;
  shownGoal = 1;
  const c = rec.cut(match, match.phaseT, true, goalNote.title, goalNote.note);
  if (settings.replay && !net) wipe(() => play([c], () => { match.phaseT = 3.84; }));
}
/** 1ステップ進めた後の、音・表示・録画と、前後半の区切り */
function stepped(was: Match['phase']) {
  for (const e of match.events) {
    hud.event(e, match); sound.online = !!net; sound.event(e, match, side());
    if (pk || drill) continue;
    if (e.type === 'super') { slow = 0.75; chance = { t: 2.6, title: SUPERS[e.move - 1], note: `${e.name}　${match.teams[e.team].data.name}` }; }
    if (e.type === 'air' && e.kind === 'over') chance = { t: 2, title: 'オーバーヘッド！', note: `${Math.floor(match.clock / 60) + 1}分　${e.name}` };
    if (e.type === 'post') chance = { t: 1.2, title: '惜しい！', note: `${Math.floor(match.clock / 60) + 1}分　ゴールの枠に当たったシュート` };
    if (e.type === 'goal') { chance = null; goalNote = { title: `${match.teams[0].data.code} ${match.teams[0].stats.goals} - ${match.teams[1].stats.goals} ${match.teams[1].data.code}`, note: `${Math.floor(match.clock / 60) + 1}分　${e.name}${e.own ? '（オウンゴール）' : e.air ? `　${AIRS[e.air]}` : ''}` }; }
  }
  if (!pk && !drill) scenes();
  if (match.phase !== was && match.phase === 'halftime') { setTimeout(() => { if (match.phase === 'halftime') halftime(); }, 1100); hud.say(match.half === 1 ? '前半終了' : match.half === 2 ? '延長戦へ' : '延長前半終了', '', '', 1.1); }
  if (match.phase !== was && match.phase === 'fulltime') { setTimeout(() => { if (match.phase === 'fulltime') fulltime(); }, 1400); hud.say('試合終了', '', '', 1.4); }
}
function readPad() {
  const p = input.read();
  if (hold && (p.pass || p.shoot || p.through || p.long)) p.pass = p.shoot = p.through = p.long = false; else hold = false;
  return p;
}
/** 思わぬ不具合で止まりそうな時に、途中の試合を残して開き直せるようにする */
let broken = false, faults = 0;
function rescue(e: unknown) {
  console.error(e);
  if (broken) return;
  broken = true;
  if (net) { try { endNet(); } catch { /* 案内を優先 */ } }
  const at = save.mid ? '途中の試合は、最後に自動保存した所から続けられます。' : '大会や記録は保存されています。';
  document.getElementById('rescue')?.remove();
  const d = document.createElement('div'); d.id = 'rescue'; d.setAttribute('role', 'alertdialog');
  d.innerHTML = `<div><h2>うまく動かなくなりました</h2><p>ゲームを開き直してください。${at}</p><button class="btn primary"><span>開き直す</span></button></div>`;
  d.querySelector('button')!.onclick = () => location.reload();
  document.body.append(d); d.querySelector('button')!.focus();
}
/** 試合中は、15秒ごとに途中の状態を残す */
let nextKeep = 15;
function frame(now: number) {
  if (broken) return;
  requestAnimationFrame(frame);
  try { tick(now); faults = Math.max(0, faults - 0.02); } catch (e) { console.error(e); if (++faults >= 3) rescue(e); }
}
function tick(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  const prev = last;
  last = now;
  if (live && !paused && !ui.open && !net && match.phase === 'play' && (nextKeep -= dt) <= 0) { nextKeep = 15; keepMid(); }
  quality.measure(now - prev > 0 ? (now - prev) / 1000 : 0);
  input.poll(dt);
  if (ui.open) hold = true;
  if (maker) making();
  if (rush) rushing(Math.min(80, Math.max(14, dt * 700)));
  if (cue && (cue.t -= dt) <= 0) { const f = cue.f; cue = null; f(); }
  const run = !net && !paused && (!live || !ui.open) && !view.show;
  if (net) netFrame(dt, now);
  if (view.show) {
    const p = readPad();
    if (p.pass || p.shoot || p.through || p.long) { hold = true; skipShow(); }
    drawDt += view.show.step(dt);
    for (const e of view.show.heard()) { sound.event(e, view.show.clip.m, side()); if (e.type === 'goal' || e.type === 'save' || e.type === 'post') caption(view.show.clip, true); }
    if (view.show.done) skipShow();
  } else if (run && intro > 0) {
    const p = readPad();
    intro = p.pass || p.shoot || p.through || p.long ? 0 : intro - dt;
    if (intro <= 0) { hold = true; hud.say('キックオフ', '', '', 0.9); announceStart(match); sound.play('whistleLong', 0.6); }
    view.wide = Math.min(1, Math.max(0, intro) / 1.3);
  } else if (run) {
    if (coachEl.hidden === false) coachPad();
    slow -= dt;
    acc += dt * PACE * (slow > 0 ? 0.45 : speed);
    while (acc >= DT && !paused) {
      acc -= DT;
      const was = match.phase;
      if (pk) pk.step([turn(readPad()), null]);
      else if (drill) drill.step(turn(readPad()));
      else if (!live || game.mode === 'coach') match.step([null, null]);
      else if (game.mode === 'duo') match.step(readPads());
      else match.step([turn(readPad()), null]);
      if (live) stepped(was);
      else if (match.phase === 'halftime') match.nextHalf();
      else if (match.phase === 'fulltime') { demo(); break; }
      match.events.length = 0;
    }
    if (chal && live && !ui.open && match.phase !== 'goal' && match.phase !== 'fulltime') { const g = match.teams.map((t) => t.stats.goals) as [number, number]; if (chal.lost?.(g, match)) chalEnd(false); else if (chal.early && chal.ok(g, match)) chalEnd(true); }
  }
  if (pk && live && !ui.open) {
    const n = Math.max(5, pk.results[0].length, pk.results[1].length), row = (t: 0 | 1) => `<div class="${pk!.team === t ? 'now' : ''}">${flagImg(match.teams[t].data.id)}<b>${esc(match.teams[t].data.code)}</b><span class="pkm">${marks(pk!.results[t].slice(-5), n > 5 ? 0 : 5)}</span></div>`;
    hud.panel(`${row(0)}${row(1)}<p>${pk.team === side() ? '左右に倒して狙い、シュートを長押しして離す' : '蹴られる瞬間に、左か右へ倒して飛ぶ'}</p>`);
    if (pk.winner >= 0) pkEnd();
  }
  if (drill && live && !ui.open) {
    const d = drill.def, dev = input.device === 'touch' ? settings.touch : input.device;
    // 割り当てを変えていても正しいキー名で案内する
    const how = dev === 'puni' || dev === 'flick' ? d.how[dev] : dev === 'key' ? d.how.key.replace(/Shift|[DZXCV](?![a-z])/g, (c) => keyName(input.bind.key[KEY_OF[c]])) : input.device === 'touch' ? d.how.pad.replace(/[ABXY](?![a-z])|RB|LB/g, (c) => TOUCH_OF[c]) : d.how.pad;
    hud.panel(`<div class="now"><b>${d.name}</b>${d.goal ? `<span>${drill.count} / ${d.goal}</span>` : `<span>${drill.count}得点</span>`}${drill.last === 'ok' ? '<em>成功！</em>' : drill.last === 'ng' ? '<em class="ng">もう一度</em>' : ''}</div><p>${esc(how)}</p>`);
    view.mark = drill.mark;
    if (drill.clear) drillEnd();
  }
  // 曲と客席の音。試合中の曲は、歓声と声が聞こえるよう控えめに流す
  if (!live) sound.song(ui.root.firstElementChild?.classList.contains('setup') ? 'ready' : 'menu');
  else if (ui.open && (match.phase === 'fulltime' || (pk && pk.winner >= 0))) sound.song(ending, 0.9);
  else if (ui.open && match.phase === 'halftime') sound.song('half', 0.8);
  else if (intro > 0) sound.song('ready', 0.8);
  else sound.song('match', ui.open ? 0.3 : 0.55);
  const heard = view.show?.clip.ev ? view.show.clip.m : match;
  sound.watch(live && !paused && !net?.paused ? heard : null, side());
  sound.scene(live && !drill && !paused && !net?.paused ? heard : null, 1, dt);
  const mine = match.ctrl[side()].cur;
  touch.power = !(live && !pk && !drill && match.opts.special && match.teams[side()].human && match.sp[side()] >= 1 && match.phase === 'play' && match.attacking(side())) ? 0 : match.canSuper(match.p[mine]) && match.owner()?.id === mine ? 2 : 1;
  const own = match.owner();
  touch.call = live && match.solo[0] >= 0 && !!own && own.team === 0 && own.id !== match.solo[0];
  coachEl.classList.toggle('off', ui.open || !!view.show);
  touch.update(live && !ui.open && !view.show && game.mode !== 'coach' && input.device === 'touch', live && (pk ? pk.team === side() : match.attacking(side())), editing);
  touch.el.classList.toggle('nohint', !!pk);
  drawDt += net ? (net.moved || net.intro ? dt : 0) : run ? dt * (slow > 0 ? 0.45 : 1) : 0;
  if (quality.shouldDraw(now)) { view.render(run || net?.moved ? Math.min(1, acc / DT) : 1, drawDt); drawDt = 0; }
  if (live && !view.show) hud.update(match, view, input, run || net ? dt : 0);
}
fit();
title();
addEventListener('pointerup', askKeep, { once: true }); addEventListener('keydown', askKeep, { once: true });
addEventListener('keydown', (e) => online.key(e.key));
requestAnimationFrame(frame);
// 招待のリンクから開いたとき
const invite = new URLSearchParams(location.search).get('room');
if (invite) { history.replaceState(null, '', location.pathname); if (/^\d{6}$/.test(invite)) online.join(invite); }

readyWin(() => { if (ui.root.firstElementChild?.classList.contains('title')) title(); });
if (!WIN && new URLSearchParams(location.search).has('win')) { history.replaceState(null, '', location.pathname); guide(ui, title); }
if (!WIN && __SW__ && import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => { /* 保存なしでも遊べる */ }); });

// 自動テストから状態を見るための口
Object.assign(window, { __eo: { sound, get save() { return save; }, get game() { return game; }, get match() { return match; }, get net() { return net; }, get online() { return online; }, view, input, touch, settings, quality, get pk() { return pk; }, get drill() { return drill; } } });

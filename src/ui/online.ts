import { origOf } from '../custom.ts';
import { ALL } from '../data/teams/index.ts';
import type { NetTie } from '../net/game.ts';
import { Link, type Msg, type Why } from '../net/link.ts';
import { GRASSES, VENUES, type GrassId } from '../render/stadium.ts';
import { TIMES, WEATHERS } from '../render/sky.ts';
import type { DayTime } from '../save.ts';
import { saveSettings, settings } from '../settings.ts';
import type { TeamData, TeamId, Weather } from '../sim/types.ts';
import { defaultPlan, planOf, validPlan, type Plan } from '../team.ts';
import { rgb } from './color.ts';
import { esc, type Nav } from './dom.ts';

declare const __NET__: string;
type H = Record<string, () => void>;
/** 部屋を作った側が決める、試合の条件 */
export interface NetOpts { half: number; tie: NetTie; special: boolean; venue: number; grass: GrassId; weather: Weather; time: DayTime }
export interface NetStart { n: number; seed: number; teams: [TeamData, TeamData]; useAway: boolean; opts: NetOpts }
interface Side { id: string; plan: Plan }
export interface OnlineDeps {
  ui: Nav; title: () => void; ask: (q: string, note: string, yes: string, ok: () => void, no: () => void) => void;
  choice: <T extends string>(h: H, id: string, label: string, now: T, opts: [T, string][], set: (v: T) => void) => string;
  pickTeam: (now: string, ok: (t: TeamData) => void, back: () => void) => void;
  side: (id: 'home' | 'away', who: string, t: TeamData | null, away: boolean, fixed: boolean) => string;
  board: (i: number, back: () => void) => void;
  venue: (o: NetOpts, back: () => void) => void;
  start: (s: NetStart) => void;
  /** 試合中に、相手が抜けた・切れた */
  lost: (why: string) => void;
}
const btn = (id: string, n: string, cls = '', off = false) => `<button class="btn ${cls}" data-nav="${id}" ${off ? 'disabled' : ''}><span>${n}</span></button>`;
const pickOf = <T,>(v: unknown, l: readonly T[], d: T): T => (l.includes(v as T) ? (v as T) : d);
const HALVES = [3, 5, 7, 10];

/** 相手から届いた条件を、使える値だけにする */
export function cleanOpts(o: Partial<Record<keyof NetOpts, unknown>> | null | undefined): NetOpts {
  return { half: pickOf(o?.half, HALVES, 5), tie: pickOf(o?.tie, ['draw', 'extra', 'pk'] as const, 'draw'), special: o?.special !== false, venue: pickOf(o?.venue, VENUES.map((_, i) => i), 0), grass: pickOf(o?.grass, GRASSES.map((g) => g.id), 'stripe'), weather: pickOf(o?.weather, WEATHERS.map((w) => w[0]), 'sunny'), time: pickOf(o?.time, TIMES.map((t) => t[0]), 'day') };
}
/** 国の番号と編成だけを受け取り、選手の能力は自分の端末にある元のデータを使う */
export function netTeam(s: unknown): TeamData | null {
  const q = s as Partial<Side> | null, t = typeof q?.id === 'string' ? origOf(q.id) : null;
  if (!t) return null;
  let p: Plan;
  try { p = validPlan(t, q!.plan) ? q!.plan! : defaultPlan(t); } catch { p = defaultPlan(t); }
  const d = defaultPlan(t).tactics, x = p.tactics;
  return { ...t, formation: p.formation, lineup: [...p.lineup], tactics: { mind: pickOf(x.mind, [-1, 0, 1] as const, d.mind), line: pickOf(x.line, [-1, 0, 1] as const, d.line), press: pickOf(x.press, [-1, 0, 1] as const, d.press), style: pickOf(x.style, ['balance', 'side', 'center', 'counter'] as const, d.style) } };
}
/** 色が近ければ、部屋に入った側が2着目を着る */
export function netClash(a: TeamData, b: TeamData) {
  const c = rgb(a.kit.shirt), far = (h: string) => Math.sqrt(c.reduce((s, v, i) => s + (v - rgb(h)[i]) ** 2, 0)), d = far(b.kit.shirt);
  return d < 0.5 && far(b.away.shirt) > d;
}

export class Online {
  link: Link | null = null;
  /** 試合中か。部屋の画面を出すかどうかに使う */
  playing = false;
  onSnap: (n: number, f: number, s: string) => void = () => {};
  private d: OnlineDeps;
  private team: [Side | null, Side | null] = [null, null];
  private ready: [boolean, boolean] = [false, false];
  private opts: NetOpts = cleanOpts(null);
  private mine = 'japan';
  private other = ''; // 相手の版。違うと試合がずれるので始めない
  private n = 0;
  private digits = '';
  private note = '';
  constructor(d: OnlineDeps) { this.d = d; }
  get me(): TeamId { return this.link?.host ? 0 : 1; }
  private get you() { return (1 - this.me) as TeamId; }

  /** 最初の画面 */
  menu(note = '') {
    this.leave(); this.note = '';
    const h: H = { back: this.d.title, make: () => this.make(), join: () => { this.digits = ''; this.enter(); } };
    const relay = this.d.choice(h, 'rel', 'つなぎ方', settings.relayOnly ? 'y' : 'n', [['n', '自動'], ['y', 'いつも中継を使う']], (v) => { settings.relayOnly = v === 'y'; saveSettings(); this.menu(); });
    this.d.ui.show(`<section class="screen over online"><h2>オンライン対戦</h2>${note ? `<p class="notes warn">${esc(note)}</p>` : ''}<div class="menu wide more">${btn('make', '部屋を作る<small>番号を友達に伝えて待つ</small>', 'primary')}${btn('join', '部屋に入る<small>友達から聞いた6けたの番号を入れる</small>')}</div>
      <div class="panel conf">${relay}<p>自動では、端末同士を直接つなぎます。遅れが少ない代わりに、IPアドレスが相手の端末に伝わります。気になるときは「いつも中継を使う」を選んでください。直接つながらないときも、自動で中継に切り替わります。</p></div>${btn('back', 'もどる')}</section>`, h, this.d.title, document.querySelector('.online') ? undefined : 'make');
  }
  /** 番号の入力 */
  private enter() {
    const back = () => this.menu(), h: H = { back, del: () => { this.digits = this.digits.slice(0, -1); this.enter(); }, go: () => { if (this.digits.length === 6) this.join(this.digits); } };
    for (let i = 0; i < 10; i++) h[`d${i}`] = () => { if (this.digits.length < 6) this.digits += i; this.enter(); };
    const full = this.digits.length === 6;
    this.d.ui.show(`<section class="screen over codein"><h2>部屋の番号</h2><div class="code" aria-live="polite">${Array.from({ length: 6 }, (_, i) => `<i>${this.digits[i] ?? ''}</i>`).join('')}</div>
      <div class="tenkey">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => btn(`d${i}`, `${i}`)).join('')}${btn('del', '消す')}${btn('d0', '0')}${btn('go', '入る', 'primary', !full)}</div>${btn('back', 'もどる')}</section>`, h, back, full ? 'go' : document.querySelector('.codein') ? undefined : 'd5');
  }
  key(k: string) { if (document.querySelector('.codein')) { if (/^\d$/.test(k)) { if (this.digits.length < 6) this.digits += k; this.enter(); } else if (k === 'Backspace') { this.digits = this.digits.slice(0, -1); this.enter(); } } }

  private make() { this.connect(new Link(null, settings.relayOnly)); }
  join(code: string) { this.connect(new Link(code, settings.relayOnly)); }
  private connect(l: Link) {
    this.link?.close(); this.link = l; this.ready = [false, false]; this.team = [null, null]; this.other = ''; this.n = 0; this.playing = false;
    this.opts = { ...cleanOpts(null), special: settings.special }; this.note = '';
    this.setMine(this.mine);
    l.onPeer = () => this.hello();
    l.onState = () => this.redraw();
    l.onMsg = (m) => this.msg(m);
    l.onDead = (w) => this.dead(w);
    this.wait(l.host ? '部屋を作っています…' : '部屋を探しています…');
  }
  private wait(s: string) {
    const back = () => this.menu();
    this.d.ui.show(`<section class="screen over lobby"><h2>${s}</h2>${btn('back', 'やめる')}</section>`, { back }, back);
  }
  private dead(w: Why) {
    const s = { none: 'その番号の部屋は見つかりませんでした。番号を確かめてください。', full: 'この部屋には、もう2人います。', expired: '部屋が閉じられました。もう一度作ってください。', replaced: '別の画面で同じ部屋を開いたため、切り替わりました。', net: '接続できませんでした。電波を確かめて、もう一度試してください。確認用のページでは、オンライン対戦は使えません。', '': '' }[w];
    if (this.playing) { this.d.lost(w === 'net' ? '接続が切れました。' : s); return; }
    this.menu(s);
  }
  leave() { this.link?.close(); this.link = null; this.playing = false; }
  private setMine(id: string) { this.mine = id; const i = ALL.findIndex((t) => t.id === id); this.team[this.me] = { id, plan: planOf(ALL[i]) }; }
  private hello() { this.send({ k: 'hi', ver: __NET__, play: this.playing, team: this.team[this.me], ...(this.link!.host && { opts: this.opts }) }); }
  private send(m: Msg) { return !!this.link?.send(m); }
  /** 条件やチームが変わったら、両方とも「準備OK」を取り消す */
  private changed(m: Msg) { this.ready = [false, false]; this.send(m); this.lobby(); }

  private msg(m: Msg) {
    const l = this.link!;
    if (m.k === 'snap') { if (typeof m.s === 'string') this.onSnap(m.n as number, m.f as number, m.s); return; }
    if (m.k === 'bye') { l.peer = false; this.team[this.you] = null; this.ready = [false, false]; if (this.playing) this.d.lost('相手が退出しました。'); else { this.note = '相手が部屋を出ました'; this.redraw(); } return; }
    if (m.k === 'start') { if (l.host) return; const o = cleanOpts(m.opts as object), a = netTeam((m.teams as unknown[])?.[0]), b = netTeam((m.teams as unknown[])?.[1]); if (a && b && this.other === __NET__) this.begin({ n: Number(m.n) | 0, seed: Number(m.seed) >>> 0, teams: [a, b], useAway: netClash(a, b), opts: o }); return; }
    const team = (s: unknown) => { const t = netTeam(s); if (t) this.team[this.you] = { id: t.id, plan: (s as Side).plan }; };
    if (m.k === 'hi') { if (this.playing && m.play !== true) this.d.lost('相手が試合から抜けました。'); this.other = String(m.ver); team(m.team); if (!l.host) this.opts = cleanOpts(m.opts as object); this.ready[this.you] = false; this.note = ''; }
    else if (m.k === 'team') { team(m.team); this.ready = [false, false]; }
    else if (m.k === 'opts' && !l.host) { this.opts = cleanOpts(m.opts as object); this.ready = [false, false]; }
    else if (m.k === 'ready') this.ready[this.you] = m.v === true;
    this.redraw(); this.tryStart();
  }
  private tryStart() {
    if (!this.link?.host || this.playing || !this.link.peer || !this.ready[0] || !this.ready[1] || this.other !== __NET__) return;
    const a = netTeam(this.team[0]), b = netTeam(this.team[1]);
    if (!a || !b) return;
    const seed = crypto.getRandomValues(new Uint32Array(1))[0], n = (this.n % 250) + 1;
    if (this.send({ k: 'start', n, seed, teams: this.team, opts: this.opts })) this.begin({ n, seed, teams: [a, b], useAway: netClash(a, b), opts: this.opts });
  }
  private begin(s: NetStart) { this.n = s.n; this.ready = [false, false]; this.playing = true; this.d.start(s); }
  /** 試合の後、同じ部屋にもどる */
  back() { this.playing = false; if (!this.link || this.link.dead) { this.menu('相手との接続が切れました。'); return; } this.ready = [false, false]; this.setMine(this.mine); this.send({ k: 'team', team: this.team[this.me] }); this.lobby(); }

  /** 部屋の表示中だけ描き直す。チーム選びなどの途中では、もどった時に新しくなる */
  private redraw() { if (!this.playing && this.link && document.querySelector('.lobby')) this.lobby(); }
  get status() {
    const l = this.link; if (!l) return '';
    return !l.joined && !l.direct ? 'つなぎ直しています…' : !l.peer && !l.direct ? '相手を待っています' : l.direct ? '直接つながっています' : '中継でつながっています';
  }
  lobby() {
    const l = this.link; if (!l) { this.menu(); return; }
    if (!l.joined && !this.team[this.you]) return; // まだ部屋に入る途中
    const { d } = this, host = l.host, o = this.opts, a = netTeam(this.team[this.me])!, b = netTeam(this.team[this.you]);
    const back = () => (l.peer ? d.ask('部屋を出ますか？', '相手との接続が切れます。', '部屋を出る', () => this.menu(), () => this.lobby()) : this.menu()), h: H = { back };
    const mineChanged = () => { this.setMine(this.mine); this.changed({ k: 'team', team: this.team[this.me] }); }, opt = (x: Partial<NetOpts>) => { Object.assign(o, x); this.changed({ k: 'opts', opts: o }); };
    if (!b) {
      h.share = () => void this.share();
      d.ui.show(`<section class="screen over lobby"><h2>${host ? '部屋ができました' : '相手を待っています'}</h2><p>${this.note ? `${esc(this.note)}。` : ''}${host ? 'この番号を友達に伝えてください。友達が入ると、試合の準備に進みます。' : ''}</p><div class="code">${[...l.code].map((c) => `<i>${c}</i>`).join('')}</div><p class="note" role="status">${this.status}</p><div class="row">${btn('back', 'やめる')}${host ? btn('share', '招待を送る', 'primary') : ''}</div></section>`, h, back, host ? 'share' : 'back');
      return;
    }
    h.home = () => d.pickTeam(this.mine, (t) => { this.mine = t.id; mineChanged(); }, () => this.lobby());
    h.team = () => d.board(ALL.findIndex((t) => t.id === this.mine), mineChanged);
    h.go = () => { const v = !this.ready[this.me]; this.ready[this.me] = v; this.send({ k: 'ready', v }); this.lobby(); this.tryStart(); };
    h.venue = () => d.venue(o, () => opt({}));
    const same = this.other === __NET__, ok = this.ready[this.me], TIE: [NetTie, string][] = [['draw', '引き分け'], ['extra', '延長とPK戦'], ['pk', 'PK戦']], place = `${VENUES[o.venue].name}・${WEATHERS.find((w) => w[0] === o.weather)![1]}・${TIMES.find((t) => t[0] === o.time)![1]}`;
    const clash = netClash(host ? a : b, host ? b : a);
    d.ui.show(`<section class="screen setup lobby"><div class="head"><h2>オンライン対戦</h2><span class="grow">部屋 ${l.code}　${this.status}</span></div><div class="versus">${d.side('home', `あなた（${ok ? '準備OK' : 'タップで変更'}）`, a, clash && !host, false)}<div class="mid"><div class="vs"><b>VS</b><i>${o.half}<small>分</small></i></div></div>${d.side('away', `相手（${!l.peer && !l.direct ? '接続待ち' : this.ready[this.you] ? '準備OK' : '準備中'}）`, b, clash && host, true)}</div>
      <div class="row opts">${!same ? '<p class="notes warn">2台のゲームの版が違います。両方とも、ゲームを一度閉じて開き直してください。</p>' : host ? `${d.choice(h, 'half', '前後半', String(o.half), HALVES.map((n) => [String(n), `${n}分`]), (v) => opt({ half: +v }))}${d.choice(h, 'tie', '同点なら', o.tie, TIE, (v) => opt({ tie: v }))}${btn('venue', `会場：${esc(VENUES[o.venue].name)}`)}` : `<p class="note">前後半${o.half}分　同点なら${TIE.find((t) => t[0] === o.tie)![1]}　${esc(place)}（部屋を作った人が決めます）</p>`}
      ${btn('team', '編成と戦術')}<div class="row end">${btn('back', '部屋を出る')}${btn('go', ok ? '準備を取り消す' : '準備OK', 'primary', !same)}</div></div></section>`, h, back, document.querySelector('.setup.lobby') ? undefined : 'go');
  }
  private async share() {
    const u = new URL(location.href); u.search = `?room=${this.link!.code}`; u.hash = '';
    const text = `イレブン・オデッセイで対戦しよう！ 部屋の番号は ${this.link!.code} です。`;
    try {
      if (navigator.share) await navigator.share({ text, url: u.href });
      else { await navigator.clipboard.writeText(`${text}\n${u.href}`); this.note = '招待の文をコピーしました'; this.redraw(); }
    } catch (e) { if ((e as Error).name !== 'AbortError') { this.note = '送れませんでした。番号をそのまま伝えてください'; this.redraw(); } }
  }
}

import { AIRS } from '../sim/match.ts';
import type { Input } from '../input/input.ts';
import { keyName, padName } from '../input/input.ts';
import { CURSOR_COLORS, type View } from '../render/view.ts';
import { CHARGE_TIME } from '../sim/const.ts';
import { HALF_END, SUPERS, type Match } from '../sim/match.ts';
import type { MatchEvent, RestartType, TeamId } from '../sim/types.ts';
import { flagImg } from '../data/flags.ts';
import { settings } from '../settings.ts';
import { esc } from './dom.ts';
import { Radar } from './radar.ts';
import { stage } from './stage.ts';

const RESTART: Record<RestartType, string> = { kickoff: '', throwin: 'スローイン', goalkick: 'ゴールキック', corner: 'コーナーキック', freekick: 'フリーキック', penalty: 'ペナルティキック' };

export class Hud {
  private root: HTMLElement;
  private wipe = document.getElementById('wipe')!;
  private el: Record<string, HTMLElement> = {};
  private timer = 0;
  private queue: { cls: string; big: string; small: string; t: number; flags: string[] }[] = [];
  private cache: Record<string, string> = {};
  private radar = new Radar();
  private colors: [string, string] = ['', ''];

  /** オンライン対戦で自分が操作する側。それ以外は -1 */
  me: TeamId | -1 = -1;
  constructor(root: HTMLElement) { this.root = root; }

  build(m: Match) {
    const c = (t: number) => (t === 1 && m.opts.useAway ? m.teams[1].data.away : m.teams[t].data.kit).shirt;
    this.colors = [c(0), c(1)];
    this.root.innerHTML = `<div class="bug" data-e="bug"><div class="tm" style="--c:${c(0)}"><span>${flagImg(m.teams[0].data.id)}${esc(m.teams[0].data.code)}</span><i class="sp" data-e="sp0"></i></div><div class="sc"><span data-e="s0"></span><i></i><span data-e="s1"></span></div>
      <div class="tm r" style="--c:${c(1)}"><span>${esc(m.teams[1].data.code)}${flagImg(m.teams[1].data.id)}</span><i class="sp" data-e="sp1"></i></div><div class="time"><span data-e="clock"></span><b data-e="added" hidden></b></div></div>
      <div class="banner" data-e="banner"></div>
      ${[0, 1].map((t) => `<div class="tag" data-e="tag${t}" style="--k:${CURSOR_COLORS[t]}" hidden><span data-e="pw${t}" class="pw"><i data-e="pf${t}"></i></span><span data-e="nm${t}"></span><span class="arrow"></span></div>`).join('')}
      <div class="me" data-e="me" hidden><span data-e="mename"></span><span class="st"><i data-e="mest"></i></span></div><div class="help keys" data-e="help"></div><div class="replay" data-e="replay"></div>`;
    this.root.classList.toggle('duo', this.me < 0 && m.teams[0].human && m.teams[1].human);
    this.el = {}; this.cache = {}; this.queue = []; this.timer = 0;
    this.root.append(this.radar.el);
    this.root.querySelectorAll<HTMLElement>('[data-e]').forEach((e) => { this.el[e.dataset.e!] = e; });
  }
  clear() { this.root.innerHTML = ''; this.el = {}; }

  private text(k: string, v: string) { if (this.cache[k] !== v) { this.cache[k] = v; this.el[k].textContent = v; } }
  /** flags は小さい文字の両脇（1つなら左）に出す旗のチーム */
  say(big: string, small = '', cls = '', t = 1.3, flags: string[] = []) { this.queue.push({ big, small, cls, t, flags }); }

  event(e: MatchEvent, m: Match) {
    const tn = (t: number) => m.teams[t].data.name;
    switch (e.type) {
      case 'wipe': this.wipe.classList.remove('go'); void this.wipe.offsetWidth; this.wipe.classList.add('go'); break;
      case 'goal': this.queue = []; this.timer = 0; this.say('ゴーーール！！', `${e.name}${e.own ? '（オウンゴール）' : ''}　${tn(e.team)}`, 'goal', 3, [m.teams[e.team].data.id]); break;
      case 'super': this.queue = []; this.timer = 0; this.say(SUPERS[e.move - 1], `${e.name}の必殺シュート`, `super s${e.move}`, 1.1); break;
      case 'offside': this.say('オフサイド', e.name); break;
      case 'advantage': this.say('アドバンテージ', `${tn(e.team)}　プレー続行`, 'mini', 0.9); break;
      case 'foul': this.say('ファウル', e.name, '', 1); break;
      case 'card': this.say(e.color === 'yellow' ? 'イエローカード' : '退場', e.name, e.color, 1.5); break;
      case 'restart': if (e.kind !== 'kickoff') this.say(RESTART[e.kind], tn(e.team), e.kind === 'throwin' || e.kind === 'goalkick' ? 'mini' : '', e.kind === 'throwin' ? 0.8 : 1); break;
      case 'save': if (!m.noClock) this.say('ナイスセーブ！', e.name, '', 0.9); break;
      case 'air': this.say(`${AIRS[e.kind]}！`, e.name, '', 1); break;
      case 'post': if (!m.noClock) this.say('惜しい！', 'ゴールの枠に当たった', '', 1); break;
      case 'sub': this.say('選手交代', `${tn(e.team)}　OUT ${e.out}　IN ${e.in}`, '', 1.6); break;
      case 'added': this.say(`アディショナルタイム ${e.min}分`, '', '', 1.8); break;
    }
  }

  /** リプレイ中は、ほかの表示を隠して見出しだけを出す */
  replay(html: string) {
    this.root.classList.toggle('rep', !!html);
    if (this.el.replay && this.cache.replay !== html) { this.cache.replay = html; this.el.replay.innerHTML = html; }
  }
  /** PK戦や練習のとき、得点板の代わりに出す表示 */
  panel(html: string) { if (this.cache.panel !== html && this.el.bug) { this.cache.panel = html; this.el.bug.className = 'mode'; this.el.bug.innerHTML = html; } }

  update(m: Match, view: View, input: Input, dt: number) {
    if (!this.el.s0) return;
    if (!m.noClock) this.clock(m);
    const el = this.radar.el;
    el.hidden = settings.radar === 'off' || m.noClock;
    el.classList.toggle('big', settings.radar === 'big');
    if (!el.hidden) this.radar.draw(m, dt, this.colors);
    this.live(m, view, input, dt);
  }
  private clock(m: Match) {
    for (const t of [0, 1]) this.text(`s${t}`, String(m.teams[t].stats.goals));
    const base = HALF_END[m.half], tot = Math.floor(m.clock), show = Math.min(tot, base * 60);
    this.text('clock', `${String(Math.floor(show / 60)).padStart(2, '0')}:${String(show % 60).padStart(2, '0')}`);
    for (const t of [0, 1]) { const e = this.el[`sp${t}`], v = m.sp[t]; e.hidden = !m.opts.special; e.style.setProperty('--v', `${Math.round(v * 100)}%`); e.classList.toggle('full', v >= 1); }
    this.el.added.hidden = m.added < 0;
    if (m.added >= 0) this.text('added', `+${m.added}`);

  }
  private live(m: Match, view: View, input: Input, dt: number) {
    this.timer -= dt;
    if (this.timer <= 0) {
      const n = this.queue.shift(), b = this.el.banner;
      if (n) {
        b.className = `banner ${n.cls}`;
        b.innerHTML = `<div><b>${n.cls === 'goal' ? [...n.big].map((c, i) => `<i style="--i:${i}">${c}</i>`).join('') : esc(n.big)}</b>${n.small ? `<span>${n.flags[0] ? flagImg(n.flags[0]) : ''} ${esc(n.small)} ${n.flags[1] ? flagImg(n.flags[1]) : ''}</span>` : ''}</div>`;
        this.timer = this.queue.length ? Math.min(n.t, 1) : n.t;
        this.cache.banner = '1';
      } else if (this.cache.banner) { b.innerHTML = ''; this.cache.banner = ''; }
    }

    for (const t of [0, 1]) {
      const on = !m.hideCursor && (this.me < 0 || this.me === t) && m.teams[t].human && (m.phase === 'play' || m.phase === 'ready' || m.phase === 'dead'), c = m.ctrl[t], p = m.p[c.cur], tag = this.el[`tag${t}`];
      tag.hidden = !on || p.off;
      if (tag.hidden) continue;
      const s = view.screenOf(p.id);
      tag.style.transform = `translate(${s.x * stage.w}px,${s.y * stage.h}px) translate(-50%,-100%)`;
      this.text(`nm${t}`, p.info.name);
      const ch = c.charge ? Math.min(1, c.charge.t / CHARGE_TIME) : 0;
      this.el[`pw${t}`].style.visibility = ch > 0.14 ? 'visible' : 'hidden';
      this.el[`pf${t}`].style.width = `${ch * 100}%`;
    }
    const h: TeamId = this.me !== -1 ? this.me : m.teams[0].human ? 0 : 1;
    this.el.me.hidden = !m.teams[h].human;
    if (m.teams[h].human) {
      const p = m.p[m.ctrl[h].cur];
      this.text('mename', `${p.info.no}　${p.info.name}${p.yellow ? '　警告1' : ''}`);
      this.el.mest.style.width = `${p.stamina * 100}%`;
      this.el.mest.className = p.stamina < 0.4 ? 'low' : '';
      this.root.classList.toggle('touch', input.device === 'touch');
      if (input.device === 'touch') return;
      const dev = input.device, att = m.attacking(h as 0 | 1), k = (a: 'pass' | 'shoot' | 'through' | 'long' | 'dash' | 'head' | 'sup') => (dev === 'pad' ? padName(input.bind.pad[a]) : keyName(input.bind.key[a]));
      const sup = m.opts.special && m.sp[h] >= 1, key = `${att}${sup}${dev}${JSON.stringify(input.bind[dev])}`;
      if (this.cache.help !== key) {
        this.cache.help = key;
        const l = att ? [['pass', 'パス'], ['shoot', 'シュート'], ['through', 'スルーパス'], ['long', 'ロングパス'], ['dash', 'ダッシュ'], ['head', 'ヘッド'], ...(sup ? [['sup', '必殺シュート']] as const : [])] as const
          : [['pass', '選手切替'], ['shoot', 'スライディング'], ['through', 'GK飛び出し'], ['long', '体を寄せる'], ['dash', 'ダッシュ']] as const;
        this.el.help.innerHTML = l.map(([a, n]) => `<span><kbd>${esc(k(a))}</kbd>${n}</span>`).join('　 ');
      }
    }
  }
}

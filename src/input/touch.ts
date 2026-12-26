import { settings, type GroupId } from '../settings.ts';
import type { Btn, Pad } from '../sim/types.ts';
import { clamp } from '../sim/util.ts';
import { stage, toStage } from '../ui/stage.ts';

const LONG = 0.17; // 長押しと見なすまでの秒数
const FLICK = 30; // フリックと見なす移動量(px)
const PUNI_R = 44;
/** ダッシュを始める倒し具合と、続ける倒し具合。「はじく」は一度走り出せば、指を離すか中心へ戻すまで続く */
const RUN = { flick: [1.35, 0.2], always: [0.19, 0.18], far: [1.18, 1.18] } as const;
/** はじいたと見なす速さ(px/ミリ秒)と、その間に動く最小の量(px) */
const SNAP = 0.42, SNAP_D = 16;
type Face = Btn | 'dash' | 'head' | 'sup';
const FACES: { id: Btn; key: string; at: [number, number]; att: string; def: string }[] = [
  { id: 'pass', key: 'A', at: [0, 1], att: 'パス', def: '切替' }, { id: 'long', key: 'B', at: [1, 0], att: 'ロング', def: '寄せる' },
  { id: 'shoot', key: 'X', at: [-1, 0], att: 'シュート', def: 'スライド' }, { id: 'through', key: 'Y', at: [0, -1], att: 'スルー', def: 'GK' },
];
/** はじくボタンの方式。攻撃と守備でボタンが入れ替わる */
const FLICKS: { id: Btn; at: [number, number]; /** 守備の時の場所 */ dat?: [number, number]; att?: string; def?: string }[] = [
  { id: 'pass', at: [0, 1], dat: [-1, 0], att: 'パス<small>↕ 浮き球</small>', def: '切替<small>はじく向きへ</small>' },
  { id: 'shoot', at: [1, 0], att: 'シュート<small>↑ループ ↓巻く<br>↔ 強く</small>', def: 'スライド' },
  { id: 'through', at: [0, -1], att: 'スルー<small>↕ 浮き球</small>', def: 'GK<small>飛び出し</small>' },
  { id: 'long', at: [0, 1], def: 'プレス<small>↔ 待ち構え<br>↑ 味方も</small>' },
];
const flickAt = (f: (typeof FLICKS)[number], attack: boolean) => (!attack && f.dat) || f.at;
/** 触れた所がスティックの中心になる方式か */
const floating = () => settings.touch !== 'pad';
/** ボタンに触れた後、これだけ動いたらはじいたと見なす(px) */
const SLIDE = 20;
/** 触れている間のボタン。mod ははじいた向き、cursor は離したときに選手を切り替える指 */
interface Hold { f: Face; x: number; y: number; mod?: 1 | 2 | 3; dx: number; dy: number; cursor?: boolean; sent?: boolean }
interface Stick { id: number; ox: number; oy: number; x: number; y: number; run?: boolean; log: [number, number, number][] }
interface Gesture { id: number; x0: number; y0: number; t0: number; held: Btn | null; done: boolean }
interface Pulse { btn: Btn | 'head'; power: number; dx: number; dz: number; on: boolean; mod?: 1 }

/** スマホ用の2つの操作方式。指ごとに別々に追うので同時押しできる */
export class Touch {
  el: HTMLElement;
  /** 自分のチームが攻めているか（毎フレーム更新） */
  attack = true;
  /** 必殺ボタン：0 隠す、1 ゲージが満タン（ゴールが遠い）、2 今打てる */
  power: 0 | 1 | 2 = 0;
  /** 1人だけを操作していて、味方がボールを持っているか */
  call = false;
  private stick: Stick | null = null;
  private gest: Gesture | null = null;
  private btns = new Map<number, Hold>();
  /** 指を離したボタン。短く触れたときも、押したことを必ず1ステップ伝える */
  private tail: Hold[] = [];
  private pulses: Pulse[] = [];
  private visible = false;
  private editing = false;
  private drag: { id: number; g: GroupId } | null = null;
  private key = '';
  onPause: () => void = () => {};
  onEdit: () => void = () => {};

  constructor(el: HTMLElement) {
    this.el = el;
    el.addEventListener('pointerdown', (e) => this.down(e));
    el.addEventListener('pointermove', (e) => this.move(e));
    for (const k of ['pointerup', 'pointercancel'] as const) el.addEventListener(k, (e) => this.up(e, k === 'pointercancel'));
    // 画面のスクロール・拡大・長押しメニューを止める
    for (const k of ['touchstart', 'touchmove', 'touchend']) el.addEventListener(k, (e) => e.preventDefault(), { passive: false });
    for (const k of ['gesturestart', 'gesturechange', 'contextmenu', 'dblclick']) document.addEventListener(k, (e) => e.preventDefault(), { passive: false });
    document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  }

  reset() { this.stick = null; this.gest = null; this.btns.clear(); this.tail = []; this.pulses = []; }
  private unit() { return clamp(Math.min(stage.h * 0.15, stage.w * 0.08), 44, 74) * settings.size; }
  private center(g: GroupId): [number, number] { return [settings.pos[g][0] * stage.w, settings.pos[g][1] * stage.h]; }
  /** 必殺ボタンの場所：4つのボタンの右下。端で入りきらなければ左上。なぞり操作では画面の右下 */
  private supAt(): [number, number] {
    const u = this.unit(), [cx, cy] = this.center('btns'), e = u * 0.62, k = u * 1.32;
    if (settings.touch === 'puni') return [stage.w - u * 1.35, stage.h - u * 1.25];
    return cx + k + e < stage.w && cy + k + e < stage.h ? [cx + k, cy + k] : [cx - k, cy - k];
  }
  private supHit(x: number, y: number) { const [a, b] = this.supAt(); return this.power > 0 && Math.hypot(x - a, y - b) < this.unit() * 0.75; }
  private hit(x: number, y: number): Face | null {
    const u = this.unit(), [cx, cy] = this.center('btns'), [dx, dy] = this.center('dash');
    let best: Face | null = null, bd = u * 0.85;
    const test = (f: Face, X: number, Y: number) => { const d = Math.hypot(x - X, y - Y); if (d < bd) (bd = d), (best = f); };
    if (settings.touch === 'flick') { for (const f of FLICKS) if (this.attack ? f.att : f.def) { const [ax, ay] = flickAt(f, this.attack); test(f.id, cx + ax * u * 1.06, cy + ay * u * 1.06); } }
    else for (const f of FACES) test(f.id, cx + f.at[0] * u * 0.98, cy + f.at[1] * u * 0.98);
    test('dash', dx, dy);
    if (this.attack && settings.touch !== 'flick') test('head', dx - u * 1.12, dy);
    return best;
  }

  private down(e: PointerEvent) {
    e.preventDefault();
    const [x, y] = toStage(e.clientX, e.clientY);
    try { this.el.setPointerCapture(e.pointerId); } catch { /* 合成イベント */ }
    if (this.editing) {
      const u = this.unit(), near = (['dash', 'btns', 'stick'] as const).find((g) => { if (g === 'stick' && settings.touch === 'flick') return false; const [a, b] = this.center(g); return Math.hypot(x - a, y - b) < u * (g === 'dash' ? 0.8 : 1.8); });
      if (near) this.drag = { id: e.pointerId, g: near };
      return;
    }
    if ((e.target as HTMLElement).closest('.t-pause')) { this.onPause(); return; }
    if ((e.target as HTMLElement).closest('.t-gk')) { this.btns.set(e.pointerId, { f: 'through', x, y, dx: 0, dy: 0 }); return; }
    if (this.supHit(x, y)) { this.btns.set(e.pointerId, { f: 'sup', x, y, dx: 0, dy: 0 }); return; }
    if (settings.touch !== 'puni') {
      const f = this.hit(x, y);
      if (f) this.btns.set(e.pointerId, { f, x, y, dx: 0, dy: 0, cursor: settings.touch === 'flick' && f === 'pass' && !this.attack });
      else if (x < stage.w * 0.5 && !this.stick) { const [cx, cy] = floating() ? [x, y] : this.center('stick'); this.stick = { id: e.pointerId, ox: cx, oy: cy, x, y, log: [[e.timeStamp, x, y]] }; }
    } else if (x < stage.w / 2) { if (!this.stick) this.stick = { id: e.pointerId, ox: x, oy: y, x, y, log: [[e.timeStamp, x, y]] }; }
    else if (!this.gest) this.gest = { id: e.pointerId, x0: x, y0: y, t0: performance.now(), held: null, done: false };
  }
  private move(e: PointerEvent) {
    const [x, y] = toStage(e.clientX, e.clientY);
    if (this.drag?.id === e.pointerId) {
      settings.pos[this.drag.g] = [clamp(x / stage.w, 0.06, 0.94), clamp(y / stage.h, 0.14, 0.88)];
      this.key = ''; this.onEdit();
      return;
    }
    const s = this.stick, g = this.gest;
    if (s?.id === e.pointerId) {
      s.x = x; s.y = y;
      if (settings.dash === 'flick' && !s.run) { // 直前の約0.08秒の動きが速ければダッシュ
        s.log.push([e.timeStamp, x, y]);
        while (s.log.length > 2 && e.timeStamp - s.log[1][0] > 80) s.log.shift();
        const [t0, x0, y0] = s.log[0], l = Math.hypot(x - x0, y - y0);
        if (l > SNAP_D && l / Math.max(16, e.timeStamp - t0) > SNAP) s.run = true;
      } else s.log = [[e.timeStamp, x, y]];
      if (floating()) { // 指が離れすぎたら根元がついてくる
        const d = Math.hypot(x - s.ox, y - s.oy), max = PUNI_R * (settings.dash === 'far' || (settings.dash === 'flick' && !s.run) ? 1.5 : 1.1); // 近くでついてくるほど、すぐ逆へ向ける
        if (d > max) { s.ox = x - ((x - s.ox) / d) * max; s.oy = y - ((y - s.oy) / d) * max; }
      }
    } else if (g?.id === e.pointerId && !g.done && (!g.held || performance.now() - g.t0 < 350)) { // 長押しに入った直後でも、弾けばフリック
      const dx = x - g.x0, dy = y - g.y0, d = Math.hypot(dx, dy);
      if (d > FLICK) {
        g.done = true; g.held = null;
        const speed = d / Math.max(16, performance.now() - g.t0), power = clamp(speed * 0.3, 0.12, 0.7);
        const btn: Btn | 'head' = !this.attack ? 'shoot' : dy > 0 && dy > Math.abs(dx) * 0.8 ? 'head' : dy < 0 && -dy > Math.abs(dx) * 0.8 ? 'through' : 'long';
        this.pulses.push({ btn, power, dx: dx / d, dz: dy / d, on: false });
      }
    } else if (this.btns.has(e.pointerId) && settings.touch === 'pad') {
      const f = this.hit(x, y); // 指をずらして隣のボタンへ
      if (f && this.btns.get(e.pointerId)!.f !== 'sup') this.btns.get(e.pointerId)!.f = f;
    } else if (this.btns.has(e.pointerId) && settings.touch === 'flick') {
      const h = this.btns.get(e.pointerId)!;
      h.dx = x - h.x; h.dy = y - h.y;
      h.mod = Math.hypot(h.dx, h.dy) < SLIDE ? undefined : Math.abs(h.dx) > Math.abs(h.dy) ? 3 : h.dy < 0 ? 1 : 2; // 戻せば取り消せる
      if (h.f === 'dash' && h.mod === 1 && !h.sent && this.attack) { h.sent = true; this.pulses.push({ btn: 'head', power: 0.1, dx: 0, dz: 0, on: false }); }
    }
  }
  private up(e: PointerEvent, cancel: boolean) {
    if (this.drag?.id === e.pointerId) this.drag = null;
    if (this.stick?.id === e.pointerId) this.stick = null;
    const g = this.gest;
    if (g?.id === e.pointerId) {
      if (!g.held && !g.done && !cancel) this.pulses.push({ btn: 'pass', power: 0.1, dx: 0, dz: 0, on: false });
      this.gest = null;
    }
    const h = this.btns.get(e.pointerId);
    if (h && !cancel) {
      if (h.cursor) { const d = Math.hypot(h.dx, h.dy) || 1; this.pulses.push({ btn: 'pass', power: 0.1, dx: h.dx / d, dz: h.dy / d, on: false, ...(h.mod && { mod: 1 as const }) }); }
      else this.tail.push(h);
    }
    this.btns.delete(e.pointerId);
  }

  /** 1ステップ分の入力を足し込む */
  apply(p: Pad) {
    if (!this.visible) return;
    const s = this.stick;
    if (s) {
      const R = floating() ? PUNI_R : this.unit() * 1.05, dx = (s.x - s.ox) / R, dy = (s.y - s.oy) / R, d = Math.hypot(dx, dy);
      if (d > 0.18) { const k = Math.min(1, d) / d; p.mx = dx * k; p.mz = dy * k; }
      const [on, keep] = RUN[settings.dash] ?? RUN.flick;
      s.run = d > (s.run ? keep : on);
      if (s.run) p.dash = true;
    }
    for (const h of [...this.btns.values(), ...this.tail]) if (!h.cursor) { p[h.f] = true; if (h.mod && h.f !== 'dash' && h.f !== 'sup') p.mod = h.mod; }
    this.tail = [];
    const g = this.gest;
    if (g && !g.done && !g.held && performance.now() - g.t0 > LONG * 1000) g.held = this.attack ? 'shoot' : 'long';
    if (g?.held) p[g.held] = true;
    const q = this.pulses[0];
    if (q) {
      if (q.on) this.pulses.shift(); // 離したことを1ステップ伝える
      else {
        q.on = true; p[q.btn] = true; p.power = q.power;
        if (q.mod) { p.mod = q.mod; p.mx = q.dx; p.mz = q.dz; }
        else if (q.btn !== 'head' && settings.touch === 'puni' && (q.btn === 'shoot' || Math.hypot(p.mx, p.mz) < 0.25)) { p.mx = q.dx; p.mz = q.dz; }
      }
    }
  }

  update(show: boolean, attack: boolean, editing = false) {
    this.attack = attack;
    if (show !== this.visible || editing !== this.editing) { this.visible = show; this.editing = editing; this.reset(); this.key = ''; }
    this.el.hidden = !show && !editing;
    if (this.el.hidden) return;
    this.el.classList.toggle('edit', editing);
    const mode = editing && settings.touch === 'puni' ? 'pad' : settings.touch, u = this.unit();
    const key = [mode, attack, this.power, this.call, stage.w, stage.h, settings.size, settings.opacity, editing, JSON.stringify(settings.pos)].join();
    if (key !== this.key) {
      this.key = key;
      const at = (x: number, y: number, s: number) => `left:${x - s / 2}px;top:${y - s / 2}px;width:${s}px;height:${s}px`;
      const pause = '<div class="t-pause"><i></i><i></i></div>';
      if (mode === 'pad') {
        const [sx, sy] = this.center('stick'), [bx, by] = this.center('btns'), [dx, dy] = this.center('dash');
        this.el.innerHTML = `${pause}<div class="t-base" style="${at(sx, sy, u * 2.5)}"></div><div class="t-knob" style="${at(sx, sy, u * 1.15)}"></div>
          ${FACES.map((f) => `<div class="t-btn t-${f.id} " data-f="${f.id}" style="${at(bx + f.at[0] * u * 0.98, by + f.at[1] * u * 0.98, u * 1.12)}">${this.call && f.id !== 'shoot' ? '呼ぶ' : attack ? f.att : f.def}</div>`).join('')}
          <div class="t-btn t-dash" data-f="dash" style="${at(dx, dy, u)}">ダッシュ</div>${attack || editing ? `<div class="t-btn t-head" data-f="head" style="${at(dx - u * 1.12, dy, u)}">ヘッド</div>` : ''}`;
      } else if (mode === 'flick') {
        const [bx, by] = this.center('btns'), [dx, dy] = this.center('dash');
        this.el.innerHTML = `${pause}<div class="t-base" hidden></div><div class="t-knob" hidden></div>
          ${FLICKS.filter((f) => (attack ? f.att : f.def)).map((f) => `<div class="t-btn t-fl t-${f.id} " data-f="${f.id}" style="${at(bx + flickAt(f, attack)[0] * u * 1.06, by + flickAt(f, attack)[1] * u * 1.06, u * 1.24)}"><span>${this.call && f.id !== 'shoot' ? '呼ぶ' : attack ? f.att : f.def}</span></div>`).join('')}
          <div class="t-btn t-fl t-dash" data-f="dash" style="${at(dx, dy, u * 1.12)}"><span>ダッシュ${attack ? '<small>↑ ヘッド</small>' : ''}</span></div>`;
      } else {
        this.el.innerHTML = `${pause}<div class="t-base" hidden></div><div class="t-knob" hidden></div>${attack || this.call ? '' : '<div class="t-gk">GK<br>前へ</div>'}
          <div class="t-hint">${this.call ? 'タップ：パスを呼ぶ' : attack ? 'タップ：パス<br>長押し：シュート<br>上フリック：スルーパス<br>横フリック：ロングパス<br>下フリック：ヘディングダッシュ' : 'タップ：選手切替<br>長押し：体を寄せる<br>フリック：スライディング'}</div>`;
      }
      if (this.power || editing) this.el.insertAdjacentHTML('beforeend', `<div class="t-btn t-fl t-sup ${this.power === 1 ? '' : 't-super'}" data-f="sup" style="${at(...this.supAt(), u * 1.12)}"><span>必殺${this.power === 1 ? '<small>ゴール前で</small>' : ''}</span></div>`);
      this.el.classList.toggle('sup', mode === 'puni' && this.power > 0);
      this.el.style.setProperty('--o', String(settings.opacity));
    }
    const base = this.el.querySelector<HTMLElement>('.t-base')!, knob = this.el.querySelector<HTMLElement>('.t-knob')!, s = this.stick;
    const free = mode !== 'pad', R = free ? PUNI_R : u * 1.05;
    if (free) {
      base.hidden = knob.hidden = !s;
      if (s) { Object.assign(base.style, { left: `${s.ox - R}px`, top: `${s.oy - R}px`, width: `${R * 2}px`, height: `${R * 2}px` }); Object.assign(knob.style, { left: `${s.ox - 26}px`, top: `${s.oy - 26}px`, width: '52px', height: '52px' }); }
    }
    const dx = s ? s.x - s.ox : 0, dy = s ? s.y - s.oy : 0, d = Math.hypot(dx, dy), k = d > R ? R / d : 1;
    knob.style.transform = `translate(${dx * k}px,${dy * k}px)`;
    base.classList.toggle('run', !!s?.run); knob.classList.toggle('run', !!s?.run);
    const on = new Set([...this.btns.values()].map((h) => h.f));
    this.el.querySelectorAll<HTMLElement>('[data-f]').forEach((b) => b.classList.toggle('on', on.has(b.dataset.f as Face)));
  }
}

import type { Pad } from '../sim/types.ts';
import { emptyPad } from '../sim/types.ts';
import { isTouchDevice } from '../ui/stage.ts';
import type { Touch } from './touch.ts';

export type Action = 'up' | 'down' | 'left' | 'right' | 'pass' | 'shoot' | 'through' | 'long' | 'dash' | 'head' | 'sup' | 'pause';
export const ACTIONS: { id: Action; label: string }[] = [
  { id: 'pass', label: 'パス／選手切替' }, { id: 'shoot', label: 'シュート／スライディング' }, { id: 'through', label: 'スルーパス／GK飛び出し' },
  { id: 'long', label: 'ロングパス／体を寄せる' }, { id: 'dash', label: 'ダッシュ' }, { id: 'head', label: 'ヘディングダッシュ' }, { id: 'sup', label: '必殺シュート' }, { id: 'pause', label: '一時停止' },
  { id: 'up', label: '上' }, { id: 'down', label: '下' }, { id: 'left', label: '左' }, { id: 'right', label: '右' },
];
export interface Bindings { key: Record<Action, string>; pad: Record<Action, number> }
export const DEFAULTS: Bindings = {
  key: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', pass: 'KeyZ', shoot: 'KeyX', through: 'KeyC', long: 'KeyV', dash: 'ShiftLeft', head: 'KeyD', sup: 'KeyS', pause: 'Escape' },
  pad: { up: 12, down: 13, left: 14, right: 15, pass: 0, shoot: 2, through: 3, long: 1, dash: 5, head: 4, sup: 7, pause: 9 },
};
const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', '十字上', '十字下', '十字左', '十字右', 'Home'];
export const padName = (i: number) => i < 0 ? '未設定' : PAD_NAMES[i] ?? `ボタン${i}`;
export const keyName = (c: string) => ({ ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ShiftLeft: 'Shift', ShiftRight: '右Shift', Escape: 'Esc', Space: 'Space', ControlLeft: 'Ctrl', Enter: 'Enter', '': '未設定' })[c] ?? c.replace(/^(Key|Digit)/, '');

const STORE = 'eleven-odyssey:bindings';
export type UiAction = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'pause';

export class Input {
  bind: Bindings;
  private keys = new Set<string>();
  private prevUi = new Set<UiAction>();
  private repeat = 0;
  /** 割り当て変更の待ち受け */
  private capture: { kind: 'key' | 'pad'; done: (v: string | number | null) => void } | null = null;
  private padHeld = new Set<number>();
  /** 最後に使った機器（操作説明の表示に使う） */
  device: 'key' | 'pad' | 'touch' = isTouchDevice ? 'touch' : 'key';
  touch: Touch | null = null;
  onUi: (a: UiAction) => void = () => {};
  onLost: () => void = () => {};

  constructor() {
    this.bind = structuredClone(DEFAULTS);
    try {
      const s = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Bindings | null;
      if (s) { // 後から増えた操作の初期ボタンが、変更済みの割り当てと重なる時は未設定にする
        if (!s.key.sup) s.key.sup = Object.values(s.key).includes(DEFAULTS.key.sup) ? '' : DEFAULTS.key.sup;
        s.pad.sup ??= Object.values(s.pad).includes(DEFAULTS.pad.sup) ? -1 : DEFAULTS.pad.sup;
        Object.assign(this.bind.key, s.key); Object.assign(this.bind.pad, s.pad); }
    } catch { /* 保存できない環境では初期値で動く */ }
    addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.code !== 'ControlLeft' || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement)?.matches?.('input,select,textarea')) return;
      if (this.capture?.kind === 'key') { e.preventDefault(); this.finish(e.code); return; }
      if (Object.values(this.bind.key).includes(this.norm(e.code)) || /^Arrow|^Space$/.test(e.code)) e.preventDefault();
      this.device = 'key';
      this.keys.add(this.norm(e.code));
    });
    addEventListener('keyup', (e) => this.keys.delete(this.norm(e.code)));
    addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') this.device = 'touch'; }, true);
    addEventListener('blur', () => { this.keys.clear(); this.onLost(); });
    addEventListener('gamepaddisconnected', () => this.onLost());
  }
  private norm(c: string) { return c === 'ShiftRight' && !Object.values(this.bind.key).includes('ShiftRight') ? 'ShiftLeft' : c; }

  private pads(): Gamepad[] {
    try { return [...(navigator.getGamepads?.() ?? [])].filter((g): g is Gamepad => !!g && g.connected); } catch { return []; }
  }
  hasPad() { return this.pads().length > 0; }
  padCount() { return this.pads().length; }

  read(): Pad {
    const p = this.buttons();
    if (this.device === 'touch') this.touch?.apply(p);
    return p;
  }
  /** 2人分。2台あれば1台ずつ、1台なら 1P はキーボードかタッチ、2P がそのパッド */
  read2(): [Pad, Pad] {
    const l = this.pads();
    if (l.length > 1) return [this.buttons(l[0]), this.buttons(l[1], false)];
    const a = this.buttons(null);
    this.touch?.apply(a);
    return [a, this.buttons(l[0] ?? null, false)];
  }
  /** keys は、キーボードを足すか */
  private buttons(g: Gamepad | null = this.pads()[0] ?? null, keys = true): Pad {
    const p = emptyPad(), k = this.bind.key, on = (a: Action) => keys && this.keys.has(k[a]);
    p.mx = +on('right') - +on('left'); p.mz = +on('down') - +on('up');
    for (const a of ['pass', 'shoot', 'through', 'long', 'dash', 'head', 'sup'] as const) p[a] = on(a);
    if (g) {
      const b = this.bind.pad, pr = (a: Action) => !!g.buttons[b[a]]?.pressed;
      let ax = g.axes[0] ?? 0, ay = g.axes[1] ?? 0;
      if (Math.hypot(ax, ay) < 0.22) ax = ay = 0;
      ax += +pr('right') - +pr('left'); ay += +pr('down') - +pr('up');
      if (ax || ay) { p.mx = ax; p.mz = ay; if (keys) this.device = 'pad'; }
      for (const a of ['pass', 'shoot', 'through', 'long', 'dash', 'head', 'sup'] as const) if (pr(a)) { p[a] = true; if (keys) this.device = 'pad'; }
    }
    const L = Math.hypot(p.mx, p.mz);
    if (L > 1) { p.mx /= L; p.mz /= L; }
    return p;
  }

  /** メニュー操作。毎フレーム呼ぶ */
  poll(dt: number) {
    const g = this.pads()[0];
    if (g) {
      const now = new Set(g.buttons.flatMap((b, i) => (b.pressed ? [i] : [])));
      if (this.capture?.kind === 'pad') for (const i of now) if (!this.padHeld.has(i)) { this.padHeld = now; this.finish(i); return; }
      this.padHeld = now;
    }
    if (this.capture) return;
    const all = this.pads(), ui = new Set<UiAction>(), k = this.bind;
    for (const s of [this.buttons(), ...all.slice(1).map((q) => this.buttons(q, false))]) { // どちらのパッドでも選べる
      if (s.mz < -0.5) ui.add('up'); if (s.mz > 0.5) ui.add('down');
      if (s.mx < -0.5) ui.add('left'); if (s.mx > 0.5) ui.add('right');
      if (s.pass || this.keys.has('Enter')) ui.add('ok');
      if (s.long || this.keys.has('Backspace')) ui.add('back');
    }
    if (this.keys.has(k.key.pause) || all.some((q) => q.buttons[k.pad.pause]?.pressed)) ui.add('pause');
    this.repeat -= dt;
    for (const a of ui) {
      const dirKey = a === 'up' || a === 'down' || a === 'left' || a === 'right';
      if (!this.prevUi.has(a)) { this.repeat = 0.38; this.onUi(a); }
      else if (dirKey && this.repeat <= 0) { this.repeat = 0.12; this.onUi(a); }
    }
    this.prevUi = ui;
  }

  rebind(kind: 'key' | 'pad', a: Action, done: () => void) {
    this.capture = { kind, done: (v) => {
      if (v !== null && v !== 'Backspace') {
        const m = this.bind[kind] as Record<Action, string | number>;
        const other = (Object.keys(m) as Action[]).find((q) => m[q] === v);
        if (other) m[other] = m[a]; // 重なったら入れ替える
        m[a] = v;
        this.save();
      }
      done();
    } };
  }
  cancelCapture() { this.finish(null); }
  private finish(v: string | number | null) {
    const c = this.capture; this.capture = null;
    this.keys.clear();
    // 割り当てに使った押しっぱなしでメニューが動かないように
    this.prevUi = new Set<UiAction>(['ok', 'back', 'pause', 'up', 'down', 'left', 'right']);
    c?.done(v);
  }
  reset() { this.bind = structuredClone(DEFAULTS); this.save(); }
  private save() { try { localStorage.setItem(STORE, JSON.stringify(this.bind)); } catch { /* 保存なしで続行 */ } }
}

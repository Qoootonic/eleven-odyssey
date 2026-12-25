import { stage } from './stage.ts';

export const esc = (s: string | number) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** キーボードとパッドで動かせるボタンのまとまり */
export class Nav {
  root: HTMLElement;
  private cur: HTMLElement | null = null;
  onBack: (() => void) | null = null;
  /** 選択が動いた・決定したとき（効果音用） */
  onAct: (k: 'tick' | 'ok') => void = () => {};
  constructor(root: HTMLElement) {
    this.root = root;
    root.addEventListener('pointerover', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-nav]');
      if (b) this.focus(b, false);
    });
  }
  private items() { return [...this.root.querySelectorAll<HTMLElement>('[data-nav]:not([disabled])')]; }
  /** 中身を差し替える。選択中の項目は id で引き継ぐ */
  show(html: string, handlers: Record<string, () => void>, back: (() => void) | null = null, first?: string) {
    const keep = first ?? this.cur?.dataset.nav;
    const scroll = [...this.root.querySelectorAll('.list')].map((l) => l.scrollTop);
    this.root.innerHTML = html;
    this.root.querySelectorAll('.list').forEach((l, i) => { l.scrollTop = scroll[i] ?? 0; });
    this.onBack = back;
    for (const el of this.items()) el.onclick = () => { this.onAct('ok'); handlers[el.dataset.nav!]?.(); };
    this.cur = null;
    const it = this.items();
    const f = it.find((e) => e.dataset.nav === keep) ?? it[0];
    if (f) this.focus(f);
  }
  clear() { this.root.innerHTML = ''; this.cur = null; this.onBack = null; }
  get open() { return this.root.childElementCount > 0; }
  focus(el: HTMLElement, scroll = true) {
    this.cur?.classList.remove('focus');
    this.cur = el; el.classList.add('focus');
    if (scroll) el.scrollIntoView({ block: 'nearest' });
  }
  move(dx: number, dy: number) {
    if (stage.rot) [dx, dy] = [-dy, dx];
    const it = this.items();
    if (!this.cur || !it.includes(this.cur)) { if (it[0]) this.focus(it[0]); return; }
    const a = this.cur.getBoundingClientRect();
    const near = (lo: number, hi: number, lo2: number, hi2: number) => Math.max(0, lo2 - hi, lo - hi2); // 区間の離れ具合
    let best: HTMLElement | null = null, bs = 1e9;
    for (const e of it) {
      if (e === this.cur) continue;
      const b = e.getBoundingClientRect();
      const cx = (b.left + b.right - a.left - a.right) / 2, cy = (b.top + b.bottom - a.top - a.bottom) / 2;
      const main = dx ? cx * dx : cy * dy;
      if (main <= 4) continue;
      const off = dx ? near(a.top, a.bottom, b.top, b.bottom) : near(a.left, a.right, b.left, b.right);
      if (dx && off > 0 && main < 30) continue;
      const s = main + off * 3 + Math.abs(dx ? cy : cx) * 0.2;
      if (s < bs) (bs = s), (best = e);
    }
    if (best) { this.focus(best); this.onAct('tick'); }
  }
  ok() { this.cur?.click(); }
}

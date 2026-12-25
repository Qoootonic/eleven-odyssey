import { BOX_D, BOX_HW, CIRCLE, HL, HW } from '../sim/const.ts';
import type { Match } from '../sim/match.ts';
import { lum } from './color.ts';

/** 画面の右上に出す全体マップ */
export class Radar {
  el = document.createElement('canvas');
  private t = 0;
  private bg: HTMLCanvasElement | null = null;
  private k = 0;
  constructor() { this.el.className = 'radar'; }
  private field(w: number, h: number, k: number) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgb(12 46 30 / .72)'; g.fillRect(0, 0, w, h);
    g.translate(w / 2, h / 2); g.scale(k, k);
    g.strokeStyle = 'rgb(255 255 255 / .6)'; g.lineWidth = 0.5;
    g.strokeRect(-HL, -HW, HL * 2, HW * 2);
    g.beginPath(); g.moveTo(0, -HW); g.lineTo(0, HW); g.moveTo(CIRCLE, 0); g.arc(0, 0, CIRCLE, 0, 7); g.stroke();
    for (const s of [-1, 1]) g.strokeRect(s > 0 ? HL - BOX_D : -HL, -BOX_HW, BOX_D, BOX_HW * 2);
    return c;
  }
  draw(m: Match, dt: number, colors: [string, string]) {
    if ((this.t -= dt) > 0) return;
    this.t = 1 / 20;
    const dpr = Math.min(2, devicePixelRatio), w = Math.round(this.el.clientWidth * dpr), h = Math.round(this.el.clientHeight * dpr);
    if (!w) return;
    if (this.el.width !== w || this.el.height !== h || !this.bg) { this.el.width = w; this.el.height = h; this.k = Math.min(w / (HL * 2 + 5), h / (HW * 2 + 5)); this.bg = this.field(w, h, this.k); }
    const g = this.el.getContext('2d')!, k = this.k, X = (x: number) => w / 2 + x * k, Y = (z: number) => h / 2 + z * k;
    g.clearRect(0, 0, w, h); g.drawImage(this.bg, 0, 0);
    const r = 2.1 * k;
    for (const p of m.p) {
      if (p.off) continue;
      const c = colors[p.team], me = m.isHuman(p);
      g.beginPath();
      // 色が似ていても見分けられるよう、相手は四角にする
      if (p.team === 0) g.arc(X(p.x), Y(p.z), me ? r * 1.35 : r, 0, 7); else g.rect(X(p.x) - r * 0.9, Y(p.z) - r * 0.9, r * 1.8, r * 1.8);
      g.fillStyle = c; g.fill();
      g.lineWidth = me ? 1.1 * k : 0.45 * k; g.strokeStyle = me ? '#ffce2e' : lum(c) > 0.55 ? '#10204a' : '#fff'; g.stroke();
    }
    g.beginPath(); g.arc(X(m.ball.x), Y(m.ball.z), 1.5 * k, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 0.7 * k; g.strokeStyle = '#000'; g.stroke();
  }
}

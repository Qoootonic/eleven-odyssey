import { settings, type Quality } from '../settings.ts';
import type { View } from './view.ts';
export type Level = Exclude<Quality, 'auto'>;
const DOWN: Record<Level, Level> = { high: 'mid', mid: 'low', low: 'low' };
/** 「自動」では「きれい」から始め、滑らかに動かなければ1段ずつ下げる */
export class QualityCtl {
  level: Level = 'high';
  private view: View;
  private t = 0;
  private n = 0;
  private bad = 0;
  private skip = 1.5;
  private due = 0;
  constructor(view: View) { this.view = view; this.apply(); }
  apply() {
    this.level = settings.quality === 'auto' ? 'high' : settings.quality;
    this.settle(); this.view.setQuality(this.level);
  }
  /** 会場の作り直しなど、重い処理の直後は測らない */
  settle() { this.skip = 1.5; this.t = this.n = this.bad = 0; }
  /** この時刻に描くべきか。計算は別に進むので、間引いても試合の速さは変わらない */
  shouldDraw(now: number) {
    const gap = this.level === 'low' ? 1000 / 30 : 1000 / 60;
    if (now < this.due - 3) return false;
    this.due = Math.max(this.due + gap, now);
    return true;
  }
  measure(dt: number) {
    if (settings.quality !== 'auto' || this.level === 'low') return;
    if (dt >= 0.25) { this.settle(); return; }
    if ((this.skip -= dt) > 0) return;
    this.t += dt; this.n++;
    if (this.t < 1.5) return;
    this.bad = this.n / this.t < 47 ? this.bad + 1 : 0;
    this.t = this.n = 0;
    if (this.bad >= 2) { this.level = DOWN[this.level]; this.settle(); this.view.setQuality(this.level); }
  }
}

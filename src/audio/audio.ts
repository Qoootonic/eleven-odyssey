import type { MatchEvent } from '../sim/types.ts';
import type { Match } from '../sim/match.ts';
import { saveSettings, settings } from '../settings.ts';
import menuUrl from './assets/menu.mid?url';
import matchUrl from './assets/match.mid?url';
import resultUrl from './assets/result.mid?url';
import readyUrl from './assets/ready.mid?url';
import halfUrl from './assets/half.mid?url';
import winUrl from './assets/win.mid?url';
import loseUrl from './assets/lose.mid?url';
import genkiUrl from './assets/voice-genki.mp3?url';
import atsuiUrl from './assets/voice-atsui.mp3?url';
import shibuiUrl from './assets/voice-shibui.mp3?url';
import onnaUrl from './assets/voice-onna.mp3?url';
import bankUrl from './assets/odyssey.sf3?url';
import { announce, hush, setVoice } from './voice.ts';
import { loadBank, storeBank } from './bank.ts';
import { netDepth } from '../sim/ball.ts';
import { SFX, synth, type Sfx } from './sfx.ts';

declare const __SW__: boolean;
export type SongId = 'menu' | 'ready' | 'match' | 'half' | 'win' | 'lose' | 'result';
const SONGS: Record<SongId, string> = { ready: readyUrl, half: halfUrl, win: winUrl, lose: loseUrl, menu: menuUrl, match: matchUrl, result: resultUrl };
const RATE = 32000;

/** ファイルを読む。1つのHTMLにまとめた版では data: なので、通信せずに取り出す */
async function load(url: string): Promise<ArrayBuffer> {
  if (!url.startsWith('data:')) { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }
  const s = atob(url.slice(url.indexOf(',') + 1)), o = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i);
  return o.buffer;
}

export class Sound {
  ctx: AudioContext | null = null;
  private bgm!: GainNode;
  private fx!: GainNode;
  private crowdGain!: GainNode;
  private buf = new Map<Sfx, AudioBuffer>();
  private songs = new Map<SongId, AudioBuffer>();
  private busy = false;
  private failed = new Set<SongId>();
  private bank: ArrayBuffer | null = null;
  private gen = 0; // サウンドフォントを替えるたびに進み、古い計算結果を捨てる
  private want: SongId = 'menu';
  private playing: { id: SongId; src: AudioBufferSourceNode; g: GainNode } | null = null;
  private duck = 1;
  private crowd = 0;
  /** オンライン対戦中か（相手も人なので、得点の祝い方を自分の側だけにする） */
  online = false;
  private worker: Worker | null | undefined;
  private lastFx = new Map<Sfx, number>();
  /** 読み込みの状態と、うまくいかなかった時のお知らせ。設定画面で見せる */
  status = '';
  notice = '';
  onStatus: () => void = () => {};

  constructor() {
    // 音は、画面に触れるかキーを押した後でないと鳴らせない
    const wake = () => this.wake();
    for (const k of ['pointerup', 'touchend', 'keydown', 'click'] as const) addEventListener(k, wake, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => { if (!this.ctx) return; if (document.hidden) { void this.ctx.suspend(); hush(); } else void this.ctx.resume(); });
  }
  wake() {
    if (this.ctx) { if (this.ctx.state !== 'running' && !document.hidden) void this.ctx.resume().catch(() => {}); return; }
    try {
      const c = new AudioContext({ latencyHint: 'interactive' }), out = c.createDynamicsCompressor();
      out.threshold.value = -9; out.ratio.value = 6; out.connect(c.destination);
      this.bgm = c.createGain(); this.fx = c.createGain(); this.crowdGain = c.createGain();
      this.crowdGain.gain.value = 0;
      this.bgm.connect(out); this.fx.connect(out); this.crowdGain.connect(this.fx);
      this.ctx = c;
      this.volumes();
      void c.resume().catch(() => {});
      this.voice = c.createGain(); this.voice.connect(out); this.volumes();
      void this.useVoice();
      this.makeFx();
      void this.pump();
    } catch { this.ctx = null; }
  }
  private voice: GainNode | null = null;
  /** 設定で選んだ実況の声を読み込む */
  async useVoice() {
    const c = this.ctx, id = settings.voice;
    if (!c) return;
    try { const b = await c.decodeAudioData(await load({ genki: genkiUrl, atsui: atsuiUrl, shibui: shibuiUrl, onna: onnaUrl }[id])); if (settings.voice === id) setVoice(c, this.voice!, b, id); } catch { /* 実況がなくても遊べる */ }
  }
  private makeFx() {
    // まとめて作ると一瞬止まるので、1つずつ
    const list: Sfx[] = [...SFX];
    const next = () => {
      const n = list.shift(), c = this.ctx;
      if (!n || !c) return;
      const big = n === 'crowd' || n === 'cheer' || n === 'groan', d = synth(n, big ? 22050 : 44100), b = c.createBuffer(d.length, d[0].length, big ? 22050 : 44100);
      d.forEach((x, i) => b.copyToChannel(x, i));
      this.buf.set(n, b);
      if (n === 'crowd') { const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.connect(this.crowdGain); s.start(); }
      setTimeout(next, 30);
    };
    next();
  }
  volumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.bgm.gain.setTargetAtTime(settings.vBgm ** 1.6 * 0.6 * this.duck, t, 0.15);
    this.fx.gain.setTargetAtTime(settings.vFx ** 1.6, t, 0.05);
    this.voice?.gain.setTargetAtTime(settings.vVoice ** 1.6 * 1.5, t, 0.05);
    if (settings.vVoice === 0) hush();
    if (settings.vBgm > 0) void this.pump();
  }
  play(n: Sfx, vol = 1, gap = 0.03) {
    const c = this.ctx, b = this.buf.get(n);
    if (!c || !b || c.state !== 'running' || settings.vFx === 0) return;
    if (c.currentTime - (this.lastFx.get(n) ?? -9) < gap) return;
    this.lastFx.set(n, c.currentTime);
    const s = c.createBufferSource(), g = c.createGain();
    s.buffer = b; g.gain.value = vol; s.playbackRate.value = n === 'kick' || n === 'shot' || n === 'trap' || n === 'bounce' ? 0.92 + Math.random() * 0.12 : 1;
    s.connect(g); g.connect(this.fx); s.start();
  }

  // ───────── BGM ─────────
  song(id: SongId, duck = 1) {
    if (duck !== this.duck) { this.duck = duck; this.volumes(); }
    if (id === this.want) return;
    this.want = id;
    this.start();
    void this.pump();
  }
  private start() {
    const c = this.ctx, b = this.songs.get(this.want);
    if (!c || !b || this.playing?.id === this.want) return;
    this.stopSong(0.5);
    const src = c.createBufferSource(), g = c.createGain();
    src.buffer = b; src.loop = true; g.gain.value = 0; g.gain.setTargetAtTime(1, c.currentTime, 0.25);
    src.connect(g); g.connect(this.bgm); src.start();
    this.playing = { id: this.want, src, g };
  }
  private stopSong(fade: number) {
    const c = this.ctx, p = this.playing;
    if (!c || !p) return;
    p.g.gain.cancelScheduledValues(c.currentTime); p.g.gain.setTargetAtTime(0, c.currentTime, fade / 3); p.src.stop(c.currentTime + fade * 1.5);
    this.playing = null;
  }
  /** 足りない曲を1つずつ裏で用意する。今ほしい曲が先 */
  private async pump() {
    if (this.busy || !this.ctx || settings.vBgm === 0) return;
    const id = ([this.want, 'ready', 'match', 'menu', 'half', 'win', 'lose', 'result'] as SongId[]).find((s) => !this.songs.has(s) && !this.failed.has(s));
    if (!id) { this.say(''); return; }
    this.busy = true;
    const gen = this.gen;
    this.say('BGMを準備しています…');
    try {
      this.bank ??= (settings.bankName ? await loadBank() : null) ?? await load(bankUrl);
      const midi = await load(SONGS[id]), [l, r] = await this.render(midi, this.bank);
      if (gen === this.gen) {
        const b = this.ctx.createBuffer(2, l.length, RATE);
        b.copyToChannel(l, 0); b.copyToChannel(r, 1);
        this.songs.set(id, b);
        if (id === this.want) this.start();
      }
    } catch (e) {
      console.warn('BGM', e);
      if (gen === this.gen) {
        this.failed.add(id);
        if (settings.bankName) { this.notice = 'このファイルは使えなかったので、内蔵の音に戻しました'; await this.useBank(null); return; }
        this.notice = 'BGMを用意できませんでした';
      }
    }
    if (gen !== this.gen) return; // 替えた後の計算が別に進んでいる
    this.busy = false;
    void this.pump();
  }
  private say(s: string) { if (this.status !== s) { this.status = s; this.onStatus(); } }
  private async render(midi: ArrayBuffer, bank: ArrayBuffer): Promise<[Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>]> {
    if (__SW__ && this.worker !== null) {
      try {
        this.worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
        const w = this.worker;
        return await new Promise((ok, ng) => {
          w.onmessage = (e: MessageEvent<{ l?: Float32Array<ArrayBuffer>; r?: Float32Array<ArrayBuffer>; error?: string }>) => (e.data.l && e.data.r ? ok([e.data.l, e.data.r]) : ng(new Error(e.data.error)));
          w.onerror = () => ng(new Error('worker'));
          w.postMessage({ id: 0, midi, bank });
        });
      } catch (e) {
        if ((e as Error).message !== 'worker') throw e; // ファイルの中身の問題
        this.worker?.terminate(); this.worker = null; // 裏で動かせない環境では、画面の合間に計算する
      }
    }
    const { renderSong } = await import('./render.ts');
    return renderSong(midi, bank, () => new Promise((r) => { setTimeout(r, 12); }), 4);
  }
  /** 好きな SF2/SF3 に替える。null で内蔵の音に戻す */
  async useBank(file: File | null) {
    this.gen++;
    if (this.worker) { this.worker.terminate(); this.worker = undefined; }
    this.stopSong(0.3); this.songs.clear(); this.failed.clear(); this.bank = null;
    if (file) {
      this.notice = '';
      this.bank = await file.arrayBuffer(); settings.bankName = file.name;
      await storeBank(this.bank).catch(() => { /* 保存できなければ今回だけ使う */ });
    } else { settings.bankName = ''; await storeBank(null).catch(() => {}); }
    saveSettings();
    this.busy = false;
    void this.pump();
  }

  // ───────── 試合 ─────────
  /** 客席のざわめき。ゴールに近いほど大きくなる */
  scene(m: Match | null, full: number, dt: number) {
    if (!this.ctx) return;
    let v = 0;
    if (m) {
      const near = Math.max(0, Math.abs(m.ball.x) - 18) / 34;
      v = (m.phase === 'goal' ? 0.95 : m.phase === 'play' ? 0.24 + near * 0.4 : 0.24) * (0.45 + full * 0.55);
    }
    this.crowd += (v - this.crowd) * Math.min(1, dt * 1.6);
    if (Math.abs(this.crowdGain.gain.value - this.crowd) > 0.004) this.crowdGain.gain.value = this.crowd;
  }
  private seen = { m: null as Match | null, owner: -1, vy: 0, slide: new Set<number>(), dash: false, net: 0 };
  /** 試合の計算には手を加えず、選手とボールの動きを見て細かい音を足す */
  watch(m: Match | null, side: 0 | 1) {
    const s = this.seen;
    if (!m) { s.m = null; return; }
    const b = m.ball, slide = new Set(m.p.filter((p) => p.st === 'slide').map((p) => p.id));
    const me = m.p[m.ctrl[side].cur], dash = m.teams[side].human && !!me && me.sprint && Math.hypot(me.vx, me.vz) > 6.8;
    const deep = netDepth(b), sp = Math.hypot(b.vx, b.vy, b.vz);
    if (s.m === m && deep > 0 && s.net <= 0 && sp > 3) this.play('net', Math.min(1, 0.3 + sp * 0.035), 0.4); // 網に触れた瞬間に鳴らす
    if (s.m === m && m.phase === 'play') {
      if (b.owner !== s.owner && b.owner >= 0) {
        const p = m.p[b.owner], q = m.p[s.owner];
        if (q && q.team !== p.team) this.play('tackle', 0.6, 0.15); else this.play('trap', 0.5, 0.12);
      }
      if (b.owner < 0 && s.vy < -1.5 && b.vy >= 0 && b.y < 0.5) this.play('bounce', Math.min(0.7, 0.15 - s.vy * 0.06), 0.08);
      for (const id of slide) if (!s.slide.has(id)) this.play('slide', 0.6, 0.1);
      if (dash && !s.dash) this.play('dash', 0.35, 0.6);
    }
    this.seen = { m, owner: b.owner, vy: b.vy, slide, dash, net: deep };
  }
  event(e: MatchEvent, m: Match, side: 0 | 1 = 0) {
    switch (e.type) {
      case 'kick': if (e.power >= 0.95) this.play('shot', 1); else if (e.power > 0) this.play('kick', 0.7 + e.power * 0.4); break;
      case 'whistle': this.play(e.kind === 'full' ? 'whistleEnd' : e.kind === 'half' || e.kind === 'start' ? 'whistleLong' : e.kind === 'out' ? 'whistleShort' : 'whistle', e.kind === 'out' ? 0.6 : 0.65, 0.3);
        if (e.kind === 'out' && m.ball.shotBy >= 0) this.play('groan', 0.7, 1); // 枠を外れたシュートに、客席がどよめく
        break;
      case 'goal': {
        // 自分の得点は合図と大歓声、相手の得点はため息。1台での2人対戦ではどちらも祝う
        const good = e.team === side || (m.teams[0].human && m.teams[1].human && !this.online);
        this.play('cheer', good ? 1 : 0.4, 1);
        if (good) this.play('fanfare', 0.5, 1); else this.play('groan', 0.9, 1);
        break;
      }
      // 蹴ってよい合図。キックオフは長く、PKとフリーキックは短く吹く
      case 'restart': if (e.kind === 'kickoff') this.play('whistleLong', 0.6, 1); else if (e.kind === 'penalty' || e.kind === 'freekick') this.play('whistle', 0.55, 0.3); break;
      case 'advantage': this.play('groan', 0.45, 1); break;
      case 'card': this.play('groan', e.color === 'red' ? 1 : 0.6, 1); break;
      case 'sub': this.play('cheer', 0.22, 2); break;
      case 'air': this.play('cheer', 0.4, 1); break;
      case 'trick': if (e.ok) this.play('cheer', 0.2, 2); break;
      case 'super': this.play('super', 0.9); this.play('cheer', 0.45, 1); break;
      case 'post': this.play('post', 0.6, 0.2); this.play('groan', 0.8, 1); break;
      case 'save': this.play('save', 0.8, 0.2); this.play('groan', 0.6, 1); break;
    }
    announce(e, m);
  }
}
export const sound = new Sound();

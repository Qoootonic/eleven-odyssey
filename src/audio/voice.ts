import { SUPERS, type Match } from '../sim/match.ts';
import type { MatchEvent } from '../sim/types.ts';
import { settings } from '../settings.ts';

/** 端末に入っている日本語の読み上げで実況する。選手名は読み間違えるので、国名と出来事だけを話す */
const S: SpeechSynthesis | undefined = globalThis.speechSynthesis;
let voice: SpeechSynthesisVoice | null = null, busyUntil = 0, rank = 0;
const pickVoice = () => { const l = S?.getVoices().filter((v) => v.lang.replace('_', '-').startsWith('ja')) ?? []; voice = l.find((v) => v.localService) ?? l[0] ?? null; };
pickVoice();
S?.addEventListener?.('voiceschanged', pickVoice);
/** iPhone は、画面に触れた時に一度話しておかないと、後から声を出せない */
export const unlockVoice = () => { if (!S) return; pickVoice(); const u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.lang = 'ja-JP'; S.speak(u); };
export const hush = () => { S?.cancel(); busyUntil = 0; };
export const hasVoice = () => { if (!voice) pickVoice(); return !!voice; };
const any = (...l: string[]) => l[Math.floor(Math.random() * l.length)];

/** p が大きいほど大事な言葉。小さい言葉は、話している間は出さない */
function speak(text: string, p: number, rate = 1.25, pitch = 1.1) {
  if (!S || !voice || settings.vVoice === 0) return;
  const now = performance.now();
  if (now < busyUntil && p <= rank) return;
  if (now < busyUntil) S.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ja-JP'; u.voice = voice; u.volume = settings.vVoice; u.rate = rate; u.pitch = pitch;
  u.onend = () => { busyUntil = 0; };
  busyUntil = now + 900 + text.length * 170; rank = p;
  S.speak(u);
}
/** 出来事に合う言葉。[言葉, 大事さ] */
export function line(e: MatchEvent, m: Match): [string, number] | null {
  const n = (t: number) => m.teams[t].data.name, s = m.teams.map((t) => t.stats.goals);
  switch (e.type) {
    case 'goal': {
      const a = s[e.team], b = s[1 - e.team];
      const tail = a === b ? '同点に追いつきました！' : a === b + 1 ? (b ? '勝ち越しです！' : '先制点です！') : a > b ? 'リードを広げました！' : '一点を返しました！';
      return [`ゴール！${e.own ? 'オウンゴール。' : ''}${n(e.team)}、${m.noClock ? '決めました！' : tail}`, 9];
    }
    case 'super': return [`必殺、${SUPERS[e.move - 1]}！`, 7];
    case 'post': return [any('ポスト！惜しい！', '枠に嫌われた！'), 6];
    case 'save': return [any('キーパー、止めた！', 'ナイスセーブ！', 'キーパー、防ぎました！'), 6];
    case 'kick': return e.power >= 0.95 && !m.noClock ? [any('シュート！', '打ってきた！', 'ねらった！'), 4] : null;
    case 'card': return [e.color === 'red' ? `レッドカード！${n(e.team)}、一人少なくなります。` : 'イエローカードが出ました。', 7];
    case 'foul': return ['ファウルです。', 3];
    case 'offside': return ['オフサイド。', 5];
    case 'restart': return e.kind === 'penalty' && !m.noClock ? [`${n(e.team)}、ペナルティーキックを得ました！`, 8] : e.kind === 'corner' ? [`${n(e.team)}のコーナーキック。`, 3] : e.kind === 'freekick' && Math.abs(m.ball.x) > 22 ? ['フリーキック、チャンスです。', 3] : null;
    case 'sub': return [`${n(e.team)}、選手交代です。`, 2];
    case 'added': return [`アディショナルタイムは${e.min}分です。`, 6];
    case 'whistle': return e.kind === 'half' ? [`前半終了。${n(0)}${s[0]}、${n(1)}${s[1]}です。`, 8] : e.kind === 'full' ? [`試合終了！${s[0] === s[1] ? `${s[0]}対${s[1]}、引き分けです。` : `${n(s[0] > s[1] ? 0 : 1)}の勝利です！`}`, 9] : null;
    default: return null;
  }
}
export const announceStart = (m: Match) => speak(`${m.teams[0].data.name}対${m.teams[1].data.name}、キックオフです！`, 7);
export const testVoice = () => speak('ゴール！先制点です！', 10, 1.35, 1.3);
export function announce(e: MatchEvent, m: Match) {
  const l = line(e, m);
  if (l) speak(l[0], l[1], e.type === 'goal' ? 1.35 : 1.25, e.type === 'goal' ? 1.3 : 1.1);
}

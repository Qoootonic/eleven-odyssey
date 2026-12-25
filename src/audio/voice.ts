import type { Match } from '../sim/match.ts';
import type { MatchEvent } from '../sim/types.ts';
import { settings } from '../settings.ts';
import { CLIPS } from './voice.clips.ts';

/** 録音済みの言葉をつないで実況する（scripts/make-voice.py で作る）。効果音と同じ仕組みで鳴らすので、端末の読み上げ機能がなくても声が出る。
 *  選手名とクラブ名は読み間違えるので話さず、代表チームの国名と出来事だけを話す */
let ctx: AudioContext | null = null, out: GainNode | null = null, buf: AudioBuffer | null = null;
let now: AudioBufferSourceNode[] = [], until = 0, rank = 0;
export function setVoice(c: AudioContext, o: GainNode, b: AudioBuffer) { ctx = c; out = o; buf = b; }
export const hush = () => { for (const s of now) try { s.stop(); } catch { /* もう止まっている */ } now = []; until = 0; };
const any = (...l: string[]) => l[Math.floor(Math.random() * l.length)];

/** p が大きいほど大事な言葉。小さい言葉は、話している間は出さない */
function speak(words: string[], p: number) {
  if (!ctx || !out || !buf || ctx.state !== 'running' || settings.vVoice === 0) return;
  let t = ctx.currentTime + 0.02;
  if (t < until && p <= rank) return;
  hush();
  for (const w of words) {
    const c = CLIPS[w];
    if (!c) continue;
    const s = ctx.createBufferSource(); s.buffer = buf; s.connect(out); s.start(t, c[0], c[1] + 0.05);
    now.push(s); t += c[1] + 0.14;
  }
  until = t; rank = p;
}
/** 出来事に合う言葉。[言葉の並び（CLIPS の名前）, 大事さ] */
export function line(e: MatchEvent, m: Match): [string[], number] | null {
  const s = m.teams.map((t) => t.stats.goals), n = (t: number) => { const k = `t:${m.teams[t].data.id}`; return CLIPS[k] ? [k] : []; };
  switch (e.type) {
    case 'goal': {
      const a = s[e.team], b = s[1 - e.team];
      const tail = m.noClock ? 'in' : a === b ? 'equal' : a === b + 1 ? (b ? 'lead' : 'first') : a > b ? 'more' : 'back';
      return [[m.noClock ? 'goal' : any('goal', 'goal2', 'goal3'), ...(e.own ? ['own'] : []), ...n(e.team), tail], 9];
    }
    case 'super': return [['super'], 7];
    case 'post': return [[any('post1', 'post2')], 6];
    case 'save': return [[any('save1', 'save2', 'save3')], 6];
    case 'kick': return e.power >= 0.95 && !m.noClock ? [[any('shot1', 'shot2', 'shot3')], 4] : null;
    case 'card': return [[e.color === 'red' ? 'red' : 'yellow'], 7];
    case 'foul': return [['foul'], 3];
    case 'offside': return [['offside'], 5];
    case 'restart': {
      if (m.noClock) return null;
      switch (e.kind) {
        case 'penalty': return [[...n(e.team), 'pk'], 8];
        case 'corner': return [Math.random() < 0.5 ? [...n(e.team), 'corner1'] : ['corner2'], 5];
        case 'freekick': return [[Math.abs(m.ball.x) > 26 ? 'fk2' : 'fk1'], 3];
        case 'throwin': return [Math.random() < 0.6 ? [...n(e.team), 'throw1'] : ['throw2'], 2];
        case 'goalkick': return [[any('gk1', 'gk2')], 2];
        default: return null;
      }
    }
    case 'sub': return [[...n(e.team), 'sub'], 2];
    case 'added': return [[`add${Math.min(10, Math.max(1, e.min))}`], 6];
    case 'whistle': return e.kind === 'half' ? [['half'], 8] : e.kind === 'full' ? [['full', ...(s[0] === s[1] ? ['draw'] : [...n(s[0] > s[1] ? 0 : 1), 'win'])], 9] : null;
    default: return null;
  }
}
export const announceStart = (m: Match) => {
  const k = m.teams.map((t) => `t:${t.data.id}`);
  speak(k.every((x) => CLIPS[x]) ? [k[0], 'vs', k[1], 'start'] : ['start'], 7);
};
export const testVoice = () => speak(['goal', 'first'], 10);
export function announce(e: MatchEvent, m: Match) {
  const l = line(e, m);
  if (l) speak(l[0], l[1]);
}

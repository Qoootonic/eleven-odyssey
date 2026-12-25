// BGM の作曲データから MIDI を作り、使う音だけに絞ったサウンドフォント（SF3）を書き出す
//   node scripts/bgm.ts                      MIDI だけ
//   node scripts/bgm.ts FluidR3_GM.sf2       サウンドフォントも（oggenc が必要）
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BasicMIDI, SoundBankLoader } from 'spessasynth_core';

const PPQ = 480, OUT = 'src/audio/assets';
type Note = { t: number; n: number; d: number; v: number }; // 拍, 音の高さ, 長さ, 強さ
interface Part { ch: number; prog: number; vol: number; pan: number; rev: number; notes: Note[] }
interface Song { id: string; bpm: number; beats: number; parts: Part[] }

const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitch = (s: string) => { const m = /^([A-G])(#|b)?(-?\d)$/.exec(s)!; return STEP[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (+m[3] + 1) * 12; };
/** 「A4/.5 r/1」のような書き方の旋律。| は見やすさのための小節線 */
function tune(src: string, v: number, at = 0, shift = 0, gate = 0.94): Note[] {
  let t = at; const out: Note[] = [];
  src.split('|').forEach((bar, i) => {
    let len = 0;
    for (const w of bar.trim().split(/\s+/)) {
      const [n, l] = w.split('/'), d = +l;
      if (n !== 'r') out.push({ t, n: pitch(n) + shift, d: d * gate, v: v + (t % 1 === 0 ? 5 : 0) });
      t += d; len += d;
    }
    if (Math.abs(len - 4) > 1e-6) throw new Error(`${i + 1}小節目が${len}拍です: ${bar}`);
  });
  return out;
}
const CH: Record<string, number[]> = { '': [0, 4, 7], m: [0, 3, 7], m7: [0, 3, 7, 10], 7: [0, 4, 7, 10], sus: [0, 5, 7] };
/** 和音の並び。「A/C#」は低音の指定 */
const chords = (src: string) => src.trim().split(/\s+/).map((c) => {
  const [a, b] = c.split('/'), m = /^([A-G][#b]?)(.*)$/.exec(a)!, root = pitch(`${m[1]}3`);
  return { root, tones: CH[m[2]].map((x) => root + x), bass: pitch(`${b ?? m[1]}2`) };
});
type Chord = ReturnType<typeof chords>[number];
const each = (cs: Chord[], f: (c: Chord, t: number, i: number) => Note[], at = 0) => cs.flatMap((c, i) => f(c, at + i * 4, i));
/** 音域を中央付近にそろえた和音 */
const voiced = (c: Chord, lo: number) => c.tones.map((n) => { while (n < lo) n += 12; while (n >= lo + 12) n -= 12; return n; }).sort((a, b) => a - b);
const pad = (cs: Chord[], lo: number, v: number, at = 0) => each(cs, (c, t) => voiced(c, lo).map((n) => ({ t, n, d: 3.95, v })), at);
const hits = (cs: Chord[], lo: number, at: number[], d: number, v: number, t0 = 0) => each(cs, (c, t) => at.flatMap((a) => voiced(c, lo).map((n) => ({ t: t + a, n, d, v }))), t0);
const bass = (cs: Chord[], pat: [number, number, number][], v: number, t0 = 0) => each(cs, (c, t) => pat.map(([a, d, up]) => ({ t: t + a, n: (c.bass >= 43 ? c.bass - 12 : c.bass) + up, d, v: v + (a % 1 ? -8 : 0) })), t0);
const arp = (cs: Chord[], lo: number, step: number, order: number[], v: number, t0 = 0) => each(cs, (c, t) => { const l = voiced(c, lo), l2 = [...l, l[0] + 12, l[1] + 12]; return Array.from({ length: Math.round(4 / step) }, (_, i) => ({ t: t + i * step, n: l2[order[i % order.length]], d: step * 0.9, v: v + (i % 4 === 0 ? 10 : 0) })); }, t0);
/** ドラム。1小節16マスの譜面を並べる。大文字は強く */
const K: Record<string, number> = { kick: 36, snare: 38, clap: 39, hat: 42, open: 46, crash: 49, ride: 51, tomH: 48, tomM: 45, tomL: 41, tamb: 54, conga: 63, congaL: 64, agogo: 67, shaker: 70 };
const drums = (bars: number, at: number, pat: Record<string, string>, v = 92): Note[] => Object.entries(pat).flatMap(([k, s]) =>
  Array.from({ length: bars }, (_, b) => [...s].flatMap((c, i) => (c === '.' ? [] : [{ t: at + b * 4 + i / 4, n: K[k], d: 0.2, v: c === 'X' ? Math.min(127, v + 18) : v - 14 }]))).flat());
const fill = (at: number): Note[] => [...'ssssHHMMLLLL'].map((c, i) => ({ t: at + 1 + i / 4, n: c === 's' ? K.snare : c === 'H' ? K.tomH : c === 'M' ? K.tomM : K.tomL, d: 0.2, v: 78 + i * 3 }));
const crash = (...at: number[]): Note[] => at.map((t) => ({ t, n: K.crash, d: 1, v: 96 }));

// ── メニュー：ニ長調の行進曲ふうポップ
const mA = chords('D A/C# Bm G D A G A'), mB = chords('Em7 A F#m Bm Em7 A D D7'), mC = chords('G A F#m Bm G A D A');
const mAll = [...mA, ...mB, ...mC];
const theme = 'r/.5 A4/.5 D5/1 E5/.5 F#5/1.5|E5/1.5 C#5/.5 A4/2|r/.5 B4/.5 D5/1 E5/.5 F#5/1.5|G5/1 F#5/.5 E5/.5 D5/2|r/.5 A4/.5 D5/1 E5/.5 F#5/1.5|A5/1.5 G5/.5 F#5/.5 E5/1.5|B4/1 D5/1 G5/1 F#5/1|E5/3 r/1';
const bridge = 'G5/1.5 F#5/.5 E5/1 B4/1|C#5/1 E5/1 A5/2|A5/1.5 G5/.5 F#5/1 C#5/1|D5/3 r/1|E5/1 F#5/1 G5/1 B5/1|A5/1.5 G5/.5 E5/2|F#5/1 D5/1 A4/1 D5/1|F#5/4';
const chorus = 'B5/1 A5/.5 G5/1.5 D5/1|A5/1 G5/.5 E5/1.5 C#5/1|A5/1 F#5/.5 E5/.5 C#5/2|D5/.5 E5/.5 F#5/1 B4/2|G5/1 G5/.5 A5/.5 B5/2|C#6/1 B5/.5 A5/1.5 E5/1|D6/2 A5/1 F#5/1|E5/3 r/1';
const menu: Song = { id: 'menu', bpm: 126, beats: 96, parts: [
  { ch: 0, prog: 56, vol: 92, pan: 64, rev: 46, notes: [...tune(theme, 92), ...tune(chorus, 98, 64, -12)] },
  { ch: 1, prog: 48, vol: 78, pan: 50, rev: 60, notes: [...pad(mA, 57, 62), ...tune(bridge, 88, 32), ...pad(mB, 52, 58, 32), ...tune(chorus, 84, 64), ...pad(mC, 57, 62, 64)] },
  { ch: 2, prog: 61, vol: 74, pan: 78, rev: 40, notes: [...hits(mA, 60, [0, 1.5, 2.5], 0.3, 78), ...hits(mC, 60, [0, 1.5, 3], 0.35, 86, 64)] },
  { ch: 3, prog: 33, vol: 100, pan: 64, rev: 8, notes: bass(mAll, [[0, 0.9, 0], [1.5, 0.45, 0], [2, 0.9, 7], [3, 0.45, 12], [3.5, 0.45, 7]], 92) },
  { ch: 4, prog: 0, vol: 74, pan: 44, rev: 30, notes: [...arp(mA, 60, 0.5, [0, 2, 1, 2], 58), ...arp(mB, 60, 0.5, [0, 1, 2, 3], 66, 32), ...hits(mC, 60, [0.5, 1.5, 2.5, 3.5], 0.3, 64, 64)] },
  { ch: 9, prog: 0, vol: 94, pan: 64, rev: 20, notes: [
    ...drums(7, 0, { kick: 'X...X...X...X...', clap: '....X.......X...', hat: '..x...x...x...x.', conga: 'x..x..x.x..x..x.' }), ...drums(1, 28, { kick: 'X...X...X.......', snare: '....X...........' }), ...fill(28),
    ...drums(7, 32, { kick: 'X.....x.X.......', snare: '....x.......x...', shaker: 'x.xxx.xxx.xxx.xx', agogo: 'x..x..x...x.x...' }, 84), ...fill(60),
    ...drums(7, 64, { kick: 'X...X...X...X...', snare: '....X.......X...', open: '..x...x...x...x.', tamb: 'x.x.x.x.x.x.x.x.', conga: 'x..x..x.x..x..x.' }, 96), ...drums(1, 92, { kick: 'X...X...X...X...' }), ...fill(92), ...crash(0, 32, 64)] },
] };

// ── 試合：ホ短調の速い曲。実況と歓声の邪魔をしないよう旋律は少なめ
const gA = chords('Em C D Bm Em C D Em'), gB = chords('C D G Em C D B7 B7'), gAll = [...gA, ...gB, ...gA, ...gB];
const game: Song = { id: 'match', bpm: 142, beats: 128, parts: [
  { ch: 0, prog: 61, vol: 72, pan: 72, rev: 42, notes: [
    ...tune('r/4|r/2 G4/.5 A4/.5 B4/1|A4/1.5 F#4/.5 D4/2|r/4|r/4|r/2 G4/.5 B4/.5 C5/1|D5/1.5 A4/.5 F#4/2|E4/3 r/1', 82),
    ...tune('E5/1.5 D5/.5 C5/2|D5/1.5 C5/.5 A4/2|B4/1 D5/1 G5/2|F#5/.5 E5/1.5 B4/2|E5/1.5 D5/.5 C5/2|D5/1 E5/1 F#5/2|D#5/2 F#5/2|B5/3 r/1', 86, 96)] },
  { ch: 1, prog: 48, vol: 66, pan: 48, rev: 55, notes: [...pad(gB, 59, 66, 32), ...pad(gA, 59, 58, 64), ...pad(gB, 59, 72, 96)] },
  { ch: 2, prog: 28, vol: 76, pan: 36, rev: 18, notes: [...arp(gA, 52, 0.25, [0, 3, 2, 3, 1, 3, 2, 3], 62), ...arp(gB, 52, 0.25, [0, 2, 3, 2], 60, 32), ...arp(gA, 52, 0.25, [0, 3, 2, 3, 1, 3, 2, 3], 64, 64), ...arp(gB, 52, 0.25, [0, 2, 3, 2], 64, 96)] },
  { ch: 3, prog: 33, vol: 100, pan: 64, rev: 6, notes: bass(gAll, [[0, 0.45, 0], [0.5, 0.45, 0], [1, 0.45, 0], [1.5, 0.45, 12], [2, 0.45, 0], [2.5, 0.45, 0], [3, 0.45, 7], [3.5, 0.45, 12]], 90) },
  { ch: 5, prog: 29, vol: 58, pan: 92, rev: 20, notes: [...each(gB, (c, t) => [0, 7, 12].flatMap((n) => [0, 1.5, 3].map((a) => ({ t: t + a, n: c.root - 12 + n, d: a === 1.5 ? 1.4 : 1, v: 76 }))), 96)] },
  { ch: 9, prog: 0, vol: 90, pan: 64, rev: 16, notes: [
    ...drums(7, 0, { kick: 'X.....x.X.x.....', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.' }, 86), ...fill(28),
    ...drums(7, 32, { kick: 'X..x..x.X.x.....', snare: '....X.......X...', ride: 'x.x.x.x.x.x.x.x.', shaker: 'xxxxxxxxxxxxxxxx' }, 88), ...fill(60),
    ...drums(7, 64, { kick: 'X.......X.......', tomL: '..x..x....x..x..', congaL: 'x..x..x.x..x..x.', shaker: 'x.xxx.xxx.xxx.xx' }, 84), ...fill(92),
    ...drums(7, 96, { kick: 'X..x..x.X.x...x.', snare: '....X.......X..x', open: '..x...x...x...x.', ride: 'x...x...x...x...' }, 94), ...fill(124), ...crash(0, 32, 96, 112)] },
] };

// ── 結果：ト長調のおだやかな曲
const rA = chords('G D/F# Em C G Am7 D D7'.replace('Am7', 'Am')), rB = chords('Em Bm C G Am D G G');
const result: Song = { id: 'result', bpm: 96, beats: 64, parts: [
  { ch: 0, prog: 0, vol: 88, pan: 64, rev: 50, notes: [
    ...tune('B4/1.5 A4/.5 G4/1 D5/1|A4/3 F#4/1|G4/1.5 A4/.5 B4/1 E5/1|D5/2 C5/1 G4/1|B4/1.5 A4/.5 G4/1 G5/1|E5/2 C5/2|D5/1.5 E5/.5 F#5/1 A5/1|G5/1 F#5/1 D5/2', 80),
    ...tune('G5/1.5 F#5/.5 E5/2|D5/1.5 B4/.5 F#5/2|E5/1 D5/1 C5/1 E5/1|D5/3 B4/1|C5/1 D5/1 E5/1 A5/1|F#5/1.5 E5/.5 D5/2|G5/4|r/4', 86, 32), ...arp([...rA, ...rB], 48, 0.5, [0, 1, 2, 3], 48)] },
  { ch: 1, prog: 48, vol: 70, pan: 54, rev: 64, notes: [...pad(rA, 55, 50), ...pad(rB, 55, 64, 32)] },
  { ch: 3, prog: 33, vol: 86, pan: 64, rev: 12, notes: bass([...rA, ...rB], [[0, 1.9, 0], [2, 1.9, 7]], 74) },
  { ch: 9, prog: 0, vol: 66, pan: 64, rev: 26, notes: drums(16, 0, { kick: 'X.........x.....', snare: '....x.......x...', shaker: 'x.x.x.x.x.x.x.x.' }, 68) },
] };

// ── 試合前：イ短調の、だんだん高まる曲
const pA = chords('Am F C G Am F Dm E'), pB = chords('F G Am C F G E E');
const ready: Song = { id: 'ready', bpm: 120, beats: 64, parts: [
  { ch: 0, prog: 61, vol: 80, pan: 70, rev: 50, notes: [
    ...tune('r/4|r/4|r/4|r/4|A4/1.5 B4/.5 C5/2|C5/1.5 B4/.5 A4/2|D5/1 E5/1 F5/1 D5/1|E5/3 r/1', 80),
    ...tune('F5/1.5 E5/.5 C5/2|D5/1.5 E5/.5 B4/2|C5/1 D5/1 E5/1 A5/1|G5/3 E5/1|A5/1.5 G5/.5 F5/2|G5/1.5 F5/.5 D5/2|E5/1 F5/1 E5/1 D5/1|B4/3 r/1', 90, 32)] },
  { ch: 1, prog: 48, vol: 78, pan: 50, rev: 60, notes: [...pad(pA, 57, 60), ...arp(pA, 57, 0.5, [0, 1, 2, 1], 62), ...pad(pB, 57, 74, 32)] },
  { ch: 3, prog: 33, vol: 96, pan: 64, rev: 8, notes: [...bass(pA, [[0, 0.45, 0], [0.5, 0.45, 0], [1, 0.45, 0], [1.5, 0.45, 0], [2, 0.45, 0], [2.5, 0.45, 0], [3, 0.45, 0], [3.5, 0.45, 0]], 80), ...bass(pB, [[0, 0.9, 0], [1.5, 0.45, 0], [2, 0.9, 7], [3, 0.9, 12]], 92, 32)] },
  { ch: 9, prog: 0, vol: 90, pan: 64, rev: 28, notes: [...drums(4, 0, { kick: 'X.......X.......', tomL: '......x.......xx' }, 82), ...drums(3, 16, { kick: 'X.......X.......', tomL: '..x...x...x...x.', hat: 'x.x.x.x.x.x.x.x.' }, 84), ...fill(28), ...drums(7, 32, { kick: 'X.....x.X.......', snare: '....X..x....X...', ride: 'x.x.x.x.x.x.x.x.' }, 90), ...fill(60), ...crash(32, 48)] },
] };
// ── ハーフタイム：ヘ長調の軽い曲
const hA = chords('F Dm Gm C7 F Dm Bb C7'), hB = chords('Bb C Am Dm Gm C7 F F');
const half: Song = { id: 'half', bpm: 108, beats: 64, parts: [
  { ch: 0, prog: 0, vol: 86, pan: 58, rev: 34, notes: [
    ...tune('C5/.5 A4/.5 F4/1 A4/.5 C5/1.5|D5/1 C5/.5 A4/2.5|Bb4/.5 A4/.5 G4/1 Bb4/.5 D5/1.5|C5/3 r/1|C5/.5 A4/.5 F4/1 A4/.5 C5/1.5|F5/1 E5/.5 D5/2.5|D5/.5 C5/.5 Bb4/1 A4/.5 G4/1.5|C5/3 r/1', 82),
    ...tune('D5/1.5 C5/.5 Bb4/2|E5/1.5 D5/.5 C5/2|C5/1 E5/1 A5/1.5 G5/.5|F5/3 r/1|Bb4/.5 C5/.5 D5/1 F5/2|E5/.5 D5/.5 C5/1 Bb4/2|A4/4|r/4', 84, 32), ...hits([...hA, ...hB], 48, [0.5, 1.5, 2.5, 3.5], 0.3, 50)] },
  { ch: 1, prog: 48, vol: 58, pan: 70, rev: 55, notes: pad(hB, 57, 52, 32) },
  { ch: 3, prog: 33, vol: 94, pan: 64, rev: 8, notes: bass([...hA, ...hB], [[0, 0.9, 0], [1.5, 0.45, 7], [2, 0.9, 0], [3.5, 0.45, 7]], 82) },
  { ch: 9, prog: 0, vol: 74, pan: 64, rev: 20, notes: drums(16, 0, { kick: 'X.....x.X.......', snare: '....x.......x...', shaker: 'x.xxx.xxx.xxx.xx', conga: '..x..x....x..x..' }, 74) },
] };
// ── 勝利：ニ長調のファンファーレ
const wA = chords('D G A D Bm G A A'), wB = chords('G A D Bm G A D D');
const win: Song = { id: 'win', bpm: 138, beats: 64, parts: [
  { ch: 0, prog: 56, vol: 94, pan: 60, rev: 48, notes: [
    ...tune('D5/.5 D5/.5 D5/.5 A4/.5 D5/1 F#5/1|G5/1.5 F#5/.5 E5/1 D5/1|E5/.5 E5/.5 E5/.5 C#5/.5 E5/1 G5/1|F#5/3 r/1|F#5/1.5 E5/.5 D5/1 B4/1|D5/1.5 E5/.5 G5/2|A5/1 G5/1 F#5/1 E5/1|A5/3 r/1', 98),
    ...tune('B5/1.5 A5/.5 G5/2|A5/1.5 G5/.5 E5/2|F#5/1 G5/1 A5/1 F#5/1|D5/3 r/1|G5/1 A5/1 B5/2|C#6/1 B5/1 A5/2|D6/4|r/4', 100, 32, -12)] },
  { ch: 1, prog: 48, vol: 74, pan: 48, rev: 60, notes: [...pad(wA, 57, 64), ...tune('B5/1.5 A5/.5 G5/2|A5/1.5 G5/.5 E5/2|F#5/1 G5/1 A5/1 F#5/1|D5/3 r/1|G5/1 A5/1 B5/2|C#6/1 B5/1 A5/2|D6/4|r/4', 84, 32), ...pad(wB, 57, 64, 32)] },
  { ch: 2, prog: 61, vol: 78, pan: 78, rev: 42, notes: [...hits(wA, 60, [0, 0.5, 1, 2, 3], 0.35, 82), ...hits(wB, 60, [0, 1.5, 2.5], 0.5, 86, 32)] },
  { ch: 3, prog: 33, vol: 98, pan: 64, rev: 8, notes: bass([...wA, ...wB], [[0, 0.9, 0], [1, 0.9, 7], [2, 0.9, 0], [3, 0.45, 7], [3.5, 0.45, 12]], 92) },
  { ch: 9, prog: 0, vol: 94, pan: 64, rev: 24, notes: [...drums(7, 0, { kick: 'X...X...X...X...', snare: '....X..x.x..X.xx', tamb: 'x.x.x.x.x.x.x.x.' }, 92), ...fill(28), ...drums(7, 32, { kick: 'X...X...X...X...', clap: '....X.......X...', open: '..x...x...x...x.', conga: 'x..x..x.x..x..x.' }, 94), ...fill(60), ...crash(0, 32, 48)] },
] };
// ── 敗戦：ニ短調の静かな曲
const lA = chords('Dm Bb F C Dm Gm A A7');
const lose: Song = { id: 'lose', bpm: 76, beats: 32, parts: [
  { ch: 0, prog: 0, vol: 90, pan: 64, rev: 62, notes: [...tune('A4/1.5 G4/.5 F4/1 D5/1|D5/1.5 C5/.5 Bb4/2|A4/1.5 Bb4/.5 C5/1 A4/1|G4/3 E4/1|F4/1.5 G4/.5 A4/1 D5/1|Bb4/2 A4/1 G4/1|A4/3 C#5/1|E5/2 r/2', 76), ...arp(lA, 45, 0.5, [0, 1, 2, 3], 46)] },
  { ch: 1, prog: 48, vol: 72, pan: 52, rev: 70, notes: pad(lA, 53, 56) },
  { ch: 3, prog: 33, vol: 76, pan: 64, rev: 14, notes: bass(lA, [[0, 3.8, 0]], 64) },
] };

// ── MIDI ファイル
const vlq = (n: number) => { const o = [n & 127]; while ((n >>= 7)) o.unshift((n & 127) | 128); return o; };
const be = (n: number, l: number) => Array.from({ length: l }, (_, i) => (n >> ((l - 1 - i) * 8)) & 255);
const track = (ev: [number, number[]][], end: number) => {
  ev.sort((a, b) => a[0] - b[0]);
  const d: number[] = []; let t = 0;
  for (const [at, b] of ev) { d.push(...vlq(at - t), ...b); t = at; }
  d.push(...vlq(Math.max(0, end - t)), 0xff, 0x2f, 0);
  return [...Buffer.from('MTrk'), ...be(d.length, 4), ...d];
};
function midi(s: Song) {
  const end = s.beats * PPQ, name = [...Buffer.from(`ELEVEN ODYSSEY - ${s.id}`)];
  const trs = [track([[0, [0xff, 0x03, name.length, ...name]], [0, [0xff, 0x51, 3, ...be(Math.round(6e7 / s.bpm), 3)]], [0, [0xff, 0x58, 4, 4, 2, 24, 8]]], end)];
  for (const p of s.parts) {
    const ev: [number, number[]][] = [[0, [0xc0 | p.ch, p.prog]], [0, [0xb0 | p.ch, 7, p.vol]], [0, [0xb0 | p.ch, 10, p.pan]], [0, [0xb0 | p.ch, 91, p.rev]]];
    // 同じ高さの音が重なったら、後の音の手前で切る
    const l = [...p.notes].sort((a, b) => a.t - b.t || a.n - b.n), seen = new Map<string, Note>();
    const keep = l.filter((n) => { const k = `${n.t}:${n.n}`; if (seen.has(k)) return false; seen.set(k, n); return true; });
    keep.forEach((n, i) => {
      const next = keep.slice(i + 1).find((q) => q.n === n.n), off = Math.min(n.t + n.d, next ? next.t - 0.01 : 1e9, s.beats);
      if (n.t >= s.beats) throw new Error(`${s.id}: ${n.t}拍の音が曲の長さを超えています`);
      const a = Math.round(n.t * PPQ);
      ev.push([a, [0x90 | p.ch, n.n, Math.max(1, Math.min(127, Math.round(n.v)))]], [Math.max(a + 1, Math.round(off * PPQ)), [0x80 | p.ch, n.n, 0]]);
    });
    trs.push(track(ev, end));
  }
  return Buffer.from([...Buffer.from('MThd'), ...be(6, 4), 0, 1, ...be(trs.length, 2), ...be(PPQ, 2), ...trs.flat()]);
}
const files = [menu, ready, game, half, win, lose, result].map((s) => { const b = midi(s); writeFileSync(`${OUT}/${s.id}.mid`, b); console.log(`${s.id}.mid ${b.length}バイト ${((s.beats * 60) / s.bpm).toFixed(1)}秒`); return b; });

// ── サウンドフォント
const src = process.argv[2];
if (src) {
  const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
  const bank = SoundBankLoader.fromArrayBuffer(ab(readFileSync(src)));
  const used = files.map((f) => BasicMIDI.fromArrayBuffer(ab(f)).getUsedProgramsAndKeys(bank));
  const all = new Map(used[0]);
  for (const u of used.slice(1)) for (const [p, k] of u) { const a = all.get(p); all.set(p, (a ? new Set([...a, ...k]) : k) as typeof k); }
  console.log([...all].map(([p, k]) => `${p.name}(${k.size})`).join(' '));
  bank.trim(all);
  const dir = mkdtempSync(join(tmpdir(), 'bgm-'));
  for (const s of bank.samples) {
    if (s.sampleRate === 0 || s.sampleLength < 2) continue;
    const pcm = s.getAudioData(), raw = Buffer.alloc(pcm.length * 2);
    pcm.forEach((v, i) => raw.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32768))), i * 2));
    writeFileSync(`${dir}/a.raw`, raw);
    execFileSync('oggenc', ['-Q', '-r', '-B', '16', '-C', '1', '-R', String(s.sampleRate), '-q', '2', '-o', `${dir}/a.ogg`, `${dir}/a.raw`]);
    s.setRawData(new Uint8Array(readFileSync(`${dir}/a.ogg`)), s.sampleLength);
  }
  const out = Buffer.from(bank.writeSF3());
  writeFileSync(`${OUT}/odyssey.sf3`, out);
  console.log(`odyssey.sf3 ${(out.length / 1024).toFixed(0)}KB サンプル${bank.samples.length}`);
}

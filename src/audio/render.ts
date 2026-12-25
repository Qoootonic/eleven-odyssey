import { BasicMIDI, SoundBankLoader, SpessaSynthProcessor, SpessaSynthSequencer } from 'spessasynth_core';

export const RATE = 32000; // 高音は少し落ちるが、計算とメモリが軽い
const TAIL = 2.5, BLOCK = 128;
/** MIDI とサウンドフォントを、つなぎ目なく繰り返せる波形にする。少しずつ計算し、合間に pause で画面へ処理を返す */
export async function renderSong(midi: ArrayBuffer, bank: ArrayBuffer, pause: () => Promise<void>, budget = 5): Promise<[Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>]> {
  const sb = SoundBankLoader.fromArrayBuffer(bank);
  await pause();
  const synth = new SpessaSynthProcessor(RATE, { eventsEnabled: false });
  await synth.ready;
  synth.soundBankManager.addSoundBank(sb, 'main');
  const song = BasicMIDI.fromArrayBuffer(midi), seq = new SpessaSynthSequencer(synth);
  seq.skipToFirstNoteOn = false;
  seq.loadNewSongList([song]);
  seq.loopCount = 0;
  seq.play();
  const n = Math.round(song.duration * RATE), total = Math.ceil((n + TAIL * RATE) / BLOCK) * BLOCK;
  const L = new Float32Array(total), R = new Float32Array(total);
  let t = performance.now();
  for (let i = 0; i < total; i += BLOCK) {
    seq.processTick();
    synth.process(L, R, i, BLOCK);
    if (performance.now() - t > budget) { await pause(); t = performance.now(); }
  }
  // 余韻を曲の頭に重ねて、繰り返しを自然につなぐ
  const l = L.slice(0, n), r = R.slice(0, n);
  for (let i = n; i < total; i++) { l[i - n] += L[i]; r[i - n] += R[i]; }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
  if (peak < 1e-4) throw new Error('音が出ないサウンドフォントです');
  for (let i = 0, k = 0.89 / peak; i < n; i++) { l[i] *= k; r[i] *= k; }
  return [l, r];
}

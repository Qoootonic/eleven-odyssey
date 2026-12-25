import { renderSong } from './render.ts';
/** 曲の計算を裏で行う。試合の動きを止めない */
const post = self.postMessage.bind(self) as (m: unknown, t?: Transferable[]) => void;
self.onmessage = async (e: MessageEvent<{ id: number; midi: ArrayBuffer; bank: ArrayBuffer }>) => {
  try {
    const [l, r] = await renderSong(e.data.midi, e.data.bank, async () => {}, 1e9);
    post({ id: e.data.id, l, r }, [l.buffer, r.buffer]);
  } catch (err) { post({ id: e.data.id, error: String(err) }); }
};

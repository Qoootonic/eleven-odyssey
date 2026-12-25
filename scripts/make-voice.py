"""実況の声を作る。pip install pyopenjtalk pyworld scipy と ffmpeg が必要。
  python3 -I scripts/make-voice.py nitech_jp_atr503_m001.htsvoice
できる物: src/audio/assets/voice.mp3（全部の言葉を1本につないだもの）と src/audio/voice.clips.ts（どこに何があるか）
声: HTS Voice "NIT ATR503 M001"（名古屋工業大学・東京工業大学, CC BY 3.0）。Ubuntu の hts-voice-nitech-jp-atr503-m001 に入っている"""
import json, pathlib, subprocess, sys
import numpy as np, pyopenjtalk, pyworld as pw
from pyopenjtalk.htsengine import HTSEngine
from scipy.ndimage import gaussian_filter1d, median_filter

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = 24000
PACE = 0.84  # 全体の話す速さ。小さいほどゆっくり
# 名前: (読ませる文, 速さ, 気持ちの強さ（1=落ち着いた 6=叫ぶ）)。読み間違いを避けるため、かなで書いた所がある
L = {
    'goal': ('ゴーーーーーーーーーール！', 0.72, 6), 'goal2': ('ゴール！ゴール！ゴーーーーーーール！', 0.9, 6), 'goal3': ('決まったー！ゴーーーーーーール！', 0.9, 6),
    'own': ('オウンゴールです。', 1.15, 2), 'first': ('先制点です！', 1.15, 4), 'equal': ('同点に追いつきました！', 1.15, 4), 'lead': ('勝ち越しです！', 1.15, 4),
    'more': ('リードを広げました！', 1.15, 3), 'back': ('一点を返しました！', 1.15, 3), 'in': ('決めました！', 1.15, 4),
    'super': ('必殺シュートだー！', 1.15, 5), 'shot1': ('シュート！', 1.2, 5), 'shot2': ('打ってきた！', 1.2, 4), 'shot3': ('ねらった！', 1.2, 4),
    'post1': ('ポスト！惜しい！', 1.15, 5), 'post2': ('枠に嫌われたー！', 1.15, 4), 'save1': ('キーパー、止めた！', 1.2, 4), 'save2': ('ナイスセーブ！', 1.15, 4), 'save3': ('キーパー、防ぎました！', 1.2, 3),
    'throw1': ('スローイン。', 1.15, 1), 'throw2': ('ボールは外へ。スローインです。', 1.2, 1), 'corner1': ('コーナーキックです。', 1.15, 2), 'corner2': ('さあ、コーナーキック。チャンスです！', 1.2, 3),
    'gk1': ('ゴールキックです。', 1.15, 1), 'gk2': ('キーパーからの、ゴールキック。', 1.2, 1), 'fk1': ('フリーキックです。', 1.15, 1), 'fk2': ('いい位置での、フリーキックです。', 1.2, 3),
    'pk': ('ペナルティーキックです！', 1.15, 4), 'offside': ('オフサイドです。', 1.15, 1), 'foul': ('ファウルです。', 1.15, 1), 'yellow': ('イエローカードが出ました。', 1.15, 2), 'red': ('レッドカード！退場です！', 1.15, 4),
    'sub': ('選手交代です。', 1.15, 1), 'start': ('さあ、キックオフです！', 1.15, 3), 'half': ('前半終了です。', 1.1, 1), 'full': ('試合終了です！', 1.1, 3), 'draw': ('引き分けです。', 1.1, 1), 'win': ('勝利です！', 1.1, 4),
    'vs': ('対', 1.1, 2),
}
for n in range(1, 11): L[f'add{n}'] = (f'アディショナルタイムは、{n}分です。', 1.15, 1)
teams = json.loads(subprocess.run(['node', '-e', "import(process.argv[1]).then(m=>console.log(JSON.stringify(m.TEAMS.map(t=>[t.id,t.name]))))", str(ROOT / 'src/data/teams/index.ts')], capture_output=True, text=True, check=True).stdout)
for i, name in teams: L[f't:{i}'] = (name.replace('・', '') + '、', 1.1, 3)

engine = HTSEngine(sys.argv[1].encode())
def talk(k, text, speed, heat):
    """文章を読ませ、低く太い声のまま、抑揚と力強さを足す"""
    engine.set_speed(speed); engine.add_half_tone(0)
    x = np.asarray(engine.synthesize(pyopenjtalk.extract_fullcontext(text)), dtype=np.float64) / 32768
    sr = engine.get_sampling_frequency()
    h = (heat - 1) / 5
    f0, t = pw.harvest(x, sr, f0_floor=55, f0_ceil=350); sp, ap = pw.cheaptrick(x, f0, t, sr), pw.d4c(x, f0, t, sr)
    v = f0 > 0
    lf = np.log(np.where(v, f0, 1)); mean = np.median(lf[v]); q = (np.arange(len(f0)) + 0.5) / len(f0)
    # 高さの読み取りちがい（急な飛び）をならしてから、抑揚を付け直す
    d = np.interp(np.arange(len(f0)), np.flatnonzero(v), lf[v] - mean)
    d = gaussian_filter1d(median_filter(np.clip(d, -0.55, 0.55), 15), 3)
    top = 0.3 + 0.12 * h
    base = 118 * 1.6 ** h                       # 落ち着いた声は約118Hz、叫びは約190Hz
    g = np.exp(np.log(base) + top * np.tanh(d * 1.4 / top) + 0.05 * h * np.sin(q * np.pi))
    if k == 'goal':                             # ひと息で一気に上がり、のばして、最後に落ちる
        g = base * 1.12 * np.interp(q, [0, .1, .24, .8, 1], [.72, .9, 1.16, 1.1, .72])
    n = np.arange(len(f0)) * 0.005
    g *= 1 + h * (0.012 * np.sin(2 * np.pi * 5.6 * n) + 0.012 * gaussian_filter1d(np.random.default_rng(7).standard_normal(len(g)), 2) * 2)
    g = np.where(v, np.clip(g, 70, 330), 0)
    # 響きを少し低くして太く。強く話すほど高い成分を強める
    fr = np.linspace(0, sr / 2, sp.shape[1]); deep = 0.94
    sp = np.stack([np.interp(fr / deep, fr, r) for r in sp])
    tilt = np.interp(fr, [0, 500, 1200, 3200, 5000, sr / 2], [0, 0, 4 + 4 * h, 6 + 7 * h, 3 + 4 * h, 0])
    sp = np.ascontiguousarray(sp * 10 ** (tilt / 10)); ap = np.clip(ap ** (1 - 0.15 * h), 1e-6, 1 - 1e-6)
    y = pw.synthesize(g, sp, np.ascontiguousarray(ap), sr)
    # 力んだ時のしゃがれ（声の高さの半分でゆらす）
    ph = np.cumsum(np.interp(np.arange(len(y)) / sr, t, np.where(v, g, base))) / sr
    y *= 1 + 0.24 * h * np.sin(np.pi * ph)
    return y, sr, g[v]

parts, at, pos = [], {}, 0
for k, (text, speed, heat) in L.items():
    x, sr, g = talk(k, text, speed if k.startswith('goal') else speed * PACE, heat)
    print(k, pyopenjtalk.g2p(text, kana=True), f'{len(x) / sr:.2f}s 高さ {g.min():.0f}〜{np.median(g):.0f}〜{g.max():.0f}Hz')
    e = np.abs(x) > 0.012 * np.abs(x).max()
    a, b = int(np.argmax(e)), len(e) - int(np.argmax(e[::-1]))
    x = x[max(0, a - int(sr * 0.01)):min(len(x), b + int(sr * 0.03))]
    # 声の大きさをそろえ、軽く押しつぶして歓声の中でも聞こえるようにする
    x = np.tanh(x / (np.sqrt(np.mean(x ** 2)) + 1e-9) * 0.34) * 0.95
    n = int(sr * 0.004); x[:n] *= np.linspace(0, 1, n); x[-n * 4:] *= np.linspace(1, 0, n * 4)
    gap = np.zeros(int(sr * 0.2))
    at[k] = [round(pos / sr, 3), round(len(x) / sr, 3)]
    parts += [x, gap]; pos += len(x) + len(gap)
pcm = (np.concatenate(parts) * 32767).astype('<i2').tobytes()
mp3 = ROOT / 'src/audio/assets/voice.mp3'
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-', '-af', 'highpass=f=90,equalizer=f=180:t=q:w=1:g=2,equalizer=f=2600:t=q:w=1:g=2,aecho=0.9:0.5:46|83:0.16|0.09', '-ar', str(OUT), '-b:a', '40k', '-map_metadata', '-1', str(mp3)], input=pcm, check=True)
(ROOT / 'src/audio/voice.clips.ts').write_text('// scripts/make-voice.py が作る。[始まり, 長さ]（秒）\nexport const CLIPS: Record<string, [number, number]> = ' + json.dumps(at, separators=(',', ':')) + ';\n')
print('合計', round(pos / sr, 1), '秒', mp3.stat().st_size // 1024, 'KB')

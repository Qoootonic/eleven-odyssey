"""実況の声を作る。
  python3 -I scripts/make-voice.py <声の名前> <Supertonic 3 のフォルダ> <faster-whisper のモデルのフォルダ> [足す言葉の名前（,区切り）]
最後を付けると、その言葉だけを作り、今の録音の音質を変えずに後ろへつなぐ。
pip install sherpa-onnx faster-whisper pyopenjtalk pyworld scipy と、ffmpeg が必要。
Supertonic 3 は npm の @3sln/donki-lle-voice-multi（3つに分かれている）から取り出せる。
声の名前: genki（元気な男性） atsui（熱血な男性） shibui（渋い男性） onna（元気な女性）
できる物: src/audio/assets/voice-名前.mp3（全部の言葉を1本につないだもの）と src/audio/voice.clips.ts（どこに何があるか）
声: Supertonic 3。何回か読ませ、文字起こしで正しく聞き取れて、いちばん熱のこもったものを選ぶ"""
import difflib, json, multiprocessing as mp, pathlib, re, subprocess, sys
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = 32000
# 名前: (話者, 話す速さ, 声の高さの底上げ, 熱い時の上げ幅, 低音の強さdB)
VOICES = {'genki': (5, 0.94, 1.06, 0.03, 0), 'atsui': (7, 0.94, 1.08, 0.04, 0), 'shibui': (9, 0.82, 1.0, 0.036, 2), 'onna': (3, 0.94, 1.0, 0.02, 0)}
NAME = sys.argv[1]
SID, PACE, BASE, RISE, LOW = VOICES[NAME]
# 名前: (読ませる文, 気持ちの強さ（1=落ち着いた 6=叫ぶ）)
L = {
    'goal': ('ゴーール！', 6), 'goal2': ('決まったー！ゴーール！', 6), 'goal3': ('入ったー！ゴーール！', 6),
    'own': ('オウンゴールです。', 2), 'first': ('先制点です！', 4), 'equal': ('同点に追いつきました！', 4), 'lead': ('勝ち越しです！', 4),
    'more': ('リードを広げました！', 3), 'back': ('一点を返しました！', 3), 'in': ('決めました！', 4),
    'super': ('必殺シュートだー！', 5), 'shot1': ('シュート！', 5), 'shot2': ('打ってきた！', 4), 'shot3': ('ねらった！', 4),
    'post1': ('ポスト！惜しい！', 5), 'post2': ('枠に嫌われたー！', 4), 'save1': ('キーパー、止めた！', 4), 'save2': ('ナイスセーブ！', 4), 'save3': ('キーパー、防ぎました！', 3),
    'throw1': ('スローイン。', 1), 'throw2': ('ボールは外へ。スローインです。', 1), 'corner1': ('コーナーキックです。', 2), 'corner2': ('さあ、コーナーキック。チャンスです！', 3),
    'gk1': ('ゴールキックです。', 1), 'gk2': ('キーパーからの、ゴールキック。', 1), 'fk1': ('フリーキックです。', 1), 'fk2': ('いい位置での、フリーキックです。', 3),
    'pk': ('ペナルティーキックです！', 4), 'offside': ('オフサイドです。', 1), 'foul': ('ファウルです。', 1), 'yellow': ('イエローカードが出ました。', 2), 'red': ('レッドカード！退場です！', 4),
    'sub': ('選手交代です。', 1), 'start': ('さあ、キックオフです！', 3), 'half': ('前半終了です。', 1), 'full': ('試合終了です！', 3), 'draw': ('引き分けです。', 1), 'win': ('勝利です！', 4),
    'vs': ('対', 2), 'adv1': ('アドバンテージ！プレーは続きます！', 3), 'adv2': ('流しました！アドバンテージです！', 3),
}
for n in range(1, 11): L[f'add{n}'] = (f'アディショナルタイムは、{n}分です。', 1)
teams = json.loads(subprocess.run(['node', '-e', "import(process.argv[1]).then(m=>console.log(JSON.stringify(m.TEAMS.map(t=>[t.id,t.name]))))", str(ROOT / 'src/data/teams/index.ts')], capture_output=True, text=True, check=True).stdout)
for i, name in teams: L[f't:{i}'] = (name.replace('・', ''), 3)

ONLY = sys.argv[4].split(',') if len(sys.argv) > 4 else None
if ONLY: L = {k: L[k] for k in ONLY}

T = W = None
def init():
    global T, W
    import sherpa_onnx as so
    from faster_whisper import WhisperModel
    m = lambda n: str(pathlib.Path(sys.argv[2]) / n)
    T = so.OfflineTts(so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(supertonic=so.OfflineTtsSupertonicModelConfig(m('duration_predictor.onnx'), m('text_encoder.onnx'), m('vector_estimator.onnx'), m('vocoder.onnx'), m('tts.json'), m('unicode_indexer.bin'), m('voice.bin')), num_threads=1)))
    W = WhisperModel(sys.argv[3], device='cpu', compute_type='int8', cpu_threads=1)
def listen(x, sr):
    from scipy.signal import resample_poly
    if W is None: init()
    return ''.join(q.text for q in W.transcribe(resample_poly(x, 160, 441).astype(np.float32), language='ja', beam_size=1)[0])
def kana(x):
    import pyopenjtalk
    return re.sub('[^ァ-ヶ]', '', pyopenjtalk.g2p(x, kana=True).replace('ー', ''))
def make(job):
    import pyworld as pw, sherpa_onnx as so
    from scipy.signal import resample_poly
    k, (text, heat) = job
    cry = k.startswith('goal'); up = BASE + RISE * (7 if cry else heat - 1)   # 熱い場面は、ゆっくり読ませてから少し早回しにして、声を張った感じにする
    if NAME != 'shibui': text = re.sub('。$', '！', text)
    best = None
    for n in range(14 if cry else 6 if heat >= 5 else 5):
        g = so.GenerationConfig(); g.sid = SID; g.num_steps = 12; g.extra = {'lang': 'ja'}
        g.speed = (0.46 if k == 'goal' else 0.58 if cry else PACE) / up   # ゴールは、うんとゆっくり読ませて長く叫ばせる
        a = T.generate(text, g); x = np.asarray(a.samples, dtype=np.float64); sr = a.sample_rate
        x = resample_poly(x, 100, round(100 * up))
        heard = listen(x, sr)
        sim = difflib.SequenceMatcher(None, kana(text), kana(heard)).ratio()
        f, _ = pw.harvest(x, sr, f0_floor=60, f0_ceil=600); f = f[f > 0]
        hot = float(np.log2(np.percentile(f, 80) / 100)) if len(f) else 0
        score = min(sim, 0.92) + 0.25 * (heat - 1) / 5 * min(hot, 1.1)
        if cry: score = min(sim, 0.95) + 0.3 * (float(np.log2(np.median(f) / 100)) if len(f) else 0) - (1 if 'ゴール' not in heard or len(kana(heard)) > len(kana(text)) else 0)
        if best is None or score > best[0]: best = (score, x, sr, heard, sim, float(np.median(f)))
        if heat <= 3 and sim > 0.9: break
    return k, best
if __name__ == '__main__':
    with mp.get_context('spawn').Pool(min(4, len(L)), init) as pool: takes = dict(pool.imap_unordered(make, L.items()))
    parts, at, pos = [], {}, 0
    for k, (text, heat) in L.items():
        _, x, sr, heard, sim, mid = takes[k]
        e = np.abs(x) > 0.02 * np.abs(x).max()
        a, b = int(np.argmax(e)), len(e) - int(np.argmax(e[::-1]))
        x = x[max(0, a - int(sr * 0.01)):min(len(x), b + int(sr * 0.05))].copy()
        x = np.tanh(x / (np.sqrt(np.mean(x ** 2)) + 1e-9) * (0.2 + 0.02 * heat)) * 0.95   # 声の大きさをそろえる。熱い所ほど強く
        n = int(sr * 0.004); x[:n] *= np.linspace(0, 1, n); x[-n * 6:] *= np.linspace(1, 0, n * 6)
        print(f'{k:16}{len(x) / sr:.2f}s {mid:.0f}Hz 一致{sim:.2f} {text} → {heard}')
        gap = np.zeros(int(sr * 0.2)); at[k] = [round(pos / sr, 3), round(len(x) / sr, 3)]
        parts += [x, gap]; pos += len(x) + len(gap)
    pcm = (np.concatenate(parts) * 32767).astype('<i2').tobytes(); mp3 = ROOT / f'src/audio/assets/voice-{NAME}.mp3'
    done = mp3
    if ONLY: mp3 = done.with_suffix('.add.mp3'); pcm = b'\0\0' * int(sr * 0.3) + pcm
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-', '-af', f'highpass=f=80,equalizer=f=160:t=q:w=1:g={LOW},equalizer=f=3000:t=q:w=1:g=2.5,aecho=0.95:0.5:58:0.1', '-ar', str(OUT), '-b:a', '56k', '-map_metadata', '-1', str(mp3)], input=pcm, check=True)
    ts = ROOT / 'src/audio/voice.clips.ts'; every = json.loads(ts.read_text().split(' = ', 1)[1].rstrip(';\n'))
    if ONLY:   # 作り直さずにつなぎ、実際に鳴る位置を音の一致で測る
        from scipy.signal import correlate
        dec = lambda f: np.frombuffer(subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', str(f), '-f', 's16le', '-ar', '32000', '-ac', '1', '-'], capture_output=True, check=True).stdout, '<i2').astype(np.float32)
        lst, tmp, old, new = done.with_suffix('.txt'), done.with_suffix('.tmp.mp3'), dec(done), dec(mp3)
        lst.write_text(f"file '{done}'\nfile '{mp3}'\n")
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', str(lst), '-c', 'copy', '-map_metadata', '-1', str(tmp)], check=True)
        full = dec(tmp); n0 = max(0, len(old) - OUT); shift = (n0 + int(np.argmax(correlate(full[n0:], new, 'valid', 'fft')))) / OUT
        print('前の部分の差', float(np.abs(full[:len(old) - OUT] - old[:len(old) - OUT]).max()), 'ずれ', round(shift, 3))
        at = {k: [round(shift + 0.3 + a, 3), b] for k, (a, b) in at.items()}
        tmp.replace(done); lst.unlink(); mp3.unlink(); mp3 = done; at = {**every[NAME], **at}
    every[NAME] = at
    ts.write_text('// scripts/make-voice.py が作る。声ごとの、言葉の [始まり, 長さ]（秒）\nexport const CLIPS: Record<string, Record<string, [number, number]>> = ' + json.dumps(every, separators=(',', ':')) + ';\n')
    print('合計', round(pos / sr, 1), '秒', mp3.stat().st_size // 1024, 'KB')

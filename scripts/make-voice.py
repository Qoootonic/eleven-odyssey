"""実況の声を作る。pip install pyopenjtalk と ffmpeg が必要。
  python3 -I scripts/make-voice.py
できる物: src/audio/assets/voice.mp3（全部の言葉を1本につないだもの）と src/audio/voice.clips.ts（どこに何があるか）
声: HTS Voice "Mei"（MMDAgent Project Team, CC BY 3.0）"""
import json, pathlib, subprocess
import numpy as np, pyopenjtalk

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = 24000
PACE = 0.84  # 全体の話す速さ。小さいほどゆっくり
# 名前: (読ませる文, 速さ, 声の高さ（半音）)。読み間違いを避けるため、かなで書いた所がある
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

parts, at, pos = [], {}, 0
for k, (text, speed, tone) in L.items():
    x, sr = pyopenjtalk.tts(text, speed=speed if k.startswith('goal') else speed * PACE, half_tone=tone)
    print(k, pyopenjtalk.g2p(text, kana=True), f'{len(x) / sr:.2f}s')
    x = np.asarray(x, dtype=np.float64) / 32768
    e = np.abs(x) > 0.012 * np.abs(x).max()
    a, b = int(np.argmax(e)), len(e) - int(np.argmax(e[::-1]))
    x = x[max(0, a - int(sr * 0.01)):min(len(x), b + int(sr * 0.03))]
    # 声の大きさをそろえ、軽く押しつぶして歓声の中でも聞こえるようにする
    x = np.tanh(x / (np.sqrt(np.mean(x ** 2)) + 1e-9) * 0.24) * 0.95
    n = int(sr * 0.004); x[:n] *= np.linspace(0, 1, n); x[-n * 4:] *= np.linspace(1, 0, n * 4)
    gap = np.zeros(int(sr * 0.2))
    at[k] = [round(pos / sr, 3), round(len(x) / sr, 3)]
    parts += [x, gap]; pos += len(x) + len(gap)
pcm = (np.concatenate(parts) * 32767).astype('<i2').tobytes()
mp3 = ROOT / 'src/audio/assets/voice.mp3'
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-', '-af', 'highpass=f=140,equalizer=f=2800:t=q:w=1:g=4', '-ar', str(OUT), '-b:a', '40k', '-map_metadata', '-1', str(mp3)], input=pcm, check=True)
(ROOT / 'src/audio/voice.clips.ts').write_text('// scripts/make-voice.py が作る。[始まり, 長さ]（秒）\nexport const CLIPS: Record<string, [number, number]> = ' + json.dumps(at, separators=(',', ':')) + ';\n')
print('合計', round(pos / sr, 1), '秒', mp3.stat().st_size // 1024, 'KB')

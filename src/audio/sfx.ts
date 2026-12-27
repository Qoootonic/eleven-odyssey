/** 効果音と歓声。録音は使わず、すべて計算で作る */
/** 用意する順。よく使う短い音が先。ここに書いた音だけが鳴る */
export const SFX = ['ok', 'tick', 'kick', 'shot', 'trap', 'bounce', 'slide', 'dash', 'tackle', 'whistle', 'whistleShort', 'net', 'save', 'post', 'whistleLong', 'whistleEnd', 'super', 'fanfare', 'cheer', 'groan', 'crowd'] as const;
export type Sfx = (typeof SFX)[number];
const TAU = Math.PI * 2;

export function synth(name: Sfx, rate: number): Float32Array<ArrayBuffer>[] {
  let seed = 7;
  for (const c of name) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2147483648 - 1; };
  const make = (sec: number, f: (t: number, i: number) => number) => { const o = new Float32Array(Math.round(sec * rate)); for (let i = 0; i < o.length; i++) o[i] = f(i / rate, i); return o; };
  /** 1つの山を持つ帯域通過フィルター */
  const band = (hz: number, q: number) => {
    const w = (TAU * hz) / rate, a = Math.sin(w) / (2 * q), c = Math.cos(w); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return (x: number) => { const y = (a * (x - x2) + 2 * c * y1 - (1 - a) * y2) / (1 + a); x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
  };
  const blow = (sec: number, at = 0) => (t: number) => { // 玉の入った笛
    const u = t - at;
    if (u < 0 || u > sec) return 0;
    const e = Math.min(1, u / 0.012) * Math.min(1, (sec - u) / 0.05), trill = Math.sin(TAU * 38 * u);
    return e * (0.55 + 0.35 * trill) * (Math.sin(TAU * 2750 * u + 0.9 * trill) * 0.5 + Math.sin(TAU * 3080 * u - 0.7 * trill) * 0.3 + rnd() * 0.07);
  };
  switch (name) {
    // 革のボールを蹴る「ボッ」という鈍い音。低い音が出ないスマホでも聞こえるよう、ひずみで300〜600Hzの倍音を足す
    case 'kick': { const b = band(290, 0.9), c = band(290, 0.9), d = band(480, 0.8), e = band(480, 0.8); return [make(0.24, (t) => { const x = rnd(), low = Math.sin(TAU * (78 * t + 3 * (1 - Math.exp(-t * 38)))) * Math.exp(-t * 21); return Math.min(1, t / 0.0015) * Math.tanh((Math.tanh(low * 2) * 0.42 + c(b(x)) * Math.exp(-t * 26) * 11 + e(d(x)) * Math.exp(-t * 55) * 1.1) * 1.05) * 0.95; })]; }
    case 'shot': { const b = band(270, 0.8), c = band(270, 0.8), d = band(520, 0.7), e = band(520, 0.7); return [make(0.42, (t) => { const x = rnd(), low = Math.sin(TAU * (62 * t + 4.2 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 13); return Math.min(1, t / 0.0015) * Math.tanh((Math.tanh(low * 2.4) * 0.4 + c(b(x)) * Math.exp(-t * 15) * 13 + e(d(x)) * Math.exp(-t * 36) * 1.8) * 1.15) * 0.97; })]; }
    case 'trap': { const b = band(360, 0.9), c = band(360, 0.9); return [make(0.11, (t) => Math.min(1, t / 0.002) * (Math.sin(TAU * (150 * t + 0.8 * (1 - Math.exp(-t * 60)))) * Math.exp(-t * 60) * 0.3 + c(b(rnd())) * Math.exp(-t * 58) * 3))]; }
    case 'bounce': { const b = band(400, 0.9); return [make(0.16, (t) => Math.min(1, t / 0.0015) * (Math.sin(TAU * (170 * t + 1.6 * (1 - Math.exp(-t * 50)))) * Math.exp(-t * 36) * 0.5 + Math.sin(TAU * 330 * t) * Math.exp(-t * 45) * 0.25 + b(rnd()) * Math.exp(-t * 45) * 1.6))]; }
    case 'slide': { const b = band(2100, 0.6); return [make(0.5, (t) => b(rnd()) * Math.min(1, t / 0.04) * Math.exp(-t * 6.5) * (0.75 + 0.25 * Math.sin(t * 130)))]; }
    case 'dash': { const b = band(1100, 1.2), c = band(2500, 1.2); return [make(0.32, (t) => { const u = t / 0.32; return (b(rnd()) * (1 - u) + c(rnd()) * u) * Math.sin(Math.PI * u) ** 2 * 1.3; })]; }
    case 'tackle': { const b = band(520, 0.8); return [make(0.2, (t) => b(rnd()) * Math.exp(-t * 28) * 1.7 + Math.sin(TAU * 190 * t) * Math.exp(-t * 30) * 0.5)]; }
    case 'fanfare': { // ゴールの合図：タタタ・ターンと上がる金管風の和音
      const notes = [[0, 0.13, 392, 494, 587], [0.14, 0.13, 392, 494, 587], [0.28, 0.13, 440, 554, 659], [0.42, 1.25, 523, 659, 784]];
      return [make(1.75, (t) => { let v = 0;
        for (const [at, len, ...hz] of notes) { const u = t - at; if (u < 0 || u > len + 0.12) continue;
          const e = Math.min(1, u / 0.02) * (u > len ? 1 - (u - len) / 0.12 : 1) * (0.7 + 0.3 * Math.exp(-u * 5));
          for (const f of hz) for (let k = 1; k <= 6; k++) v += Math.sin(TAU * f * k * u + (len > 1 ? 0.12 * k * Math.sin(TAU * 5.5 * u) * Math.min(1, u * 2) : 0)) / k ** 1.15 * e * 0.13; }
        return Math.tanh(v * 1.3); })];
    }
    case 'whistle': return [make(0.42, blow(0.38))];
    case 'whistleShort': return [make(0.26, blow(0.23))]; // ラインを割った時の短い「ピッ」
    case 'whistleLong': return [make(0.95, blow(0.9))];
    case 'whistleEnd': { const a = blow(0.3), b = blow(0.3, 0.42), c = blow(1.05, 0.84); return [make(1.95, (t) => a(t) + b(t) + c(t))]; }
    case 'post': return [make(0.9, (t) => [523, 1187, 1841, 2963].reduce((s, f, i) => s + Math.sin(TAU * f * t) * Math.exp(-t * (6 + i * 4)) * (0.4 / (i + 1)), 0) + rnd() * Math.exp(-t * 160) * 0.4)];
    case 'net': { // 「バサッ」と受け止め、網がこすれて揺れ戻る
      const a = band(520, 0.6), b = band(1500, 0.5), c = band(3200, 0.7);
      return [make(1.15, (t) => { const sway = Math.max(0, Math.sin(TAU * 2.6 * (t - 0.02))) * Math.exp(-t * 3.2), rope = 0.6 + 0.4 * Math.sin(TAU * (34 + 14 * Math.sin(t * 21)) * t), x = rnd(), up = Math.min(1, t / 0.012);
        return Math.tanh(up * (Math.sin(TAU * (68 * t + 1.2 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 20) * 0.45 + a(x) * Math.exp(-t * 15) * 2.4 + b(x) * (Math.exp(-t * 11) * 1.2 + sway * 0.35) * rope + c(x) * (Math.exp(-t * 16) * 0.5 + sway * 0.22) * rope)); })];
    }
    case 'save': { const b = band(430, 1); return [make(0.2, (t) => b(rnd()) * Math.exp(-t * 32) * 2.4 + Math.sin(TAU * 120 * t) * Math.exp(-t * 32) * 0.5)]; }
    case 'tick': return [make(0.035, (t) => Math.sin(TAU * 1250 * t) * Math.exp(-t * 130) * 0.5)];
    case 'ok': return [make(0.14, (t) => (Math.sin(TAU * 784 * t) * Math.exp(-t * 30) + (t > 0.045 ? Math.sin(TAU * 1175 * t) * Math.exp(-(t - 0.045) * 30) : 0)) * 0.4)];
    case 'super': return [make(0.95, (t) => { const u = Math.min(1, t / 0.45); return (Math.sin(TAU * (120 * t + 420 * t * t)) * 0.35 + Math.sin(TAU * (241 * t + 845 * t * t)) * 0.2) * u * (t < 0.45 ? 1 : Math.exp(-(t - 0.45) * 7)) + (t > 0.42 ? rnd() * Math.exp(-(t - 0.42) * 14) * 0.6 + Math.sin(TAU * 55 * t) * Math.exp(-(t - 0.42) * 8) * 0.6 : 0); })];
    default: { // 大勢の声：母音の響きを持つざわめきを、ゆっくり揺らして重ねる
      const sec = name === 'crowd' ? 8 : name === 'cheer' ? 5 : 2.4, n = Math.round(sec * rate), fade = Math.round(0.8 * rate);
      return [0, 1].map(() => {
        const f = name === 'groan' ? [330, 560, 1050] : name === 'cheer' ? [620, 1080, 2300] : [430, 820, 1700];
        const bands = f.map((h) => band(h * (1 + rnd() * 0.05), 1.5)), low = band(190, 0.6);
        const waves = Array.from({ length: 7 }, () => ({ f: Math.max(1, Math.round((0.6 + Math.abs(rnd()) * 3) * sec)) / sec, p: rnd() * Math.PI, a: 0.05 + Math.abs(rnd()) * 0.05 }));
        const raw = make(sec + (name === 'crowd' ? 0.8 : 0), (t) => {
          const x = rnd(); let v = low(x) * 0.5;
          bands.forEach((b, i) => { v += b(x) * [1, 0.75, 0.4][i]; });
          const e = name === 'crowd' ? 1 : name === 'cheer' ? Math.min(1, t / 0.18) * Math.min(1, ((sec - t) / 3) ** 1.5) : Math.min(1, t / 0.12) * Math.exp(-t * 1.7) * Math.min(1, (sec - t) / 0.3);
          return v * e * (1 + waves.reduce((s, w) => s + Math.sin(TAU * w.f * t + w.p) * w.a, 0));
        });
        if (name !== 'crowd') return raw;
        const o = raw.slice(0, n); // 終わりを頭に重ねて、つなぎ目を消す
        for (let i = 0; i < fade; i++) { const k = i / fade; o[i] = raw[i] * Math.sqrt(k) + raw[n + i] * Math.sqrt(1 - k); }
        return o;
      });
    }
  }
}

/** 効果音と歓声。録音は使わず、すべて計算で作る */
export type Sfx = 'kick' | 'shot' | 'whistle' | 'whistleLong' | 'whistleEnd' | 'post' | 'net' | 'save' | 'tick' | 'ok' | 'cheer' | 'groan' | 'crowd' | 'super';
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
    case 'kick': case 'shot': {
      const hard = name === 'shot', b = band(hard ? 900 : 700, 0.8);
      return [make(hard ? 0.24 : 0.15, (t) => Math.sin(TAU * (hard ? 75 : 95) * t + (hard ? 9 : 6) * (1 - Math.exp(-t * 45))) * Math.exp(-t * (hard ? 17 : 27)) * 0.85 + b(rnd()) * Math.exp(-t * 85) * (hard ? 1.5 : 0.9))];
    }
    case 'whistle': return [make(0.42, blow(0.38))];
    case 'whistleLong': return [make(0.95, blow(0.9))];
    case 'whistleEnd': { const a = blow(0.3), b = blow(0.3, 0.42), c = blow(1.05, 0.84); return [make(1.95, (t) => a(t) + b(t) + c(t))]; }
    case 'post': return [make(0.9, (t) => [523, 1187, 1841, 2963].reduce((s, f, i) => s + Math.sin(TAU * f * t) * Math.exp(-t * (6 + i * 4)) * (0.4 / (i + 1)), 0) + rnd() * Math.exp(-t * 160) * 0.4)];
    case 'net': { const b = band(3600, 0.7); return [make(0.45, (t) => b(rnd()) * Math.min(1, t / 0.02) * Math.exp(-t * 9) * (0.7 + 0.3 * Math.sin(t * 95)))]; }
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

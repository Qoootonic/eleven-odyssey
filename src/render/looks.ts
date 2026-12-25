import type { Look, PlayerData, Pos } from '../sim/types.ts';

/** 選手の見た目の特徴。おおまかなタイプだけを合わせ、細かい目鼻立ちは名前から自動で決まる架空のもの（いつも同じになる）。
 *  書き方は「背番号:髪型 ひげ 体格 身長 顔のタイプ 髪の色」。
 *  髪型 z丸刈り s短め u前髪を上げる l長め c巻き毛 t後ろで結ぶ m中央だけ高い f刈り上げ a大きな巻き毛 d編み込み p横分け r後退した生え際 e前髪を下ろす k長い巻き毛
 *  ひげ -なし .うすい b顔じゅう g口とあご m口ひげ ／ 体格 1細い〜5がっしり
 *  顔 L面長 O丸顔 Q角ばった V細いあご B太いまゆ b細いまゆ N高い鼻 W広い鼻 E大きい目 e細い目 P厚い唇 p薄い唇 H彫りが深くほおがこけた F ふっくら ／ 色 n茶 g赤茶 y金 w砂色 h白髪まじり */
const TYPES: Record<string, string> = {
  japan: '1:f-4190WP 2:u-3179O 3:s-3190L 4:p-3188V 5:u-3180LE 6:e-3176O 7:u-3166Oe 8:e-2173OE 9:s-3186L 10:f-3172QB 11:z-3173QB 12:s-3193LP 13:p.2184Le 14:e-2176LH 15:u-3174VE 16:s-3184Q 17:e-3180V 18:s-4182QB 19:u-3175V 20:s-3186L 21:p-3188Le 22:s-4187L 24:s-3176Oe 25:u-3180V 26:f-3180O 27:s-4180QB 28:u-3178OE 29:u-2191L 30:s-3170O',
  korea: '1:s-3187L 21:u-2189Lw 4:f-5190QBe 6:u-3177O 7:u-3184VE 8:e-3180Le 9:l-3188LN 10:e-2180Le 11:f-4177QBe 18:s-4185Q 19:e-2174OE 17:p-2180V 22:u-3180Oe 23:u-3177Vw 14:s-3183Q',
  czechia: '1:s-3196L 3:s-3180Q 5:f.3179QH 7:u-3191L 8:s.2171V 9:u-4188Q 10:u.3191LHBn 17:s.3187Q 19:s-5199L 22:s-4192LNw',
  mexico: '1:u.3180Q 13:c.3183LNn 3:s.4195LB 4:f.4187Q 5:f.3184V 9:u.4188LHB 7:s.3179Q 10:u-3174O 11:u-3183VB 17:s.3175O 23:u-3176V',
  canada: '1:f-3190L 2:f-3180V 7:u.3178LB 9:s.4188QP 10:s-3180OE 16:r.3183Qw 17:f-3183VE 19:c-3183VEP 11:f-3170V',
  switzerland: '1:u-3195Lw 4:u-3189V 5:s-4188QP 7:s.5187QWP 8:r.3181LH 10:s.3186LBN 11:f-3183V 13:r.3180Q 23:s.4191Q',
  brazil: '1:u.4193LNB 3:f.4190LP 4:u-3183VE 5:f.4185QP 6:s.3181Q 7:f-2176VEP 8:s.3182LB 9:s.4183QB 10:m.2175VE 11:u.2176LHN 12:s.4189Q 13:s.3184Q 14:s-4188QP 17:s.3188LH 19:f-4173OP 20:u-3180OE 21:f.3182V 22:f-3178LP 23:f.4188LB',
  morocco: '1:s.4195LBN 2:f.3181VEB 3:u.3183LB 4:s.4185QB 5:u.3190LN 8:c-1182LH 10:u-2170OE 9:s.3180Q 20:f.4189L',
  scotland: '1:s.4196Q 3:s.3178LHNn 4:u-4191LNw 5:r.5188QF 6:u-3180Vw 7:s.4178QF 9:f.4188Qw 10:s-4180Q 11:s.3178Lw 15:s-4188Q',
  australia: '1:s.3184Q 19:s.4198L 22:lm3189LNw 7:r.3181Q 8:u-3174V',
  paraguay: '10:f-1174VE 15:s.4185LB 19:u-3173O 9:u.3180LB 3:s-4189Q 4:s.3181Q',
  turkey: '1:s.4196LB 3:f.4190QB 4:l.4187QB 7:u.3173VB 8:u-1175VE 10:s.3178LBH 11:l-3185LE 17:s-3174O 18:u-3188L 20:l.3180LB 21:f.3186LP 5:s.3179Q',
  usa: '1:r.4191Q 2:f-3171OE 3:f.4188L 4:s.3175Vw 5:f.3183LP 7:p-3185Lw 8:fg4183OW 9:u-3185L 10:s-3177VBn 11:u-1178LEw 13:rg3186LHh 20:f-3178VE 21:d-3183LE 14:s-3183V',
  curacao: '1:s.3190Q 10:f.3181Q 7:s.3185Q',
  ecuador: '3:f-3184LP 6:f-4188QP 7:f.3175VP 13:s.4177QWP 23:c-4178QWP 10:c-2177OE 2:f-3188L 1:s.3189Q',
  germany: '1:p-4193LNw 2:zb4190LHP 3:f.4189L 4:f-5195LP 5:u-3188V 6:p.3177VNw 7:p-2193LVE 8:u.5189QB 10:c-1184LEP 11:u-2198LNw 15:u-3191Lw 16:u.3186L 17:u.2177VEw 19:a-3183VEP 20:s.3180QB 22:u.3180Vw 24:f-4194LP 26:f.4179QF 21:u.3193L 12:s.3187Q',
  ivorycoast: '8:f.5183QWP 7:f-4191L 21:s-4192LP 18:f-3178VP 19:d.3183VP 15:f-1173VEP 1:s-4196Q 5:s-3180O',
  netherlands: '1:u-3194LEw 4:tb5195LNP 5:ag3180LP 7:f.3182QP 8:c-3190LP 9:s.4197LHNn 10:mb5178QBP 11:f-4193LEP 14:u.3185VB 15:u-3193VEw 17:f.3179V 18:d-3179VP 20:p.3184V 21:u-3181LVw 22:fg5188QWP 25:f-3184OP 26:d-4179QP',
  sweden: '3:u.3187LV 7:p-3186LEy 9:c-1192LHP 11:f-3178VEP 17:s.5187QNw 10:u-3180Vw 4:f-4191L 1:u.4190Q',
  tunisia: '17:f.3178Q 7:s.3183L 10:f-2178OE 13:s.3190L 5:u-3192L',
  belgium: '1:p-3200LNn 6:ab3186LHP 7:p-3181OFpg 8:s.4176QP 9:fg5191QWP 10:u.2172VHw 11:c-4173OWP 15:s.4191LHB 17:p-2192LVw 20:u.3180L 21:u-3185V 24:f-4192LP 3:s-3186V 22:d-3180VP',
  egypt: '1:s.4191LB 7:s.3179QB 10:cb3175LHB 22:c.3183VEB 23:s-4190L 9:s-3180O',
  iran: '1:u.4195LBN 7:u.3180LB 9:s.4187LBN 10:s.3180QB 3:s.3174Q',
  newzealand: '9:s.5191QNw 13:u-3185L 1:u.4191Q 6:u-3180V 16:s-4189Q',
  saudiarabia: '10:ug3171LH 21:s.3183Q 11:s-3180V 5:s.3182Q',
  spain: '1:s.3183QB 2:u-3189V 3:u.3171VB 4:u.3183LN 5:u-4184Qw 6:u.3188LB 7:s.3184VB 8:u.4189LHB 9:u-3173OE 10:u.3179OF 11:u-2172VE 12:u.3173VE 14:s.4191LHN 15:u.3174V 16:p.4190LNp 17:f.3181VEP 18:u.3181LV 19:c-1180LVEP 20:s.1174VEH 21:u.3181LHB 22:p-3184LE 23:s.4190QB 24:kb3173LBN 13:u-3192L',
  uruguay: '1:s.3183Q 2:s.4185QB 4:f-5188LQP 5:f.3182LH 6:u.3187LVE 8:p.3182LNn 9:t.4187LHP 10:u.2174LHB 11:u-2174OE 23:rb3190LBh 3:s-3187Q 17:s-3178Q',
  france: '2:f-3179V 3:f.3178QB 4:s.5186QWP 5:d-3180VEP 6:f-3185LP 7:f.1178LHEP 8:f.4188LQP 9:c.4192LP 10:z-3178OWEP 11:c-1184LEP 12:c-2182LEP 13:z-2168OEP 14:l.3191LHNn 15:fg5194QWP 16:db5191QP 17:f.4192LP 18:f-3178OP 19:zb4184LQN 20:c-3181OEP 21:f.4184LQ 22:sg4192LP 23:u.3186L 24:u.2177VBE 25:f-3179V',
  iraq: '18:s.4189QB 5:s-3180L 14:c-3185VE',
  norway: '1:s.4192Q 2:u-3185L 3:s.4198LH 5:u.3187Q 7:s.5195LQN 8:u.4195LVw 9:t-5195LQepy 10:p-2178OEy 11:u-4193Lw 14:s.3179Vw 20:c-2180LEP 21:c-3178VE 22:c-2175VEP 6:s-3183Q',
  senegal: '3:zb5187QP 5:z.3174OWP 10:fg3174QWP 11:f-3187LVP 13:c-3174VEP 16:zg4194LP 17:s-3184LP 18:f-3185LVP 1:s-4188Q',
  algeria: '7:f.1179LHB 2:s.4187QB 9:u.3180VB 15:c.3180LB 21:s.4187QB 14:s-3179L 8:u-2180V',
  argentina: '3:u.3172LHB 4:f.3176VB 5:u.3180VNB 6:u.4175QB 7:mb4180QB 9:u-3170OE 10:u.3170ONn 11:u.3177LVB 13:f.4185LQB 14:u-3178V 15:s-3176O 16:c.2171O 17:u.3180VB 18:u-3186LV 19:mb4183QB 20:u.3176Og 22:f.4174QBH 23:f.5195LQB 24:f.3178VEB 26:u-3175VE 1:s.4192L 8:p-3172Ow',
  austria: '1:s.4191Q 4:p.3178VB 6:s.3180L 7:tb4192LBN 8:fg3180OP 9:p.3178Q 11:s.4193L 14:u.2200LV 20:s.3180LVn 16:f-3178V 3:s.4185Q',
  bosnia: '5:fb5183QB 10:u.4185L 11:s.4193LNB 7:s-3180Q',
  jordan: '10:f.3180LB 9:s.4189Q 11:s-3180V',
  colombia: '1:s.3183LB 3:s-3187LP 7:fg1180LHP 10:p.3180OFE 13:d-4195LP 16:s.4179QP 23:f.4187QP 9:u.4188Q 5:s.3177V 19:s.3175O',
  drcongo: '2:z-3183LP 17:f.4185QP 20:f.3176OWP 22:f.4182QP 1:s.4194Q 4:s-3186L',
  portugal: '1:u.4186QB 2:zb3177QWP 3:f.4187QBN 5:s.4183LB 6:f-3183LP 7:u-4187QNpb 8:u.3179LVN 9:p.4185LVB 10:u.1173OH 11:p-2181LVE 13:f-4190LP 14:s-3186L 15:u-3174OE 16:c.2184LHB 17:dg3188LEP 18:u.3172QE 19:s-3179Q 20:p.3182LHB 21:s.3180QB 22:s-4189L 23:s-1172OE 25:d-3180OEP',
  uzbekistan: '2:f-4186Qe 14:p.3190LN 10:u-3175O 9:s-3178V',
  croatia: '1:s.4188Q 4:s-5185QE 6:u.4190L 8:p.3177VEw 9:s.3177Vp 10:l.1172LHNVw 11:s.4190L 14:s.4186LHQ 13:s.3181O 16:u-3180L 17:u-3187V',
  england: '1:s-3185QFw 2:f.4183LP 3:u-3193LVE 4:p-4188LVE 5:s.4188LNw 6:f.4182QP 7:c-3178OEP 8:u.3179LVw 9:p.4188LQNw 10:f.4186LVEP 11:f-3185LHP 13:u-3188Lw 14:s.3187LQN 15:c-3175OEP 16:f-4187LQP 17:u-3183LVEw 18:f.4180LVP 19:d-3182LP 20:d-3178OEP 21:f.4179QP 22:u-4197L 24:d-3184LP 25:u.5198LHN 26:f-4190LP',
  ghana: '5:s.4185QP 11:f.5185QP 9:s-4182OP 19:f.4186LVP 7:f-3177OP',
  panama: '20:s.3175QP 2:s-3186L 8:s-3170O',
  capeverde: '1:s.3189LP 20:s.3178Q 14:z-3178Q',
  qatar: '11:a-1177VEP 19:f-3180LP 22:s-3190L 10:s-3170O',
};
const STYLE = 'suzlctmfadprek', NUM: Record<string, number> = { z: -1, s: 0, u: 1, l: 2, c: 3, t: 4, m: 5, f: 6, a: 7, d: 8, p: 9, r: 10, e: 11, k: 12 };
const BEARD: Record<string, Look['beard']> = { '-': 'none', '.': 'stubble', b: 'full', g: 'goatee', m: 'mustache' }, COL: Record<string, string> = { n: '#5a3a22', g: '#a5602c', y: '#e0c27a', w: '#a9824f', h: '#77716a' };
const FACE: Record<string, Partial<Look>> = {
  L: { long: 1 }, O: { long: -0.9, lean: -0.3 }, Q: { jaw: 1.2 }, V: { jaw: -1.1 }, B: { brow: 1.2 }, b: { brow: -0.8 }, N: { ridge: 1.1, nose: -0.4 }, W: { nose: 1.2 }, E: { eye: 0.9 }, e: { eye: -0.9 }, P: { lip: 1.1 }, p: { lip: -1 }, H: { lean: 1.1 }, F: { lean: -1 },
};
function read(code: string): [number, Partial<Look>] {
  const m = /^(\d+):([a-z])([-.bgm])([1-5])(\d{3})([A-Zbep]*)([ngywh]?)$/.exec(code);
  if (!m || !STYLE.includes(m[2])) throw new Error(`見た目の書き方：${code}`);
  return [+m[1], { hair: NUM[m[2]], beard: BEARD[m[3]], build: [-0.6, -0.3, 0, 0.45, 0.9][+m[4] - 1], tall: +m[5], ...Object.assign({}, ...[...m[6]].map((c) => FACE[c])), ...(m[7] && { hairCol: COL[m[7]] }) }];
}
export const HINTS: Record<string, Record<number, Partial<Look>>> = Object.fromEntries(Object.entries(TYPES).map(([id, s]) => [id, Object.fromEntries(s.split(' ').map(read))]));

export const hashOf = (t: string) => { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return h >>> 0; };
type One = Pick<PlayerData, 'no' | 'name' | 'skin' | 'hair' | 'look' | 'from'> & { pos?: Pos };
const TALL: Record<string, [number, number]> = { GK: [190, 6], DF: [184, 8], MF: [178, 8], FW: [181, 9] };
/** 1人分のおまかせの見た目。turn を変えると、同じ選手の別の候補になる */
function auto(team: string, p: One, turn: number): Look {
  const skin = p.skin ?? 1, seed = hashOf(p.name), from = p.from ?? team, dark = skin >= 3, east = /^(japan|korea|j1|j2|kl)/.test(from) || from.startsWith('club');
  // 項目ごとに別の乱数にして、顔のつくりがばらけるようにする
  const r = (k: string) => { let h = hashOf(k + p.name); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return (h >>> 0) / 4294967296; }, w = (k: string, a: number) => (r(k) * 2 - 1) * a, pick = <T,>(l: T[], k: string) => l[(Math.floor(r(k) * l.length) + turn) % l.length];
  const style = pick(dark ? [-1, 6, 3, 0, 8, 6, 5, 7, -1, 0, 3] : east ? [11, 1, 6, 9, 11, 0, 2, 9, 1, 11, 6, 0, 3, -1] : [0, 1, 6, 9, 1, 2, 0, 9, 3, 6, 1, 10, 4, -1, 5, 11, 12], 'hair');
  const beard = east ? pick<Look['beard']>(['none', 'none', 'none', 'none', 'stubble', 'none', 'none', 'goatee'], 'beard') : pick<Look['beard']>(['none', 'stubble', 'none', 'full', 'stubble', 'none', 'goatee', 'stubble'], 'beard');
  const [mid, off] = TALL[p.pos ?? 'MF'];
  return {
    build: w('build', 0.6) + (p.pos === 'DF' || p.pos === 'GK' ? 0.12 : 0), tall: Math.round(mid + (r('tall') + r('tall2') - 1) * off - (east ? 2 : 0)),
    asian: east && !dark ? 1.1 : dark ? -0.4 : -0.5, african: dark ? 1.1 : skin === 2 ? 0.1 : -0.5,
    jaw: w('jaw', 1.2), nose: w('nose', 1.1), eye: w('eye', 0.9), brow: w('brow', 1.1), lip: w('lip', 1), long: w('long', 1), ridge: w('ridge', 1), lean: w('lean', 1), hair: style === 3 && seed % 3 === 0 && !dark ? 2 : style, beard,
  };
}
/** 見た目の近い髪型。同じ見た目が3人以上になる時だけ、この中で入れ替える */
const NEAR: Record<number, number[]> = { 0: [6, 9, 1], 1: [9, 0, 6], 6: [0, -1, 1], 9: [1, 0], [-1]: [6, 0], 10: [0], 2: [9, 11], 11: [0, 9, 2] };
const teams = new WeakMap<readonly One[], Map<number, Look>>();
/** チーム全員の見た目。特徴を決めた選手を先に置き、残りは髪型・ひげ・色の組み合わせが重ならないように選ぶ */
function squad(team: string, mates: readonly One[]): Map<number, Look> {
  let out = teams.get(mates);
  if (out) return out;
  const used = new Map<string, number>(), key = (p: One, l: Look) => [l.hair, l.beard, p.skin ?? 1, l.hairCol ?? p.hair ?? 0].join(), add = (p: One, l: Look) => { out!.set(p.no, l); used.set(key(p, l), (used.get(key(p, l)) ?? 0) + 1); };
  out = new Map();
  for (const p of mates) { const h = !p.from && HINTS[team]?.[p.no]; if (!h) continue; const l = { ...auto(team, p, 0), ...h }; const n = (q: Look) => used.get(key(p, q)) ?? 0;
    // 3人以上そろう時は、近い髪型か、少し茶色がかった髪に振り分ける
    const c = [undefined, '#30241d'].flatMap((col) => [l.hair, ...(NEAR[l.hair] ?? [])].map((s) => ({ ...l, hair: s, ...(col && !l.hairCol && !(p.hair ?? 0) && { hairCol: col }) })));
    add(p, c.find((q) => n(q) < 2) ?? c.reduce((a, b) => (n(b) < n(a) ? b : a))); }
  for (const p of mates) if (!out.has(p.no)) {
    let best = auto(team, p, 0);
    for (let k = 1; k < 12 && used.has(key(p, best)) && !p.from; k++) { const l = auto(team, p, k); if ((used.get(key(p, l)) ?? 0) < used.get(key(p, best))!) best = l; }
    add(p, best);
  }
  teams.set(mates, out);
  return out;
}
/** 見た目を決める。mates はチームの全選手。自分で作った顔（look）がいちばん優先される */
export function lookOf(team: string, p: One, mates: readonly One[] = [p]): Look { return { ...(squad(team, mates).get(p.no) ?? auto(team, p, 0)), ...p.look }; }

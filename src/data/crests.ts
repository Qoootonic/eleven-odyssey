import type { Kit } from '../sim/types.ts';
import { CLUBS } from './clubs.ts';
import { LEAGUES } from './leagues.ts';

/**
 * チームとリーグのエンブレム。すべてこのゲームのために描いた図形で、実際の紋章やロゴは写していない。
 * チームの色・略称と、盾などの形、ありふれた図柄を組み合わせる。実際の紋章の目印になっている図柄は、そのチームには当てない。
 */
type P = [number, number];
const n1 = (v: number) => +v.toFixed(1);
const poly = (l: P[]) => `M${l.map(([x, y]) => `${n1(x)} ${n1(y)}`).join('L')}Z`;
const ring = (n: number, r: number, r2 = r, x = 0, y = 0, a0 = 0): P[] => Array.from({ length: r2 === r ? n : n * 2 }, (_, i) => { const a = a0 + (i / (r2 === r ? n : n * 2)) * Math.PI * 2 - Math.PI / 2, q = i % 2 && r2 !== r ? r2 : r; return [x + Math.cos(a) * q, y + Math.sin(a) * q]; });
const disc = (r: number, x = 0, y = 0) => `M${n1(x - r)} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`;
/** 外形（100×100） */
const SHAPES: Record<string, string> = {
  A: 'M8 8H92V50C92 74 72 88 50 97C28 88 8 74 8 50Z',
  B: disc(47, 50, 50),
  C: 'M50 3C62 10 76 13 91 12V50C91 74 72 88 50 97C28 88 9 74 9 50V12C24 13 38 10 50 3Z',
  D: 'M50 3L91 26V74L50 97L9 74V26Z',
  E: 'M50 2C76 2 87 24 87 50S76 98 50 98S13 76 13 50S24 2 50 2Z',
  F: 'M10 5H90V66C90 84 74 86 50 97C26 86 10 84 10 66Z',
  G: 'M7 14C20 16 27 11 30 4C38 10 62 10 70 4C73 11 80 16 93 14C88 30 92 40 92 54C92 76 70 88 50 97C30 88 8 76 8 54C8 40 12 30 7 14Z',
  H: 'M30 4H70L96 30V70L70 96H30L4 70V30Z',
  I: 'M50 2C64 16 84 34 97 50C84 66 64 84 50 98C36 84 16 66 3 50C16 34 36 16 50 2Z',
  J: 'M5 9H95C94 46 78 78 50 97C22 78 6 46 5 9Z',
};
/** 図柄。中心が 0,0 で、だいたい半径20に収まる */
const MARKS: Record<string, string> = {
  s: poly(ring(5, 21, 8.6)),
  q: poly(ring(8, 21, 9)),
  u: disc(10) + Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2, at = (r: number, d: number): P => [Math.cos(a + d) * r, Math.sin(a + d) * r]; return poly([at(12.5, -0.17), at(21, 0), at(12.5, 0.17)]); }).join(''),
  w: [-11, 0, 11].map((y) => `M-22 ${y + 3}C-17 ${y - 6} -11 ${y - 6} -7 ${y}S3 ${y + 5} 7 ${y}S17 ${y - 6} 22 ${y - 2}V${y + 3}C17 ${y - 1} 12 ${y} 8 ${y + 5}S-3 ${y + 9} -7 ${y + 5}S-17 ${y} -22 ${y + 8}Z`).join(''),
  m: 'M-23 16L-6 -17L2 -3L8 -11L23 16ZM-6 -10L-11 0L-7 -3L-4 1L-1 -1Z',
  t: 'M0 -22L12 -7H7L16 5H9L19 16H4V22H-4V16H-19L-9 5H-16L-7 -7H-12Z',
  b: `${disc(20)}${poly(ring(5, 7.5))}${[0, 1, 2, 3, 4].map((i) => { const a = (i / 5) * Math.PI * 2 - Math.PI / 2, at = (r: number, d: number): P => [Math.cos(a + d) * r, Math.sin(a + d) * r]; return poly([at(13, 0), at(16, 0.38), at(18.6, 0.26), at(18.6, -0.26), at(16, -0.38)]); }).join('')}`,
  k: 'M-20 14L-22 -10L-11 0L0 -18L11 0L22 -10L20 14ZM-20 17H20V21H-20Z',
  z: 'M6 -22L-15 4H-2L-7 22L15 -5H2Z',
  f: 'M1 -23C5 -12 17 -7 16 7C15 17 8 22 0 22S-15 17 -16 7C-16 0 -11 -4 -9 -10C-6 -7 -5 -4 -5 -1C0 -6 3 -14 1 -23ZM0 17C5 17 7 13 6 9C5 5 1 4 1 -1C-3 3 -7 6 -7 11C-7 15 -4 17 0 17Z',
  a: 'M-3 -11H-11V-6H-3V14C-10 13 -14 9 -15 4L-11 5L-18 -4L-23 7L-19 5C-17 15 -9 21 0 22C9 21 17 15 19 5L23 7L18 -4L11 5L15 4C14 9 10 13 3 14V-6H11V-11H3V-12A6 6 0 1 0 -3 -12ZM0 -20A2.6 2.6 0 1 1 0 -14.8A2.6 2.6 0 1 1 0 -20Z',
  o: 'M-17 21V-4H-20V-17H-13V-12H-7V-17H7V-12H13V-17H20V-4H17V21H6V11A6 6 0 0 0 -6 11V21Z',
  r: 'M-23 9V5C-17 3 -14 -4 -13 -15H-9C-8 -2 -4 3 0 3S8 -2 9 -15H13C14 -4 17 3 23 5V9H13V18H9V9H-9V18H-13V9Z',
  l: 'M0 -23C15 -14 18 2 3 13V22H-3V13C-18 2 -15 -14 0 -23ZM-1 -12V-4L-6 -8V-5L-1 0V8H1V0L6 -5V-8L1 -4V-12Z',
  c: `${Array.from({ length: 5 }, (_, i) => { const a = (i / 5) * Math.PI * 2 - Math.PI / 2; return disc(7.6, n1(Math.cos(a) * 12), n1(Math.sin(a) * 12)); }).join('')}${disc(4)}`,
  g: `${poly(Array.from({ length: 40 }, (_, i): P => { const a = (i / 40) * Math.PI * 2, r = i % 5 < 2 ? 21 : 16; return [Math.cos(a) * r, Math.sin(a) * r]; }))}${disc(7)}`,
  n: 'M8 -20A21 21 0 1 0 19 11A17 17 0 0 1 8 -20Z',
  v: 'M0 -20L20 -4V6L0 -10L-20 6V-4ZM0 -3L20 13V22L0 7L-20 22V13Z',
  d: 'M0 -22L10 -11L0 0L-10 -11ZM0 0L10 11L0 22L-10 11ZM-12 -11L-2 0L-12 11L-22 0ZM12 -11L22 0L12 11L2 0Z',
  i: 'M-22 -15C-7 -17 8 -13 22 -18C19 -9 13 -5 7 -4C11 -3 13 -3 16 -4C12 4 6 6 0 6C4 8 6 8 9 7C3 16 -8 17 -14 12C-20 5 -21 -5 -22 -15Z',
  y: `M-1.5 22V-6H1.5V22Z${[-14, -4, 6].map((y) => `M-2 ${y + 6}C-12 ${y + 4} -13 ${y - 4} -12 ${y - 8}C-5 ${y - 7} -1 ${y - 2} -2 ${y + 6}ZM2 ${y + 6}C12 ${y + 4} 13 ${y - 4} 12 ${y - 8}C5 ${y - 7} 1 ${y - 2} 2 ${y + 6}Z`).join('')}M0 -22C5 -17 4 -12 0 -8C-4 -12 -5 -17 0 -22Z`,
  j: 'M-2 -22V9H-19C-17 -4 -11 -15 -2 -22ZM2 -17C11 -10 16 -1 17 9H2ZM-22 13H22C19 19 15 22 10 22H-10C-15 22 -19 19 -22 13Z',
};
/** リーグごとに、クラブの並び順で「外形＋図柄」 */
const PLAN: Record<string, string> = {
  j1: 'Gw Ac Hd Fy Cl Do Jt Iv Bg Aj Em Fk Bn Cz Gu Jr Dq Al Hw Ca',
  j2: 'Bq Aw Cs Dz Fm Hg Ju Gl Ba Aw Em Fy Di Br Jc Iv Cj Gn Hf Bt',
  kl: 'Al Ba Co Hg Dq Fm Av Bu Gj Jt Ic Eb',
  pl: 'As Bg Cw Bd Er Gr Al Fz Bu Jv Ct Hd Dy Ca Fw Ag Jm Bq Ey Ga',
  ll: 'Bs Au Cf Fg Jd Ec Aw Go Am Bj Cu Hq Ei Dv Fn Bl As Ha Cr Jj',
  sa: 'Bn Bm Eo Av Fq Hi Cr Jw Au Id Fz By Ga Cg As Dk Bc Gj Hl Eg',
  bl: 'Bm Bz Cd Hs Av Bo Ft Dq Bn Ij Fi Cc Bg Ar Ha Bf Jl Ek',
  l1: 'Bu Aw Cd Dv Fq Bf Er Al Ga Hc Aj Bs Cy Fo Jw Dm Hg Bz',
  ed: 'Az Bq Br Hv Cl Do Gk Bw Fy Ag Js Af Ba Cd Hj Au Bt En',
  pt: 'Gr At Bf Cc Fo Bd Dl Ag Bu Hm Aj Jy Eq Ci Fz Bw Aa In',
  br: 'Au Bv Bm Cy Al Af Bw Jd Hq Dg Fz Aa Bo Cr Ei Bc Hn As Bt Gj',
};
const lum = (h: string) => { const v = parseInt(h.slice(1), 16); return ((v >> 16) * 0.3 + ((v >> 8) & 255) * 0.59 + (v & 255) * 0.11) / 255; };
const far = (a: string, b: string) => { const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16); return Math.abs((p >> 16) - (q >> 16)) + Math.abs(((p >> 8) & 255) - ((q >> 8) & 255)) + Math.abs((p & 255) - (q & 255)); };
const ink = (h: string) => (lum(h) > 0.55 ? '#141a2a' : '#ffffff');
const escape = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
let serial = 0;

interface Crest { shape: string; mark: string; kit: Kit; more?: string[]; code: string; lay: number }
/** エンブレム1つ分の SVG */
export function crestSvg({ shape, mark, kit, more = [], code, lay }: Crest) {
  const main = kit.shirt, pick = [kit.sub, kit.shorts, kit.num, kit.socks, ...more, '#ffffff', '#17191f'].filter((c): c is string => !!c && far(c, main) > 150);
  const two = pick[0], third = pick.find((c) => far(c, two) > 150) ?? ink(two), id = `c${serial++}`, S = SHAPES[shape];
  const bar = (d: string) => `<path d="${d}" fill="${two}"/>`;
  const field = { stripe: bar('M20 0H32V100H20ZM44 0H56V100H44ZM68 0H80V100H68Z'), hoop: bar('M0 12H100V26H0ZM0 40H100V54H0ZM0 68H100V82H0Z'), check: bar('M0 0H50V50H0ZM50 50H100V100H50Z'), half: bar('M50 0H100V100H50Z'), sleeve: bar('M0 0H20V100H0ZM80 0H100V100H80Z'), sash: bar('M0 0H32L100 74V100H92L0 8Z'), none: '' }[kit.pat ?? 'none'];
  // 図柄は、模様の上でも見えるように土台を敷く
  const busy = !!kit.pat && kit.pat !== 'sleeve', base = busy ? main : lay === 3 ? two : '', on = base === two ? main : two, under = base || main, seen = Math.abs(lum(on) - lum(under)) > 0.2 ? on : ink(under);
  const glyph = (y: number, k: number) => `${base ? `<circle cx="50" cy="${y}" r="${n1(26 * k)}" fill="${base}" stroke="${seen}" stroke-width="2"/>` : ''}<path transform="translate(50 ${y}) scale(${base ? n1(k * 8.2) / 10 : k * 1.12})" d="${MARKS[mark]}" fill="${seen}" fill-rule="evenodd"/>`;
  const text = (y: number, size: number, c: string) => `<text x="50" y="${y}" text-anchor="middle" font-family="Arial Black,Arial,sans-serif" font-size="${code.length > 3 ? size * 0.8 : code.length < 3 ? size * 1.1 : size}" font-weight="900" fill="${c}">${escape(code)}</text>`;
  const band = two, bandInk = far(third, band) > 200 && Math.abs(lum(third) - lum(band)) > 0.3 ? third : ink(band);
  const body = shape === 'I' ? `${glyph(31, 0.72)}<path d="M0 50H100V71H0Z" fill="${band}"/>${text(66.5, 17, bandInk)}` : [ // ひし形は、幅の広い真ん中に略称
    () => `<path d="M0 0H100V32H0Z" fill="${band}"/>${text(28, 17, bandInk)}${glyph(59, 0.9)}`, // 上に略称
    () => `${glyph(39, 0.95)}<path d="M0 65H100V85H0Z" fill="${band}"/>${text(81, 17, bandInk)}`, // 下の帯に略称
    () => `${glyph(35, 0.8)}<path d="M0 60Q50 72 100 60V79Q50 91 0 79Z" fill="${band}"/>${text(81, 15.5, bandInk)}`, // たわんだ帯
    () => `${glyph(56, 0.95)}<path d="M0 0H100V25Q50 37 0 25Z" fill="${band}"/>${text(26, 16, bandInk)}`, // 上の帯と丸い土台
  ][shape === 'J' ? (lay < 2 ? 0 : 3) : lay]();
  const rim = far(two, '#ffffff') > 90 ? two : third;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 100 100"><defs><clipPath id="${id}"><path d="${S}"/></clipPath></defs><g clip-path="url(#${id})"><rect width="100" height="100" fill="${main}"/>${field}${body}<path d="M50 0H100V100H50Z" opacity=".07"/><path d="${S}" fill="none" stroke="${rim}" stroke-width="9"/><path d="${S}" fill="none" stroke="#fff" stroke-width="4"/></g></svg>`;
}

const url = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;
const MADE: Record<string, string> = {}, SPEC: Record<string, Crest> = {};
for (const { id, teams } of LEAGUES) {
  const plan = PLAN[id].split(' ');
  teams.forEach((t, i) => { const [shape, mark] = plan[i]; SPEC[t.id] = { shape, mark, kit: t.kit, more: [t.away.shirt], code: t.code, lay: (i * 3 + (i >> 2)) % 4 }; });
}
/** 架空の国内クラブ（名前に合わせた図柄） */
CLUBS.forEach((t, i) => { SPEC[t.id] = { shape: 'BGCJDAHF'[i], mark: 'wftznmug'[i], kit: t.kit, code: t.code, lay: i % 4 }; });
/** 経営モードの自分のクラブ */
export function setCrest(id: string, kit: Kit, code: string, n: number) { SPEC[id] = { shape: 'CADFGH'[n % 6], mark: 'skvziq'[n % 6], kit, code, lay: n % 4 }; delete MADE[id]; }
export const hasCrest = (id: string) => id in SPEC;
export const crestOf = (id: string) => crestSvg(SPEC[id]);
export const crestUrl = (id: string) => (MADE[id] ??= url(crestOf(id)));

/** リーグの印。ボールと、その国を思わせる色の帯だけで作ったもの */
const L: Record<string, [string, string, string, string, string]> = { // 文字、外形、地の色、帯、差し色
  j1: ['J1', 'D', '#c8202f', '#ffffff', '#17191f'], j2: ['J2', 'D', '#13713f', '#ffffff', '#17191f'], kl: ['KR', 'B', '#16264f', '#d3202f', '#ffffff'], pl: ['EN', 'C', '#43206b', '#ffffff', '#e23a6e'],
  ll: ['ES', 'H', '#e2572b', '#f6cf1d', '#7d1631'], sa: ['IT', 'A', '#0d5fa8', '#ffffff', '#11854a'], bl: ['DE', 'F', '#17191f', '#d3202f', '#f6cf1d'], l1: ['FR', 'E', '#1b2f7a', '#dfe95a', '#ffffff'],
  ed: ['NL', 'I', '#f0731e', '#ffffff', '#1c4fb8'], pt: ['PT', 'G', '#0c6b45', '#d3202f', '#f6cf1d'], br: ['BR', 'J', '#0f8a4a', '#f6cf1d', '#1c4fb8'],
};
export const leagueSvg = (id: string) => {
  const [t, shape, a, b, c] = L[id], S = SHAPES[shape], q = `l${serial++}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 100 100"><defs><clipPath id="${q}"><path d="${S}"/></clipPath></defs><g clip-path="url(#${q})"><rect width="100" height="100" fill="${a}"/><path d="M0 58L100 40V72L0 90Z" fill="${b}"/><path d="M0 90L100 72V78L0 96Z" fill="${c}"/><g transform="translate(50 32) scale(.92)"><circle r="21.5" fill="#fff"/><path d="${MARKS.b}" fill="#1a2230" fill-rule="evenodd" clip-path="none"/><circle r="20" fill="none" stroke="#fff" stroke-width="2.5"/></g><text x="50" y="76" text-anchor="middle" font-family="Arial Black,Arial,sans-serif" font-size="24" font-weight="900" fill="${ink(b)}">${t}</text><path d="${S}" fill="none" stroke="${c}" stroke-width="9"/><path d="${S}" fill="none" stroke="#fff" stroke-width="4"/></g></svg>`;
};
const LURL: Record<string, string> = {};
export const leagueImg = (id: string) => (id in L ? `<img class="crest lg" src="${(LURL[id] ??= url(leagueSvg(id)))}" alt="">` : '');

/** MakeHuman の人体（CC0）から、試合用の軽い選手モデルを作る。
 *  使い方: node scripts/make-body.ts <データのフォルダ>   → src/render/human.data.ts
 *  フォルダには base.obj・default.mhskel・default_weights.mhw と targets/*.target を置く（README参照） */
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { readFileSync, writeFileSync } from 'node:fs';
// @ts-expect-error 型定義がない
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import * as THREE from 'three';

type V3 = [number, number, number];
const dir = process.argv[2], read = (f: string) => readFileSync(`${dir}/${f}`, 'utf8');
const NM = 9; // 変形の数：体格・東アジア系・アフリカ系・あごの幅・鼻の幅・目の大きさ・顔の長さ・鼻の高さ・ほおのこけ具合
export const BONES = ['pelvis', 'torso', 'neck', 'head', 'uarm0', 'farm0', 'hand0', 'thigh0', 'shin0', 'foot0', 'uarm1', 'farm1', 'hand1', 'thigh1', 'shin1', 'foot1'];
const NB = BONES.length;
/** 部位の番号（描画側の色の表と同じ順） */
const R = { skin: 0, shirt: 1, sleeve: 2, shorts: 3, sock: 4, boot: 5, sole: 6, hair: 7, eye: 8, head: 9, hand: 10, arm: 11 };

// ───────── 読み込み ─────────
const P: V3[] = [], tris: Record<string, number[][]> = {};
{ let g = ''; for (const l of read('base.obj').split('\n')) { const s = l.trim().split(/\s+/); if (s[0] === 'v') P.push([+s[1], +s[2], +s[3]]); else if (s[0] === 'g') g = s[1]; else if (s[0] === 'f') { const q = s.slice(1).map((x) => parseInt(x) - 1); (tris[g] ??= []).push([q[0], q[1], q[2]]); if (q.length > 3 && q[3] !== q[0]) tris[g].push([q[0], q[2], q[3]]); } } }
const target = (f: string) => { const d = P.map((): V3 => [0, 0, 0]); for (const l of read(`targets/${f}.target`).split('\n')) { if (!l || l[0] === '#') continue; const s = l.trim().split(/\s+/).map(Number); if (s.length === 4) d[s[0]] = [s[1], s[2], s[3]]; } return d; };
const mix = (...l: [V3[], number][]) => P.map((_, i): V3 => [0, 1, 2].map((k) => l.reduce((s, [t, w]) => s + t[i][k] * w, 0)) as V3);
const U = 'universal-male-young-', avg = target(`${U}averagemuscle-averageweight`), heavy = target(`${U}averagemuscle-maxweight`), strong = target(`${U}maxmuscle-averageweight`);
const race = ['caucasian', 'asian', 'african'].map((n) => target(`${n}-male-young`)), mean = mix([race[0], 1 / 3], [race[1], 1 / 3], [race[2], 1 / 3]);
const body = mix([avg, 0.25], [strong, 0.75], [mean, 1], [target('torso-vshape-incr'), 0.55], [target('hip-scale-horiz-decr'), 0.5], [target('neck-scale-horiz-incr'), 0.35], [target('chin-width-incr'), 0.3], ...['l', 'r'].flatMap((s): [V3[], number][] => [[target(`${s}-eye-scale-incr`), 0.35], [target(`${s}-eye-height2-incr`), 0.45], [target(`${s}-eye-height1-incr`), 0.25], [target(`${s}-eye-height3-incr`), 0.25]]));
const morphs = [mix([heavy, 0.7], [strong, 0.3], [avg, -1]), mix([race[1], 1], [mean, -1]), mix([race[2], 1], [mean, -1]),
  mix([target('head-square'), 0.5], [target('chin-width-incr'), 0.6], [target('head-oval'), -0.5], [target('chin-width-decr'), -0.6]), mix([target('nose-scale-horiz-incr'), 1], [target('nose-scale-horiz-decr'), -1]),
  mix(...['l', 'r'].flatMap((s): [V3[], number][] => [[target(`${s}-eye-scale-incr`), 0.35], ...[1, 2, 3].map((k): [V3[], number] => [target(`${s}-eye-height${k}-incr`), 0.35])])),
  mix([target('head-scale-vert-incr'), 0.3], [target('head-scale-vert-decr'), -0.3], [target('head-rectangular'), 0.35], [target('head-round'), -0.45]),
  mix([target('nose-scale-depth-incr'), 0.6], [target('nose-scale-depth-decr'), -0.6], [target('nose-hump-incr'), 0.45]),
  mix([target('head-fat-decr'), 0.5], [target('head-fat-incr'), -0.5], [target('l-cheek-bones-incr'), 0.5], [target('r-cheek-bones-incr'), 0.5])];
P.forEach((p, i) => { for (let k = 0; k < 3; k++) p[k] += body[i][k]; });

// ───────── 骨組み。腰の付け根が高さ 0.88m になる大きさにそろえる ─────────
const sk = JSON.parse(read('default.mhskel')) as { bones: Record<string, { head: string; tail: string }>; joints: Record<string, number[]> };
const jointRaw = (b: string, e: 'head' | 'tail' = 'head', P0 = P): V3 => { const l = sk.joints[sk.bones[b][e]]; return [0, 1, 2].map((k) => l.reduce((s, i) => s + P0[i][k], 0) / l.length) as V3; };
const floor = Math.min(...tris.body.flat().map((i) => P[i][1])), SC = 0.88 / (jointRaw('upperleg01.L')[1] - floor);
const fit = (p: V3): V3 => [p[0] * SC, (p[1] - floor) * SC, p[2] * SC];
const J = (b: string, e: 'head' | 'tail' = 'head') => new THREE.Vector3(...fit(jointRaw(b, e)));
const hip = [J('upperleg01.L'), J('upperleg01.R')], root = new THREE.Vector3(0, 0.91, (hip[0].z + hip[1].z) / 2);
const at: Record<string, THREE.Vector3> = { pelvis: root, torso: new THREE.Vector3(0, 0.95, root.z), neck: J('neck01'), head: J('head') };
const rot: Record<string, THREE.Quaternion> = {}, down = new THREE.Vector3(0, -1, 0);
['L', 'R'].forEach((s, j) => {
  at[`uarm${j}`] = J(`upperarm01.${s}`); at[`farm${j}`] = J(`lowerarm01.${s}`); at[`hand${j}`] = J(`wrist.${s}`); at[`thigh${j}`] = hip[j]; at[`shin${j}`] = J(`lowerleg01.${s}`); at[`foot${j}`] = J(`foot.${s}`);
  const q = (a: string, b: string) => new THREE.Quaternion().setFromUnitVectors(down, at[b].clone().sub(at[a]).normalize());
  rot[`uarm${j}`] = q(`uarm${j}`, `farm${j}`); rot[`farm${j}`] = rot[`hand${j}`] = q(`farm${j}`, `hand${j}`); rot[`thigh${j}`] = q(`thigh${j}`, `shin${j}`); rot[`shin${j}`] = q(`shin${j}`, `foot${j}`);
});
const inv = BONES.map((b) => new THREE.Matrix4().compose(at[b], rot[b] ?? new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)).invert());
/** MakeHuman の細かい骨を、試合の動きで使う骨へまとめる */
function boneOf(n: string): [string, number][] {
  const j = n.endsWith('.R') ? 1 : 0, b = n.replace(/\.[LR]$/, '');
  if (/^(root|pelvis)/.test(b)) return [['pelvis', 1]];
  if (b === 'spine05') return [['pelvis', 0.6], ['torso', 0.4]];
  if (b === 'spine04') return [['pelvis', 0.2], ['torso', 0.8]];
  if (/^(spine|breast|clavicle)/.test(b)) return [['torso', 1]];
  if (b === 'shoulder01') return [['torso', 0.6], [`uarm${j}`, 0.4]];
  if (/^upperarm/.test(b)) return [[`uarm${j}`, 1]];
  if (/^lowerarm/.test(b)) return [[`farm${j}`, 1]];
  if (/^(wrist|finger|metacarpal)/.test(b)) return [[`hand${j}`, 1]];
  if (/^upperleg/.test(b)) return [[`thigh${j}`, 1]];
  if (/^lowerleg/.test(b)) return [[`shin${j}`, 1]];
  if (/^(foot|toe)/.test(b)) return [[`foot${j}`, 1]];
  if (b === 'neck01') return [['torso', 0.5], ['neck', 0.5]];
  if (/^neck/.test(b)) return [['neck', 1]];
  return [['head', 1]];
}
const W = P.map(() => new Array<number>(NB).fill(0));
for (const [n, l] of Object.entries((JSON.parse(read('default_weights.mhw')) as { weights: Record<string, [number, number][]> }).weights)) for (const [b, k] of boneOf(n)) { const bi = BONES.indexOf(b); for (const [i, w] of l) W[i][bi] += w * k; }

// 体格の変形から、関節ごと動く分（身長や手足の長さの差）を引く。骨は全員同じ長さなので、残すと頭や髪がずれる
const JN: Record<string, string> = { neck: 'neck01', head: 'head' }; ['L', 'R'].forEach((s, j) => Object.assign(JN, { [`uarm${j}`]: `upperarm01.${s}`, [`farm${j}`]: `lowerarm01.${s}`, [`hand${j}`]: `wrist.${s}`, [`thigh${j}`]: `upperleg01.${s}`, [`shin${j}`]: `lowerleg01.${s}`, [`foot${j}`]: `foot.${s}` }));
for (const d of morphs) {
  const mv = Object.fromEntries(Object.entries(JN).map(([b, n]) => [b, jointRaw(n, 'head', d)])) as Record<string, V3>;
  mv.pelvis = [0, 1, 2].map((k) => (mv.thigh0[k] + mv.thigh1[k]) / 2) as V3; const top = mv.neck, wide = d.map((x) => [...x] as V3);
  P.forEach((p, i) => {
    const s = W[i].reduce((a, b) => a + b, 0) || 1, v = Math.min(1, Math.max(0, (p[1] - jointRaw('upperleg01.L')[1]) / (jointRaw('neck01')[1] - jointRaw('upperleg01.L')[1])));
    mv.torso = [0, 1, 2].map((k) => mv.pelvis[k] + (top[k] - mv.pelvis[k]) * v) as V3;
    BONES.forEach((b, j) => { for (let k = 0; k < 3; k++) wide[i][k] -= (W[i][j] / s) * mv[b][k]; });
  });
  wide.forEach((x, i) => { d[i] = x; });
}

// ───────── 頂点に全部の情報を持たせたメッシュ ─────────
interface V { /** もとの体の表面の向き */ b?: THREE.Vector3; p: THREE.Vector3; n: THREE.Vector3; w: number[]; m: THREE.Vector3[]; o: THREE.Vector3; r: number; sh: number; st: number }
interface M { v: V[]; t: number[][] }
const src: V[] = P.map((p, i) => { const s = W[i].reduce((a, b) => a + b, 0) || 1, q = new THREE.Vector3(...fit(p)); return { p: q, o: q, n: new THREE.Vector3(), w: W[i].map((x) => x / s), m: morphs.map((d) => new THREE.Vector3(...d[i]).multiplyScalar(SC)), r: 0, sh: 1, st: 0 }; });
const compact = (m: M): M => { const id = new Map<number, number>(), v: V[] = []; return { t: m.t.map((t) => t.map((i) => { let k = id.get(i); if (k === undefined) { k = v.length; id.set(i, k); v.push(m.v[i]); } return k; })), v }; };
const copy = (m: M): M => ({ t: m.t.map((t) => [...t]), v: m.v.map((v) => ({ ...v, p: v.p.clone(), n: v.n.clone(), b: v.n.clone() })) });
function normals(m: M): M { const a = new THREE.Vector3(), b = new THREE.Vector3(); for (const v of m.v) v.n.set(0, 0, 0); for (const [i, j, k] of m.t) { a.subVectors(m.v[j].p, m.v[i].p); b.subVectors(m.v[k].p, m.v[i].p); a.cross(b); for (const q of [i, j, k]) m.v[q].n.add(a); } for (const v of m.v) v.n.normalize(); return m; }
const lerpV = (a: V, b: V, t: number): V => ({ p: a.p.clone().lerp(b.p, t), o: a.o.clone().lerp(b.o, t), n: a.n.clone().lerp(b.n, t).normalize(), ...(a.b && b.b && { b: a.b.clone().lerp(b.b, t).normalize() }), w: a.w.map((x, i) => x + (b.w[i] - x) * t), m: a.m.map((x, i) => x.clone().lerp(b.m[i], t)), r: a.r, sh: a.sh, st: a.st });
/** f が正の側だけを残す。境目はまっすぐ切る */
function clip(m: M, f: (v: V) => number): M {
  const v = [...m.v], d = v.map(f), t: number[][] = [], cut = new Map<string, number>();
  const mid = (a: number, b: number) => { const k = a < b ? `${a},${b}` : `${b},${a}`; let i = cut.get(k); if (i === undefined) { i = v.length; v.push(lerpV(v[a], v[b], d[a] / (d[a] - d[b]))); cut.set(k, i); } return i; };
  for (const q of m.t) { const o: number[] = []; for (let i = 0; i < 3; i++) { const a = q[i], b = q[(i + 1) % 3]; if (d[a] >= 0) o.push(a); if (d[a] >= 0 !== d[b] >= 0) o.push(mid(a, b)); } for (let i = 2; i < o.length; i++) t.push([o[0], o[i - 1], o[i]]); }
  return compact({ v, t });
}
function smooth(m: M, n: number, k = 0.5): M {
  const nb = m.v.map(() => new Set<number>()), edge = new Map<string, number>();
  for (const t of m.t) for (let i = 0; i < 3; i++) { const a = t[i], b = t[(i + 1) % 3]; nb[a].add(b); nb[b].add(a); const e = a < b ? `${a},${b}` : `${b},${a}`; edge.set(e, (edge.get(e) ?? 0) + 1); }
  const rim = m.v.map(() => new Set<number>()); for (const [e, c] of edge) if (c === 1) { const [a, b] = e.split(',').map(Number); rim[a].add(b); rim[b].add(a); }
  for (; n > 0; n--) { const q = m.v.map((v, i) => { const l = rim[i].size ? rim[i] : nb[i], c = new THREE.Vector3(); for (const j of l) c.add(m.v[j].p); return v.p.clone().lerp(c.divideScalar(l.size), rim[i].size ? k * 0.5 : k); }); m.v.forEach((v, i) => v.p.copy(q[i])); }
  return normals(m);
}
/** ふちだけをなめらかにする */
function hem(m: M, n = 10): M {
  const c = new Map<string, number>(); for (const t of m.t) for (let i = 0; i < 3; i++) { const a = t[i], b = t[(i + 1) % 3], e = a < b ? `${a},${b}` : `${b},${a}`; c.set(e, (c.get(e) ?? 0) + 1); }
  const nb = new Map<number, number[]>(); for (const [e, k] of c) if (k === 1) { const [a, b] = e.split(',').map(Number); nb.set(a, [...(nb.get(a) ?? []), b]); nb.set(b, [...(nb.get(b) ?? []), a]); }
  for (; n > 0; n--) { const q = [...nb].map(([i, l]): [number, THREE.Vector3] => { const p = new THREE.Vector3(); for (const j of l) p.add(m.v[j].p); return [i, m.v[i].p.clone().lerp(p.divideScalar(l.length), 0.5)]; }); for (const [i, p] of q) m.v[i].p.copy(p); }
  // ふちのすぐ内側もならして、面がふちの外へ飛び出さないようにする
  const all = m.v.map(() => new Set<number>()); for (const t of m.t) for (let i = 0; i < 3; i++) { all[t[i]].add(t[(i + 1) % 3]); all[t[i]].add(t[(i + 2) % 3]); }
  let ring = new Set(nb.keys()); const near = new Set<number>(); for (let k = 0; k < 3; k++) { const nx = new Set<number>(); for (const i of ring) for (const j of all[i]) if (!nb.has(j)) { nx.add(j); near.add(j); } ring = nx; }
  for (let k = 0; k < 12; k++) for (const i of near) { const p = new THREE.Vector3(); for (const j of all[i]) p.add(m.v[j].p); m.v[i].p.lerp(p.divideScalar(all[i].size), 0.6); }
  return normals(m);
}
/** つながっている中でいちばん大きいかたまりだけを残す（口の奥の切れ端を捨てる） */
function biggest(m: M): M {
  const up = m.v.map((_, i) => i), root = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (const [a, b, c] of m.t) { up[root(a)] = root(b); up[root(b)] = root(c); }
  const n = new Map<number, number>(); for (const t of m.t) n.set(root(t[0]), (n.get(root(t[0])) ?? 0) + 1);
  const best = [...n].sort((a, b) => b[1] - a[1])[0][0]; console.log('かたまり', [...n.values()].sort((a, b) => b - a).join());
  return compact({ v: m.v, t: m.t.filter((t) => root(t[0]) === best) });
}
/** 体の表面から少なくとも d だけ外に出す */
const cover = (m: M, d: (v: V) => number) => { for (const v of m.v) { const k = d(v) - v.p.clone().sub(v.o).dot(v.b!); if (k > 0) v.p.addScaledVector(v.b!, k); } return normals(m); };
/** 骨の重みをなじませる。脇や股の布が折れにくくなる */
function soften(m: M, n: number): M {
  const nb = m.v.map(() => new Set<number>()); for (const t of m.t) for (let i = 0; i < 3; i++) { nb[t[i]].add(t[(i + 1) % 3]); nb[t[i]].add(t[(i + 2) % 3]); }
  for (; n > 0; n--) { const q = m.v.map((v, i) => v.w.map((x, b) => { let a = 0; for (const j of nb[i]) a += m.v[j].w[b]; return x * 0.4 + (a / nb[i].size) * 0.6; })); m.v.forEach((v, i) => { v.w = q[i]; }); }
  return m;
}
/** 首と頭の動きを胴に移す。襟と、その下の肌が離れないようにする */
const calm = (v: V, k: number) => { const w = [...v.w], t = BONES.indexOf('torso'); for (const b of ['neck', 'head']) { const i = BONES.indexOf(b), x = w[i] * k; w[i] -= x; w[t] += x; } v.w = w; };
const push = (m: M, f: (v: V) => number) => { for (const v of m.v) v.p.addScaledVector(v.n, f(v)); return m; };
const tag = (m: M, r: number, st = 0) => { for (const v of m.v) { v.r = r; v.st = st; } return m; };
/** 面の数を減らす。元の頂点をそのまま使うので、骨の重みや変形は崩れない */
await MeshoptSimplifier.ready;
function slim(m: M, target: number, err = 0.05, lock = false, keep?: (v: V) => boolean): M {
  const pos = new Float32Array(m.v.flatMap((v) => [v.p.x, v.p.y, v.p.z])), nor = new Float32Array(m.v.flatMap((v) => [v.n.x, v.n.y, v.n.z]));
  const [ix] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(m.t.flat()), pos, 3, nor, 3, [0.02, 0.02, 0.02], keep ? new Uint8Array(m.v.map((v) => +keep(v))) : null, Math.min(target, m.t.length) * 3, err, lock ? ['LockBorder'] : []) as [Uint32Array];
  const t: number[][] = []; for (let i = 0; i < ix.length; i += 3) t.push([ix[i], ix[i + 1], ix[i + 2]]);
  return compact({ v: m.v, t });
}
const share = (v: V, re: RegExp) => v.w.reduce((s, x, i) => s + (re.test(BONES[i]) ? x : 0), 0);
/** 手足のどこにあるか。0 が付け根、1 が次の関節 */
const along = (v: V, a: string, b: string) => { const d = at[b].clone().sub(at[a]); return v.o.clone().sub(at[a]).dot(d) / d.lengthSq(); };
const side = (v: V) => (v.o.x >= 0 ? 0 : 1);
const g = (x: number, s: number) => Math.exp(-(x * x) / (s * s));
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const all = normals(compact({ v: src, t: tris.body }));
const armT = (v: V) => (share(v, /arm|hand/) > 0.3 || (v.o.y > 1.05 && Math.abs(v.o.x) > Math.abs(at.uarm0.x) + 0.02) ? along(v, `uarm${side(v)}`, `farm${side(v)}`) : -1);
const legT = (v: V) => along(v, `thigh${side(v)}`, `shin${side(v)}`), shinT = (v: V) => along(v, `shin${side(v)}`, `foot${side(v)}`);
const isArm = (v: V) => armT(v) > 0.05;
const eyeC = new THREE.Vector3(); { const l = [...new Set(tris['helper-l-eye'].flat())]; for (const i of l) eyeC.add(src[i].p); eyeC.divideScalar(l.length); }
const mouthY = (J('oris01').y + J('oris05').y) / 2, noseZ = Math.max(...all.v.filter((v) => v.w[3] > 0.9).map((v) => v.p.z));
const parts: M[] = [];
const SLEEVE = 0.66, HEM = 0.845, SHORT = 0.63, NECK = at.neck.y;

// 肌：頭と首、腕、ひざまわり。服の下は少しだけ残す
const neckCut = (v: V) => v.o.y - (NECK - 0.035 - 0.25 * Math.max(0, v.o.z - root.z)) - 0.9 * Math.max(0, Math.abs(v.o.x) - 0.07);
const skull = clip(clip(copy(all), (v) => (isArm(v) ? -1 : 1) * 0.1 + 0), (v) => neckCut(v) + 0.012);
{ // 目と口のまわりは細かいまま残す
  const eyeD = (v: V) => Math.hypot(Math.abs(v.o.x) - eyeC.x, (v.o.y - eyeC.y) * 1.3), mouthD = (v: V) => Math.hypot(v.o.x / 2.2, v.o.y - mouthY);
  // 変形しても口が開かないよう、上下の唇を同じだけ動かす
  { const lip = skull.v.filter((v) => v.o.z > noseZ - 0.036 && Math.abs(v.o.x) < 0.03 && Math.abs(v.o.y - mouthY) < 0.02), near = lip.filter((v) => Math.abs(v.o.y - mouthY) < 0.005);
    const col = (v: V, a: number) => { let s = 0, y = 0, z = 0; for (const q of near) { const k = g(q.o.x - v.o.x, 0.005) * g(q.o.y - mouthY, 0.004); s += k; y += k * q.m[a].y; z += k * q.m[a].z; } return s > 1e-6 ? [y / s, z / s] : null; };
    for (let a = 0; a < NM; a++) { const w = lip.map((v) => { const c = col(v, a), k = g(Math.max(0, Math.abs(v.o.y - mouthY) - 0.003), 0.006); return c ? new THREE.Vector3(v.m[a].x, v.m[a].y + (c[0] - v.m[a].y) * k, v.m[a].z + (c[1] - v.m[a].z) * k * 0.6) : v.m[a]; }); lip.forEach((v, i) => { v.m = [...v.m]; v.m[a] = w[i]; }); } }
  // 口を閉じ、目の下のくぼみをならす
  for (const v of skull.v) if (v.o.z > noseZ - 0.05) { const d = v.o.y - mouthY; if (Math.abs(v.o.x) < 0.03 && Math.abs(d) < 0.02) v.p.y -= Math.sign(d) * Math.min(0.0016, Math.abs(d)) * g(d, 0.009) * g(v.o.x, 0.025); }
  { const nb = skull.v.map(() => new Set<number>()); for (const t of skull.t) for (let i = 0; i < 3; i++) { nb[t[i]].add(t[(i + 1) % 3]); nb[t[i]].add(t[(i + 2) % 3]); }
    const k = skull.v.map((v) => (v.o.y < eyeC.y - 0.006 && v.o.z > eyeC.z - 0.03 ? ss(0.012, 0.018, eyeD(v)) * ss(0.045, 0.03, eyeD(v)) : v.o.z > eyeC.z - 0.11 ? ss(-0.036, -0.046, v.o.y - mouthY) * ss(-0.1, -0.085, v.o.y - mouthY) * ss(0.055, 0.04, Math.abs(v.o.x)) : 0)); // 目の下と、あごの下
    for (let n = 0; n < 10; n++) { for (let a = 0; a < NM; a++) { const w = skull.v.map((v, i) => { if (!k[i] || v.o.y > mouthY) return v.m[a]; const c = new THREE.Vector3(); for (const j of nb[i]) c.add(skull.v[j].m[a]); return v.m[a].clone().lerp(c.divideScalar(nb[i].size), 0.6 * k[i]); }); skull.v.forEach((v, i) => { v.m = [...v.m]; v.m[a] = w[i]; }); }
      const q = skull.v.map((v, i) => { if (!k[i]) return v.p; const c = new THREE.Vector3(); for (const j of nb[i]) c.add(skull.v[j].p); return v.p.clone().lerp(c.divideScalar(nb[i].size), 0.5 * k[i]); }); skull.v.forEach((v, i) => v.p.copy(q[i])); }
    normals(skull); }
  // 見えない奥（目の裏・口の中）は先に取り除く
  const open = biggest(clip(clip(copy(skull), (v) => (eyeD(v) < 0.024 && v.o.z > eyeC.z - 0.07 ? v.o.z - eyeC.z - 0.002 : 0.1)), (v) => (mouthD(v) < 0.03 && Math.abs(v.o.x) < 0.035 && v.o.z > eyeC.z - 0.08 && v.o.y > mouthY - 0.018 ? v.o.z - noseZ + 0.044 : 0.1)));
  const keep = (v: V) => (eyeD(v) < 0.0155 && v.o.z > eyeC.z) || (mouthD(v) < 0.0095 && v.o.z > noseZ - 0.034), locked = open.t.filter((t) => t.every((i) => keep(open.v[i]))).length;
  const m = slim(open, locked + 2500, 0.02, false, keep); console.log('目と口', locked, '面');
  for (const v of m.v) if (mouthD(v) < 0.02 && v.o.z < noseZ - 0.036 && v.o.z > eyeC.z - 0.08) v.sh = 0.25; // 口の中は暗く
  parts.push(tag(m, R.head));
}
for (const j of [0, 1]) {
  const arm = clip(copy(all), (v) => (side(v) === j && (armT(v) > 0.3 || share(v, /farm|hand/) > 0.5) ? 1 : -1) * 0.1);
  const fore = clip(clip(arm, (v) => armT(v) - (SLEEVE - 0.12)), (v) => 1 - along(v, `farm${j}`, `hand${j}`)), hand = clip(clip(copy(all), (v) => (side(v) === j && share(v, /farm|hand/) > 0.4 ? 0.1 : -0.1)), (v) => along(v, `farm${j}`, `hand${j}`) - 1);
  // 指を軽くそろえて曲げる
  { const b = BONES.indexOf(`hand${j}`), bm = inv[b].clone().invert(); for (const v of hand.v) { const q = v.p.clone().applyMatrix4(inv[b]), t = ss(0.05, 0.17, -q.y); q.z *= 1 - 0.38 * t; q.x += (j ? 1 : -1) * 0.05 * t * t; q.y *= 1 - 0.14 * t; v.p.copy(q.applyMatrix4(bm)); } }
  parts.push(tag(slim((normals(fore), push(fore, (v) => -0.01 * ss(SLEEVE, SLEEVE - 0.06, armT(v)))), 130), R.arm), tag(slim(normals(hand), 230), R.hand));
  const leg = clip(clip(clip(copy(all), (v) => (side(v) === j && share(v, /thigh|shin/) > 0.5 && v.o.y < 0.8 ? 0.1 : -0.1)), (v) => legT(v) - (SHORT - 0.16)), (v) => 0.17 - shinT(v));
  normals(leg); for (const v of leg.v) v.p.addScaledVector(v.n, -0.014 * ss(SHORT, SHORT - 0.06, legT(v)));
  parts.push(tag(slim(leg, 130), R.skin));
  // 靴下
  const sock = clip(clip(clip(copy(all), (v) => (side(v) === j && share(v, /shin|foot|thigh/) > 0.5 && v.o.y < 0.6 ? 0.1 : -0.1)), (v) => shinT(v) - 0.13), (v) => 0.985 - shinT(v));
  parts.push(tag(slim(push(smooth(sock, 3), (v) => 0.006 + 0.004 * g(shinT(v) - 0.15, 0.03)), 130), R.sock));
}
for (const v of parts[0].v) { calm(v, ss(0.07, 0.03, neckCut(v))); v.p.addScaledVector(v.n, -0.036 * ss(0.036, -0.012, neckCut(v))); } // 襟の内側へ少し沈める
// シャツ：体の表面をなめらかにして、布のゆとりだけ外へふくらませる
{
  let m = clip(clip(copy(all), (v) => v.o.y - HEM), (v) => -neckCut(v) + 0.012);
  m = clip(m, (v) => (isArm(v) ? SLEEVE - armT(v) : 0.1));
  m = push(smooth(m, 14), (v) => { const a = armT(v); return a > 0.05 ? 0.011 + 0.017 * ss(0.15, SLEEVE, a) : 0.013 + 0.01 * ss(-0.03, 0.01, neckCut(v)) + 0.012 * g(v.o.y - 1.08, 0.12) + 0.004 * ss(0.95, HEM, v.o.y); });
  for (const v of m.v) if (armT(v) < 0.05 && v.p.z > 0.02) { const lim = 0.118 + 0.06 * ss(1.1, 0.98, v.p.y) - 0.022 * ss(1.24, 1.38, v.p.y) - 0.35 * v.p.x * v.p.x / 0.16 - 0.006 * g(v.p.y - 1.0, 0.07); v.p.z = Math.min(v.p.z, lim + 0.25 * Math.max(0, v.p.z - lim)); } // 胸の丸みを抑え、布が平らに落ちるようにする
  for (const v of m.v) if (armT(v) < 0.05 && v.o.y < 1.3) v.p.z += Math.sin(v.p.x * 42 + v.p.y * 24) * 0.003; // 布のしわ
  soften(cover(hem(m), (v) => (armT(v) > 0.05 ? 0.008 : 0.009 + 0.006 * ss(0.95, 0.9, v.o.y) + 0.004 * ss(-0.03, 0, neckCut(v)))), 14); for (const v of m.v) calm(v, 1); for (const v of m.v) { const a = armT(v); v.r = a > 0.02 ? R.sleeve : R.shirt; v.sh = (a > SLEEVE - 0.04 ? 0.88 : 1) * (-neckCut(v) < 0.006 ? 0.8 : 1); }
  // 襟の厚み。ふちから内側へ折り返して、首とのすき間をふさぐ
  const c = new Map<string, [number, number]>(); for (const t of m.t) for (let i = 0; i < 3; i++) { const a = t[i], b = t[(i + 1) % 3], k = a < b ? `${a},${b}` : `${b},${a}`; c.has(k) ? c.delete(k) : c.set(k, [a, b]); }
  const rim = [...c.values()].filter(([a]) => !isArm(m.v[a]) && m.v[a].o.y > 1.25), lip = new Map<number, number>(), lm: M = { v: [], t: [] };
  const mid = new THREE.Vector3(); for (const [a] of rim) mid.add(m.v[a].p); mid.divideScalar(rim.length);
  const add = (i: number) => { let k = lip.get(i); if (k === undefined) { k = lm.v.length; lip.set(i, k); const v = m.v[i], d = mid.clone().sub(v.p).setY(0).normalize(); for (const [r, y] of [[0, 0], [0.005, 0.003], [0.022, -0.012]]) lm.v.push({ ...v, p: v.p.clone().addScaledVector(d, r).add(new THREE.Vector3(0, y, 0)), n: new THREE.Vector3(), r: R.shirt, sh: 0.72 }); } return k; };
  for (const [a, b] of rim) { const i = add(a), j = add(b); for (let q = 0; q < 2; q++) lm.t.push([j + q, i + q, i + q + 1], [j + q, i + q + 1, j + q + 1]); }
  console.log('襟', rim.length); parts.push(slim(m, 620, 0.02, true), slim(normals(lm), 100, 0.2));
}
// パンツ：すそへ向かって広がる
{
  let m = clip(clip(copy(all), (v) => HEM + 0.035 - v.o.y), (v) => (share(v, /arm|hand/) > 0.1 ? -1 : SHORT - legT(v)));
  m = push(smooth(m, 16), (v) => 0.002 + 0.036 * ss(-0.05, SHORT, legT(v)));
  soften(cover(hem(m), () => 0.004), 8); for (const v of m.v) v.p.addScaledVector(v.n, -0.022 * ss(HEM - 0.008, HEM + 0.02, v.o.y)); normals(m); for (const v of m.v) v.sh = legT(v) > SHORT - 0.05 ? 0.9 : 1;
  parts.push(tag(slim(m, 440, 0.05, true), R.shorts));
}
// 目
for (const n of ['helper-l-eye', 'helper-r-eye']) parts.push(tag(slim(normals(compact({ v: src, t: tris[n] })), 70), R.eye));
// 髪：頭の表面をふくらませて作る。0 短め・1 前髪を上げる・2 長め・3 巻き毛・4 後ろで結ぶ・5 中央だけ高い
const top = Math.max(...all.v.map((v) => v.p.y)), hc = new THREE.Vector3(0, eyeC.y + 0.045, at.head.z + 0.01);
const HAIR: { front: number; ear: number; back: number; thick: (y: number, a: number, x: number) => number }[] = [
  { front: 0.068, ear: 0.012, back: -0.05, thick: (y) => 0.007 + 0.008 * y },
  { front: 0.07, ear: 0.02, back: -0.045, thick: (y, a) => 0.009 + 0.01 * y + 0.013 * g(a, 1.0) * y },
  { front: 0.052, ear: -0.045, back: -0.1, thick: (y) => 0.015 + 0.008 * y },
  { front: 0.066, ear: 0.004, back: -0.06, thick: (y) => 0.02 + 0.014 * y },
  { front: 0.074, ear: 0.016, back: -0.07, thick: (y) => 0.006 + 0.003 * y },
  { front: 0.07, ear: 0.05, back: -0.02, thick: (y, _a, x) => 0.003 + 0.022 * g(x, 0.04) * y },
  { front: 0.07, ear: 0.056, back: 0.02, thick: (y, a) => 0.006 + 0.014 * y + 0.006 * g(a, 1.2) * y }, // 6 刈り上げ
  { front: 0.06, ear: -0.005, back: -0.055, thick: (y) => 0.036 + 0.02 * y }, // 7 大きな巻き毛
  { front: 0.068, ear: -0.03, back: -0.1, thick: (y) => 0.013 + 0.006 * y }, // 8 編み込み
  { front: 0.064, ear: 0.014, back: -0.05, thick: (y, a, x) => 0.008 + 0.01 * y + 0.016 * ss(-0.05, 0.05, x) * g(a, 1.4) * y }, // 9 横分け
  { front: 0.092, ear: 0.014, back: -0.05, thick: (y) => 0.005 + 0.003 * y }, // 10 後退した生え際
  { front: 0.06, ear: 0.0, back: -0.07, thick: (y) => 0.01 + 0.008 * y }, // 11 前髪を下ろす
  { front: 0.064, ear: -0.04, back: -0.09, thick: (y) => 0.02 + 0.012 * y }, // 12 長い巻き毛
];
const CURL = (k: number) => k === 3 || k === 7 || k === 12;
const wide = (y: number, z: number) => Math.max(...all.v.filter((v) => Math.abs(v.o.y - eyeC.y - y) < 0.008 && Math.abs(v.o.z - hc.z - z) < 0.015).map((v) => Math.abs(v.o.x)));
const earX = 0.071;
console.log('頭の横幅', [-0.04, -0.02, 0, 0.02, 0.04, 0.06].map((y) => [-0.07, -0.05, -0.03, -0.01, 0.01].map((z) => wide(y, z).toFixed(3)).join(' ')).join(' | '));
HAIR.forEach((s, k) => {
  const A = (v: V) => Math.abs(Math.atan2(v.o.x, v.o.z - hc.z));
  const line = (v: V) => { const a = A(v) / Math.PI; return a < 0.27 ? s.front - 0.012 * (a / 0.27) ** 2 : a < 0.45 ? s.front - 0.012 + (s.ear - s.front + 0.012) * ss(0.27, 0.42, a) : s.ear + (s.back - s.ear) * ss(0.45, 0.72, a); };
  const h = (v: V) => v.o.y - eyeC.y - line(v), far = (v: V) => Math.hypot(v.o.x, (v.o.z - hc.z) * (v.o.z > hc.z ? 0.8 : 0.35));
  let m = clip(clip(copy(all), (v) => (v.o.y > at.head.y - 0.1 && share(v, /head|neck/) > 0.5 ? 0.1 : -0.1)), h);
  m = clip(m, (v) => (far(v) < earX + 0.02 * ss(0.03, 0.05, v.o.y - eyeC.y) ? 0.1 : -0.1)); // 耳をよける（耳の裏も髪にしない）
  m = smooth(m, 4);
  push(m, (v) => { const e = ss(-0.002, 0.03, h(v)), y = ss(0, 0.11, v.o.y - eyeC.y), a = Math.atan2(v.o.x, v.o.z - hc.z), b = CURL(k) ? 0.007 : k === 8 ? 0.004 : 0.0025; return 0.002 + e * (k === 2 || k === 8 || k === 11 || CURL(k) ? 1 : 1 - 0.85 * ss(0.03, -0.005, v.o.y - eyeC.y) * g(Math.abs(a) - 1.5, 0.6)) * (s.thick(y, a, v.o.x) + b * Math.sin(v.o.x * (k === 3 ? 210 : 130) + v.o.y * 60) * Math.sin(v.o.z * (k === 3 ? 230 : 90) + v.o.y * 140)); });
  if (!CURL(k)) smooth(m, 4); for (const v of m.v) { const l = top + (k === 7 ? 0.04 : k === 3 ? 0.02 : k === 5 || k === 6 ? 0.016 : 0.006); if (v.p.y > l) v.p.y = l + (v.p.y - l) * 0.45; }
  cover(hem(m, 6), (v) => 0.005 + 0.004 * ss(0, 0.02, h(v))); for (const v of m.v) v.sh = 0.86 + 0.2 * ss(0, 0.12, v.o.y - eyeC.y) + 0.07 * Math.sin(v.o.x * 260 + v.o.y * 40);
  parts.push(tag(slim(m, CURL(k) ? 420 : 320, 0.02), R.hair, k + 1));
  if (k === 4) { const b = new THREE.IcosahedronGeometry(0.034, 1), q = b.attributes.position, ref = m.v.reduce((a, b) => (b.p.z < a.p.z ? b : a)), bv: V[] = []; for (let i = 0; i < q.count; i++) { const n = new THREE.Vector3().fromBufferAttribute(q, i), p = n.clone().multiplyScalar(1).add(new THREE.Vector3(0, eyeC.y + 0.055, hc.z - 0.118)); bv.push({ ...ref, p, o: p, n: n.clone().normalize(), w: BONES.map((x) => +(x === 'head')), m: ref.m, sh: 0.95 }); } parts.push(tag({ v: bv, t: Array.from({ length: q.count / 3 }, (_, i) => [i * 3, i * 3 + 1, i * 3 + 2]) }, R.hair, k + 1)); }
});
// 靴：足の形を包む。つま先をまとめるため、なめらかにしてからふくらませる
for (const j of [0, 1]) {
  const at0 = at[`foot${j}`], src0 = push(smooth(clip(clip(copy(all), (v) => (side(v) === j && share(v, /shin|foot/) > 0.5 ? 0.1 : -0.1)), (v) => at0.y + 0.012 - v.o.y), 6), () => 0.009).v;
  const wrap = (l: V[], n: number) => { // 点の集まりを包む形
    const g = new ConvexGeometry(l.map((v) => v.p)), q = g.attributes.position, id = new Map<string, number>(), m: M = { v: [], t: [] };
    for (let i = 0; i < q.count; i += 3) m.t.push([0, 1, 2].map((k) => { const p = new THREE.Vector3().fromBufferAttribute(q, i + k), key = p.toArray().map((x) => x.toFixed(5)).join(); let o = id.get(key); if (o === undefined) { o = m.v.length; id.set(key, o); const near = l.reduce((a, b) => (b.p.distanceToSquared(p) < a.p.distanceToSquared(p) ? b : a)); m.v.push({ ...near, p, n: new THREE.Vector3(), w: BONES.map((b) => +(b === `foot${j}`)) }); } return o; }));
    normals(m); for (const v of m.v) { v.p.y = Math.max(v.p.y, 0.006); v.r = v.p.y < 0.0125 ? R.sole : R.boot; v.sh = v.p.y > at0.y ? 0.85 : 1; }
    return slim(m, n, 0.03);
  };
  parts.push(wrap(src0.filter((v) => v.p.y < 0.05), 100), wrap(src0.filter((v) => v.p.z < at0.z + 0.088), 90));
}

// 遠くや影で使う粗い形。同じ頂点から面だけを減らす
const rough = parts.map((m) => { const id = new Map(m.v.map((v, i) => [v, i])), q = slim(m, m.v[0].r === R.head ? 1000 : m.v[0].r === R.hair ? 130 : m.v[0].r === R.eye ? 40 : Math.round(m.t.length * 0.55), 0.2); return q.t.map((t) => t.map((i) => id.get(q.v[i])!)); });

// ───────── 書き出し ─────────
const V = parts.flatMap((m) => m.v), T: number[] = []; { let o = 0; for (const m of parts) { for (const t of m.t) T.push(...t.map((i) => i + o)); o += m.v.length; } }
const fine = T.length / 3; { let o = 0; parts.forEach((m, k) => { for (const t of rough[k]) T.push(...t.map((i) => i + o)); o += m.v.length; }); }
console.log('粗い形', T.length / 3 - fine, '面');
const n = V.length, ms = morphs.map((_, k) => Math.max(...V.map((v) => Math.max(Math.abs(v.m[k].x), Math.abs(v.m[k].y), Math.abs(v.m[k].z)))));
const buf = Buffer.alloc(n * (6 + 3 + 4 + 4 + 3 + 3 * NM) + T.length * 2); let o = 0;
for (const v of V) for (const x of [v.p.x, v.p.y - 1, v.p.z]) { buf.writeInt16LE(Math.round(x * 32000), o); o += 2; }
for (const v of V) for (const x of [v.n.x, v.n.y, v.n.z]) buf.writeInt8(Math.round(x * 127), o++);
const top4 = V.map((v) => { const l = v.w.map((w, i) => [w, i]).sort((a, b) => b[0] - a[0]).slice(0, 4), s = l.reduce((a, b) => a + b[0], 0); const q = l.map(([w, i]) => [Math.round((w / s) * 255), i]); q[0][0] += 255 - q.reduce((a, b) => a + b[0], 0); return q; }); // 合計をちょうど255に。ずれると、原点から遠い選手ほど形が崩れる
for (const l of top4) for (const [, i] of l) buf.writeUInt8(i, o++);
for (const l of top4) for (const [w] of l) buf.writeUInt8(w, o++);
for (const v of V) { buf.writeUInt8(v.r, o++); buf.writeUInt8(Math.min(255, Math.round(v.sh * 200)), o++); buf.writeUInt8(v.st, o++); }
for (let k = 0; k < NM; k++) for (const v of V) for (const x of [v.m[k].x, v.m[k].y, v.m[k].z]) buf.writeInt8(Math.round((x / ms[k]) * 127), o++);
for (const i of T) { buf.writeUInt16LE(i, o); o += 2; }
const r5 = (x: number) => +x.toFixed(5);
writeFileSync(new URL('../src/render/human.data.ts', import.meta.url), `/** MakeHuman の人体データ（CC0 1.0）から scripts/make-body.ts で作ったもの。手で直さない */
export const HUMAN = { n: ${n}, tris: ${T.length / 3}, fine: ${fine}, styles: ${HAIR.length}, bones: ${JSON.stringify(BONES)}, at: ${JSON.stringify(Object.fromEntries(BONES.map((b) => [b, at[b].toArray().map(r5)])))}, inv: ${JSON.stringify(inv.map((m) => m.elements.map(r5)))}, morph: ${JSON.stringify(ms.map(r5))}, eye: ${JSON.stringify(eyeC.toArray().map(r5))}, mouth: ${JSON.stringify([r5(J('oris01').y), r5(J('oris05').y), r5(Math.abs(J('oris03.L', 'tail').x))])}, brow: ${r5(J('oculi01.L', 'tail').y)}, nose: ${JSON.stringify((() => { const l = all.v.filter((v) => Math.abs(v.p.x) < 0.01 && v.p.y > eyeC.y - 0.06 && v.p.y < eyeC.y).sort((a, b) => b.p.z - a.p.z)[0].p; return [r5(l.y), r5(l.z)]; })())}, chin: ${r5(Math.min(...all.v.filter((v) => v.p.z > at.head.z + 0.05 && v.w[3] > 0.9).map((v) => v.p.y)))}, top: ${r5(top)},
  data: '${buf.toString('base64')}' };
`);
console.log('頂点', n, '面', T.length / 3, 'バイト', buf.length, parts.map((p) => `${p.v[0].r}:${p.t.length}`).join(' '));
console.log(Object.fromEntries(Object.entries(at).map(([k, v]) => [k, v.toArray().map((x) => +x.toFixed(3)).join()])), '目', eyeC.toArray().map((x) => +x.toFixed(3)), '頭頂', top.toFixed(3));

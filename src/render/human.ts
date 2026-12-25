import * as THREE from 'three';
import type { Look } from '../sim/types.ts';
import { hair } from './hair.ts';
import { HUMAN } from './human.data.ts';

/** 部位の番号。scripts/make-body.ts と合わせる */
export const REGION = { skin: 0, shirt: 1, sleeve: 2, shorts: 3, sock: 4, boot: 5, sole: 6, hair: 7, eye: 8, head: 9, hand: 10, arm: 11 } as const;
const NB = HUMAN.bones.length;
/** 1人分のデータを並べた絵の、横の位置。骨は1本につき3つ */
export const HW = { color: NB * 3, morph: NB * 3 + 12, sub: NB * 3 + 14, face: NB * 3 + 15, width: NB * 3 + 16 };
const [EX, EY, EZ] = HUMAN.eye, FACE_Y = HUMAN.chin - 0.025, FACE_H = 0.24, FACE_A = 1.9, FACE_Z = EZ - 0.075;

function geometry(n: number) {
  const s = atob(HUMAN.data), u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  const v = HUMAN.n, d = new DataView(u8.buffer), g = new THREE.InstancedBufferGeometry(); let o = 0;
  const pos = new Float32Array(v * 3); for (let i = 0; i < v * 3; i++, o += 2) pos[i] = d.getInt16(o, true) / 32000 + (i % 3 === 1 ? 1 : 0);
  const i8 = (k: number) => { const a = new Int8Array(v * 4); for (let i = 0; i < v; i++) for (let j = 0; j < k; j++) a[i * 4 + j] = d.getInt8(o++); return a; };
  const u = (k: number) => { const a = new Uint8Array(v * 4); for (let i = 0; i < v; i++) for (let j = 0; j < k; j++) a[i * 4 + j] = u8[o++]; return a; };
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(i8(3), 4, true));
  g.setAttribute('bi', new THREE.BufferAttribute(u(4), 4)); g.setAttribute('bw', new THREE.BufferAttribute(u(4), 4, true));
  g.setAttribute('info', new THREE.BufferAttribute(u(3), 4));
  for (let k = 0; k < HUMAN.morph.length; k++) g.setAttribute(`mo${k}`, new THREE.BufferAttribute(i8(3), 4, true));
  const ix = new Uint16Array(HUMAN.tris * 3); for (let i = 0; i < ix.length; i++, o += 2) ix[i] = d.getUint16(o, true);
  g.setIndex(new THREE.BufferAttribute(ix, 1)); g.instanceCount = n;
  return g;
}

const M = HUMAN.morph.map((x) => x.toFixed(5)), f = (x: number) => x.toFixed(5);
const VERT = `
uniform highp sampler2D who; attribute vec4 bi, bw, info, ${HUMAN.morph.map((_, k) => `mo${k}`).join(', ')};
vec4 who_(int x) { return texelFetch(who, ivec2(x, gl_InstanceID), 0); }
mat4 bone_(float b) { int k = int(b + 0.5) * 3; vec4 a = who_(k), c = who_(k + 1), e = who_(k + 2); return mat4(a.x, c.x, e.x, 0.0, a.y, c.y, e.y, 0.0, a.z, c.z, e.z, 0.0, a.w, c.w, e.w, 1.0); }
mat4 skin_() { return bone_(bi.x) * (1.0 - bw.y - bw.z - bw.w) + bone_(bi.y) * bw.y + bone_(bi.z) * bw.z + bone_(bi.w) * bw.w; } // 合計を必ず1にする
vec3 shape_(vec3 p) { vec4 a = who_(${HW.morph}), b = who_(${HW.morph + 1}), c = who_(${HW.face});
  return p + mo0.xyz * a.x * ${M[0]} + mo1.xyz * a.y * ${M[1]} + mo2.xyz * a.z * ${M[2]} + mo3.xyz * a.w * ${M[3]} + mo4.xyz * b.x * ${M[4]} + mo5.xyz * who_(${HW.sub}).w * ${M[5]} + mo6.xyz * c.x * ${M[6]} + mo7.xyz * c.y * ${M[7]} + mo8.xyz * c.z * ${M[8]}; }
`;
/** 全員をまとめて1回で描く人体。骨・色・体格は、小さなデータの絵に入れて渡す */
export function human(n: number, face: THREE.Texture, nums: THREE.Texture, fx: number, fy: number) {
  const arr = new Float32Array(HW.width * n * 4), data = new THREE.DataTexture(arr, HW.width, n, THREE.RGBAFormat, THREE.FloatType);
  data.needsUpdate = true;
  const uni = { who: { value: data }, face: { value: face }, nums: { value: nums }, under: { value: 0.62 } }, mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  const skinned = (s: THREE.WebGLProgramParametersWithUniforms, vary: string, body: string) => {
    Object.assign(s.uniforms, uni);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT}${vary}`)
      .replace('#include <beginnormal_vertex>', 'mat4 sk = skin_(); vec3 objectNormal = mat3(sk) * normal;')
      .replace('#include <begin_vertex>', `${vary ? '' : 'mat4 sk = skin_();'}vec3 transformed = (sk * vec4(shape_(position), 1.0)).xyz; if (info.z > 0.5 && abs(info.z - who_(${HW.morph + 1}).y) > 0.5) transformed = vec3(0.0, -60.0, 0.0); /* 選んでいない髪型は隠す */${body}`);
  };
  mat.onBeforeCompile = (s) => {
    skinned(s, 'varying vec3 vAt, vN; varying vec2 vInfo; flat varying int vId;', 'vAt = position; vN = normal; vInfo = info.xy; vId = gl_InstanceID;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
uniform highp sampler2D who; uniform sampler2D face, nums; uniform float under; float gloss; varying vec3 vAt, vN; varying vec2 vInfo; flat varying int vId;
vec4 who_(int x) { return texelFetch(who, ivec2(x, vId), 0); }
float band(float x, float w) { float a = abs(fract(x / (w * 2.0)) - 0.5) * w * 2.0 - w * 0.5, k = max(fwidth(x), 0.0005); return mix(smoothstep(-k, k, a), 0.5, smoothstep(w * 0.5, w * 1.5, k)); }`)
      .replace('#include <color_fragment>', `
{ int r = int(vInfo.x + 0.5); vec3 c = who_(${HW.color} + r).rgb; vec4 b = who_(${HW.morph + 1}); int pt = int(b.z + 0.5);
  vec2 fc = vec2(float(vId % ${fx}), float(${fy - 1} - vId / ${fx}));
  if (r == ${REGION.head}) {
    vec2 q = vec2(atan(vAt.x, vAt.z - ${f(FACE_Z)}) / ${f(FACE_A * 2)} + 0.5, (vAt.y - ${f(FACE_Y)}) / ${f(FACE_H)});
    float gr = min(length(dFdx(vViewPosition)) + length(dFdy(vViewPosition)), max(abs(vViewPosition.z), 0.1) * 0.01) * 0.6 / ${f(FACE_H)}; // 輪郭のふちで絵がにじまないよう、細かさは距離で抑える
    vec4 t = textureGrad(face, (fc + clamp(q, 0.004, 0.996)) / vec2(${fx}.0, ${fy}.0), vec2(gr / ${fx}.0, 0.0), vec2(0.0, gr / ${fy}.0));
    c = mix(c, t.rgb, smoothstep(0.0, 0.05, q.y) * max(smoothstep(${f(HUMAN.chin + 0.004)}, ${f(HUMAN.chin + 0.016)}, vAt.y), smoothstep(${f(EZ - 0.062)}, ${f(EZ - 0.035)}, vAt.z))); // あごの下と首は肌の色へなじませる
  } else if (r == ${REGION.eye}) {
    vec2 q = vec2(abs(vAt.x) - ${f(EX)}, vAt.y - ${f(EY)}); float d = length(q), ic = who_(${HW.face}).w; // ひとみ
    vec3 iris = ic > 1.5 ? vec3(0.16, 0.2, 0.09) : ic > 0.5 ? vec3(0.12, 0.24, 0.38) : vec3(0.13, 0.055, 0.022); iris *= 0.75 + 0.5 * smoothstep(0.001, -0.004, q.y) + 0.2 * sin(atan(q.y, q.x) * 17.0);
    c = mix(c * vec3(1.0, 0.95, 0.92), iris, 1.0 - smoothstep(0.0055, 0.0061, d)); c = mix(c, vec3(0.01), smoothstep(0.0046, 0.0056, d) * (1.0 - smoothstep(0.0058, 0.0066, d)) * 0.8); c = mix(c, vec3(0.004), 1.0 - smoothstep(0.0021, 0.0027, d));
    c *= mix(0.42, 0.92, smoothstep(0.0075, 0.0005, q.y)); c = mix(c, vec3(1.5), 1.0 - smoothstep(0.0007, 0.0014, length(vec2(vAt.x - sign(vAt.x) * ${f(EX)} + 0.0022, q.y - 0.0024)))); // まぶたの影と、瞳の光
  } else if (r == ${REGION.shirt} || r == ${REGION.sleeve}) {
    vec3 sub = who_(${HW.sub}).rgb; bool ar = r == ${REGION.sleeve}; float m = 0.0;
    float al = dot(vec2(abs(vAt.x) - ${f(HUMAN.at.uarm0[0])}, vAt.y - ${f(HUMAN.at.uarm0[1])}), vec2(0.655, -0.756));
    float sx = band(ar ? vAt.z : vAt.x, ar ? 0.04 : 0.058), sy = band(ar ? al : vAt.y, 0.058);
    if (pt == 1) m = sx; else if (pt == 2) m = sy; else if (pt == 3) m = sx + sy - 2.0 * sx * sy; else if (pt == 4) m = smoothstep(-0.001, 0.001, vAt.x);
    else if (pt == 5 && !ar) m = 1.0 - smoothstep(-0.004, 0.004, abs(vAt.x * sign(vN.z) * 1.2 + vAt.y - 1.16) - 0.05);
    c = mix(c, sub, m);
    if (b.w > 0.5 && !ar) { bool bk = vN.z < 0.0; vec2 q = bk ? vec2(-vAt.x, vAt.y - 1.17) / 0.27 : vec2(vAt.x, vAt.y - 1.2) / 0.15; q += 0.5;
      if (q.x > 0.02 && q.x < 0.98 && q.y > 0.02 && q.y < 0.98) { vec4 t = textureLod(nums, (vec2(float(vId % 8), float(3 - vId / 8)) + q) / vec2(8.0, 4.0), max(0.0, log2(fwidth(vAt.y) * 128.0 / (bk ? 0.27 : 0.15)))); c = mix(c, t.rgb, t.a); } }
  }
  if (r == ${REGION.head} && !gl_FrontFacing) c *= 0.18; // 唇やまぶたの裏側
  float sh = vInfo.y / 200.0; gloss = r == ${REGION.head} ? 1.0 : (r == ${REGION.skin} || r == ${REGION.arm}) && who_(${HW.morph}).a > -9.0 ? 0.6 : 0.0; if (r == ${REGION.hair}) sh *= under;
  if (r == ${REGION.hair}) { // 毛の流れ。遠くではちらつかないように消える
    if (under > 0.9) { float w = atan(vAt.x, vAt.z - ${f(HUMAN.at.head[2] - 0.02)}) * 26.0, k = 1.0 - smoothstep(0.15, 0.7, fwidth(w)), y = vAt.y * 60.0;
    if ((b.y > 3.5 && b.y < 4.5) || (b.y > 7.5 && b.y < 8.5)) c *= 1.0 + 0.55 * k * sin(vAt.x * 420.0 + sin(y * 5.0) * 1.5) * sin(vAt.y * 400.0 + vAt.z * 380.0); // 巻き毛
    else if (b.y > 8.5 && b.y < 9.5) c = mix(c, vec3(0.2, 0.12, 0.08), 0.75 * (1.0 - smoothstep(0.1, 0.5, fwidth(w))) * smoothstep(0.55, 0.95, sin(w * 1.4))); // 編み込みのすじ
    else c *= 1.0 + k * (0.3 * sin(w * 2.0 + sin(y) * 0.8) + 0.22 * sin(w * 5.3 + sin(y * 1.7)));
    }
    c += vec3(0.02, 0.018, 0.016) * smoothstep(0.2, 1.0, vN.y);
  }
  diffuseColor.rgb = c * sh; }`).replace('#include <opaque_fragment>', `
#if NUM_DIR_LIGHTS > 0
if (gloss > 0.0) { vec3 L = directionalLights[0].direction, E = normalize(vViewPosition), H = normalize(L + E); float nl = dot(normal, L);
  outgoingLight += directionalLights[0].color * (pow(max(dot(normal, H), 0.0), 22.0) * 0.03 * gloss * max(nl, 0.0) + diffuseColor.rgb * vec3(0.16, 0.045, 0.02) * smoothstep(-0.35, 0.05, nl) * smoothstep(0.45, 0.05, nl) * 0.35); } // 肌のつやと、陰の境目の赤み
#endif
#include <opaque_fragment>`);
  };
  depth.onBeforeCompile = (s) => skinned(s, '', '');
  const mesh = new THREE.Mesh(geometry(n), mat); mesh.customDepthMaterial = depth; mesh.castShadow = true; mesh.frustumCulled = false; mesh.name = 'players';
  const locks = hair(mesh.geometry, n, data, HW, HUMAN.bones.indexOf('head')); mesh.add(locks);
  // 影は粗い形で描く。画質「軽い」では本体も粗い形にする
  const range = (rough: boolean) => (rough ? mesh.geometry.setDrawRange(HUMAN.fine * 3, (HUMAN.tris - HUMAN.fine) * 3) : mesh.geometry.setDrawRange(0, HUMAN.fine * 3));
  let light = false; range(false); mesh.onBeforeShadow = () => { range(true); }; mesh.onAfterShadow = () => { range(light); };
  const at = Object.fromEntries(HUMAN.bones.map((b) => [b, new THREE.Vector3(...((HUMAN.at as unknown as Record<string, number[]>)[b] as [number, number, number]))])), idx = new Map(HUMAN.bones.map((b, i) => [b, i])), inv = HUMAN.inv.map((e) => new THREE.Matrix4().fromArray(e)), X = new THREE.Matrix4();
  return {
    mesh, data, at,
    rough(on: boolean) { light = on; range(on); locks.visible = !on; uni.under.value = on ? 1 : 0.62; },
    put(i: number, x: number, a: number, b: number, c: number, d: number) { const o = (i * HW.width + x) * 4; arr[o] = a; arr[o + 1] = b; arr[o + 2] = c; arr[o + 3] = d; data.needsUpdate = true; },
    bone(i: number, name: string, m: THREE.Matrix4) { const k = idx.get(name)!, e = X.multiplyMatrices(m, inv[k]).elements, o = (i * HW.width + k * 3) * 4; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) arr[o + r * 4 + c] = e[c * 4 + r]; },
    /** 骨を動かさず、作った時の姿勢で立たせる */
    rest(i: number) { const o = i * HW.width * 4; for (let k = 0; k < NB; k++) for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) arr[o + (k * 3 + r) * 4 + c] = +(r === c); data.needsUpdate = true; },
    hide(i: number) { const o = i * HW.width * 4; arr.fill(0, o, o + NB * 12); },
  };
}

/** ふちがぼけた丸。色ごとに1度だけ作る */
const dots = new Map<string, HTMLCanvasElement>();
function dot(col: string) {
  let c = dots.get(col); if (c) return c;
  if (dots.size > 400) dots.clear();
  c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d')!, k = g.createRadialGradient(16, 16, 0, 16, 16, 16); k.addColorStop(0, col); k.addColorStop(1, `${col}00`); g.fillStyle = k; g.fillRect(0, 0, 32, 32); dots.set(col, c); return c;
}

/** 顔の色づけを1人分描く。目鼻の凹凸は形にあるので、ここでは色だけ（肌のむら・まゆ・唇・ひげ・生え際） */
export function paintFace(g: CanvasRenderingContext2D, x: number, y: number, s: number, skin: string, hairCol: string, seed: number, look: Look) {
  let n = seed >>> 0; const rnd = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; }, wob = (a: number) => (rnd() * 2 - 1) * a;
  const Z = 0.075; // 顔の表面までのおよその半径
  /** 正面から見た位置（m）を絵の上へ */
  const px = (a: number) => x + (Math.atan2(a, Z * (1 - Math.min(0.35, (a / 0.075) ** 2 * 0.35))) / (FACE_A * 2) + 0.5) * s, py = (h: number) => y + (1 - (h - FACE_Y) / FACE_H) * s;
  const c = new THREE.Color(skin), hsl = { h: 0, s: 0, l: 0 }; c.getHSL(hsl);
  const tone = (dl: number, ds = 0, dh = 0) => `#${new THREE.Color().setHSL((hsl.h + dh + 1) % 1, Math.min(1, Math.max(0, hsl.s + ds)), Math.min(1, Math.max(0, hsl.l * (1 + dl)))).getHexString()}`;
  const [lo, up, mw0] = HUMAN.mouth, my = (lo + up) / 2 + 0.002, u = s / FACE_H, dark = hsl.l < 0.4, chin = HUMAN.chin, ny = HUMAN.nose[0], q = s / 256;
  g.save(); g.beginPath(); g.rect(x, y, s, s); g.clip(); g.fillStyle = skin; g.fillRect(x, y, s, s); g.lineCap = 'round'; g.lineJoin = 'round';
  const blob = (a: number, h: number, w: number, ht: number, col: string, al: number) => { g.globalAlpha = al; g.drawImage(dot(col), px(a) - w * u, py(h) - ht * u, w * u * 2, ht * u * 2); };
  /** ぼかして描く。canvas の filter は iPhone の Safari で効かないため、画面の外に描いた形の影だけを使う */
  const soft = (w: number, col: string, draw: () => void) => { g.save(); g.shadowColor = col; g.shadowBlur = w * q * 2; g.shadowOffsetX = 9000; g.translate(-9000, 0); draw(); g.restore(); };
  const line = (al: number, col: string, w: number, ...p: number[]) => { g.globalAlpha = al; g.strokeStyle = col; g.lineWidth = w * u; g.beginPath(); g.moveTo(px(p[0]), py(p[1])); if (p.length > 4) g.quadraticCurveTo(px(p[2]), py(p[3]), px(p[4]), py(p[5])); else g.lineTo(px(p[2]), py(p[3])); g.stroke(); };
  // 肌のむら
  for (let i = 0; i < 260; i++) blob(wob(0.07), FACE_Y + rnd() * 0.17, 0.003 + rnd() * 0.009, 0.003 + rnd() * 0.007, rnd() < 0.5 ? tone(-0.1, 0.06, -0.01) : tone(0.07), 0.13);
  if (!dark && rnd() < 0.3) for (let i = 0; i < 40; i++) blob(wob(0.045), EY - 0.02 + wob(0.012), 0.0011, 0.0011, tone(-0.28, 0.1), 0.4);
  for (const k of [-1, 1]) {
    blob(k * 0.04, EY - 0.035, 0.024, 0.02, tone(-0.07, 0.14, -0.025), 0.5); blob(k * EX, EY - 0.002, 0.021, 0.014, tone(-0.26, 0.04), 0.42);
    blob(k * 0.012, EY + 0.004, 0.009, 0.018, tone(-0.24), 0.35); blob(k * 0.04, EY - 0.024, 0.016, 0.007, tone(0.1), 0.3); // 鼻すじの横・ほお骨
    blob(k * 0.0095, ny - 0.0065, 0.0045, 0.003, tone(-0.75), 0.7); blob(k * 0.017, ny - 0.001, 0.005, 0.008, tone(-0.3), 0.4); // 鼻の穴と小鼻
    soft(1.6, tone(-0.4), () => { line(0.2 + 0.12 * Math.max(0, look.lean), '#000', 0.0022, k * 0.02, ny, k * 0.031, ny - 0.012, k * 0.032, my + 0.004); // ほうれい線
      line(0.28, '#000', 0.0018, k * (EX - 0.013), EY - 0.008, k * EX, EY - 0.0145, k * (EX + 0.013), EY - 0.009); }); // 目の下
  }
  blob(0, ny + 0.002, 0.012, 0.01, tone(-0.05, 0.14, -0.025), 0.5); blob(0, ny + 0.012, 0.004, 0.022, tone(0.12), 0.4); blob(0, EY + 0.05, 0.04, 0.018, tone(0.07), 0.35); blob(0, my - 0.0125, 0.017, 0.005, tone(-0.35), 0.35);
  // ひげ：下地をうすく塗り、短い毛を1本ずつ描く
  const beard = look.beard, hc = new THREE.Color(hairCol), bcol = `#${hc.clone().multiplyScalar(0.8).getHexString()}`;
  if (beard !== 'none') {
    const full = beard === 'full', all = full || beard === 'stubble', st = beard === 'stubble';
    const inside = (a: number, h: number) => { // 0〜1 の濃さ
      const b = Math.abs(a), mo = Math.hypot(b / (mw0 * 1.08), (h - my) / 0.0088) < 1 ? 0 : 1, edge = (d: number, w: number) => Math.min(1, Math.max(0, d / w + 0.5));
      if (all) { const top = b < mw0 + 0.004 ? my + 0.0145 : my + 0.0145 - (b - mw0 - 0.004) * 0.35 + Math.min(Math.max(0, b - 0.045) * 2.1, 0.082); return mo * edge(0.17 - b, 0.07) * edge(top - h, st ? 0.012 : 0.005) * edge(h - chin + 0.02, 0.012) * (b > mw0 && b < 0.05 && h > my - 0.01 ? 0.72 : 1); }
      const mus = edge(0.0052 - Math.abs(h - my - 0.0125 + b * 0.24), 0.003) * edge(mw0 + 0.003 - b, 0.004), chn = beard === 'goatee' ? Math.max(edge(1 - Math.hypot(a / 0.019, (h - (my + chin) / 2 + 0.008) / 0.0165), 0.25), edge(0.0035 - Math.abs(b - mw0 - 0.003), 0.003) * edge(my + 0.012 - h, 0.004) * edge(h - my + 0.02, 0.006)) : 0;
      return mo * Math.max(mus, chn);
    };
    for (let i = 0; i < 3600; i++) { const a = wob(0.2) * (0.4 + 0.6 * rnd()), h = chin - 0.022 + rnd() * 0.135, k = inside(a, h); if (k > 0.05) blob(a, h, 0.005, 0.005, bcol, k * (st ? 0.05 : 0.3)); }
    for (const [col, share] of [[bcol, 0.8], [st ? bcol : hairCol, 0.2]] as const) { // 同じ色はまとめて1回で描く
      g.globalAlpha = st ? 0.4 : 0.6; g.strokeStyle = col; g.lineWidth = 0.00055 * u; g.beginPath();
      for (let i = 0; i < 11000 * share; i++) { const a = wob(0.2) * (0.4 + 0.6 * rnd()), h = chin - 0.022 + rnd() * 0.135; if (inside(a, h) < rnd()) continue; g.moveTo(px(a), py(h)); g.lineTo(px(a + a * 0.03 + wob(0.0006)), py(h - (st ? 0.0012 : 0.0035))); }
      g.stroke();
    }
  }
  // 唇
  const mix = (k: string, a: number) => `#${new THREE.Color(skin).lerp(new THREE.Color(k), a).getHexString()}`, mw = mw0 * (0.9 + rnd() * 0.12), lh = 0.0082 + look.lip * 0.002 + look.african * 0.002;
  soft(0.9, mix(dark ? '#5a2a2a' : '#94453f', 0.46), () => { g.globalAlpha = 0.8; g.beginPath(); g.moveTo(px(-mw), py(my)); g.quadraticCurveTo(px(-mw * 0.35), py(my + lh * 1.05), px(0), py(my + lh * 0.72)); g.quadraticCurveTo(px(mw * 0.35), py(my + lh * 1.05), px(mw), py(my)); g.closePath(); g.fill(); });
  soft(0.9, mix(dark ? '#8a4a46' : '#b35c55', 0.4), () => { g.globalAlpha = 0.8; g.beginPath(); g.moveTo(px(-mw), py(my)); g.quadraticCurveTo(px(0), py(my - lh * 2), px(mw), py(my)); g.closePath(); g.fill(); });
  blob(0, my - lh * 0.55, mw * 0.5, lh * 0.35, tone(0.2), 0.35);
  line(0.85, tone(-0.72), 0.0015, -mw, my, 0, my - 0.0012, mw, my); for (const k of [-1, 1]) blob(k * mw, my, 0.004, 0.003, tone(-0.6), 0.55);
  // まゆ：1本ずつ
  const thick = 0.0056 + look.brow * 0.0019, arch = 0.002 + rnd() * 0.003, tilt = (rnd() - 0.4) * 0.004, by = HUMAN.brow + 0.002, bc = dark || hc.r + hc.g + hc.b < 0.12 ? '#15100c' : `#${hc.clone().multiplyScalar(0.62).getHexString()}`;
  for (const k of [-1, 1]) {
    const at = (t: number): [number, number] => [0.012 + 0.037 * t, by - tilt * (1 - t) + (arch + 0.004) * Math.sin(t * 2.5) - 0.005 * t * t];
    for (let t = 0; t < 1; t += 0.08) { const [a, h] = at(t); blob(k * a, h, 0.0045, thick * 0.75 * (1 - 0.5 * t), bc, 0.5); }
    g.globalAlpha = 0.7; g.strokeStyle = bc; g.lineWidth = 0.0006 * u;
    for (let b = 0; b < 4; b++) { g.beginPath(); for (let i = 0; i < 48; i++) { const t = rnd(), [a, h] = at(t), w = wob(thick * 0.5 * (1 - 0.55 * t * t)), L = 0.0045; g.moveTo(px(k * a), py(h + w)); g.lineTo(px(k * (a + L * (0.35 + 0.65 * t))), py(h + w + L * (0.75 - 1.05 * t))); } g.stroke(); }
    // まぶたの線とまつ毛
    soft(0.6, tone(-0.55), () => { line(0.45, '#000', 0.0014, k * (EX - 0.013), EY + 0.0065, k * EX, EY + 0.0185 - (look.asian > 0.5 ? 0.0035 : 0), k * (EX + 0.017), EY + 0.005); line(0.4, '#000', 0.0011, k * (EX - 0.0125), EY - 0.002, k * EX, EY - 0.0095, k * (EX + 0.0145), EY - 0.0005); });
    soft(0.6, '#150e0a', () => line(0.9, '#000', 0.0024, k * (EX - 0.0145), EY + 0.0005, k * EX, EY + 0.0125, k * (EX + 0.016), EY + 0.0015));
  }
  // 生え際と、横の刈り上げ：下へいくほど薄く
  const bald = look.hair < 0, fade = ![2, 4, 8, 12].includes(look.hair), hl = EY + (bald ? 0.066 : look.hair === 10 ? 0.096 : 0.074);
  const zone = () => { g.beginPath(); g.moveTo(x - 9, y - 9); g.lineTo(x + s + 9, y - 9); g.lineTo(x + s + 9, py(EY - 0.035)); g.lineTo(px(0.092), py(EY - 0.02)); g.lineTo(px(0.077), py(EY - 0.014)); g.lineTo(px(0.073), py(EY + 0.022)); g.quadraticCurveTo(px(0.066), py(EY + 0.05), px(0.047), py(hl)); g.quadraticCurveTo(px(0), py(hl + 0.006), px(-0.047), py(hl)); g.quadraticCurveTo(px(-0.066), py(EY + 0.05), px(-0.073), py(EY + 0.022)); g.lineTo(px(-0.077), py(EY - 0.014)); g.lineTo(px(-0.092), py(EY - 0.02)); g.lineTo(x - 9, py(EY - 0.035)); g.closePath(); };
  const gr = g.createLinearGradient(0, py(EY - 0.03), 0, py(EY + 0.055)); gr.addColorStop(0, `${bcol}00`); gr.addColorStop(fade ? 0.45 : 0.2, `${bcol}${fade ? '66' : 'aa'}`); gr.addColorStop(1, `${bcol}${bald ? 'c0' : 'e0'}`);
  soft(2.2, bcol, () => { g.globalAlpha = 1; g.fillStyle = gr; zone(); g.fill(); });
  g.save(); zone(); g.clip(); g.globalAlpha = 0.45; for (const [col, m] of [[bcol, 2600], [tone(-0.1), 1200]] as const) { g.fillStyle = col; g.beginPath(); for (let i = 0; i < m; i++) { const X = x + (0.04 + rnd() * 0.92) * s, h = EY - 0.03 + rnd() * 0.13; if (rnd() < (h - EY + 0.035) / 0.07) g.rect(X, py(h), 0.9 * q, 1.5 * q); } g.fill(); } g.restore();
  g.restore();
}

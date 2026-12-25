import * as THREE from 'three';
import { HUMAN } from './human.data.ts';

/** 髪の毛束。頭にかぶせた髪の形の上へ、髪型ごとの向きで細い束を植える。
 *  束の通り道は絵（DataTexture）に入れておき、1回の描画で全員分を描く。 */
const T = 500, K = 6, NM = HUMAN.morph.length, ROWS = K + 1 + NM, STYLES = HUMAN.styles;
const EY = HUMAN.eye[1], CZ = HUMAN.at.head[2] + 0.01, CROWN = new THREE.Vector3(0, EY + 0.1, CZ - 0.035);
interface Way { dir: THREE.Vector3; len: number; lift: number; /** 巻きの半径と回数 */ curl?: number; turn?: number; fall?: number; wide?: number; /** 先を細くしない（巻き毛） */ round?: boolean }
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** 髪型ごとの毛の向き。y＝目からの高さ、a＝正面からの角度（0〜π） */
function way(k: number, p: THREE.Vector3, y: number, a: number, r: () => number): Way | null {
  const away = p.clone().sub(CROWN), s = Math.sign(p.x) || 1, w = () => r() * 2 - 1, up = ss(0.045, 0.085, y), front = ss(1.3, 0.5, a), wild = V(w(), w(), w());
  const side: Way = { dir: V(0, -1, -0.35 * ss(0.8, 1.6, a)).addScaledVector(wild, 0.12), len: 0.02, lift: 0.2, wide: 0.85, fall: 0.15 };
  const mix = (d: THREE.Vector3, len: number, lift: number, o: Partial<Way> = {}): Way => ({ dir: d.multiplyScalar(up).addScaledVector(side.dir, 1 - up), len: side.len + (len - side.len) * up, lift: side.lift + (lift - side.lift) * up, ...o });
  const l = 0.8 + r() * 0.45;
  switch (k) {
    case 0: return mix(away.normalize().addScaledVector(wild, 0.4).add(V(0, 0, 0.5)), 0.024 * l, 0.42);
    case 1: return mix(V(s * 0.12, 0.7 * front, -0.75).addScaledVector(wild, 0.25), (0.026 + 0.016 * front) * l, 0.3 + 0.3 * front, { fall: 0.32 });
    case 2: return { dir: away.normalize().add(V(s * 0.35 * front, -0.7, -0.25)).addScaledVector(wild, 0.18), len: 0.055 * l, lift: 0.12, fall: 0.5, wide: 1.15 };
    case 3: return { dir: wild.addScaledVector(V(0, 1, -0.4), front * 0.8), len: (0.014 + 0.012 * up) * l, lift: 0.6, curl: 0.0075, turn: 0.8, wide: 0.8, round: true };
    case 4: return { dir: V(-p.x * 5, 0.25 - y * 1.5, -1).addScaledVector(wild, 0.05), len: 0.05 * l, lift: 0.015, wide: 1.1 };
    case 5: return Math.abs(p.x) < 0.045 && y > 0.05 ? { dir: V(-p.x * 6, 1, -0.35).addScaledVector(wild, 0.3), len: 0.034 * l, lift: 0.9 } : side;
    case 6: return mix(V(s * 0.1, 0.25, 0.55).addScaledVector(wild, 0.6), 0.022 * l, 0.55);
    case 7: return { dir: wild.addScaledVector(V(0, 1, -0.4), front * 0.6), len: 0.024 * l, lift: 0.6, curl: 0.011, turn: 0.85, wide: 1, round: true };
    case 8: return { dir: V(p.x * 2, -0.55 * ss(0.09, 0.02, y), -1).addScaledVector(wild, 0.03), len: 0.075 * l, lift: 0.05, fall: 0.55, curl: 0.0016, turn: 5, wide: 0.7 };
    case 9: return mix(V(p.x > -0.03 ? 1 : -0.7, 0.15 + 0.3 * front, -0.25).addScaledVector(wild, 0.16), 0.042 * l, 0.3, { fall: 0.3 });
    case 10: return mix(V(s * 0.2, 0, -1).addScaledVector(wild, 0.2), 0.022 * l, 0.16);
    case 11: return { dir: away.normalize().add(V(-p.x * 1.5 * front, -0.45, 0.35 * front)).addScaledVector(wild, 0.22), len: (0.036 + 0.014 * front) * l, lift: 0.16, fall: 0.35, wide: 1.05 }; // 前髪を下ろす
    default: return { dir: wild.multiplyScalar(0.7).add(V(s * 0.6, -0.9, -0.3)), len: 0.07 * l, lift: 0.45, curl: 0.0075, turn: 1.1, fall: 0.5, wide: 1.25, round: true }; // 長い巻き毛
  }
}

function grow(g: THREE.BufferGeometry) {
  const at = (n: string) => g.getAttribute(n) as THREE.BufferAttribute, pos = at('position'), nor = at('normal'), info = at('info'), ix = g.index!, mo = HUMAN.morph.map((_, i) => at(`mo${i}`));
  const arr = new Float32Array(T * ROWS * STYLES * 4), tri: { i: number[]; to: number }[][] = Array.from({ length: STYLES }, () => []);
  const P = (a: THREE.BufferAttribute, i: number) => new THREE.Vector3().fromBufferAttribute(a, i);
  for (let t = 0; t < HUMAN.fine * 3; t += 3) {
    const i = [ix.getX(t), ix.getX(t + 1), ix.getX(t + 2)], k = info.getZ(i[0]) - 1; if (k < 0) continue;
    const [a, b, c] = i.map((v) => P(pos, v)), l = tri[k]; l.push({ i, to: (l[l.length - 1]?.to ?? 0) + b.sub(a).cross(c.sub(a)).length() });
  }
  let seed = 7; const r = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  tri.forEach((l, k) => { for (let t = 0; t < T; t++) {
    const u = ((t + r()) / T) * l[l.length - 1].to, f = l.find((x) => x.to >= u) ?? l[l.length - 1]; let a = r(), b = r(); if (a + b > 1) { a = 1 - a; b = 1 - b; }
    const W = [1 - a - b, a, b], mid = (q: THREE.BufferAttribute) => f.i.reduce((s, v, j) => s.addScaledVector(P(q, v), W[j]), new THREE.Vector3());
    const p = mid(pos), n = mid(nor).normalize(), y = p.y - EY, ang = Math.abs(Math.atan2(p.x, p.z - CZ)), o = way(k, p, y, ang, r);
    const put = (row: number, v: THREE.Vector3, w: number) => { const q = ((k * ROWS + row) * T + t) * 4; arr[q] = v.x; arr[q + 1] = v.y; arr[q + 2] = v.z; arr[q + 3] = w; };
    if (!o) continue;
    const d = o.dir.addScaledVector(n, -o.dir.dot(n)).normalize(), v = d.clone().multiplyScalar(1 - o.lift * 0.6).addScaledVector(n, o.lift).normalize(), c = p.clone().addScaledVector(n, o.lift < 0.25 ? 0.001 : -0.004), ph = r() * 6.28, e = d.clone().cross(n);
    for (let j = 0; j < K; j++) {
      const s = j / (K - 1), q = c.clone(); if (o.curl) { const h = ph + s * o.turn! * 6.28, m = o.curl * Math.min(1, s * 3); q.addScaledVector(d, Math.cos(h) * m).addScaledVector(e, Math.sin(h) * m); }
      put(j, q, j ? r() : (o.wide ?? 1) * (0.0052 + r() * 0.0022));
      v.addScaledVector(V(0, -1, 0), (o.fall ?? 0.25) * 0.35).normalize(); c.addScaledVector(v, o.len / (K - 1));
      const R = V(c.x, (c.y - EY - 0.03) * 0.8, (c.z - CZ + 0.012) * 0.78), m = 0.074 - R.length(); if (m > 0 && c.y > EY - 0.03) c.addScaledVector(R.normalize(), m); // 頭の中へもぐらせない
    }
    put(K, n, (o.round ? 2 : 0) + r()); mo.forEach((q, j) => put(K + 1 + j, mid(q).multiplyScalar(HUMAN.morph[j]), 0));
  } });
  const x = new THREE.DataTexture(arr, T, ROWS * STYLES, THREE.RGBAFormat, THREE.FloatType); x.needsUpdate = true; return x;
}

let tufts: THREE.DataTexture | null = null;
/** HW は human.ts の並び。head は頭の骨の番号 */
export function hair(body: THREE.BufferGeometry, n: number, who: THREE.Texture, hw: { color: number; morph: number; sub: number; face: number }, head: number) {
  tufts ??= grow(body);
  const g = new THREE.InstancedBufferGeometry(), a: number[] = [], ix: number[] = [], S = K * 2 - 1;
  // 引きの画面では先頭の4割だけを描くので、頭全体に散らばる順に並べる
  for (let i = 0; i < T; i++) { const t = (i * 191) % T; for (let j = 0; j < K; j++) for (const s of j === K - 1 ? [0] : [-1, 1]) a.push(t, j, s); const o = i * S; for (let j = 0; j < K - 2; j++) ix.push(o + j * 2, o + j * 2 + 1, o + j * 2 + 2, o + j * 2 + 1, o + j * 2 + 3, o + j * 2 + 2); ix.push(o + (K - 2) * 2, o + (K - 2) * 2 + 1, o + S - 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(a.length), 3)); g.setIndex(ix); g.instanceCount = n;
  const thick = { value: 1 };
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { who: { value: who }, tufts: { value: tufts }, thick });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
uniform highp sampler2D who, tufts; uniform float thick; varying vec3 vT; varying vec2 vS; varying float vR, vK; flat varying int vId;
vec4 who_(int x) { return texelFetch(who, ivec2(x, gl_InstanceID), 0); }`)
      .replace('#include <beginnormal_vertex>', `
int st = int(who_(${hw.morph + 1}).y + 0.5) - 1, t0 = int(position.x + 0.5), j0 = int(position.y + 0.5), y0 = max(st, 0) * ${ROWS};
#define TF(r) texelFetch(tufts, ivec2(t0, y0 + (r)), 0)
vec4 hA = TF(j0), hR = TF(0), hN = TF(${K}); vec3 hT = normalize(TF(min(j0 + 1, ${K - 1})).xyz - TF(max(j0 - 1, 0)).xyz + 1e-6), hS = normalize(cross(hT, hN.xyz) + 1e-6);
int hk = ${head * 3}; vec4 ra = who_(hk), rb = who_(hk + 1), rc = who_(hk + 2); mat3 hM = mat3(ra.x, rb.x, rc.x, ra.y, rb.y, rc.y, ra.z, rb.z, rc.z);
float hs = position.y / ${K - 1}.0; vec3 objectNormal = hM * normalize(hN.xyz + hS * position.z * 0.55 + hT * 0.25);
vT = normalize(mat3(viewMatrix) * hM * hT); vS = vec2(position.z, hs); vR = mod(hN.w, 2.0); vK = step(1.5, hN.w); vId = gl_InstanceID;`)
      .replace('#include <begin_vertex>', `
vec3 hp = hA.xyz + hS * position.z * hR.w * thick * mix(1.0 - 0.75 * hs * hs, 0.7 + 1.2 * hs * (1.0 - hs), step(1.5, hN.w));
{ vec4 a = who_(${hw.morph}), b = who_(${hw.morph + 1}), c = who_(${hw.face}); float w[9] = float[9](a.x, a.y, a.z, a.w, b.x, who_(${hw.sub}).w, c.x, c.y, c.z); for (int i = 0; i < ${NM}; i++) hp += TF(${K + 1} + i).xyz * w[i]; }
vec3 transformed = hM * hp + vec3(ra.w, rb.w, rc.w); if (st < 0 || hR.w == 0.0) transformed = vec3(0.0, -60.0, 0.0);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform highp sampler2D who; varying vec3 vT; varying vec2 vS; varying float vR, vK; flat varying int vId;')
      .replace('#include <color_fragment>', `
float e = abs(vS.x), sr = sin(vS.x * 9.0 + vR * 40.0) * 0.5 + 0.5; if (vS.y > 0.55 && fwidth(vS.x) < 0.5 && vK < 0.5 && sr * 0.45 + vS.y > 1.22) discard; // 毛先をばらけさせる
diffuseColor.rgb = texelFetch(who, ivec2(${hw.color + 7}, vId), 0).rgb * mix(0.5, 1.18, smoothstep(0.0, 0.75, vS.y)) * mix(0.84 + 0.32 * vR, 0.62 + 0.3 * vR + 0.16 * (1.0 - e), vK) * (0.86 + 0.28 * sr * (1.0 - smoothstep(0.2, 0.8, fwidth(vS.x))));`)
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;') // 裏返しの束も、頭の表面と同じ向きで照らす
      .replace('#include <opaque_fragment>', `
#if NUM_DIR_LIGHTS > 0
{ vec3 H = normalize(directionalLights[0].direction + normalize(vViewPosition)); float q = dot(normalize(vT), H), sp = pow(max(0.0, 1.0 - q * q), 40.0); outgoingLight += sp * smoothstep(0.1, 0.5, vS.y) * max(0.0, dot(normal, directionalLights[0].direction) + 0.3) * (diffuseColor.rgb * 0.7 + 0.022) * directionalLights[0].color * mix(0.5, 0.2, vK); } // 髪のつや
#endif
#include <opaque_fragment>`);
  };
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.name = 'hair';
  mesh.onBeforeRender = (_r, _s, cam) => { const c = cam as THREE.PerspectiveCamera, far = c.position.y * Math.tan((c.fov * Math.PI) / 360) > 2.2; thick.value = far ? 1.6 : 1; g.setDrawRange(0, Math.round(T * (far ? 0.4 : 1)) * (K * 2 - 3) * 3); };
  return mesh;
}

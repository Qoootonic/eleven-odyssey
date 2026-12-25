import * as THREE from 'three';
import type { Kit, Look, PlayerData, Pos } from '../sim/types.ts';
import { human } from './human.ts';
import { dress } from './players.ts';
import { hashOf, lookOf } from './looks.ts';

export interface Who { team: string; no: number; name: string; pos?: Pos; skin: number; hair: number; look?: Partial<Look>; from?: string; /** チームの全選手（見た目が重ならないように見る） */ mates?: readonly PlayerData[]; kit: Kit; gk?: boolean }
let made: { gl: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.PerspectiveCamera; body: ReturnType<typeof human>; tex: THREE.CanvasTexture; g: CanvasRenderingContext2D } | null = null;
const FACE = 512, W = 540, H = 600;
function make() {
  const cv = document.createElement('canvas'), nums = document.createElement('canvas'); cv.width = cv.height = FACE; nums.width = nums.height = 4;
  const gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); gl.setSize(W, H, false);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const body = human(1, tex, new THREE.CanvasTexture(nums), 1, 1), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(20, W / H, 0.1, 10), sun = new THREE.DirectionalLight('#fff4e2', 2.5);
  sun.position.set(-1.2, 2.6, 2.4); scene.add(body.mesh, sun, new THREE.HemisphereLight('#e8f2ff', '#8a7a68', 1.9));
  body.rest(0); cam.position.set(0.36, 1.62, 1.1); cam.lookAt(0, 1.535, 0.03);
  return { gl, scene, cam, body, tex, g: cv.getContext('2d')! };
}
/** 顔の見本の絵。描画の部品は1つだけ作って使い回し、画面を離れたら片づける */
export function portrait(w: Who): string {
  try {
    const m = (made ??= make()), seed = hashOf(w.name);
    dress(m.body, m.g, 0, 0, 0, FACE, { skin: w.skin, hair: w.hair, kit: w.kit, gk: !!w.gk, seed, boot: '#ffffff', num: false, look: lookOf(w.team, w, w.mates) });
    m.tex.needsUpdate = true; m.gl.render(m.scene, m.cam);
    return m.gl.domElement.toDataURL('image/png');
  } catch { return ''; } // 3Dを増やせない端末では、見本だけ出さない
}
export function closePortrait() { if (!made) return; made.gl.dispose(); made.gl.forceContextLoss(); made = null; }

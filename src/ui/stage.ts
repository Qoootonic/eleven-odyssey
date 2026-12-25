/** 画面の土台。縦向きのスマホでは中身を90度回し、いつも横長で遊べるようにする */
export const stage = { w: 0, h: 0, rot: false };
export const isTouchDevice = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
export function layoutStage() {
  const app = document.getElementById('app')!, W = innerWidth, H = innerHeight;
  stage.rot = isTouchDevice && H > W;
  stage.w = stage.rot ? H : W; stage.h = stage.rot ? W : H;
  app.style.width = `${stage.w}px`; app.style.height = `${stage.h}px`;
  app.style.transform = stage.rot ? `translateX(${W}px) rotate(90deg)` : '';
  app.classList.toggle('rot', stage.rot);
}
/** ブラウザの座標をゲーム画面の座標へ */
export const toStage = (x: number, y: number): [number, number] => (stage.rot ? [y, innerWidth - x] : [x, y]);

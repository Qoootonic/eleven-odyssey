import { closePortrait, portrait, type Who } from '../render/portrait.ts';
import type { Look } from '../sim/types.ts';
import type { Nav } from './dom.ts';
import { LOOKS } from './kit.ts';

type Item = [key: keyof Look, label: string, opts: [value: Look[keyof Look], name: string][]];
const ITEMS: Item[] = [
  ['hair', '髪型', [[-1, '丸刈り'], [0, '短め'], [1, '前髪を上げる'], [2, '長め'], [3, '巻き毛'], [4, '後ろで結ぶ'], [5, '中央だけ高い']]],
  ['beard', 'ひげ', [['none', 'なし'], ['stubble', 'うすい'], ['mustache', '口ひげ'], ['goatee', '口とあご'], ['full', '顔じゅう']]],
  ['jaw', '輪郭', [[-1.2, '細い'], [0, 'ふつう'], [1.2, '四角い']]],
  ['eye', '目', [[-1, '細い'], [0, 'ふつう'], [1, '大きい']]],
  ['brow', 'まゆ', [[-1, '細い'], [0, 'ふつう'], [1.2, '太い']]],
  ['nose', '鼻', [[-1.2, '細い'], [0, 'ふつう'], [1.2, '広い']]],
  ['lip', '口', [[-1, 'うすい'], [0, 'ふつう'], [1.2, '厚い']]],
  ['build', '体格', [[-0.5, '細い'], [0, 'ふつう'], [0.8, 'がっしり']]],
];
export interface FaceSet { skin?: number; hair?: number; look?: Partial<Look> }
/** 顔を作る画面。押すたびに次の候補へ変わる */
export function faceScreen(ui: Nav, title: string, get: () => Who, set: (v: FaceSet) => void, back: () => void, first = 'k-hair') {
  const w = get(), own = w.look ?? {}, redo = (id: string) => faceScreen(ui, title, get, set, back, id), h: Record<string, () => void> = {};
  h.back = () => { closePortrait(); back(); };
  h.auto = () => { set({ look: undefined }); redo('auto'); };
  const cells = ITEMS.map(([k, n, opts]) => {
    const i = opts.findIndex(([v]) => v === own[k]);
    h[`k-${k}`] = () => { const { [k]: _, ...rest } = own; set({ look: i + 1 < opts.length ? { ...rest, [k]: opts[i + 1][0] } : rest }); redo(`k-${k}`); };
    return `<button class="btn" data-nav="k-${k}"><span>${n}</span><b>${i < 0 ? 'おまかせ' : opts[i][1]}</b></button>`;
  }).join('');
  const sw = (k: 'skin' | 'hair', n: string) => `<div class="row"><span class="lab2">${n}</span>${LOOKS[k].map((c, i) => { h[`${k}${i}`] = () => { const { hairCol: _, ...rest } = own; set({ [k]: i, ...(k === 'hair' && { look: rest }) }); redo(`${k}${i}`); }; return `<button class="swatch ${w[k] === i ? 'on' : ''}" data-nav="${k}${i}" style="--c:${c}" aria-label="${n}${i + 1}"></button>`; }).join('')}</div>`;
  const img = portrait(w);
  ui.show(`<section class="screen over comp facer"><div class="head"><h2>${title}</h2><span class="grow"></span><button class="btn" data-nav="auto" ${Object.keys(own).length ? '' : 'disabled'}><span>おまかせに戻す</span></button><button class="btn primary" data-nav="back"><span>決定</span></button></div>
    <div class="fc"><div class="fc-img">${img ? `<img src="${img}" alt="顔の見本">` : ''}</div><div class="fc-set"><div class="fc-grid">${cells}</div>${sw('skin', '肌の色')}${sw('hair', '髪の色')}</div></div></section>`, h, h.back, first);
}

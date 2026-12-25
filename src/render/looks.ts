import type { Look } from '../sim/types.ts';

/** 選手の見た目の特徴。髪型・髪の色・ひげ・体格だけを決める。目鼻立ちは名前から自動で決まる架空のもの（いつも同じになる） */
type Hint = Partial<Pick<Look, 'hair' | 'hairCol' | 'beard' | 'build'>>;
const [SHAVED, SHORT, UP, LONG, CURLY, TIED, MOHAWK] = [-1, 0, 1, 2, 3, 4, 5], BLOND = '#e0c27a', SAND = '#a9824f', GINGER = '#a5602c', BROWN = '#5a3a22';
const h = (hair: number, beard: Look['beard'] = 'none', build?: number, hairCol?: string): Hint => ({ hair, beard, ...(build !== undefined && { build }), ...(hairCol && { hairCol }) });
export const HINTS: Record<string, Record<number, Hint>> = {
  japan: { 1: h(SHORT, 'none', 0.6), 4: h(SHORT, 'none', 0.3), 8: h(UP), 10: h(UP), 11: h(SHAVED), 14: h(UP), 15: h(UP), 18: h(SHORT, 'none', 0.4), 22: h(SHORT, 'none', 0.3) },
  korea: { 4: h(SHORT, 'none', 0.7), 7: h(UP), 9: h(LONG), 10: h(SHORT), 19: h(UP) },
  argentina: { 3: h(SHORT, 'stubble'), 7: h(MOHAWK, 'full'), 9: h(UP, 'none', -0.2), 10: h(UP, 'full', -0.2, BROWN), 13: h(SHORT, 'full', 0.3), 19: h(SHORT, 'full', 0.4), 22: h(SHORT, 'stubble', 0.3), 23: h(SHORT, 'full', 0.6), 24: h(SHORT, 'stubble') },
  brazil: { 1: h(UP, 'full', 0.6), 5: h(SHORT, 'stubble', 0.4), 7: h(SHORT), 8: h(SHORT, 'stubble'), 10: h(MOHAWK, 'stubble', -0.2), 11: h(UP, 'stubble') },
  france: { 7: h(SHORT), 9: h(CURLY, 'none', 0.5), 10: h(SHAVED, 'none', 0.2), 11: h(CURLY), 13: h(SHAVED, 'none', -0.3), 14: h(LONG, 'stubble', 0, BROWN), 15: h(SHORT, 'none', 0.5), 19: h(SHAVED, 'full', 0.2), 20: h(SHORT) },
  portugal: { 1: h(UP, 'stubble', 0.4), 3: h(SHORT, 'stubble', 0.3), 7: h(SHORT, 'none', 0.5), 8: h(UP, 'stubble'), 9: h(UP, 'stubble'), 10: h(UP, 'stubble', -0.3), 17: h(CURLY, 'goatee', 0.2), 18: h(UP) },
  spain: { 9: h(UP, 'none', -0.2), 16: h(UP, 'none', 0.4), 17: h(MOHAWK, 'goatee'), 19: h(CURLY, 'none', -0.3), 20: h(SHORT, 'stubble', -0.2), 23: h(UP, 'stubble', 0.4), 24: h(LONG, 'stubble', 0, BROWN) },
  england: { 1: h(UP, 'none', 0.2, SAND), 4: h(UP, 'none', 0.3), 5: h(SHORT, 'stubble', 0.4), 7: h(CURLY), 9: h(UP, 'stubble', 0.5, SAND), 10: h(SHORT, 'goatee', 0.2), 11: h(SHORT), 20: h(CURLY) },
  germany: { 1: h(UP, 'none', 0.7, SAND), 2: h(SHAVED, 'full', 0.5), 6: h(UP, 'stubble', -0.1), 7: h(UP, 'none', 0.1), 10: h(SHORT, 'none', -0.3), 17: h(UP, 'stubble', -0.2) },
  netherlands: { 4: h(TIED, 'full', 0.8), 10: h(MOHAWK, 'full', 0.4), 11: h(SHORT, 'none', 0.4), 21: h(UP, 'none', -0.1, SAND) },
  belgium: { 1: h(UP, 'none', 0.5), 7: h(UP, 'none', 0.2, GINGER), 9: h(SHORT, 'goatee', 0.9), 11: h(CURLY, 'none', 0.1) },
  norway: { 7: h(UP, 'full', 0.6), 9: h(TIED, 'none', 0.9, BLOND), 10: h(UP, 'none', -0.2, BLOND) },
  croatia: { 4: h(SHORT, 'none', 0.4), 8: h(UP, 'stubble'), 10: h(LONG, 'stubble', -0.4, SAND), 14: h(SHORT, 'stubble') },
  uruguay: { 2: h(SHORT, 'full', 0.4), 8: h(UP, 'stubble'), 9: h(TIED, 'stubble', 0.5) },
  colombia: { 7: h(MOHAWK, 'goatee', -0.2), 10: h(SHORT, 'stubble') },
  mexico: { 9: h(UP, 'stubble'), 13: h(CURLY, 'stubble', 0, BROWN) },
  usa: { 4: h(SHORT, 'stubble', 0.3), 8: h(SHORT, 'goatee'), 10: h(SHORT, 'none', -0.1) },
  canada: { 9: h(SHORT, 'stubble', 0.3), 10: h(SHORT, 'none', 0.2), 19: h(CURLY) },
  egypt: { 10: h(CURLY, 'full'), 22: h(CURLY, 'none') },
  morocco: { 1: h(SHORT, 'full', 0.5), 2: h(SHORT, 'goatee'), 4: h(SHORT, 'stubble', 0.2) },
  senegal: { 3: h(SHAVED, 'full', 0.8), 10: h(SHAVED, 'goatee'), 16: h(SHAVED, 'goatee', 0.6) },
  algeria: { 7: h(SHORT, 'full', -0.2) },
  turkey: { 8: h(UP, 'none', -0.3), 10: h(SHORT, 'full'), 11: h(LONG, 'none') },
  sweden: { 9: h(CURLY, 'none', -0.2), 17: h(SHORT, 'stubble', 0.6, SAND) },
  switzerland: { 5: h(SHORT, 'none', 0.5), 10: h(SHORT, 'full', 0.2) },
  scotland: { 3: h(SHORT, 'full', 0, BROWN), 4: h(UP, 'none', 0.5) },
  austria: { 7: h(TIED, 'full', 0.5), 8: h(SHORT, 'goatee') },
  bosnia: { 11: h(SHORT, 'full', 0.6) },
  iran: { 9: h(SHORT, 'full', 0.3) },
};
/** 見た目を決める。own は、編集画面で自分で作った分 */
export function lookOf(team: string, no: number, skin: number, hair: number, seed: number, own?: Partial<Look>, from = team): Look {
  const r = (k: number) => ((seed >>> k) & 255) / 255, dark = skin >= 3, east = /^(japan|korea|j1|j2|kl)/.test(from) || from.startsWith('club');
  const style = dark ? [-1, -1, 3, 3, 0, 5, -1, 0][seed % 8] : [0, 0, 0, 1, 1, 1, 2, 0, -1, hair === 0 ? 3 : 1, 4, 1][seed % 12];
  const beard = (east ? ['none', 'none', 'none', 'none', 'none', 'none', 'stubble', 'none'] : ['none', 'none', 'none', 'stubble', 'stubble', 'full', 'none', 'goatee'])[(seed >>> 5) % 8] as Look['beard'];
  return {
    build: r(3) * 0.5 - 0.22, asian: east && !dark ? 1.1 : dark ? -0.4 : -0.5, african: dark ? 1.1 : skin === 2 ? 0.1 : -0.5,
    jaw: r(11) * 1.8 - 0.9, nose: r(17) * 1.6 - 0.8, eye: r(7) * 1.2 - 0.6, brow: r(13) * 1.6 - 0.8, lip: r(21) * 1.4 - 0.7, hair: style, beard, ...HINTS[team]?.[no], ...own,
  };
}

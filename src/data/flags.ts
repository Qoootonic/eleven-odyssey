import { CLUBS } from './clubs.ts';
import { crestOf, crestUrl, hasCrest, setCrest } from './crests.ts';
import { LEAGUES } from './leagues.ts';
import type { Kit } from '../sim/types.ts';
/** 国旗（4:3）。flag-icons（MIT）をもとに、細かい絵の旗は画像にして軽くしたもの */
const FILES = import.meta.glob<string>('./flags/*', { eager: true, query: '?url', import: 'default' });
const URLS = Object.fromEntries(Object.entries(FILES).map(([p, u]) => [p.replace(/^.*\/|\.\w+$/g, ''), u]));
/** 架空の2チームの旗 */
const FLAGS: Record<string, string> = {
  norden: '<rect width="90" height="60" fill="#c8202f"/><path d="M0 60L45 20L90 60Z" fill="#14213d"/><path d="M0 60L45 20L90 60H78L45 31L12 60Z" fill="#fff"/><path d="M45 5l2.2 4.6 5 .7-3.6 3.5.9 5L45 16.4l-4.5 2.4.9-5-3.6-3.5 5-.7z" fill="#fff"/>',
  solaria: `<rect width="90" height="60" fill="#f6cf2c"/><path d="M${Array.from({ length: 14 }, (_, i) => { const a = Math.PI + (i / 13) * Math.PI, r = i % 2 ? 27 : 19; return `${(45 + Math.cos(a) * r).toFixed(1)} ${(40 + Math.sin(a) * r).toFixed(1)}`; }).join('L')}Z" fill="#e2572b"/><rect y="40" width="90" height="20" fill="#1c6b3c"/>`,
};
for (const { id, kit } of CLUBS) { // クラブの旗は、ユニフォームの色から作る
  const n = +id.slice(4);
  FLAGS[id] = `<rect width="90" height="60" fill="${kit.shirt}"/>${['<path d="M30 0H60V60H30Z" fill="C"/>', '<path d="M0 60L90 0V60Z" fill="C"/>', '<circle cx="45" cy="30" r="17" fill="C"/>', '<path d="M0 20H90V40H0Z" fill="C"/>'][n % 4].replace('C', kit.shorts)}`;
}
/** 各国のクラブは、1着目の服の色と模様で旗を作る（実際の紋章は使わない） */
for (const { id, kit: k } of LEAGUES.flatMap((l) => l.teams)) {
  const c = k.sub ?? (k.shorts !== k.shirt ? k.shorts : k.num), r = (d: string) => `<path d="${d}" fill="${c}"/>`;
  FLAGS[id] = `<rect width="90" height="60" fill="${k.shirt}"/>${{ stripe: r('M18 0H36V60H18ZM54 0H72V60H54Z'), hoop: r('M0 15H90V30H0ZM0 45H90V60H0Z'), check: r('M0 0H30V30H0ZM60 0H90V30H60ZM30 30H60V60H30Z'), half: r('M45 0H90V60H45Z'), sleeve: r('M0 0H18V60H0ZM72 0H90V60H72Z'), sash: r('M0 0H26L90 60H64Z'), none: r('M0 42H90V60H0Z') }[k.pat ?? 'none']}`;
}
/** 経営モードのクラブの旗。服の色から作る */
export function setFlag(id: string, k: Kit, code: string, n: number) {
  setCrest(id, k, code, n);
  FLAGS[id] = `<rect width="90" height="60" fill="${k.shirt}"/>${['<path d="M0 0H90L0 60Z" fill="C"/>', '<path d="M0 22H90V38H0Z" fill="C"/>', '<path d="M45 6L78 30L45 54L12 30Z" fill="C"/>', '<path d="M0 0H22V60H0ZM68 0H90V60H68Z" fill="C"/>', '<circle cx="30" cy="30" r="15" fill="C"/>', '<path d="M0 0L45 30L0 60Z" fill="C"/>'][n % 6].replace('C', k.shorts === k.shirt ? k.num : k.shorts)}`;
}
/** クラブの旗は、真ん中にエンブレムを置く */
const center = (id: string) => (hasCrest(id) ? crestOf(id).replace('width="200" height="200"', 'x="22.5" y="10" width="45" height="40" preserveAspectRatio="none"') : '');
export const flagUrl = (id: string) => URLS[id] ?? `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="360" height="270" viewBox="0 0 90 60" preserveAspectRatio="none">${FLAGS[id] ?? '<rect width="90" height="60" fill="#8892a6"/>'}${center(id)}</svg>`)}`;
/** 名前の横に置く旗。クラブはエンブレムにする。名前が必ず並ぶので、読み上げでは飛ばす */
export const flagImg = (id: string) => `<img class="flag${hasCrest(id) ? ' crest' : ''}" src="${hasCrest(id) ? crestUrl(id) : flagUrl(id)}" alt="">`;

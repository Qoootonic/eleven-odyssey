import { crestUrl, hasCrest } from '../data/crests.ts';
import { flagUrl } from '../data/flags.ts';
import { esc } from './dom.ts';

/** 国は、上に略称、下に旗の盾。クラブはそれぞれのエンブレム */
export const emblem = (id: string, code: string) => hasCrest(id) ? `<img class="emblem" src="${crestUrl(id)}" alt="">` : `<svg class="emblem" viewBox="0 0 100 116" aria-hidden="true">
  <defs><clipPath id="em-${id}"><path d="M14 35H86V62C86 82 68 96 50 104C32 96 14 82 14 62Z"/></clipPath></defs>
  <path d="M50 3L95 13V62C95 89 72 105 50 114C28 105 5 89 5 62V13Z" fill="#0b1638" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/>
  <text x="50" y="29" text-anchor="middle" font-size="18" font-weight="900" letter-spacing="1.5" fill="#fff">${esc(code)}</text>
  <g clip-path="url(#em-${id})"><image href="${flagUrl(id)}" x="4" y="35" width="92" height="69"/><path d="M50 30H90V108H50Z" fill="#000" opacity=".1"/></g></svg>`;

/** 芝の上に置くボール */
export const ballSvg = (() => {
  const at = (r: number, deg: number, x = 50, y = 50) => { const a = (deg * Math.PI) / 180; return `${(x + Math.sin(a) * r).toFixed(1)} ${(y - Math.cos(a) * r).toFixed(1)}`; };
  const five = [0, 72, 144, 216, 288];
  const seams = five.map((d) => `M${at(16, d)}L${at(30, d)}M${at(30, d)}L${at(37, d + 27)}M${at(30, d)}L${at(37, d - 27)}M${at(37, d + 27)}L${at(37, d + 45)}`).join('');
  const patch = five.map((d) => `M${at(30, d)}L${at(38, d + 20)}L${at(52, d + 15)}L${at(52, d - 15)}L${at(38, d - 20)}Z`).join('');
  return `<svg class="vs-ball" viewBox="0 0 100 100" aria-hidden="true"><defs><radialGradient id="vb" cx=".38" cy=".26" r=".85"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".55" stop-color="#0b1c33" stop-opacity=".12"/><stop offset="1" stop-color="#04101f" stop-opacity=".78"/></radialGradient><clipPath id="vc"><circle cx="50" cy="50" r="48"/></clipPath></defs>
    <g clip-path="url(#vc)"><rect width="100" height="100" fill="#f7fafc"/><path d="${seams}" stroke="#8794a3" stroke-width="1.6" fill="none"/><path d="M${five.map((d) => at(16, d)).join('L')}Z${patch}" fill="#1a2230"/><rect width="100" height="100" fill="url(#vb)"/></g></svg>`;
})();

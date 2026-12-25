import type { Kit } from '../sim/types.ts';

/** ユニフォームの見本 */
export const kitSvg = (k: Kit, no = 10) => `<svg class="kit" viewBox="0 0 120 170" aria-hidden="true"><g stroke="#0a1740" stroke-width="2.5" stroke-linejoin="round">
  <path d="M40 8L18 18L4 46L22 54L28 44V92H92V44L98 54L116 46L102 18L80 8Q60 22 40 8Z" fill="${k.shirt}"/>
  <path d="M30 94H90L94 130H64L60 108L56 130H26Z" fill="${k.shorts}"/><path d="M32 138H52V164H32ZM68 138H88V164H68Z" fill="${k.socks}"/></g>
  <text x="60" y="76" text-anchor="middle" font-size="38" font-weight="900" font-family="Arial Black,Arial,sans-serif" fill="${k.num}">${no}</text></svg>`;
const SKIN = ['#f6d2b4', '#eebd94', '#cf9a6b', '#a06f48', '#6d4730'], HAIR = ['#17140f', '#4a3222', '#7a5230', '#d9b25c'];
export const LOOKS = { skin: SKIN, hair: HAIR };
export const faceSvg = (skin: number, hair: number, shirt: string) => `<svg class="face" viewBox="0 0 80 80" aria-hidden="true"><path d="M10 80Q12 58 40 58Q68 58 70 80Z" fill="${shirt}"/><path d="M33 48H47V62Q40 67 33 62Z" fill="${SKIN[skin]}"/><ellipse cx="40" cy="35" rx="16" ry="19" fill="${SKIN[skin]}"/><path d="M22 34Q20 10 40 10Q60 10 58 34Q54 22 40 22Q26 22 22 34Z" fill="${HAIR[hair]}"/></svg>`;

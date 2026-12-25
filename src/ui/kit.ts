import type { Kit } from '../sim/types.ts';
import { lum } from './color.ts';

/** ユニフォームの見本 */
const PATTERN = { stripe: 'M36 0H46V95H36ZM56 0H64V95H56ZM74 0H84V95H74ZM10 0H18V95H10ZM102 0H110V95H102Z', hoop: 'M0 10H120V22H0ZM0 34H120V46H0ZM0 58H120V70H0ZM0 82H120V94H0Z', check: Array.from({ length: 40 }, (_, i) => ((i >> 3) + i) % 2 ? `M${(i % 8) * 15} ${(i >> 3) * 19}h15v19h-15z` : '').join(''), half: 'M60 0H120V95H60Z', sleeve: 'M0 0H32L28 60H0ZM88 0H120V60H92Z', sash: 'M24 12L42 4L96 80V96H82Z' };
let uid = 0;
/** 服の模様。シャツの形で切り抜く */
const patSvg = (k: Kit) => { if (!k.pat) return ''; const id = `kp${++uid}`; return `<clipPath id="${id}"><path d="M40 8L18 18L4 46L22 54L28 44V92H92V44L98 54L116 46L102 18L80 8Q60 22 40 8Z"/></clipPath><path d="${PATTERN[k.pat]}" fill="${k.sub}" stroke="none" clip-path="url(#${id})"/>`; };
export const kitSvg = (k: Kit, no = 10) => `<svg class="kit" viewBox="0 0 120 170" aria-hidden="true"><g stroke="#0a1740" stroke-width="2.5" stroke-linejoin="round">
  <path d="M40 8L18 18L4 46L22 54L28 44V92H92V44L98 54L116 46L102 18L80 8Q60 22 40 8Z" fill="${k.shirt}"/>${patSvg(k)}
  <path d="M30 94H90L94 130H64L60 108L56 130H26Z" fill="${k.shorts}"/><path d="M32 138H52V164H32ZM68 138H88V164H68Z" fill="${k.socks}"/></g>
  <text x="60" y="76" text-anchor="middle" font-size="38" font-weight="900" font-family="Arial Black,Arial,sans-serif" ${k.pat && k.pat !== 'sleeve' ? `stroke="${lum(k.num) > 0.5 ? '#15181f' : '#f6f7fa'}" stroke-width="5" paint-order="stroke"` : ''} fill="${k.num}">${no}</text></svg>`;
const SKIN = ['#f3c9a8', '#eebd94', '#cf9a6b', '#a06f48', '#7a5036', '#573624'], HAIR = ['#17140f', '#4a3222', '#7a5230', '#d9b25c'];
export const LOOKS = { skin: SKIN, hair: HAIR };
export const faceSvg = (skin: number, hair: number, shirt: string) => `<svg class="face" viewBox="0 0 80 80" aria-hidden="true"><path d="M10 80Q12 58 40 58Q68 58 70 80Z" fill="${shirt}"/><path d="M33 48H47V62Q40 67 33 62Z" fill="${SKIN[skin]}"/><ellipse cx="40" cy="35" rx="16" ry="19" fill="${SKIN[skin]}"/><path d="M22 34Q20 10 40 10Q60 10 58 34Q54 22 40 22Q26 22 22 34Z" fill="${HAIR[hair]}"/></svg>`;

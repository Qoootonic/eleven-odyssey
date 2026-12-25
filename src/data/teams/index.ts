import type { TeamData } from '../../sim/types.ts';
import { CLUBS } from '../clubs.ts';
import { LEAGUES, type League } from '../leagues.ts';
import japan from './japan.json' with { type: 'json' };
import czechia from './czechia.json' with { type: 'json' };
import mexico from './mexico.json' with { type: 'json' };
import southafrica from './southafrica.json' with { type: 'json' };
import korea from './korea.json' with { type: 'json' };
import bosnia from './bosnia.json' with { type: 'json' };
import canada from './canada.json' with { type: 'json' };
import qatar from './qatar.json' with { type: 'json' };
import switzerland from './switzerland.json' with { type: 'json' };
import brazil from './brazil.json' with { type: 'json' };
import haiti from './haiti.json' with { type: 'json' };
import morocco from './morocco.json' with { type: 'json' };
import scotland from './scotland.json' with { type: 'json' };
import australia from './australia.json' with { type: 'json' };
import paraguay from './paraguay.json' with { type: 'json' };
import turkey from './turkey.json' with { type: 'json' };
import usa from './usa.json' with { type: 'json' };
import curacao from './curacao.json' with { type: 'json' };
import ecuador from './ecuador.json' with { type: 'json' };
import germany from './germany.json' with { type: 'json' };
import ivorycoast from './ivorycoast.json' with { type: 'json' };
import netherlands from './netherlands.json' with { type: 'json' };
import sweden from './sweden.json' with { type: 'json' };
import tunisia from './tunisia.json' with { type: 'json' };
import belgium from './belgium.json' with { type: 'json' };
import egypt from './egypt.json' with { type: 'json' };
import iran from './iran.json' with { type: 'json' };
import newzealand from './newzealand.json' with { type: 'json' };
import capeverde from './capeverde.json' with { type: 'json' };
import saudiarabia from './saudiarabia.json' with { type: 'json' };
import spain from './spain.json' with { type: 'json' };
import uruguay from './uruguay.json' with { type: 'json' };
import france from './france.json' with { type: 'json' };
import iraq from './iraq.json' with { type: 'json' };
import norway from './norway.json' with { type: 'json' };
import senegal from './senegal.json' with { type: 'json' };
import algeria from './algeria.json' with { type: 'json' };
import argentina from './argentina.json' with { type: 'json' };
import austria from './austria.json' with { type: 'json' };
import jordan from './jordan.json' with { type: 'json' };
import colombia from './colombia.json' with { type: 'json' };
import drcongo from './drcongo.json' with { type: 'json' };
import portugal from './portugal.json' with { type: 'json' };
import uzbekistan from './uzbekistan.json' with { type: 'json' };
import croatia from './croatia.json' with { type: 'json' };
import england from './england.json' with { type: 'json' };
import ghana from './ghana.json' with { type: 'json' };
import panama from './panama.json' with { type: 'json' };
import norden from './norden.json' with { type: 'json' };
import solaria from './solaria.json' with { type: 'json' };
/** 48か国を12組に分けたもの。大会の組み合わせの元になる */
export const GROUPS: string[][] = [
  ['czechia', 'mexico', 'southafrica', 'korea'],
  ['bosnia', 'canada', 'qatar', 'switzerland'],
  ['brazil', 'haiti', 'morocco', 'scotland'],
  ['australia', 'paraguay', 'turkey', 'usa'],
  ['curacao', 'ecuador', 'germany', 'ivorycoast'],
  ['japan', 'netherlands', 'sweden', 'tunisia'],
  ['belgium', 'egypt', 'iran', 'newzealand'],
  ['capeverde', 'saudiarabia', 'spain', 'uruguay'],
  ['france', 'iraq', 'norway', 'senegal'],
  ['algeria', 'argentina', 'austria', 'jordan'],
  ['colombia', 'drcongo', 'portugal', 'uzbekistan'],
  ['croatia', 'england', 'ghana', 'panama'],
];
export const TEAMS = [japan, czechia, mexico, southafrica, korea, bosnia, canada, qatar, switzerland, brazil, haiti, morocco, scotland, australia, paraguay, turkey, usa, curacao, ecuador, germany, ivorycoast, netherlands, sweden, tunisia, belgium, egypt, iran, newzealand, capeverde, saudiarabia, spain, uruguay, france, iraq, norway, senegal, algeria, argentina, austria, jordan, colombia, drcongo, portugal, uzbekistan, croatia, england, ghana, panama, norden, solaria] as unknown as TeamData[];
/** 架空の2チームを除いた48か国 */
export const NATIONS = TEAMS.slice(0, 48);
/** 国と、架空クラブと、各国のリーグのクラブ */
export const ALL: TeamData[] = [...TEAMS, ...CLUBS, ...LEAGUES.flatMap((l) => l.teams)];
/** チーム選びの棚。国・各国のリーグ・架空のリーグに分ける */
export const SHELVES: League[] = [{ id: 'world', name: '世界の代表', teams: [TEAMS[0], ...NATIONS.slice(1).sort((a, b) => a.name.localeCompare(b.name, 'ja'))] }, ...LEAGUES, { id: 'orig', name: '架空のクラブ', teams: [...CLUBS, ...TEAMS.slice(48)] }];
const shelfBy = new Map(SHELVES.flatMap((s) => s.teams.map((t) => [t.id, s])));
export const shelfOf = (id: string) => shelfBy.get(id)!;
const byId = new Map(ALL.map((t) => [t.id, t]));
export const teamOf = (id: string) => byId.get(id)!;
/** 経営モードのクラブのように、遊んでいる間だけあるチーム。ALL の後ろに並べ、棚には出さない */
export const FIXED = ALL.length;
export function setExtra(l: TeamData[]) {
  for (const t of ALL.splice(FIXED)) byId.delete(t.id);
  for (const t of l) { ALL.push(t); byId.set(t.id, t); }
}
export const isExtra = (id: string) => ALL.findIndex((t) => t.id === id) >= FIXED;

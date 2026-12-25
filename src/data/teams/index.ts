import type { TeamData } from '../../sim/types.ts';
import japan from './japan.json' with { type: 'json' };
import norden from './norden.json' with { type: 'json' };
import solaria from './solaria.json' with { type: 'json' };
export const TEAMS = [japan, norden, solaria] as unknown as TeamData[];

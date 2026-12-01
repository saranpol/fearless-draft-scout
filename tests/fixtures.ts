// Synthetic test fixtures. Entirely made up; no GRID data is used in tests.

import { DRAFT_ORDER } from '../src/core/fearless.ts';
import { ROLES, type Dataset, type DraftAction, type Game, type GameTeam, type Series } from '../src/core/types.ts';

let gid = 0;

export interface GameSpec {
  /** First-pick team id. */
  fp: string;
  sp: string;
  /** Five champions per team in role order TOP JNG MID BOT SUP. */
  picks: Record<string, string[]>;
  /** Bans in draft order per team (5 each). */
  bans?: Record<string, string[]>;
  winner: string;
  blue?: string;
  patch?: string;
  date?: string;
}

export function makeGame(seriesId: string, number: number, spec: GameSpec): Game {
  const order: Record<string, number> = { [spec.fp]: 0, [spec.sp]: 0 };
  const banIdx: Record<string, number> = { [spec.fp]: 0, [spec.sp]: 0 };
  // Picks go into the draft in role order; that is fine for tests.
  const draft: DraftAction[] = DRAFT_ORDER.map((slot) => {
    const team = slot.who === 'FP' ? spec.fp : spec.sp;
    let champ: string;
    if (slot.type === 'pick') champ = spec.picks[team][order[team]++];
    else {
      const k = banIdx[team]++;
      champ = spec.bans?.[team]?.[k] ?? `Ban-${team}-${seriesId}-${number}-${k}`;
    }
    return { seq: slot.seq, type: slot.type, teamId: team, champ };
  });
  const blue = spec.blue ?? spec.fp;
  const team = (id: string): GameTeam => ({
    teamId: id,
    name: `Team ${id}`,
    side: id === blue ? 'blue' : 'red',
    won: id === spec.winner,
    kills: 10,
    players: spec.picks[id].map((champ, i) => ({ playerId: `${id}-p${i}`, name: `${id}${ROLES[i]}`, role: ROLES[i], champ })),
    firsts: { firstBlood: id === spec.winner, firstDragon: id === spec.winner },
  });
  return {
    gameId: `g${++gid}`,
    seriesId,
    number,
    patch: spec.patch ?? '16.1',
    startedAt: spec.date ?? `2026-01-${String(10 + (gid % 18)).padStart(2, '0')}T10:${String(gid % 60).padStart(2, '0')}:00Z`,
    durationSec: 1800,
    teams: [team(spec.fp), team(spec.sp)],
    draft,
    fpTeamId: spec.fp,
    draftComplete: true,
  };
}

export function makeSeries(id: string, teams: [string, string], specs: GameSpec[], opts: { bestOf?: number; date?: string; league?: string } = {}): Series {
  return {
    seriesId: id,
    league: opts.league ?? 'LCS',
    event: `${opts.league ?? 'LCS'} - Test`,
    stage: 'Regular Season',
    scheduled: opts.date ?? '2026-01-10T10:00:00Z',
    format: `best-of-${opts.bestOf ?? 3}`,
    bestOf: opts.bestOf ?? 3,
    valid: true,
    teamIds: teams,
    games: specs.map((s, i) => makeGame(id, i + 1, { ...s, date: s.date ?? opts.date?.replace('10:00', `1${i}:00`) })),
  };
}

export function makeDataset(series: Series[]): Dataset {
  const teams: Dataset['teams'] = {};
  for (const s of series) for (const t of s.teamIds) teams[t] = { teamId: t, name: `Team ${t}`, otherNames: [] };
  return { schema: 1, builtAt: '2026-01-01T00:00:00Z', source: 'test', series, teams };
}

export const A_POOL = ['Rumble', 'Vi', 'Azir', 'Varus', 'Rell'];
export const B_POOL = ['Gnar', 'Sejuani', 'Orianna', 'Ezreal', 'Nautilus'];

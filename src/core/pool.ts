// Fearless pool depletion: what is left of a team's comfort pool in Games 2-5.

import { fearlessLocks, type RuleSet, type SeriesGamePicks } from './fearless.ts';
import { rolePools, type RolePool } from './tendencies.ts';
import { ROLES, type Role, type TeamGameView } from './types.ts';

export interface RoleForecastGame {
  game: number;
  /** Share of this role's historical games played on champions still available. */
  available: number;
  /** Comfort (top-3) champions no longer available, with why. */
  goneStaples: { champ: string; reason: string }[];
  /** The champion we expect them to reach for (most played still available). */
  expected: string | null;
}

export interface RoleForecast {
  role: Role;
  pool: RolePool;
  games: RoleForecastGame[];
}

export interface PoolForecastInput {
  rules: RuleSet;
  teamId: string;
  otherTeamId: string;
  /** Games already played in the series being tracked. */
  played: SeriesGamePicks[];
  views: TeamGameView[];
  /** The other team's views, used to project which champions they will use up. */
  otherViews: TeamGameView[];
}

/**
 * Forecast a team's remaining pool per role for every game of the series.
 * Played games use the real picks; future games are projected by letting both
 * teams play their most-played available champion per role (a transparent,
 * deliberately simple assumption, labelled as such in the UI).
 */
export function forecastPools(input: PoolForecastInput): RoleForecast[] {
  const { rules, teamId, otherTeamId } = input;
  const pools = rolePools(input.views);
  const otherPools = rolePools(input.otherViews);
  const timeline: SeriesGamePicks[] = [...input.played].sort((a, b) => a.number - b.number);
  const firstFuture = (timeline[timeline.length - 1]?.number ?? 0) + 1;

  // Project the remaining games.
  for (let g = firstFuture; g <= rules.bestOf; g++) {
    const picks: { teamId: string; champ: string }[] = [];
    const taken = new Set<string>();
    for (const [tid, ps] of [[teamId, pools], [otherTeamId, otherPools]] as const) {
      const locks = fearlessLocks(rules, timeline, g, tid);
      for (const pool of ps) {
        const c = pool.champs.find((x) => !locks.has(x.champ) && !taken.has(x.champ));
        if (c) { picks.push({ teamId: tid, champ: c.champ }); taken.add(c.champ); }
      }
    }
    timeline.push({ number: g, picks });
  }

  return pools.map((pool) => {
    const total = pool.champs.reduce((a, c) => a + c.games, 0) || 1;
    const staples = pool.champs.slice(0, 3);
    const games: RoleForecastGame[] = [];
    for (let g = 1; g <= rules.bestOf; g++) {
      const locks = fearlessLocks(rules, timeline, g, teamId);
      const avail = pool.champs.filter((c) => !locks.has(c.champ));
      const gone = staples.filter((c) => locks.has(c.champ)).map((c) => {
        const l = locks.get(c.champ)!;
        const who = l.teamId === teamId ? 'they' : 'opponent';
        const projected = l.game >= firstFuture ? ' (projected)' : '';
        return { champ: c.champ, reason: `${who} played it in G${l.game}${projected}` };
      });
      games.push({
        game: g,
        available: avail.reduce((a, c) => a + c.games, 0) / total,
        goneStaples: gone,
        expected: avail[0]?.champ ?? null,
      });
    }
    return { role: pool.role, pool, games };
  });
}

export interface SeriesTimeline {
  seriesId: string;
  label: string;
  date: string;
  opponent: string;
  result: string;
  games: { number: number; won: boolean; side: string; picks: { role: Role; champ: string }[] }[];
}

/** Real multi-game series of this team, newest first: what they actually drafted game by game. */
export function seriesTimelines(views: TeamGameView[], minGames = 3): SeriesTimeline[] {
  const bySeries = new Map<string, TeamGameView[]>();
  for (const v of views) bySeries.set(v.series.seriesId, [...(bySeries.get(v.series.seriesId) ?? []), v]);
  const out: SeriesTimeline[] = [];
  for (const vs of bySeries.values()) {
    if (vs.length < minGames) continue;
    vs.sort((a, b) => a.game.number - b.game.number);
    const s = vs[0].series;
    const w = vs.filter((v) => v.us.won).length;
    out.push({
      seriesId: s.seriesId,
      label: `${s.event} · ${s.stage}`,
      date: s.scheduled.slice(0, 10),
      opponent: vs[0].them.name,
      result: `${w}-${vs.length - w}`,
      games: vs.map((v) => ({
        number: v.game.number,
        won: v.us.won,
        side: v.us.side,
        picks: ROLES.map((role) => ({ role, champ: v.us.players.find((p) => p.role === role)?.champ ?? '?' })),
      })),
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

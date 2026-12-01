// Dataset helpers: filtering, per-team views, coverage summary.

import type { Dataset, Game, Series, TeamGameView } from './types.ts';

export interface Filter {
  leagues?: string[];
  /** ISO date (inclusive). */
  from?: string;
  to?: string;
  patches?: string[];
  includeInvalid?: boolean;
}

export function usableGames(s: Series): Game[] {
  return s.games.filter((g) => g.draftComplete && g.teams.some((t) => t.won));
}

export function filterSeries(ds: Dataset, f: Filter = {}): Series[] {
  return ds.series.filter((s) => {
    if (!f.includeInvalid && !s.valid) return false;
    if (f.leagues?.length && !f.leagues.includes(s.league)) return false;
    const d = s.scheduled.slice(0, 10);
    if (f.from && d < f.from) return false;
    if (f.to && d > f.to) return false;
    return true;
  });
}

export function teamName(ds: Dataset, teamId: string): string {
  return ds.teams[teamId]?.name ?? teamId;
}

export function viewFor(game: Game, series: Series, teamId: string): TeamGameView | null {
  const us = game.teams.find((t) => t.teamId === teamId);
  const them = game.teams.find((t) => t.teamId !== teamId);
  if (!us || !them) return null;
  return {
    game,
    series,
    us,
    them,
    draftPos: game.fpTeamId ? (game.fpTeamId === teamId ? 'FP' : 'SP') : null,
    ourBans: game.draft.filter((d) => d.type === 'ban' && d.teamId === teamId),
    theirBans: game.draft.filter((d) => d.type === 'ban' && d.teamId !== teamId),
    ourPicks: game.draft.filter((d) => d.type === 'pick' && d.teamId === teamId),
    theirPicks: game.draft.filter((d) => d.type === 'pick' && d.teamId !== teamId),
  };
}

/** All usable games of a team, oldest first. */
export function teamGames(series: Series[], teamId: string, patches?: string[]): TeamGameView[] {
  const out: TeamGameView[] = [];
  for (const s of series) {
    if (!s.teamIds.includes(teamId)) continue;
    for (const g of usableGames(s)) {
      if (patches?.length && !patches.includes(g.patch)) continue;
      const v = viewFor(g, s, teamId);
      if (v) out.push(v);
    }
  }
  return out.sort((a, b) => (a.game.startedAt || a.series.scheduled).localeCompare(b.game.startedAt || b.series.scheduled));
}

export interface TeamSummary {
  teamId: string;
  name: string;
  leagues: string[];
  games: number;
  series: number;
  lastPlayed: string;
}

export function teamSummaries(ds: Dataset, series: Series[]): TeamSummary[] {
  const m = new Map<string, TeamSummary>();
  for (const s of series) {
    const n = usableGames(s).length;
    if (!n) continue;
    for (const id of s.teamIds) {
      const t = m.get(id) ?? { teamId: id, name: teamName(ds, id), leagues: [], games: 0, series: 0, lastPlayed: '' };
      t.games += n;
      t.series++;
      if (!t.leagues.includes(s.league)) t.leagues.push(s.league);
      if (s.scheduled > t.lastPlayed) t.lastPlayed = s.scheduled;
      m.set(id, t);
    }
  }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export interface Coverage {
  series: number;
  seriesValid: number;
  games: number;
  gamesWithFullDraft: number;
  byLeague: Record<string, { series: number; games: number; first: string; last: string }>;
  byFormat: Record<string, number>;
  patches: string[];
  dateRange: [string, string];
  champions: number;
}

export function coverageOf(ds: Dataset): Coverage {
  const byLeague: Coverage['byLeague'] = {};
  const byFormat: Record<string, number> = {};
  const patches = new Set<string>();
  const champs = new Set<string>();
  let games = 0, full = 0, valid = 0;
  for (const s of ds.series) {
    if (s.valid) valid++;
    const L = (byLeague[s.league] ??= { series: 0, games: 0, first: s.scheduled, last: s.scheduled });
    L.series++;
    L.games += s.games.length;
    if (s.scheduled < L.first) L.first = s.scheduled;
    if (s.scheduled > L.last) L.last = s.scheduled;
    byFormat[`bo${s.bestOf}`] = (byFormat[`bo${s.bestOf}`] ?? 0) + 1;
    for (const g of s.games) {
      games++;
      if (g.draftComplete) full++;
      if (g.patch) patches.add(g.patch);
      for (const d of g.draft) champs.add(d.champ);
    }
  }
  const dates = ds.series.map((s) => s.scheduled.slice(0, 10)).sort();
  return {
    series: ds.series.length,
    seriesValid: valid,
    games,
    gamesWithFullDraft: full,
    byLeague,
    byFormat,
    patches: [...patches].sort(comparePatch),
    dateRange: [dates[0] ?? '', dates[dates.length - 1] ?? ''],
    champions: champs.size,
  };
}

export function comparePatch(a: string, b: string): number {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export function allChampions(series: Series[]): string[] {
  const s = new Set<string>();
  for (const x of series) for (const g of x.games) for (const d of g.draft) s.add(d.champ);
  return [...s].sort((a, b) => a.localeCompare(b));
}

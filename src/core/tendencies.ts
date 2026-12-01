// Opponent draft tendencies: what repeats, by phase, side, role, patch and Fearless game number.

import { ROLES, type FirstObjective, type Role, type TeamGameView } from './types.ts';
import { countBy, topN, wilson, type Rate } from './stats.ts';

export function roleOfPick(v: TeamGameView, champ: string): Role | null {
  return v.us.players.find((p) => p.champ === champ)?.role ?? v.them.players.find((p) => p.champ === champ)?.role ?? null;
}

export interface ChampCount {
  champ: string;
  count: number;
  n: number;
  share: Rate;
}

function toCounts(m: Map<string, number>, n: number, limit: number): ChampCount[] {
  return topN(m, limit).map(([champ, count]) => ({ champ, count, n, share: wilson(count, n) }));
}

export type BanPhase = 'first' | 'ban1' | 'ban2' | 'all';

export function banPriority(views: TeamGameView[], phase: BanPhase = 'first', draftPos?: 'FP' | 'SP', limit = 8): ChampCount[] {
  const vs = draftPos ? views.filter((v) => v.draftPos === draftPos) : views;
  const champs: string[] = [];
  for (const v of vs) {
    const bans = v.ourBans;
    if (phase === 'first') { if (bans[0]) champs.push(bans[0].champ); }
    else for (const b of bans) if (phase === 'all' || (phase === 'ban1' ? b.seq <= 6 : b.seq >= 13)) champs.push(b.champ);
  }
  return toCounts(countBy(champs, (c) => c), vs.length, limit);
}

/** Champions other teams ban against this team (what the league respects). */
export function targetBans(views: TeamGameView[], limit = 8): ChampCount[] {
  return toCounts(countBy(views.flatMap((v) => v.theirBans.map((b) => b.champ)), (c) => c), views.length, limit);
}

export function firstPickPriority(views: TeamGameView[], draftPos?: 'FP' | 'SP', limit = 8): { champs: ChampCount[]; roles: ChampCount[] } {
  const vs = draftPos ? views.filter((v) => v.draftPos === draftPos) : views;
  const first = vs.map((v) => v.ourPicks[0]).filter(Boolean);
  const champs = toCounts(countBy(first, (p) => p.champ), vs.length, limit);
  const roles = toCounts(countBy(vs.filter((v) => v.ourPicks[0]), (v) => roleOfPick(v, v.ourPicks[0].champ)), vs.length, 5);
  return { champs, roles };
}

/** Share of games in which each role was locked in the first pick phase (picks 1-3). */
export function phase1RolePriority(views: TeamGameView[]): { role: Role; share: Rate }[] {
  return ROLES.map((role) => {
    const k = views.filter((v) => v.ourPicks.filter((p) => p.seq <= 12).some((p) => roleOfPick(v, p.champ) === role)).length;
    return { role, share: wilson(k, views.length) };
  }).sort((a, b) => b.share.rate - a.share.rate);
}

export interface ChampRow {
  champ: string;
  roles: Role[];
  picks: number;
  wins: number;
  bansBy: number;
  bansAgainst: number;
  /** Picked or banned by this team, or banned against them, as a share of games. */
  presence: number;
  lastPlayed: string;
  winRate: Rate;
}

export function championTable(views: TeamGameView[]): ChampRow[] {
  const rows = new Map<string, ChampRow>();
  const get = (c: string) => {
    let r = rows.get(c);
    if (!r) { r = { champ: c, roles: [], picks: 0, wins: 0, bansBy: 0, bansAgainst: 0, presence: 0, lastPlayed: '', winRate: wilson(0, 0) }; rows.set(c, r); }
    return r;
  };
  for (const v of views) {
    const present = new Set<string>();
    for (const p of v.us.players) {
      const r = get(p.champ);
      r.picks++;
      if (v.us.won) r.wins++;
      if (!r.roles.includes(p.role)) r.roles.push(p.role);
      r.lastPlayed = v.game.startedAt || v.series.scheduled;
      present.add(p.champ);
    }
    for (const b of v.ourBans) { get(b.champ).bansBy++; present.add(b.champ); }
    for (const b of v.theirBans) { get(b.champ).bansAgainst++; present.add(b.champ); }
    for (const c of present) get(c).presence++;
  }
  const n = views.length || 1;
  return [...rows.values()]
    .map((r) => ({ ...r, presence: r.presence / n, winRate: wilson(r.wins, r.picks) }))
    .sort((a, b) => b.picks - a.picks || b.presence - a.presence);
}

export interface RolePool {
  role: Role;
  games: number;
  /** Main player(s) in this role in the window, most games first. */
  players: { name: string; games: number }[];
  champs: { champ: string; games: number; wins: number; lastPlayed: string }[];
}

/** Champion pool per role, from the champions this team actually played. */
export function rolePools(views: TeamGameView[]): RolePool[] {
  return ROLES.map((role) => {
    const champs = new Map<string, { champ: string; games: number; wins: number; lastPlayed: string }>();
    const players = new Map<string, number>();
    let games = 0;
    for (const v of views) {
      const p = v.us.players.find((x) => x.role === role);
      if (!p) continue;
      games++;
      players.set(p.name, (players.get(p.name) ?? 0) + 1);
      const c = champs.get(p.champ) ?? { champ: p.champ, games: 0, wins: 0, lastPlayed: '' };
      c.games++;
      if (v.us.won) c.wins++;
      c.lastPlayed = v.game.startedAt || v.series.scheduled;
      champs.set(p.champ, c);
    }
    return {
      role,
      games,
      players: topN(players, 3).map(([name, g]) => ({ name, games: g })),
      champs: [...champs.values()].sort((a, b) => b.games - a.games || b.wins - a.wins),
    };
  });
}

/** Top-k champions per role = the team's comfort picks. */
export function comfortSet(views: TeamGameView[], perRole = 3): Set<string> {
  const s = new Set<string>();
  for (const pool of rolePools(views)) for (const c of pool.champs.slice(0, perRole)) s.add(c.champ);
  return s;
}

export interface GameNumberBucket {
  bucket: string;
  games: number;
  wins: Rate;
  /** Share of picks that are in the team's comfort set (top-3 per role over the window). */
  comfortShare: Rate;
  /** Share of picks the team had never played before in the window (chronological). */
  newChampShare: Rate;
  /** Phase-1 role priority: which role they lock first. */
  firstPickRoles: ChampCount[];
  topPicks: ChampCount[];
  blindRole: ChampCount[];
}

/**
 * How the draft shifts with the series game number under Fearless: Game 1, Game 2, Game 3+
 * (or each of 3, 4, 5 when `split` is true). Only Bo3/Bo5 series are used.
 */
export function fearlessShift(views: TeamGameView[], split = false): GameNumberBucket[] {
  const comfort = comfortSet(views);
  const seen = new Set<string>();
  const novel = new Map<TeamGameView, number>();
  for (const v of views) {
    let k = 0;
    for (const p of v.us.players) { if (!seen.has(p.champ)) k++; }
    novel.set(v, k);
    for (const p of v.us.players) seen.add(p.champ);
  }
  const multi = views.filter((v) => v.series.bestOf > 1);
  const keyOf = (n: number) => (n === 1 ? 'Game 1' : n === 2 ? 'Game 2' : split ? `Game ${n}` : 'Game 3+');
  const buckets = split ? ['Game 1', 'Game 2', 'Game 3', 'Game 4', 'Game 5'] : ['Game 1', 'Game 2', 'Game 3+'];
  return buckets.map((bucket) => {
    const vs = multi.filter((v) => keyOf(v.game.number) === bucket);
    const picks = vs.flatMap((v) => v.us.players.map((p) => p.champ));
    const comfortK = picks.filter((c) => comfort.has(c)).length;
    const newK = vs.reduce((a, v) => a + (novel.get(v) ?? 0), 0);
    const first = vs.filter((v) => v.ourPicks[0]);
    return {
      bucket,
      games: vs.length,
      wins: wilson(vs.filter((v) => v.us.won).length, vs.length),
      comfortShare: wilson(comfortK, picks.length),
      newChampShare: wilson(newK, picks.length),
      firstPickRoles: toCounts(countBy(first, (v) => roleOfPick(v, v.ourPicks[0].champ)), first.length, 5),
      topPicks: toCounts(countBy(picks, (c) => c), vs.length, 6),
      blindRole: toCounts(countBy(first, (v) => roleOfPick(v, v.ourPicks[0].champ)), first.length, 2),
    };
  });
}

export interface PatchRow {
  patch: string;
  games: number;
  wins: number;
  topPicks: ChampCount[];
  firstBans: ChampCount[];
}

export function byPatch(views: TeamGameView[]): PatchRow[] {
  const m = new Map<string, TeamGameView[]>();
  for (const v of views) m.set(v.game.patch, [...(m.get(v.game.patch) ?? []), v]);
  return [...m.entries()].map(([patch, vs]) => ({
    patch,
    games: vs.length,
    wins: vs.filter((v) => v.us.won).length,
    topPicks: toCounts(countBy(vs.flatMap((v) => v.us.players.map((p) => p.champ)), (c) => c), vs.length, 5),
    firstBans: banPriority(vs, 'first', undefined, 3),
  }));
}

export interface SideSplit {
  blue: Rate;
  red: Rate;
  fp: Rate;
  sp: Rate;
  overall: Rate;
}

export function sideSplit(views: TeamGameView[]): SideSplit {
  const wr = (vs: TeamGameView[]) => wilson(vs.filter((v) => v.us.won).length, vs.length);
  return {
    blue: wr(views.filter((v) => v.us.side === 'blue')),
    red: wr(views.filter((v) => v.us.side === 'red')),
    fp: wr(views.filter((v) => v.draftPos === 'FP')),
    sp: wr(views.filter((v) => v.draftPos === 'SP')),
    overall: wr(views),
  };
}

export const OBJECTIVE_LABEL: Record<FirstObjective, string> = {
  firstBlood: 'First blood',
  firstVoidGrub: 'First void grub',
  firstDragon: 'First dragon',
  firstHerald: 'First Rift Herald',
  firstTower: 'First tower',
  firstBaron: 'First Baron',
};

export interface ObjectiveRow {
  objective: FirstObjective;
  taken: Rate;
  winWhenTaken: Rate;
  winWhenNot: Rate;
}

/** Early-objective tendencies: how often they secure each "first", and what it is worth to them. */
export function firstObjectives(views: TeamGameView[]): ObjectiveRow[] {
  return (Object.keys(OBJECTIVE_LABEL) as FirstObjective[]).map((o) => {
    // Only games where someone took it (no Baron in a short game, missing feed data, ...).
    const known = views.filter((v) => v.us.firsts[o] || v.them.firsts[o]);
    const took = known.filter((v) => v.us.firsts[o]);
    const not = known.filter((v) => !v.us.firsts[o]);
    return {
      objective: o,
      taken: wilson(took.length, known.length),
      winWhenTaken: wilson(took.filter((v) => v.us.won).length, took.length),
      winWhenNot: wilson(not.filter((v) => v.us.won).length, not.length),
    };
  });
}

/**
 * Observational "what if we take it away" stat: their win rate in games where `champ`
 * was off the table for them (banned by either side, or used under Fearless) vs games
 * where it was available. Not causal; shown with sample sizes.
 */
export function offTableImpact(views: TeamGameView[], champ: string, previousPicksByGame?: Map<string, Set<string>>) {
  const off: TeamGameView[] = [];
  const on: TeamGameView[] = [];
  const picked: TeamGameView[] = [];
  for (const v of views) {
    const banned = v.game.draft.some((d) => d.type === 'ban' && d.champ === champ);
    const theyPicked = v.us.players.some((p) => p.champ === champ);
    const oppPicked = v.them.players.some((p) => p.champ === champ);
    const lockedByFearless = previousPicksByGame?.get(v.game.gameId)?.has(champ) ?? false;
    if (banned || oppPicked || lockedByFearless) off.push(v);
    else {
      on.push(v);
      if (theyPicked) picked.push(v);
    }
  }
  const wr = (vs: TeamGameView[]) => wilson(vs.filter((v) => v.us.won).length, vs.length);
  return { off: wr(off), on: wr(on), picked: wr(picked) };
}

/** For each game, the champions already played earlier in the same series (by either team). */
export function previousSeriesPicks(views: TeamGameView[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const v of views) {
    const prev = new Set<string>();
    for (const g of v.series.games) if (g.number < v.game.number) for (const t of g.teams) for (const p of t.players) prev.add(p.champ);
    out.set(v.game.gameId, prev);
  }
  return out;
}

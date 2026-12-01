// Shared data model. Everything here is built from GRID series feeds on the
// user's own machine; none of it is shipped with the app (see README, "Data licence").

export const ROLES = ['TOP', 'JNG', 'MID', 'BOT', 'SUP'] as const;
export type Role = (typeof ROLES)[number];

export type Side = 'blue' | 'red';

export interface DraftAction {
  /** 1-based position in the 20-step tournament draft. */
  seq: number;
  type: 'ban' | 'pick';
  teamId: string;
  champ: string;
}

export interface GamePlayer {
  playerId: string;
  name: string;
  /** Inferred by core/roles.ts (GRID does not label roles; its player order is not role order). */
  role: Role;
  champ: string;
  /** Raw role signals from the final game state: lane minions, jungle monsters, support-item flag. */
  sig?: { cs: number; jcs: number; sup: boolean };
}

/** Objectives GRID marks with `completedFirst` on the team's state. */
export type FirstObjective = 'firstBlood' | 'firstTower' | 'firstDragon' | 'firstVoidGrub' | 'firstHerald' | 'firstBaron';

export interface GameTeam {
  teamId: string;
  name: string;
  side: Side;
  won: boolean;
  kills: number;
  players: GamePlayer[];
  firsts: Partial<Record<FirstObjective, boolean>>;
}

export interface Game {
  gameId: string;
  seriesId: string;
  /** 1-based game number within the series. */
  number: number;
  patch: string;
  startedAt: string;
  durationSec: number;
  teams: [GameTeam, GameTeam];
  draft: DraftAction[];
  /** Team that made the first draft action (first-pick team). Not always blue side in 2026 ("First Selection"). */
  fpTeamId: string | null;
  draftComplete: boolean;
}

export interface Series {
  seriesId: string;
  league: string;
  event: string;
  stage: string;
  scheduled: string;
  /** e.g. 'best-of-3' as GRID reports it. */
  format: string;
  bestOf: number;
  valid: boolean;
  teamIds: [string, string];
  games: Game[];
}

export interface TeamInfo {
  teamId: string;
  name: string;
  otherNames: string[];
}

export interface Dataset {
  schema: 1;
  builtAt: string;
  source: string;
  series: Series[];
  teams: Record<string, TeamInfo>;
}

/** A game as seen from one team's perspective; the unit most stats work on. */
export interface TeamGameView {
  game: Game;
  series: Series;
  us: GameTeam;
  them: GameTeam;
  /** 'FP' if this team made the first draft action. */
  draftPos: 'FP' | 'SP' | null;
  ourBans: DraftAction[];
  theirBans: DraftAction[];
  ourPicks: DraftAction[];
  theirPicks: DraftAction[];
}

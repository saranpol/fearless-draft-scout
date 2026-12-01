// App-level types and the series tracker (Draft Board) state.

import { DEFAULT_RULES, picksOf, type RuleSet, type SeriesGamePicks } from '../core/fearless.ts';
import type { TeamSummary } from '../core/dataset.ts';
import type { WinModel } from '../core/winmodel.ts';
import type { Dataset, Role, Series, TeamGameView } from '../core/types.ts';

export interface BoardGame {
  number: number;
  fpTeamId: string;
  blueTeamId: string;
  actions: { seq: number; champ: string }[];
  winner: string | null;
}

export interface BoardState {
  usId: string;
  oppId: string;
  rules: RuleSet;
  games: BoardGame[];
  current: number;
}

export function newBoard(usId: string, oppId: string, rules: RuleSet = DEFAULT_RULES): BoardState {
  return { usId, oppId, rules, games: [{ number: 1, fpTeamId: usId, blueTeamId: usId, actions: [], winner: null }], current: 1 };
}

export function currentGame(b: BoardState): BoardGame {
  return b.games.find((g) => g.number === b.current) ?? b.games[0];
}

/** Picks of games before `number`, in the shape the rules engine wants. */
export function playedBefore(b: BoardState, number: number): SeriesGamePicks[] {
  return b.games
    .filter((g) => g.number < number)
    .map((g) => ({ number: g.number, picks: picksOf({ fpTeamId: g.fpTeamId, spTeamId: g.fpTeamId === b.usId ? b.oppId : b.usId, actions: g.actions }) }));
}

export function spOf(b: BoardState, g: BoardGame): string {
  return g.fpTeamId === b.usId ? b.oppId : b.usId;
}

export function seriesScore(b: BoardState): [number, number] {
  return [b.games.filter((g) => g.winner === b.usId).length, b.games.filter((g) => g.winner === b.oppId).length];
}

export function seriesOver(b: BoardState): boolean {
  const need = Math.floor(b.rules.bestOf / 2) + 1;
  const [u, o] = seriesScore(b);
  return u >= need || o >= need;
}

const BOARD_KEY = 'fds-board-v1';
export function saveBoard(b: BoardState): void {
  try { localStorage.setItem(BOARD_KEY, JSON.stringify(b)); } catch { /* ignore */ }
}
export function loadBoard(): BoardState | null {
  try { return JSON.parse(localStorage.getItem(BOARD_KEY) ?? 'null') as BoardState | null; } catch { return null; }
}

export interface Ctx {
  ds: Dataset;
  /** Series inside the scouting window (tendencies). */
  series: Series[];
  us: TeamSummary;
  opp: TeamSummary;
  usViews: TeamGameView[];
  oppViews: TeamGameView[];
  model: WinModel;
  roles: Map<string, Map<Role, number>>;
  champions: string[];
  windowLabel: string;
  board: BoardState;
  setBoard: (b: BoardState) => void;
  go: (tab: Tab) => void;
}

export type Tab = 'scout' | 'fearless' | 'board' | 'brief' | 'model' | 'data';

// Fearless Draft rules engine and the 20-step tournament draft order.
//
// Official wording (LoL Esports, "Looking Ahead: LoL Esports 2025"):
//   "Once a champion is selected, it becomes unavailable for both teams for the
//    remainder of the series." Bans still reset every game (10 per game).
// Riot kept Fearless for the 2026 season; in 2026 the "First Selection" rule
// lets a team choose side OR draft order, so the first-pick team is not always blue.
// We therefore model draft order by FP (first-pick team) / SP (second-pick team).

import type { DraftAction, Series } from './types.ts';

export type FearlessMode = 'hard' | 'soft' | 'off';

export interface RuleSet {
  /** hard: a champion picked by either team is gone for both; soft: gone only for the team that picked it. */
  mode: FearlessMode;
  bestOf: 1 | 3 | 5;
  /** Some leagues (e.g. LCK CL rulebook) clear Fearless locks for the final game. Off for LCK/LEC/LCS/LTA. */
  resetInFinalGame: boolean;
}

export const DEFAULT_RULES: RuleSet = { mode: 'hard', bestOf: 5, resetInFinalGame: false };

export interface DraftSlot {
  seq: number;
  type: 'ban' | 'pick';
  who: 'FP' | 'SP';
  phase: 'ban1' | 'pick1' | 'ban2' | 'pick2';
  label: string;
}

const ORDER: [DraftSlot['type'], DraftSlot['who'], DraftSlot['phase']][] = [
  ['ban', 'FP', 'ban1'], ['ban', 'SP', 'ban1'], ['ban', 'FP', 'ban1'], ['ban', 'SP', 'ban1'], ['ban', 'FP', 'ban1'], ['ban', 'SP', 'ban1'],
  ['pick', 'FP', 'pick1'], ['pick', 'SP', 'pick1'], ['pick', 'SP', 'pick1'], ['pick', 'FP', 'pick1'], ['pick', 'FP', 'pick1'], ['pick', 'SP', 'pick1'],
  ['ban', 'SP', 'ban2'], ['ban', 'FP', 'ban2'], ['ban', 'SP', 'ban2'], ['ban', 'FP', 'ban2'],
  ['pick', 'SP', 'pick2'], ['pick', 'FP', 'pick2'], ['pick', 'FP', 'pick2'], ['pick', 'SP', 'pick2'],
];

export const DRAFT_ORDER: DraftSlot[] = (() => {
  const n = { FP: { ban: 0, pick: 0 }, SP: { ban: 0, pick: 0 } };
  return ORDER.map(([type, who, phase], i) => {
    const k = ++n[who][type];
    return { seq: i + 1, type, who, phase, label: `${who} ${type === 'ban' ? 'B' : 'P'}${k}` };
  });
})();

export interface Lock {
  champ: string;
  /** Team that played it (the reason it is locked). */
  teamId: string;
  game: number;
}

/** A finished (or in-progress) game of the series being tracked: picks per team. */
export interface SeriesGamePicks {
  number: number;
  picks: { teamId: string; champ: string }[];
}

/**
 * Champions a team may NOT pick in game `gameNumber` because of Fearless rules.
 * Returns a map champ -> the lock that caused it.
 */
export function fearlessLocks(rules: RuleSet, previous: SeriesGamePicks[], gameNumber: number, teamId: string): Map<string, Lock> {
  const locks = new Map<string, Lock>();
  if (rules.mode === 'off') return locks;
  if (rules.resetInFinalGame && gameNumber === rules.bestOf) return locks;
  for (const g of previous) {
    if (g.number >= gameNumber) continue;
    for (const p of g.picks) {
      if (rules.mode === 'soft' && p.teamId !== teamId) continue;
      if (!locks.has(p.champ)) locks.set(p.champ, { champ: p.champ, teamId: p.teamId, game: g.number });
    }
  }
  return locks;
}

export interface DraftState {
  fpTeamId: string;
  spTeamId: string;
  actions: { seq: number; champ: string }[];
}

export function slotTeam(slot: DraftSlot, s: Pick<DraftState, 'fpTeamId' | 'spTeamId'>): string {
  return slot.who === 'FP' ? s.fpTeamId : s.spTeamId;
}

/** Why `champ` cannot be used in the next slot, or null if it can. */
export function illegalReason(rules: RuleSet, previous: SeriesGamePicks[], gameNumber: number, state: DraftState, champ: string): string | null {
  const slot = DRAFT_ORDER[state.actions.length];
  if (!slot) return 'Draft is complete';
  if (state.actions.some((a) => a.champ === champ)) return 'Already banned or picked this game';
  if (slot.type === 'ban') return null; // you may ban anything not yet used this game (banning a locked champ is legal but wasted)
  const team = slotTeam(slot, state);
  const lock = fearlessLocks(rules, previous, gameNumber, team).get(champ);
  if (lock) return `Fearless: played in game ${lock.game}`;
  return null;
}

/** Next empty slot, or null when the draft is done. */
export function nextSlot(state: DraftState): DraftSlot | null {
  return DRAFT_ORDER[state.actions.length] ?? null;
}

export function picksOf(state: DraftState): { teamId: string; champ: string }[] {
  return state.actions
    .map((a, i) => ({ a, slot: DRAFT_ORDER[i] }))
    .filter(({ slot }) => slot.type === 'pick')
    .map(({ a, slot }) => ({ teamId: slotTeam(slot, state), champ: a.champ }));
}

// ---------- Audit of real data ----------

export interface FearlessAudit {
  seriesChecked: number;
  /** Series where the same team picked a champion twice (violates soft and hard). */
  sameTeamRepeats: number;
  /** Series where a champion picked by one team was later picked by the other (violates hard only). */
  crossTeamRepeats: number;
  examples: string[];
  /** Does draft action order match DRAFT_ORDER (FP/SP alternation)? */
  orderMatches: number;
  orderChecked: number;
  /** How often the first-pick team was on blue side. */
  fpIsBlue: number;
}

export function draftMatchesOrder(draft: DraftAction[]): boolean {
  if (draft.length !== 20) return false;
  const fp = draft[0].teamId;
  return draft.every((d, i) => d.type === DRAFT_ORDER[i].type && (d.teamId === fp) === (DRAFT_ORDER[i].who === 'FP'));
}

/** Check the real series against the rules, to confirm which variant the leagues use. */
export function auditFearless(series: Series[]): FearlessAudit {
  const a: FearlessAudit = { seriesChecked: 0, sameTeamRepeats: 0, crossTeamRepeats: 0, examples: [], orderMatches: 0, orderChecked: 0, fpIsBlue: 0 };
  for (const s of series) {
    for (const g of s.games) {
      if (!g.draftComplete) continue;
      a.orderChecked++;
      if (draftMatchesOrder(g.draft)) a.orderMatches++;
      const blue = g.teams.find((t) => t.side === 'blue');
      if (blue && g.fpTeamId === blue.teamId) a.fpIsBlue++;
    }
    if (s.games.length < 2) continue;
    a.seriesChecked++;
    const seen = new Map<string, string>();
    let same = false, cross = false;
    for (const g of [...s.games].sort((x, y) => x.number - y.number)) {
      for (const t of g.teams) for (const p of t.players) {
        if (!p.champ) continue;
        const prev = seen.get(p.champ);
        if (prev === t.teamId) same = true;
        else if (prev) cross = true;
      }
      for (const t of g.teams) for (const p of t.players) if (p.champ && !seen.has(p.champ)) seen.set(p.champ, t.teamId);
    }
    if (same) a.sameTeamRepeats++;
    if (cross) a.crossTeamRepeats++;
    if ((same || cross) && a.examples.length < 10) a.examples.push(`${s.seriesId} ${s.event}`);
  }
  return a;
}

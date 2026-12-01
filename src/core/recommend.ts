// Ban and pick recommendations with plain-language reasons.

import { DRAFT_ORDER, fearlessLocks, picksOf, slotTeam, type DraftState, type RuleSet, type SeriesGamePicks } from './fearless.ts';
import { predict, type WinModel } from './winmodel.ts';
import { banPriority, championTable, rolePools, type ChampRow } from './tendencies.ts';
import { pct, shrink } from './stats.ts';
import { ROLES, type Role, type Series, type TeamGameView } from './types.ts';

/** Most common role for every champion across all games (for flex picks: the main one). */
export function champRoles(series: Series[]): Map<string, Map<Role, number>> {
  const m = new Map<string, Map<Role, number>>();
  for (const s of series) for (const g of s.games) for (const t of g.teams) for (const p of t.players) {
    const r = m.get(p.champ) ?? new Map<Role, number>();
    r.set(p.role, (r.get(p.role) ?? 0) + 1);
    m.set(p.champ, r);
  }
  return m;
}

export function mainRole(roles: Map<string, Map<Role, number>>, champ: string, teamViews?: TeamGameView[]): Role | null {
  if (teamViews) {
    const own = new Map<Role, number>();
    for (const v of teamViews) for (const p of v.us.players) if (p.champ === champ) own.set(p.role, (own.get(p.role) ?? 0) + 1);
    if (own.size) return [...own.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }
  const r = roles.get(champ);
  return r ? [...r.entries()].sort((a, b) => b[1] - a[1])[0][0] : null;
}

export interface Recommendation {
  champ: string;
  role: Role | null;
  score: number;
  reasons: string[];
  /** Change in our win likelihood if we take this pick (picks only). */
  winDelta?: number;
}

export interface RecContext {
  rules: RuleSet;
  gameNumber: number;
  played: SeriesGamePicks[];
  draft: DraftState;
  usTeamId: string;
  oppTeamId: string;
  usName: string;
  oppName: string;
  usViews: TeamGameView[];
  oppViews: TeamGameView[];
  blueTeamId: string;
  model: Pick<WinModel, 'coef' | 'ctx'>;
  roles: Map<string, Map<Role, number>>;
  champions: string[];
}

function usedThisGame(ctx: RecContext): Set<string> {
  return new Set(ctx.draft.actions.map((a) => a.champ));
}

/** Roles a team has already filled this game (by each pick's most likely role for that team). */
export function filledRoles(ctx: RecContext, teamId: string): Set<Role> {
  const views = teamId === ctx.usTeamId ? ctx.usViews : ctx.oppViews;
  const roles = new Set<Role>();
  for (const p of picksOf(ctx.draft).filter((p) => p.teamId === teamId)) {
    const r = mainRole(ctx.roles, p.champ, views);
    if (r && !roles.has(r)) roles.add(r);
    else { const free = ROLES.find((x) => !roles.has(x)); if (free) roles.add(free); }
  }
  return roles;
}

function teamWinRate(views: TeamGameView[]): number {
  return views.length ? views.filter((v) => v.us.won).length / views.length : 0.5;
}

/** Ban targets against the opponent for the next ban slot. */
export function recommendBans(ctx: RecContext, limit = 5): Recommendation[] {
  const table = new Map(championTable(ctx.oppViews).map((r) => [r.champ, r]));
  const n = ctx.oppViews.length || 1;
  const used = usedThisGame(ctx);
  const locks = fearlessLocks(ctx.rules, ctx.played, ctx.gameNumber, ctx.oppTeamId);
  const filled = filledRoles(ctx, ctx.oppTeamId);
  const baseWr = teamWinRate(ctx.oppViews);
  const pools = rolePools(ctx.oppViews);
  const out: Recommendation[] = [];
  for (const [champ, row] of table) {
    if (row.picks === 0 || used.has(champ) || locks.has(champ)) continue;
    const role = mainRole(ctx.roles, champ, ctx.oppViews);
    const roleOpen = role && filled.has(role) ? 0.15 : 1;
    const share = row.picks / n;
    const wr = shrink(row.wins, row.picks, baseWr, 4);
    const lift = Math.max(-0.2, Math.min(0.3, wr - baseWr));
    const pool = pools.find((p) => p.role === role);
    const remaining = pool ? pool.champs.filter((c) => !locks.has(c.champ) && !used.has(c.champ)) : [];
    const remTotal = remaining.reduce((a, c) => a + c.games, 0);
    const dependence = remTotal ? (remaining.find((c) => c.champ === champ)?.games ?? 0) / remTotal : 0;
    const score = roleOpen * (share * (1 + 2 * lift) + 0.5 * dependence);
    const reasons = [`${ctx.oppName} picked it in ${row.picks}/${n} games (${pct(share)}), ${row.wins}-${row.picks - row.wins} on it`];
    if (role && dependence >= 0.15) reasons.push(`${pct(dependence)} of their remaining ${role} pool`);
    if (row.bansAgainst / n >= 0.25) reasons.push(`opponents already ban it vs them in ${pct(row.bansAgainst / n)} of games`);
    if (roleOpen < 1) reasons.push(`their ${role} is already locked — low value now`);
    out.push({ champ, role, score, reasons });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Pick options for us in the next pick slot, scored by model win delta + comfort + denial. */
export function recommendPicks(ctx: RecContext, limit = 5): Recommendation[] {
  const used = usedThisGame(ctx);
  const locks = fearlessLocks(ctx.rules, ctx.played, ctx.gameNumber, ctx.usTeamId);
  const filled = filledRoles(ctx, ctx.usTeamId);
  const oppFilled = filledRoles(ctx, ctx.oppTeamId);
  const ourTable = new Map(championTable(ctx.usViews).map((r) => [r.champ, r]));
  const oppTable = new Map(championTable(ctx.oppViews).map((r) => [r.champ, r]));
  const oppLocks = fearlessLocks(ctx.rules, ctx.played, ctx.gameNumber, ctx.oppTeamId);
  const base = draftInput(ctx);
  const weBlue = ctx.blueTeamId === ctx.usTeamId;
  const p0 = usWin(predict(ctx.model, base).blueWin, weBlue);
  const nOpp = ctx.oppViews.length || 1;
  const out: Recommendation[] = [];
  for (const champ of ctx.champions) {
    if (used.has(champ) || locks.has(champ)) continue;
    const role = mainRole(ctx.roles, champ, ctx.usViews);
    if (!role || filled.has(role)) continue;
    const ours: ChampRow | undefined = ourTable.get(champ);
    const opp = oppTable.get(champ);
    const next = { ...base, bluePicks: [...base.bluePicks], redPicks: [...base.redPicks] };
    (weBlue ? next.bluePicks : next.redPicks).push(champ);
    const delta = usWin(predict(ctx.model, next).blueWin, weBlue) - p0;
    const oppRole = opp ? mainRole(ctx.roles, champ, ctx.oppViews) : null;
    const deny = opp && !oppLocks.has(champ) && oppRole && !oppFilled.has(oppRole) ? opp.picks / nOpp : 0;
    const comfort = ours ? ours.picks / (ctx.usViews.length || 1) : 0;
    const score = delta + 0.15 * deny + 0.05 * Math.min(1, comfort * 3);
    const reasons: string[] = [];
    if (ours?.picks) reasons.push(`${ctx.usName}: ${ours.picks} games on it (${ours.wins}-${ours.picks - ours.wins})`);
    else reasons.push(`no games on it for ${ctx.usName} in this window`);
    if (deny >= 0.1) reasons.push(`denies ${ctx.oppName} (${opp!.picks}/${nOpp} of their games)`);
    reasons.push(`model: ${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(1)} pts win likelihood`);
    out.push({ champ, role, score, reasons, winDelta: delta });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** What the opponent is most likely to pick next (their habit, restricted to what is still legal). */
export function likelyOpponentPicks(ctx: RecContext, limit = 5): Recommendation[] {
  const used = usedThisGame(ctx);
  const locks = fearlessLocks(ctx.rules, ctx.played, ctx.gameNumber, ctx.oppTeamId);
  const filled = filledRoles(ctx, ctx.oppTeamId);
  const n = ctx.oppViews.length || 1;
  return championTable(ctx.oppViews)
    .filter((r) => r.picks > 0 && !used.has(r.champ) && !locks.has(r.champ))
    .map((r) => {
      const role = mainRole(ctx.roles, r.champ, ctx.oppViews);
      const open = role && filled.has(role) ? 0.1 : 1;
      return { champ: r.champ, role, score: open * (r.picks / n), reasons: [`${r.picks}/${n} games, ${r.wins}-${r.picks - r.wins}`] };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** What the opponent usually bans in this phase and draft position (still-unused champions only). */
export function likelyOpponentBans(ctx: RecContext, limit = 5): Recommendation[] {
  const used = usedThisGame(ctx);
  const slot = DRAFT_ORDER[ctx.draft.actions.length];
  const phase = slot && slot.seq >= 13 ? 'ban2' : 'ban1';
  const pos = ctx.draft.fpTeamId === ctx.oppTeamId ? 'FP' : 'SP';
  return banPriority(ctx.oppViews, phase, pos, 30)
    .filter((c) => !used.has(c.champ))
    .slice(0, limit)
    .map((c) => ({ champ: c.champ, role: mainRole(ctx.roles, c.champ), score: c.share.rate, reasons: [`${ctx.oppName} banned it in ${c.count}/${c.n} ${phase === 'ban1' ? 'phase-1' : 'phase-2'} drafts as ${pos}`] }));
}

export function draftInput(ctx: Pick<RecContext, 'draft' | 'blueTeamId'>) {
  const picks = picksOf(ctx.draft);
  const red = ctx.draft.fpTeamId === ctx.blueTeamId ? ctx.draft.spTeamId : ctx.draft.fpTeamId;
  return {
    blueTeamId: ctx.blueTeamId,
    redTeamId: red,
    bluePicks: picks.filter((p) => p.teamId === ctx.blueTeamId).map((p) => p.champ),
    redPicks: picks.filter((p) => p.teamId === red).map((p) => p.champ),
  };
}

function usWin(blueWin: number, weBlue: boolean): number {
  return weBlue ? blueWin : 1 - blueWin;
}

/** Win-likelihood trace through the draft: one point per action (bans leave it unchanged). */
export function winTrace(ctx: Pick<RecContext, 'draft' | 'blueTeamId' | 'model'>): { seq: number; label: string; blueWin: number }[] {
  const out = [{ seq: 0, label: 'Start', blueWin: predict(ctx.model, draftInput({ ...ctx, draft: { ...ctx.draft, actions: [] } })).blueWin }];
  for (let i = 0; i < ctx.draft.actions.length; i++) {
    const partial = { ...ctx.draft, actions: ctx.draft.actions.slice(0, i + 1) };
    const slot = DRAFT_ORDER[i];
    out.push({ seq: i + 1, label: `${slot.label}: ${ctx.draft.actions[i].champ}`, blueWin: predict(ctx.model, draftInput({ ...ctx, draft: partial })).blueWin });
  }
  return out;
}

export function nextSlotTeam(draft: DraftState): string | null {
  const slot = DRAFT_ORDER[draft.actions.length];
  return slot ? slotTeam(slot, draft) : null;
}

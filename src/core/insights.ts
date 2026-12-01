// "How to win" insights for the pre-match brief. Every insight carries its
// numbers and sample size; nothing is stated without the data behind it.

import { forecastPools } from './pool.ts';
import { DEFAULT_RULES } from './fearless.ts';
import { confidenceLabel, pct, wilson } from './stats.ts';
import {
  banPriority, championTable, fearlessShift, firstObjectives, firstPickPriority, OBJECTIVE_LABEL,
  offTableImpact, previousSeriesPicks, rolePools, sideSplit, targetBans,
} from './tendencies.ts';
import type { TeamGameView } from './types.ts';

export interface Insight {
  kind: 'ban' | 'pick' | 'fearless' | 'pool' | 'side' | 'macro' | 'respect';
  headline: string;
  detail: string;
  n: number;
  confidence: 'solid' | 'moderate' | 'thin';
  /** Ranking weight (higher = more actionable / better supported). */
  weight: number;
}

const conf = (n: number) => confidenceLabel(n);
const frac = (k: number, n: number) => `${k}/${n}`;

export function buildInsights(oppName: string, views: TeamGameView[]): Insight[] {
  const out: Insight[] = [];
  const n = views.length;
  if (n === 0) return out;
  const prev = previousSeriesPicks(views);
  const table = championTable(views);
  const g1 = views.filter((v) => v.game.number === 1);

  // 1. Signature pick -> ban recommendation with observational off-table impact.
  const g1Counts = new Map<string, number>();
  for (const v of g1) for (const p of v.us.players) g1Counts.set(p.champ, (g1Counts.get(p.champ) ?? 0) + 1);
  // Prefer the frequent pick whose removal coincides with the biggest drop; else the most-picked one.
  const candidates = table.filter((r) => r.picks >= Math.max(3, n * 0.08)).map((r) => ({ r, imp: offTableImpact(views, r.champ, prev) }));
  const measurable = candidates.filter((c) => c.imp.off.n >= 4 && c.imp.on.n >= 4);
  const best = measurable.sort((a, b) => (b.imp.on.rate - b.imp.off.rate) * Math.sqrt(b.r.picks) - (a.imp.on.rate - a.imp.off.rate) * Math.sqrt(a.r.picks))[0];
  const pickSig = best && best.imp.on.rate - best.imp.off.rate >= 0.1 ? best : candidates.sort((a, b) => b.r.picks - a.r.picks)[0];
  if (pickSig) {
    const signature = pickSig.r;
    const k1 = g1Counts.get(signature.champ) ?? 0;
    const imp = pickSig.imp;
    const drop = imp.on.rate - imp.off.rate;
    const role = signature.roles[0];
    const g1Part = g1.length ? `${oppName} picks ${signature.champ} in ${frac(k1, g1.length)} Game 1s (${pct(k1 / g1.length)}) and ${frac(signature.picks, n)} games overall.` : `${oppName} picks ${signature.champ} in ${frac(signature.picks, n)} games.`;
    const effect = imp.off.n >= 3 && imp.on.n >= 3
      ? ` When it was off the table for them (banned, taken, or used earlier in a Fearless series) they won ${frac(imp.off.k, imp.off.n)} (${pct(imp.off.rate)}), vs ${frac(imp.on.k, imp.on.n)} (${pct(imp.on.rate)}) when it was available.`
      : ' Too few games without it to measure the effect of removing it.';
    const caveat = pickSig === best && candidates.length > 1 ? ` (Largest gap among their ${candidates.length} frequent picks, so part of it is selection luck: observational, verify on VOD.)` : '';
    const verdict = drop >= 0.1 && imp.off.n >= 3
      ? ` Recommend banning ${signature.champ} early, or first-picking it yourself to also burn it for the series.${caveat}`
      : ` Banning it does not show a clear win-rate drop; ban it only to push their ${role ?? ''} off comfort.`;
    out.push({ kind: 'ban', headline: `Signature pick: ${signature.champ}`, detail: g1Part + effect + verdict, n: Math.min(imp.off.n, imp.on.n), confidence: conf(Math.min(imp.off.n, imp.on.n)), weight: 3 + drop * 5 });
  }

  // 2. First-pick habit when they own first pick.
  const fp = firstPickPriority(views, 'FP');
  const fpGames = views.filter((v) => v.draftPos === 'FP').length;
  if (fp.champs[0] && fp.champs[0].count >= 2) {
    const r = fp.roles[0];
    out.push({
      kind: 'pick',
      headline: `With first pick they open on ${fp.champs[0].champ}`,
      detail: `As the first-pick team, ${oppName} first-picked ${fp.champs[0].champ} in ${frac(fp.champs[0].count, fpGames)} games (${pct(fp.champs[0].share.rate)})${r ? `; their first pick is a ${r.champ} in ${pct(r.share.rate)} of those drafts` : ''}. Plan your phase-1 bans around this.`,
      n: fpGames, confidence: conf(fpGames), weight: 2 + fp.champs[0].share.rate,
    });
  }

  // 3. Repeated first ban.
  const fb = banPriority(views, 'first');
  if (fb[0] && fb[0].count >= 3) {
    out.push({
      kind: 'ban',
      headline: `They spend their first ban on ${fb[0].champ}`,
      detail: `${oppName}'s first ban was ${fb[0].champ} in ${frac(fb[0].count, n)} games (${pct(fb[0].share.rate)})${fb[1] ? `, then ${fb[1].champ} (${frac(fb[1].count, n)})` : ''}. Expect it gone; do not build your Game 1 plan on it.`,
      n, confidence: conf(n), weight: 1.5 + fb[0].share.rate,
    });
  }

  // 4. Fearless shift: Game 1 vs Game 3+.
  const shift = fearlessShift(views);
  const b1 = shift[0], b3 = shift[2];
  if (b1.games >= 3 && b3.games >= 3) {
    const comfortDrop = b1.comfortShare.rate - b3.comfortShare.rate;
    out.push({
      kind: 'fearless',
      headline: comfortDrop > 0.1 ? 'Their comfort runs out by Game 3' : 'They keep drafting comfort deep into the series',
      detail: `In Game 1, ${pct(b1.comfortShare.rate)} of ${oppName}'s picks come from their top-3 per role; in Game 3+ that is ${pct(b3.comfortShare.rate)}, with ${pct(b3.newChampShare.rate)} first-time picks. Win rate: ${frac(b1.wins.k, b1.games)} in Game 1 vs ${frac(b3.wins.k, b3.games)} in Game 3+.${comfortDrop > 0.1 ? ' Drag the series long and force their staples out early.' : ''}`,
      n: b3.games, confidence: conf(b3.games), weight: 2 + Math.abs(comfortDrop) * 3,
    });
  }

  // 5. Narrowest role pool and what Fearless does to it.
  const pools = rolePools(views).filter((p) => p.games >= 5);
  const narrow = pools
    .map((p) => ({ p, top3: p.champs.slice(0, 3).reduce((a, c) => a + c.games, 0) / p.games }))
    .sort((a, b) => b.top3 - a.top3)[0];
  if (narrow) {
    const fc = forecastPools({ rules: DEFAULT_RULES, teamId: views[0].us.teamId, otherTeamId: '', played: [], views, otherViews: [] });
    const rf = fc.find((f) => f.role === narrow.p.role);
    const g3 = rf?.games[2];
    const champs = narrow.p.champs.slice(0, 3).map((c) => `${c.champ} (${c.games})`).join(', ');
    out.push({
      kind: 'pool',
      headline: `Narrow ${narrow.p.role} pool${narrow.p.players[0] ? ` (${narrow.p.players[0].name})` : ''}`,
      detail: `Three champions cover ${pct(narrow.top3)} of their ${narrow.p.role} games: ${champs}.${g3 ? ` If they play their favourites in Games 1-2, only ${pct(g3.available)} of their historical ${narrow.p.role} pool is left for Game 3.` : ''} Ban or take one of these in Game 1 to accelerate it.`,
      n: narrow.p.games, confidence: conf(narrow.p.games), weight: 1.5 + narrow.top3,
    });
  }

  // 6. Draft position / side split.
  const ss = sideSplit(views);
  if (ss.fp.n >= 5 && ss.sp.n >= 5 && Math.abs(ss.fp.rate - ss.sp.rate) >= 0.15) {
    const better = ss.fp.rate > ss.sp.rate ? 'first-pick' : 'second-pick';
    out.push({
      kind: 'side',
      headline: `Much stronger as the ${better} team`,
      detail: `${oppName} won ${frac(ss.fp.k, ss.fp.n)} (${pct(ss.fp.rate)}) with first pick and ${frac(ss.sp.k, ss.sp.n)} (${pct(ss.sp.rate)}) with second pick (blue ${pct(ss.blue.rate)}, red ${pct(ss.red.rate)}). If you win First Selection, deny them the ${better} draft.`,
      n: Math.min(ss.fp.n, ss.sp.n), confidence: conf(Math.min(ss.fp.n, ss.sp.n)), weight: 1 + Math.abs(ss.fp.rate - ss.sp.rate) * 3,
    });
  }

  // 7. Early objectives (macro context).
  // Early objectives only: first tower / Baron are mostly a consequence of already winning.
  const objs = firstObjectives(views).filter((o) => ['firstBlood', 'firstVoidGrub', 'firstDragon', 'firstHerald'].includes(o.objective) && o.winWhenTaken.n >= 4 && o.winWhenNot.n >= 4);
  const swing = objs.sort((a, b) => (b.winWhenTaken.rate - b.winWhenNot.rate) - (a.winWhenTaken.rate - a.winWhenNot.rate))[0];
  if (swing && swing.winWhenTaken.rate - swing.winWhenNot.rate >= 0.2) {
    const label = OBJECTIVE_LABEL[swing.objective];
    out.push({
      kind: 'macro',
      headline: `${label} decides their games`,
      detail: `${oppName} gets ${label.toLowerCase()} in ${frac(swing.taken.k, swing.taken.n)} games (${pct(swing.taken.rate)}). They win ${pct(swing.winWhenTaken.rate)} when they get it (${swing.winWhenTaken.n} games) and ${pct(swing.winWhenNot.rate)} when they do not (${swing.winWhenNot.n}). Draft a composition that contests it early.`,
      n: Math.min(swing.winWhenTaken.n, swing.winWhenNot.n), confidence: conf(Math.min(swing.winWhenTaken.n, swing.winWhenNot.n)), weight: 1 + (swing.winWhenTaken.rate - swing.winWhenNot.rate) * 2,
    });
  }

  // 8. What the league respects.
  const tb = targetBans(views);
  if (tb[0] && tb[0].share.rate >= 0.3) {
    const row = table.find((r) => r.champ === tb[0].champ);
    const wr = row && row.picks ? wilson(row.wins, row.picks) : null;
    out.push({
      kind: 'respect',
      headline: `Opponents ban ${tb[0].champ} against them`,
      detail: `Teams banned ${tb[0].champ} vs ${oppName} in ${frac(tb[0].count, n)} games (${pct(tb[0].share.rate)}).${wr ? ` When it got through, ${oppName} went ${wr.k}-${wr.n - wr.k} on it.` : ''}`,
      n, confidence: conf(n), weight: 1 + tb[0].share.rate,
    });
  }

  return out.sort((a, b) => b.weight - a.weight);
}

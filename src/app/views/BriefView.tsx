import { buildInsights } from '../../core/insights.ts';
import { recommendBans } from '../../core/recommend.ts';
import { DEFAULT_RULES } from '../../core/fearless.ts';
import { banPriority, fearlessShift, firstObjectives, firstPickPriority, OBJECTIVE_LABEL, rolePools, sideSplit } from '../../core/tendencies.ts';
import type { Ctx } from '../state.ts';
import { Champ, Empty, RateText, RoleBadge, SampleTag, pct } from '../ui.tsx';

export function BriefView({ ctx }: { ctx: Ctx }) {
  const v = ctx.oppViews;
  if (!v.length) return <Empty>No games for {ctx.opp.name} in this window.</Empty>;
  const insights = buildInsights(ctx.opp.name, v).slice(0, 6);
  const ss = sideSplit(v);
  const shift = fearlessShift(v);
  const pools = rolePools(v);
  const objs = firstObjectives(v).filter((o) => o.taken.n >= 5);
  const banPlan = recommendBans({
    rules: DEFAULT_RULES, gameNumber: 1, played: [], draft: { fpTeamId: ctx.us.teamId, spTeamId: ctx.opp.teamId, actions: [] },
    usTeamId: ctx.us.teamId, oppTeamId: ctx.opp.teamId, usName: ctx.us.name, oppName: ctx.opp.name,
    usViews: ctx.usViews, oppViews: v, blueTeamId: ctx.us.teamId, model: ctx.model, roles: ctx.roles, champions: ctx.champions,
  }, 3);
  const first = v[0].game.startedAt.slice(0, 10), last = v[v.length - 1].game.startedAt.slice(0, 10);

  return (
    <div class="view brief">
      <div class="brief-actions no-print">
        <button onClick={() => window.print()}>Print / save as PDF</button>
        <span class="muted small">One page, light theme when printed.</span>
      </div>
      <article class="sheet">
        <header class="sheet-h">
          <div>
            <div class="eyebrow">Pre-match brief · Fearless Draft</div>
            <h1>{ctx.opp.name} <span class="muted">for {ctx.us.name}</span></h1>
          </div>
          <div class="sheet-meta">
            <div>{v.length} games · {first} → {last}</div>
            <div>Record {ss.overall.k}-{ss.overall.n - ss.overall.k} · FP <RateText r={ss.fp} /> · SP <RateText r={ss.sp} /></div>
            <div class="muted small">Source: GRID official data · generated {new Date().toISOString().slice(0, 10)}</div>
          </div>
        </header>

        <section class="sheet-body">
          <div class="sheet-main">
            <h2>How to win</h2>
            <ol class="insights">
              {insights.map((i) => (
                <li>
                  <h3>{i.headline} <SampleTag n={i.n} /></h3>
                  <p>{i.detail}</p>
                </li>
              ))}
            </ol>
            <h2>Game 1 ban plan</h2>
            <ol class="banplan">
              {banPlan.map((r) => <li><Champ name={r.champ} size={20} /> <RoleBadge role={r.role} /> <span class="muted">{r.reasons.join(' · ')}</span></li>)}
            </ol>
          </div>

          <aside class="sheet-side">
            <h2>Quick reference</h2>
            <h4>First ban</h4>
            <p>FP: {banPriority(v, 'first', 'FP', 3).map((c) => `${c.champ} ${c.count}/${c.n}`).join(', ') || '–'}<br />
              SP: {banPriority(v, 'first', 'SP', 3).map((c) => `${c.champ} ${c.count}/${c.n}`).join(', ') || '–'}</p>
            <h4>First pick</h4>
            <p>FP: {firstPickPriority(v, 'FP').champs.slice(0, 3).map((c) => `${c.champ} ${c.count}/${c.n}`).join(', ') || '–'}<br />
              SP: {firstPickPriority(v, 'SP').champs.slice(0, 3).map((c) => `${c.champ} ${c.count}/${c.n}`).join(', ') || '–'}</p>
            <h4>Comfort pools (games)</h4>
            <table class="tbl compact">
              <tbody>
                {pools.map((p) => (
                  <tr><td><RoleBadge role={p.role} /></td><td class="small">{p.players[0]?.name}</td><td class="small">{p.champs.slice(0, 4).map((c) => `${c.champ} ${c.games}`).join(', ')}</td></tr>
                ))}
              </tbody>
            </table>
            <h4>Across the series</h4>
            <table class="tbl compact">
              <thead><tr><th></th>{shift.map((s) => <th>{s.bucket}</th>)}</tr></thead>
              <tbody>
                <tr><td>Win</td>{shift.map((s) => <td><RateText r={s.wins} /></td>)}</tr>
                <tr><td>Comfort</td>{shift.map((s) => <td>{s.comfortShare.n ? pct(s.comfortShare.rate) : '–'}</td>)}</tr>
                <tr><td>New picks</td>{shift.map((s) => <td>{s.newChampShare.n ? pct(s.newChampShare.rate) : '–'}</td>)}</tr>
              </tbody>
            </table>
            <h4>First objectives</h4>
            <table class="tbl compact">
              <tbody>
                {objs.map((o) => <tr><td>{OBJECTIVE_LABEL[o.objective]}</td><td><RateText r={o.taken} /></td><td class="small muted">win {pct(o.winWhenTaken.rate)} / {pct(o.winWhenNot.rate)}</td></tr>)}
              </tbody>
            </table>
          </aside>
        </section>
        <footer class="sheet-f muted small">
          k/n = games with the pattern / games observed. "thin" = under 6 games: treat as a lead, not a law. Win-rate differences are observational, not causal.
        </footer>
      </article>
    </div>
  );
}

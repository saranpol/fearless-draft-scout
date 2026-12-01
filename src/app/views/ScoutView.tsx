import { useState } from 'preact/hooks';
import {
  banPriority, byPatch, championTable, firstObjectives, firstPickPriority, OBJECTIVE_LABEL, phase1RolePriority,
  rolePools, sideSplit, targetBans, type ChampCount,
} from '../../core/tendencies.ts';
import { comparePatch } from '../../core/dataset.ts';
import { wilson } from '../../core/stats.ts';
import type { Ctx } from '../state.ts';
import { Bar, Card, Champ, Empty, RateText, ROLE_LABEL, RoleBadge, SampleTag, pct } from '../ui.tsx';

export function ChampBars({ rows, empty = 'No data' }: { rows: ChampCount[]; empty?: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const max = Math.max(...rows.map((r) => r.share.rate), 0.01);
  return (
    <ul class="bars">
      {rows.map((r) => (
        <li>
          <Champ name={r.champ} />
          <Bar value={r.share.rate} max={max} />
          <RateText r={r.share} />
        </li>
      ))}
    </ul>
  );
}

export function ScoutView({ ctx }: { ctx: Ctx }) {
  const v = ctx.oppViews;
  const [pos, setPos] = useState<'FP' | 'SP'>('FP');
  if (!v.length) return <Empty>No games for {ctx.opp.name} in this window.</Empty>;
  const ss = sideSplit(v);
  const fpGames = v.filter((x) => x.draftPos === 'FP').length;
  const posGames = v.filter((x) => x.draftPos === pos).length;
  const fp = firstPickPriority(v, pos);
  const pools = rolePools(v);
  const table = championTable(v).slice(0, 14);
  const patches = byPatch(v).sort((a, b) => comparePatch(b.patch, a.patch));
  const objs = firstObjectives(v);
  const first = v[0].game.startedAt.slice(0, 10), last = v[v.length - 1].game.startedAt.slice(0, 10);

  return (
    <div class="view">
      <div class="view-h">
        <h2>{ctx.opp.name}: what repeats in their drafts</h2>
        <p class="muted">{v.length} games · {first} → {last} · {ctx.windowLabel}. Every number shows k/n; hover for the 95% interval.</p>
      </div>

      <div class="kpis">
        <div><b>{ss.overall.k}-{ss.overall.n - ss.overall.k}</b><span>record ({pct(ss.overall.rate)})</span></div>
        <div><b><RateText r={ss.fp} /></b><span>win rate with first pick</span></div>
        <div><b><RateText r={ss.sp} /></b><span>win rate with second pick</span></div>
        <div><b><RateText r={ss.blue} /></b><span>blue side</span></div>
        <div><b><RateText r={ss.red} /></b><span>red side</span></div>
        <div><b>{pct(fpGames / v.length)}</b><span>of games with first pick</span></div>
      </div>

      <div class="seg">
        Draft position:
        <button class={pos === 'FP' ? 'on' : ''} onClick={() => setPos('FP')}>First pick ({fpGames})</button>
        <button class={pos === 'SP' ? 'on' : ''} onClick={() => setPos('SP')}>Second pick ({v.length - fpGames})</button>
      </div>

      <div class="grid3">
        <Card title="First ban" sub={<SampleTag n={posGames} />} help="Their first ban of the draft, as the FP / SP team">
          <ChampBars rows={banPriority(v, 'first', pos, 6)} />
        </Card>
        <Card title={pos === 'FP' ? 'First pick (B1)' : 'First pick (R1/R2)'} sub={<SampleTag n={posGames} />} help="Their first champion locked in">
          <ChampBars rows={fp.champs.slice(0, 6)} />
          <div class="mini-roles">{fp.roles.map((r) => <span><RoleBadge role={r.champ as never} /> {pct(r.share.rate)}</span>)}</div>
        </Card>
        <Card title="Phase-1 role priority" sub={<SampleTag n={v.length} />} help="Share of games where the role is locked in the first three picks">
          <ul class="bars">
            {phase1RolePriority(v).map((r) => (
              <li><span class="role-cell"><RoleBadge role={r.role} /> {ROLE_LABEL[r.role]}</span><Bar value={r.share.rate} /><RateText r={r.share} /></li>
            ))}
          </ul>
        </Card>
        <Card title="Ban phase 1 (all three)" sub={<SampleTag n={posGames} />}>
          <ChampBars rows={banPriority(v, 'ban1', pos, 6)} />
        </Card>
        <Card title="Ban phase 2 (targeted)" sub={<SampleTag n={posGames} />} help="Their last two bans, usually aimed at your remaining roles">
          <ChampBars rows={banPriority(v, 'ban2', pos, 6)} />
        </Card>
        <Card title="Banned against them" sub={<SampleTag n={v.length} />} help="What the rest of the league respects">
          <ChampBars rows={targetBans(v, 6)} />
        </Card>
      </div>

      <Card title="Champion pool by role" help="Champions they actually played, most games first (W-L)">
        <div class="pools">
          {pools.map((p) => (
            <div class="pool">
              <h4><RoleBadge role={p.role} /> {p.players.map((x) => x.name).join(' / ') || '—'}</h4>
              <ul>
                {p.champs.slice(0, 7).map((c) => (
                  <li><Champ name={c.champ} /><span class="muted">{c.games}</span><span class={c.wins / c.games >= 0.5 ? 'win' : 'loss'}>{c.wins}-{c.games - c.wins}</span></li>
                ))}
              </ul>
              {p.champs.length > 7 && <p class="muted small">+{p.champs.length - 7} more</p>}
            </div>
          ))}
        </div>
      </Card>

      <div class="grid2">
        <Card title="Most contested champions" help="Presence = picked or banned by them, or banned against them">
          <table class="tbl">
            <thead><tr><th>Champion</th><th>Role</th><th class="num">Picks</th><th class="num">W-L</th><th class="num">They ban</th><th class="num">Banned vs</th><th class="num">Presence</th></tr></thead>
            <tbody>
              {table.map((r) => (
                <tr>
                  <td><Champ name={r.champ} /></td>
                  <td>{r.roles.map((x) => <RoleBadge role={x} />)}</td>
                  <td class="num">{r.picks}</td>
                  <td class="num">{r.picks ? `${r.wins}-${r.picks - r.wins}` : '–'}</td>
                  <td class="num">{r.bansBy}</td>
                  <td class="num">{r.bansAgainst}</td>
                  <td class="num"><Bar value={r.presence} /> {pct(r.presence)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <div>
          <Card title="First objectives (macro context)" help="How often they take each objective first, and their win rate with / without it. Tower and Baron firsts mostly follow from a lead, so read them as outcome, not plan.">
            <table class="tbl">
              <thead><tr><th>Objective</th><th class="num">They get it</th><th class="num">Win if yes</th><th class="num">Win if no</th></tr></thead>
              <tbody>
                {objs.map((o) => (
                  <tr><td>{OBJECTIVE_LABEL[o.objective]}</td><td class="num"><RateText r={o.taken} /></td><td class="num"><RateText r={o.winWhenTaken} /></td><td class="num"><RateText r={o.winWhenNot} /></td></tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card title="By patch">
            <table class="tbl">
              <thead><tr><th>Patch</th><th class="num">Games</th><th class="num">W-L</th><th>Most picked</th><th>First bans</th></tr></thead>
              <tbody>
                {patches.slice(0, 8).map((p) => (
                  <tr>
                    <td>{p.patch}</td><td class="num">{p.games}</td>
                    <td class="num"><RateText r={wilson(p.wins, p.games)} showPct={false} /></td>
                    <td><div class="chips">{p.topPicks.slice(0, 3).map((c) => <Champ name={c.champ} size={18} label={false} />)}</div></td>
                    <td><div class="chips">{p.firstBans.map((c) => <Champ name={c.champ} size={18} label={false} />)}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      </div>
    </div>
  );
}

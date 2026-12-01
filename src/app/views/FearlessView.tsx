import { useState } from 'preact/hooks';
import { fearlessShift } from '../../core/tendencies.ts';
import { forecastPools, seriesTimelines } from '../../core/pool.ts';
import { playedBefore, type Ctx } from '../state.ts';
import { Bar, Card, Champ, Empty, RateText, RoleBadge, SampleTag, pct } from '../ui.tsx';

export function FearlessView({ ctx }: { ctx: Ctx }) {
  const [split, setSplit] = useState(true);
  const v = ctx.oppViews;
  if (!v.length) return <Empty>No games for {ctx.opp.name} in this window.</Empty>;
  const shift = fearlessShift(v, split);
  const b = ctx.board;
  const played = playedBefore(b, b.current + (b.games.find((g) => g.number === b.current)?.winner ? 1 : 0));
  const forecast = forecastPools({ rules: b.rules, teamId: ctx.opp.teamId, otherTeamId: ctx.us.teamId, played, views: v, otherViews: ctx.usViews });
  const timelines = seriesTimelines(v, 3).slice(0, 6);

  return (
    <div class="view">
      <div class="view-h">
        <h2>{ctx.opp.name} under Fearless</h2>
        <p class="muted">How their drafts change as the series goes on, and what is left of their pool in each game. Rules: {b.rules.mode} Fearless, Bo{b.rules.bestOf}.</p>
      </div>

      <Card title="How their draft shifts by game number" sub={
        <span class="seg small">
          <button class={split ? 'on' : ''} onClick={() => setSplit(true)}>Games 1–5</button>
          <button class={!split ? 'on' : ''} onClick={() => setSplit(false)}>1 / 2 / 3+</button>
        </span>
      } help="Bo3/Bo5 games only. Comfort = their top-3 champions per role over the window. New = first time this team played the champion in the window.">
        <table class="tbl shift">
          <thead><tr><th></th>{shift.map((s) => <th>{s.bucket} <SampleTag n={s.games} /></th>)}</tr></thead>
          <tbody>
            <tr><td>Win rate</td>{shift.map((s) => <td><RateText r={s.wins} /></td>)}</tr>
            <tr><td>Comfort picks</td>{shift.map((s) => <td><Bar value={s.comfortShare.rate} tone="accent" /> {s.comfortShare.n ? pct(s.comfortShare.rate) : '–'}</td>)}</tr>
            <tr><td>First-time picks</td>{shift.map((s) => <td><Bar value={s.newChampShare.rate} tone="warn" /> {s.newChampShare.n ? pct(s.newChampShare.rate) : '–'}</td>)}</tr>
            <tr><td>First pick goes to</td>{shift.map((s) => <td><div class="chips">{s.firstPickRoles.slice(0, 2).map((r) => <span><RoleBadge role={r.champ as never} /> {pct(r.share.rate)}</span>)}</div></td>)}</tr>
            <tr><td>Most picked</td>{shift.map((s) => <td><div class="chips">{s.topPicks.slice(0, 4).map((c) => <Champ name={c.champ} size={20} label={false} />)}</div></td>)}</tr>
          </tbody>
        </table>
      </Card>

      <Card title="Pool depletion forecast" sub={<button class="link" onClick={() => ctx.go('board')}>{played.length ? `Using ${played.length} game(s) from the Draft Board` : 'Track a live series on the Draft Board'} →</button>}
        help="Share of their historical games per role played on champions still available. Played games use real picks; later games assume both teams use their most-played available champion per role (a simple, transparent projection).">
        <table class="tbl forecast">
          <thead><tr><th>Role</th>{forecast[0].games.map((g) => <th>Game {g.game}{g.game <= played.length ? ' (played)' : ''}</th>)}</tr></thead>
          <tbody>
            {forecast.map((f) => (
              <tr>
                <td><RoleBadge role={f.role} /> <span class="muted small">{f.pool.players[0]?.name ?? ''}</span></td>
                {f.games.map((g) => (
                  <td>
                    <div class="fc-cell">
                      <Bar value={g.available} tone={g.available < 0.4 ? 'loss' : g.available < 0.7 ? 'warn' : 'win'} />
                      <b>{pct(g.available)}</b>
                    </div>
                    {g.goneStaples.map((s) => <div class="gone" title={s.reason}><Champ name={s.champ} size={16} dim /> <span class="muted small">{s.reason}</span></div>)}
                    {g.expected && <div class="small">likely: <Champ name={g.expected} size={16} /></div>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="Their real Bo3/Bo5 series, game by game" help="What they actually drafted as their pool shrank">
        {!timelines.length && <Empty>No series of 3+ games in this window.</Empty>}
        <div class="timelines">
          {timelines.map((t) => (
            <div class="timeline">
              <h4>{t.date} vs {t.opponent} <span class={Number(t.result.split('-')[0]) > Number(t.result.split('-')[1]) ? 'win' : 'loss'}>{t.result}</span></h4>
              <p class="muted small">{t.label}</p>
              <table class="tbl compact">
                <thead><tr><th></th>{t.games.map((g) => <th class={g.won ? 'win' : 'loss'}>G{g.number} {g.won ? 'W' : 'L'}</th>)}</tr></thead>
                <tbody>
                  {(['TOP', 'JNG', 'MID', 'BOT', 'SUP'] as const).map((role, i) => (
                    <tr><td><RoleBadge role={role} /></td>{t.games.map((g) => <td><Champ name={g.picks[i].champ} size={18} /></td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

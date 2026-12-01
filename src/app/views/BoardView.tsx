import { useMemo, useState } from 'preact/hooks';
import { DRAFT_ORDER, fearlessLocks, illegalReason, nextSlot, slotTeam, type FearlessMode, type RuleSet } from '../../core/fearless.ts';
import { draftInput, likelyOpponentBans, likelyOpponentPicks, mainRole, recommendBans, recommendPicks, winTrace, type RecContext, type Recommendation } from '../../core/recommend.ts';
import { predict, type FeatureName } from '../../core/winmodel.ts';
import { ROLES, type Role } from '../../core/types.ts';
import { currentGame, newBoard, playedBefore, seriesOver, seriesScore, spOf, type BoardGame, type Ctx } from '../state.ts';
import { Card, Champ, RoleBadge, Spark, pct } from '../ui.tsx';

const FEATURE_LABEL: Record<FeatureName, string> = {
  side: 'Side (blue advantage)',
  elo: 'Team strength (Elo)',
  champ: 'Champion strength (pro win rates)',
  comfort: 'Team comfort on picks',
};

export function BoardView({ ctx }: { ctx: Ctx }) {
  const b = ctx.board;
  const g = currentGame(b);
  const sp = spOf(b, g);
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState<Role | 'ALL'>('ALL');
  const played = playedBefore(b, g.number);
  const state = { fpTeamId: g.fpTeamId, spTeamId: sp, actions: g.actions };
  const slot = nextSlot(state);
  const slotTeamId = slot ? slotTeam(slot, state) : null;
  const name = (id: string) => (id === ctx.us.teamId ? ctx.us.name : ctx.opp.name);
  const weBlue = g.blueTeamId === ctx.us.teamId;

  const recCtx: RecContext = {
    rules: b.rules, gameNumber: g.number, played, draft: state,
    usTeamId: ctx.us.teamId, oppTeamId: ctx.opp.teamId, usName: ctx.us.name, oppName: ctx.opp.name,
    usViews: ctx.usViews, oppViews: ctx.oppViews, blueTeamId: g.blueTeamId, model: ctx.model, roles: ctx.roles, champions: ctx.champions,
  };

  const recs: { title: string; items: Recommendation[] } | null = useMemo(() => {
    if (!slot) return null;
    if (slotTeamId === ctx.us.teamId) {
      return slot.type === 'ban'
        ? { title: `Recommended bans for ${ctx.us.name}`, items: recommendBans(recCtx) }
        : { title: `Recommended picks for ${ctx.us.name}`, items: recommendPicks(recCtx) };
    }
    return slot.type === 'pick'
      ? { title: `${ctx.opp.name} will likely pick`, items: likelyOpponentPicks(recCtx) }
      : { title: `${ctx.opp.name} will likely ban`, items: likelyOpponentBans(recCtx) };
  }, [b, ctx.usViews, ctx.oppViews]);

  const trace = winTrace(recCtx).map((p) => (weBlue ? p.blueWin : 1 - p.blueWin));
  const pred = predict(ctx.model, draftInput(recCtx));
  const usWin = weBlue ? pred.blueWin : 1 - pred.blueWin;

  const update = (patch: Partial<BoardGame>) => ctx.setBoard({ ...b, games: b.games.map((x) => (x.number === g.number ? { ...x, ...patch } : x)) });
  const act = (champ: string) => {
    if (!slot || illegalReason(b.rules, played, g.number, state, champ)) return;
    update({ actions: [...g.actions, { seq: g.actions.length + 1, champ }] });
    setQ('');
  };
  const finish = (winner: string) => {
    const games = b.games.map((x) => (x.number === g.number ? { ...x, winner } : x));
    const next = { ...b, games };
    if (!seriesOver(next) && g.number < b.rules.bestOf && !games.some((x) => x.number === g.number + 1)) {
      const loser = winner === ctx.us.teamId ? ctx.opp.teamId : ctx.us.teamId;
      games.push({ number: g.number + 1, fpTeamId: loser, blueTeamId: loser, actions: [], winner: null });
      next.current = g.number + 1;
    }
    ctx.setBoard(next);
  };
  const setRules = (r: Partial<RuleSet>) => ctx.setBoard({ ...b, rules: { ...b.rules, ...r } });

  const locksFor = (team: string) => fearlessLocks(b.rules, played, g.number, team);
  const usLocks = locksFor(ctx.us.teamId), oppLocks = locksFor(ctx.opp.teamId);
  const used = new Set(g.actions.map((a) => a.champ));
  const list = ctx.champions
    .filter((c) => !q || c.toLowerCase().includes(q.toLowerCase()))
    .filter((c) => roleFilter === 'ALL' || mainRole(ctx.roles, c) === roleFilter);
  const [su, so] = seriesScore(b);

  const column = (team: string) => {
    const slots = DRAFT_ORDER.map((s, i) => ({ s, i })).filter(({ s }) => slotTeam(s, state) === team);
    const cell = ({ s, i }: { s: (typeof DRAFT_ORDER)[number]; i: number }) => {
      const a = g.actions[i];
      const isNext = i === g.actions.length;
      return (
        <div class={`slot ${s.type} ${isNext ? 'next' : ''} ${a ? 'filled' : ''}`} title={s.label}>
          <span class="slot-label">{s.label.split(' ')[1]}</span>
          {a ? <Champ name={a.champ} size={s.type === 'pick' ? 30 : 22} label={s.type === 'pick'} dim={s.type === 'ban'} /> : <span class="muted small">{isNext ? 'now' : ''}</span>}
        </div>
      );
    };
    return (
      <div class={`draft-col ${team === ctx.us.teamId ? 'us' : 'them'}`}>
        <h4>{name(team)} <span class="muted small">{team === g.fpTeamId ? 'first pick' : 'second pick'} · {team === g.blueTeamId ? 'blue' : 'red'}</span></h4>
        <div class="bans">{slots.filter(({ s }) => s.type === 'ban').map(cell)}</div>
        <div class="picks">{slots.filter(({ s }) => s.type === 'pick').map(cell)}</div>
      </div>
    );
  };

  return (
    <div class="view board">
      <div class="board-top">
        <div class="series-bar">
          <label>Rules
            <select value={b.rules.mode} onChange={(e) => setRules({ mode: (e.target as HTMLSelectElement).value as FearlessMode })}>
              <option value="hard">Hard Fearless (LCK/LEC/LCS/LTA 2025-26)</option>
              <option value="soft">Soft Fearless (own picks only)</option>
              <option value="off">Standard (no Fearless)</option>
            </select>
          </label>
          <label>Format
            <select value={b.rules.bestOf} onChange={(e) => setRules({ bestOf: Number((e.target as HTMLSelectElement).value) as 1 | 3 | 5 })}>
              <option value={3}>Best of 3</option><option value={5}>Best of 5</option><option value={1}>Best of 1</option>
            </select>
          </label>
          <label class="check"><input type="checkbox" checked={b.rules.resetInFinalGame} onChange={(e) => setRules({ resetInFinalGame: (e.target as HTMLInputElement).checked })} /> Reset locks in final game</label>
          <span class="score">{ctx.us.name} <b>{su}</b> – <b>{so}</b> {ctx.opp.name}</span>
          <button class="ghost" onClick={() => ctx.setBoard(newBoard(ctx.us.teamId, ctx.opp.teamId, b.rules))}>New series</button>
        </div>
        <div class="game-tabs">
          {b.games.map((x) => (
            <button class={x.number === g.number ? 'on' : ''} onClick={() => ctx.setBoard({ ...b, current: x.number })}>
              Game {x.number}{x.winner ? ` · ${x.winner === ctx.us.teamId ? 'W' : 'L'}` : ''}
            </button>
          ))}
          <span class="game-opts">
            First pick:
            <select value={g.fpTeamId} onChange={(e) => update({ fpTeamId: (e.target as HTMLSelectElement).value })}>
              <option value={ctx.us.teamId}>{ctx.us.name}</option><option value={ctx.opp.teamId}>{ctx.opp.name}</option>
            </select>
            Blue side:
            <select value={g.blueTeamId} onChange={(e) => update({ blueTeamId: (e.target as HTMLSelectElement).value })}>
              <option value={ctx.us.teamId}>{ctx.us.name}</option><option value={ctx.opp.teamId}>{ctx.opp.name}</option>
            </select>
          </span>
        </div>
      </div>

      <div class="board-grid">
        <div class="board-left">
          <div class="draft">
            {column(g.fpTeamId)}
            <div class="draft-mid">
              <div class="turn">{slot ? <>{name(slotTeamId!)}<br /><b>{slot.type === 'ban' ? 'BAN' : 'PICK'}</b><br /><span class="muted small">{slot.label}</span></> : <b>Draft complete</b>}</div>
              <button class="ghost" disabled={!g.actions.length} onClick={() => update({ actions: g.actions.slice(0, -1) })}>Undo</button>
              <button class="ghost" disabled={!g.actions.length} onClick={() => update({ actions: [] })}>Clear</button>
            </div>
            {column(sp)}
          </div>

          {!slot && !g.winner && (
            <div class="finish">Who won Game {g.number}?
              <button onClick={() => finish(ctx.us.teamId)}>{ctx.us.name}</button>
              <button onClick={() => finish(ctx.opp.teamId)}>{ctx.opp.name}</button>
            </div>
          )}

          <div class="picker">
            <div class="picker-h">
              <input type="search" placeholder="Search champion…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { const first = list.find((c) => !illegalReason(b.rules, played, g.number, state, c)); if (first) act(first); } }} />
              <span class="seg small">
                {(['ALL', ...ROLES] as const).map((r) => <button class={roleFilter === r ? 'on' : ''} onClick={() => setRoleFilter(r)}>{r === 'ALL' ? 'All' : r}</button>)}
              </span>
            </div>
            <div class="champ-grid">
              {list.map((c) => {
                const why = slot ? illegalReason(b.rules, played, g.number, state, c) : 'Draft complete';
                const lockedUs = usLocks.get(c), lockedOpp = oppLocks.get(c);
                const lockNote = lockedUs || lockedOpp ? `Fearless: unavailable to ${[lockedUs && ctx.us.name, lockedOpp && ctx.opp.name].filter(Boolean).join(' & ')} (played in G${(lockedUs ?? lockedOpp)!.game})` : '';
                return (
                  <button class={`cg ${why ? 'blocked' : ''} ${used.has(c) ? 'used' : ''} ${lockNote ? 'locked' : ''}`} disabled={!!why} title={why ?? lockNote ?? c} onClick={() => act(c)}>
                    <Champ name={c} size={34} label={false} dim={!!why} />
                    <span>{c}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <aside class="board-right">
          <Card title={`${ctx.us.name} win likelihood`} help="Logistic model: side + Elo + champion strength + team comfort. See the Win model tab for its held-out accuracy.">
            <div class="big-pct" style={{ color: usWin >= 0.5 ? 'var(--win)' : 'var(--loss)' }}>{pct(usWin)}</div>
            <Spark values={trace} />
            <ul class="contrib">
              {(Object.keys(FEATURE_LABEL) as FeatureName[]).map((f) => {
                const c = (weBlue ? 1 : -1) * pred.contributions[f];
                return (
                  <li title={`${c >= 0 ? '+' : ''}${c.toFixed(3)} log-odds for ${ctx.us.name}`}>
                    <span>{FEATURE_LABEL[f]}</span>
                    <span class="contrib-bar"><span class={c >= 0 ? 'pos' : 'neg'} style={{ width: `${Math.min(50, Math.abs(c) * 60)}%`, [c >= 0 ? 'left' : 'right']: '50%' }} /></span>
                    <span class={`num ${c >= 0 ? 'win' : 'loss'}`}>{c >= 0 ? '+' : ''}{(c * 100 / 4).toFixed(1)}</span>
                  </li>
                );
              })}
            </ul>
            <p class="muted small">Numbers ≈ percentage-point effect near 50%. Draft features move this little: on held-out games the model is {pct(ctx.model.validation.preDraft.accuracy, 1)} accurate before the draft and {pct(ctx.model.validation.fullDraft.accuracy, 1)} after it (see Win model).</p>
          </Card>

          {recs && recs.items.length > 0 && (
            <Card title={recs.title}>
              <ul class="recs">
                {recs.items.map((r) => (
                  <li>
                    <button class="rec" onClick={() => act(r.champ)} disabled={!!illegalReason(b.rules, played, g.number, state, r.champ)}>
                      <Champ name={r.champ} size={28} /> <RoleBadge role={r.role} />
                      {r.winDelta !== undefined && <span class={`delta ${r.winDelta >= 0 ? 'win' : 'loss'}`}>{r.winDelta >= 0 ? '+' : ''}{(r.winDelta * 100).toFixed(1)}</span>}
                    </button>
                    <ul class="reasons">{r.reasons.map((x) => <li>{x}</li>)}</ul>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card title="Fearless locks this game" help="Champions already played earlier in the series">
            {!played.length && <p class="muted small">Game 1: nothing locked yet.</p>}
            {played.map((pg) => (
              <div class="locks">
                <span class="muted small">G{pg.number}</span>
                {pg.picks.map((p) => <span class={p.teamId === ctx.us.teamId ? 'lock-us' : 'lock-them'}><Champ name={p.champ} size={18} label={false} dim /></span>)}
              </div>
            ))}
            {b.rules.mode === 'hard' && played.length > 0 && <p class="muted small">Hard Fearless: all {usLocks.size} are gone for both teams.</p>}
          </Card>
        </aside>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'preact/hooks';
import { allChampions, filterSeries, teamGames, teamSummaries } from '../core/dataset.ts';
import { champRoles } from '../core/recommend.ts';
import { trainWinModel } from '../core/winmodel.ts';
import type { Dataset, TeamGameView } from '../core/types.ts';
import { cacheDataset, cachedDataset, loadDevExtract } from './loader.ts';
import { ddragonNames, loadDDragon, onDDragon, RIOT_NOTICE } from './ddragon.ts';
import { loadBoard, newBoard, saveBoard, type BoardState, type Ctx, type Tab } from './state.ts';
import { DataView } from './views/DataView.tsx';
import { ScoutView } from './views/ScoutView.tsx';
import { FearlessView } from './views/FearlessView.tsx';
import { BoardView } from './views/BoardView.tsx';
import { BriefView } from './views/BriefView.tsx';
import { ModelView } from './views/ModelView.tsx';

type WindowKey = 'season' | 'recent' | 'all';
const WINDOWS: Record<WindowKey, string> = {
  season: "Team's latest season",
  recent: "Team's last 6 months",
  all: 'All data (2025–26)',
};

function windowed(views: TeamGameView[], w: WindowKey): TeamGameView[] {
  if (w === 'all' || !views.length) return views;
  const last = views[views.length - 1].game.startedAt || views[views.length - 1].series.scheduled;
  const from = w === 'season' ? `${last.slice(0, 4)}-01-01` : new Date(Date.parse(last) - 183 * 86_400_000).toISOString();
  return views.filter((v) => (v.game.startedAt || v.series.scheduled) >= from);
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'scout', label: 'Tendencies' },
  { id: 'fearless', label: 'Fearless pools' },
  { id: 'board', label: 'Draft board' },
  { id: 'brief', label: 'Pre-match brief' },
  { id: 'model', label: 'Win model' },
  { id: 'data', label: 'Data' },
];

export function App() {
  const [ds, setDs] = useState<Dataset | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<Tab>(() => (location.hash.slice(1) as Tab) || 'scout');
  const [win, setWin] = useState<WindowKey>('season');
  const [board, setBoardRaw] = useState<BoardState | null>(() => loadBoard());
  const [, setTick] = useState(0);

  useEffect(() => {
    loadDDragon();
    const off = onDDragon(() => setTick((t) => t + 1));
    (async () => {
      const dev = await loadDevExtract().catch(() => null);
      const got = dev ?? (await cachedDataset());
      if (got) setDs(got);
      setBooting(false);
    })();
    return off;
  }, []);

  useEffect(() => { if (location.hash.slice(1) !== tab) location.hash = tab; }, [tab]);
  useEffect(() => {
    const on = () => { const h = location.hash.slice(1) as Tab; if (TABS.some((t) => t.id === h)) setTab(h); };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);

  const setBoard = (b: BoardState) => { setBoardRaw(b); saveBoard(b); };

  const base = useMemo(() => (ds ? filterSeries(ds) : []), [ds]);
  const teams = useMemo(() => (ds ? teamSummaries(ds, base) : []), [ds, base]);
  const model = useMemo(() => (base.length ? trainWinModel(base) : null), [base]);
  const roles = useMemo(() => champRoles(base), [base]);
  const champions = useMemo(() => [...new Set([...allChampions(base), ...ddragonNames()])].sort((a, b) => a.localeCompare(b)), [base, ddragonNames().length]);

  // Default teams: Cloud9 vs their most frequent recent opponent.
  const usId = board?.usId && teams.some((t) => t.teamId === board.usId) ? board.usId : (teams.find((t) => /cloud9/i.test(t.name))?.teamId ?? teams[0]?.teamId ?? '');
  const oppDefault = useMemo(() => {
    const vs = teamGames(base, usId).slice(-30);
    const c = new Map<string, number>();
    for (const v of vs) c.set(v.them.teamId, (c.get(v.them.teamId) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? teams.find((t) => t.teamId !== usId)?.teamId ?? '';
  }, [base, usId]);
  const oppId = board?.oppId && teams.some((t) => t.teamId === board.oppId) && board.oppId !== usId ? board.oppId : oppDefault;

  useEffect(() => {
    if (ds && usId && oppId && (!board || board.usId !== usId || board.oppId !== oppId)) setBoard(newBoard(usId, oppId, board?.rules));
  }, [ds, usId, oppId]);

  const usViewsAll = useMemo(() => teamGames(base, usId), [base, usId]);
  const oppViewsAll = useMemo(() => teamGames(base, oppId), [base, oppId]);

  if (booting) return <div class="boot">Loading…</div>;

  const header = (
    <header class="top">
      <div class="brand">
        <span class="logo" aria-hidden="true">◆</span>
        <div>
          <div class="brand-name">Fearless Draft Scout</div>
          <div class="brand-sub">Draft prep for pro League of Legends · bring your own GRID data</div>
        </div>
      </div>
      {ds && board && (
        <div class="pickers">
          <label>Our team
            <select value={usId} onChange={(e) => setBoard(newBoard((e.target as HTMLSelectElement).value, oppId === (e.target as HTMLSelectElement).value ? usId : oppId, board.rules))}>
              {teamOptions(teams)}
            </select>
          </label>
          <span class="vs">vs</span>
          <label>Opponent
            <select value={oppId} onChange={(e) => setBoard(newBoard(usId, (e.target as HTMLSelectElement).value, board.rules))}>
              {teamOptions(teams.filter((t) => t.teamId !== usId))}
            </select>
          </label>
          <label>Scouting window
            <select value={win} onChange={(e) => setWin((e.target as HTMLSelectElement).value as WindowKey)}>
              {Object.entries(WINDOWS).map(([k, v]) => <option value={k}>{v}</option>)}
            </select>
          </label>
        </div>
      )}
    </header>
  );

  if (!ds || !model || !board || !usId || !oppId) {
    return (
      <div class="app">
        {header}
        <main class="main"><DataView ds={null} onLoaded={async (d) => { setDs(d); await cacheDataset(d); setTab('scout'); }} /></main>
        <Footer />
      </div>
    );
  }

  const us = teams.find((t) => t.teamId === usId)!;
  const opp = teams.find((t) => t.teamId === oppId)!;
  const ctx: Ctx = {
    ds, series: base, us, opp,
    usViews: windowed(usViewsAll, win),
    oppViews: windowed(oppViewsAll, win),
    model, roles, champions,
    windowLabel: WINDOWS[win],
    board, setBoard, go: setTab,
  };

  return (
    <div class="app">
      {header}
      <nav class="tabs" role="tablist">
        {TABS.map((t) => (
          <button role="tab" aria-selected={tab === t.id} class={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </nav>
      <main class="main">
        {tab === 'scout' && <ScoutView ctx={ctx} />}
        {tab === 'fearless' && <FearlessView ctx={ctx} />}
        {tab === 'board' && <BoardView ctx={ctx} />}
        {tab === 'brief' && <BriefView ctx={ctx} />}
        {tab === 'model' && <ModelView ctx={ctx} />}
        {tab === 'data' && <DataView ds={ds} onLoaded={async (d) => { setDs(d); await cacheDataset(d); }} onForget={async () => { await cacheDataset(null); setDs(null); }} />}
      </main>
      <Footer />
    </div>
  );
}

function teamOptions(teams: { teamId: string; name: string; leagues: string[]; games: number; lastPlayed: string }[]) {
  const byLeague = new Map<string, typeof teams>();
  for (const t of teams) {
    const L = t.leagues[t.leagues.length - 1] ?? 'Other';
    byLeague.set(L, [...(byLeague.get(L) ?? []), t]);
  }
  return [...byLeague.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([league, ts]) => (
    <optgroup label={league}>
      {ts.map((t) => <option value={t.teamId}>{t.name} ({t.games} games, last {t.lastPlayed.slice(0, 7)})</option>)}
    </optgroup>
  ));
}

function Footer() {
  return (
    <footer class="foot no-print">
      <p>Match data © GRID eSports GmbH and Riot Games, Inc., provided for the Sky's The Limit 2026 hackathon. It is processed in your browser and never uploaded; this site ships no match data.</p>
      <p>{RIOT_NOTICE}</p>
    </footer>
  );
}

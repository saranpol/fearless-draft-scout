// Parsing GRID League of Legends series feeds into the compact draft model.
// Pure functions only: used by the Node build script and the in-browser loader.

import { ROLES, type DraftAction, type FirstObjective, type Game, type GamePlayer, type GameTeam, type Series, type Side, type TeamInfo } from './types.ts';

// ---------- CSV ----------

/** Minimal RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const [header, ...body] = rows;
  if (!header) return [];
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

export interface SeriesIndexRow {
  seriesId: string;
  event: string;
  stage: string;
  scheduled: string;
  file: string;
}

export function parseSeriesIndex(csv: string): SeriesIndexRow[] {
  return parseCsv(csv).map((r) => ({
    seriesId: r.series_id,
    event: r.event,
    stage: r.stage,
    scheduled: r.scheduled_start,
    file: r.file,
  }));
}

export function parseTeams(csv: string, title = 'lol'): Record<string, TeamInfo> {
  const out: Record<string, TeamInfo> = {};
  for (const r of parseCsv(csv)) {
    if (r.title && r.title !== title) continue;
    out[r.team_id] = {
      teamId: r.team_id,
      name: r.name,
      otherNames: r.other_names ? r.other_names.split(';').map((s) => s.trim()).filter(Boolean) : [],
    };
  }
  return out;
}

/** "LCK - LCK Cup 2025" -> "LCK"; "LTA North - Split 2 2025" -> "LTA North". */
export function leagueOf(event: string): string {
  const i = event.indexOf(' - ');
  return i === -1 ? event : event.slice(0, i);
}

// ---------- Feed scanning ----------

const FULL_STATE_MARK = '"includesFullState":true';
const SESSION_START_MARK = '"type":"grid-started-feed"';

/**
 * Streaming scanner over the JSON lines of one feed file. It keeps only the
 * last line that carries a full series state in each feed session, so callers
 * never need to JSON.parse the tens of thousands of in-game events.
 */
export class FeedScanner {
  private sessions: { line: string; drakes: Record<string, string> }[] = [];
  private current: string | null = null;
  private drakes: Record<string, string> = {};
  private started = false;

  push(line: string): void {
    if (line.includes(SESSION_START_MARK)) {
      if (this.started) this.sessions.push({ line: this.current ?? '', drakes: this.drakes });
      this.started = true;
      this.current = null;
      this.drakes = {};
    }
    // Cheap pre-filter: full-state lines that hold games with draft data.
    if (line.includes(FULL_STATE_MARK) && line.includes('"draftActions"')) this.current = line;
    // GRID's `completedFirst` is per drake TYPE, so the first dragon of a game comes from the events.
    if (line.includes('Drake"') && line.includes('-completed-slay')) this.recordDrake(line);
  }

  private recordDrake(line: string): void {
    const env = JSON.parse(line) as { events: RawDrakeEvent[] };
    for (const e of env.events) {
      if (!/^player-completed-slay\w+Drake$/.test(e.type)) continue;
      const gameId = e.seriesStateDelta?.games?.[0]?.id ?? e.seriesState?.games?.[e.seriesState.games.length - 1]?.id;
      const teamId = e.actor?.state?.teamId;
      if (gameId && teamId && !this.drakes[gameId]) this.drakes[gameId] = teamId;
    }
  }

  /** Final full `seriesState` of each feed session, in order (null if a session had none). */
  finish(): (RawSeriesState | null)[] {
    const all = [...this.sessions, { line: this.current ?? '', drakes: this.drakes }];
    return all.map(({ line, drakes }) => {
      const st = line ? lastFullState(line) : null;
      if (st) st.firstDrakeByGame = drakes;
      return st;
    });
  }
}

interface RawDrakeEvent {
  type: string;
  actor?: { state?: { teamId?: string } };
  seriesStateDelta?: { games?: { id: string }[] };
  seriesState?: { games?: { id: string }[] };
}

function lastFullState(line: string): RawSeriesState | null {
  const env = JSON.parse(line) as { events: { includesFullState?: boolean; seriesState?: RawSeriesState }[] };
  let state: RawSeriesState | null = null;
  for (const e of env.events) if (e.includesFullState && e.seriesState) state = e.seriesState;
  return state;
}

// ---------- Raw GRID shapes (only the fields we read) ----------

interface RawRef { id: string; name?: string }
interface RawObjective { type: string; completionCount?: number; completedFirst?: boolean }
interface RawPlayer {
  id: string; name: string; character?: RawRef | null;
  unitKills?: { unitName: string; count: number }[]; inventory?: { items?: { name: string }[] } | null;
}
interface RawGameTeam {
  id: string; name: string; side?: string; won?: boolean; kills?: number;
  players?: RawPlayer[]; objectives?: RawObjective[]; firstKill?: boolean;
}
interface RawDraftAction { sequenceNumber: number | string; type: string; drafter: RawRef; draftable: RawRef }
interface RawGame {
  id: string; sequenceNumber: number; titleVersion?: { name?: string } | null; started?: boolean; finished?: boolean;
  startedAt?: string | null; clock?: { currentSeconds?: number } | null; teams: RawGameTeam[]; draftActions?: RawDraftAction[];
}
export interface RawSeriesState {
  id: string; format?: string; valid?: boolean; started?: boolean; finished?: boolean;
  teams: { id: string; name: string; score?: number; won?: boolean }[];
  games: RawGame[];
  /** Added by FeedScanner: gameId -> team that killed the first drake. */
  firstDrakeByGame?: Record<string, string>;
}

// ---------- Conversion ----------

const FIRST_OBJECTIVES: Record<string, FirstObjective> = {
  destroyTower: 'firstTower',
  slayVoidGrub: 'firstVoidGrub',
  slayRiftHerald: 'firstHerald',
  slayBaron: 'firstBaron',
};

function firstsOf(t: RawGameTeam, firstDrakeTeam: string | undefined): GameTeam['firsts'] {
  // Objectives a team never touched are absent from its state: default them to false.
  const f: GameTeam['firsts'] = { firstTower: false, firstVoidGrub: false, firstHerald: false, firstBaron: false };
  if (typeof t.firstKill === 'boolean') f.firstBlood = t.firstKill;
  for (const o of t.objectives ?? []) {
    const key = FIRST_OBJECTIVES[o.type];
    if (key) f[key] = !!o.completedFirst;
  }
  if (firstDrakeTeam) f.firstDragon = firstDrakeTeam === t.id;
  return f;
}

/** Support quest items (all stages, 2025-26). */
const SUPPORT_ITEMS = /World Atlas|Runic Compass|Bounty of Worlds|Celestial Opposition|Dream Maker|Solstice Sleigh|Zaz'Zak's Realmspike|Bloodsong/;

function roleSignals(p: RawPlayer): NonNullable<GamePlayer['sig']> {
  const uk = (name: string) => p.unitKills?.find((u) => u.unitName === name)?.count ?? 0;
  return { cs: uk('minion'), jcs: uk('neutralMinion'), sup: (p.inventory?.items ?? []).some((i) => SUPPORT_ITEMS.test(i.name)) };
}

export function bestOfFromFormat(format: string | undefined, gamesPlayed: number): number {
  const m = /best-of-(\d+)/.exec(format ?? '');
  if (m) return Number(m[1]);
  return gamesPlayed <= 1 ? 1 : gamesPlayed <= 3 ? 3 : 5;
}

/**
 * Convert one final GRID series state into our model. Players keep the order
 * GRID gives them (top, jungle, mid, bot, support), which the build script
 * checks for consistency per player.
 */
export function seriesFromState(state: RawSeriesState, idx: Pick<SeriesIndexRow, 'event' | 'stage' | 'scheduled'>): Series {
  const games: Game[] = [];
  const sorted = [...state.games].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  sorted.forEach((g, i) => {
    if (!g.teams || g.teams.length !== 2) return;
    const draft: DraftAction[] = (g.draftActions ?? [])
      .map((d) => ({
        seq: Number(d.sequenceNumber),
        type: d.type === 'ban' ? ('ban' as const) : ('pick' as const),
        teamId: d.drafter?.id,
        champ: d.draftable?.name ?? '',
      }))
      .filter((d) => d.teamId && d.champ)
      .sort((a, b) => a.seq - b.seq);
    const teams = g.teams.map((t): GameTeam => ({
      teamId: t.id,
      name: t.name,
      side: (t.side === 'red' ? 'red' : 'blue') as Side,
      won: !!t.won,
      kills: t.kills ?? 0,
      players: (t.players ?? []).slice(0, 5).map((p, k): GamePlayer => ({
        playerId: p.id,
        name: p.name,
        role: ROLES[k],
        champ: p.character?.name ?? '',
        sig: roleSignals(p),
      })),
      firsts: firstsOf(t, state.firstDrakeByGame?.[g.id]),
    })) as [GameTeam, GameTeam];
    // A few feeds miss a player's champion; recover it from that team's unmatched draft pick.
    for (const t of teams) {
      const missing = t.players.filter((p) => !p.champ);
      if (!missing.length) continue;
      const played = new Set(t.players.map((p) => p.champ));
      const spare = draft.filter((d) => d.type === 'pick' && d.teamId === t.teamId && !played.has(d.champ));
      if (spare.length === missing.length) missing.forEach((p, k) => { p.champ = spare[k].champ; });
    }
    const finished = !!g.finished && teams.some((t) => t.won);
    if (!finished) return;
    games.push({
      gameId: g.id,
      seriesId: state.id,
      number: i + 1,
      patch: g.titleVersion?.name ?? '',
      startedAt: g.startedAt ?? '',
      durationSec: g.clock?.currentSeconds ?? 0,
      teams,
      draft,
      fpTeamId: draft.length ? draft[0].teamId : null,
      draftComplete: draft.length === 20 && draft.filter((d) => d.type === 'pick').length === 10,
    });
  });
  const teamIds = (state.teams.length === 2 ? state.teams.map((t) => t.id) : games[0]?.teams.map((t) => t.teamId) ?? ['', '']) as [string, string];
  return {
    seriesId: state.id,
    league: leagueOf(idx.event),
    event: idx.event,
    stage: idx.stage,
    scheduled: idx.scheduled,
    format: state.format ?? '',
    bestOf: bestOfFromFormat(state.format, games.length),
    valid: state.valid !== false,
    teamIds,
    games,
  };
}

/** Pick the session that holds the real result: the last valid one with games, else the one with most games. */
export function chooseSession(states: (RawSeriesState | null)[]): RawSeriesState | null {
  const withGames = states.filter((s): s is RawSeriesState => !!s && s.games?.length > 0);
  const valid = withGames.filter((s) => s.valid !== false);
  if (valid.length) return valid[valid.length - 1];
  return withGames.sort((a, b) => b.games.length - a.games.length)[0] ?? null;
}

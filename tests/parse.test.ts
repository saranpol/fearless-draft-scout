import { describe, expect, it } from 'vitest';
import { FeedScanner, bestOfFromFormat, chooseSession, leagueOf, parseCsv, parseSeriesIndex, parseTeams, seriesFromState, type RawSeriesState } from '../src/core/parse.ts';
import { LineSplitter } from '../src/core/lines.ts';

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, commas and CRLF', () => {
    const rows = parseCsv('a,b,c\r\n1,"x, y","he said ""hi"""\r\n2,,\n');
    expect(rows).toEqual([{ a: '1', b: 'x, y', c: 'he said "hi"' }, { a: '2', b: '', c: '' }]);
  });
  it('parses the series index and team tables', () => {
    const idx = parseSeriesIndex('series_id,event,stage,scheduled_start,teams,file\n1,LCS - Split 1 2026,Regular Season,2026-01-24T22:00:00Z,A vs B,lol/events_1_grid.jsonl.zst\n');
    expect(idx[0]).toMatchObject({ seriesId: '1', event: 'LCS - Split 1 2026', file: 'lol/events_1_grid.jsonl.zst' });
    const teams = parseTeams('title,team_id,name,other_names\nlol,7,Cloud9 Kia,C9; Cloud9\nval,7,Other,\n');
    expect(teams['7']).toEqual({ teamId: '7', name: 'Cloud9 Kia', otherNames: ['C9', 'Cloud9'] });
  });
});

describe('leagueOf / bestOf', () => {
  it('takes the part before " - "', () => {
    expect(leagueOf('LTA North - Split 2 2025')).toBe('LTA North');
    expect(leagueOf('LCK')).toBe('LCK');
  });
  it('reads GRID formats and falls back on games played', () => {
    expect(bestOfFromFormat('best-of-5', 3)).toBe(5);
    expect(bestOfFromFormat(undefined, 1)).toBe(1);
    expect(bestOfFromFormat('', 2)).toBe(3);
  });
});

function rawState(over: Partial<RawSeriesState> = {}): RawSeriesState {
  const draft = Array.from({ length: 20 }, (_, i) => ({
    sequenceNumber: i + 1,
    type: [0, 1, 2, 3, 4, 5, 12, 13, 14, 15].includes(i) ? 'ban' : 'pick',
    drafter: { id: [0, 2, 4, 6, 9, 10, 13, 15, 17, 18].includes(i) ? 'A' : 'B' },
    draftable: { id: `c${i}`, name: `Champ${i}` },
  }));
  const picksA = draft.filter((d) => d.type === 'pick' && d.drafter.id === 'A').map((d) => d.draftable.name);
  const picksB = draft.filter((d) => d.type === 'pick' && d.drafter.id === 'B').map((d) => d.draftable.name);
  const player = (team: string, k: number, champ: string, jcs = 5, cs = 200, sup = false) => ({
    id: `${team}${k}`, name: `${team}${k}`, character: champ ? { id: champ, name: champ } : null,
    unitKills: [{ unitName: 'minion', count: cs }, { unitName: 'neutralMinion', count: jcs }],
    inventory: { items: sup ? [{ name: 'Celestial Opposition' }] : [] },
  });
  return {
    id: 'S1', format: 'best-of-3', valid: true,
    teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }],
    games: [{
      id: 'G1', sequenceNumber: 1, titleVersion: { name: '16.1' }, finished: true, startedAt: '2026-01-24T22:00:00Z', clock: { currentSeconds: 1800 },
      teams: [
        { id: 'A', name: 'Alpha', side: 'red', won: true, firstKill: true, objectives: [{ type: 'destroyTower', completedFirst: true }, { type: 'slayCloudDrake', completedFirst: true }],
          players: picksA.map((c, k) => player('A', k, c, k === 1 ? 150 : 5, k === 4 ? 30 : 250, k === 4)) },
        { id: 'B', name: 'Beta', side: 'blue', won: false, firstKill: false, objectives: [{ type: 'destroyTower', completedFirst: false }],
          players: picksB.map((c, k) => player('B', k, k === 2 ? '' : c)) },
      ],
      draftActions: draft,
    }],
    ...over,
  };
}

describe('seriesFromState', () => {
  it('converts drafts, sides, firsts and recovers a missing champion from the draft', () => {
    const st = rawState();
    st.firstDrakeByGame = { G1: 'B' };
    const s = seriesFromState(st, { event: 'LCS - Split 1 2026', stage: 'Regular Season', scheduled: '2026-01-24T22:00:00Z' });
    expect(s.league).toBe('LCS');
    expect(s.bestOf).toBe(3);
    const g = s.games[0];
    expect(g.draft).toHaveLength(20);
    expect(g.draftComplete).toBe(true);
    expect(g.fpTeamId).toBe('A'); // first-pick team is red here (2026 First Selection)
    expect(g.teams[0].side).toBe('red');
    expect(g.teams[0].firsts).toMatchObject({ firstBlood: true, firstTower: true, firstDragon: false });
    expect(g.teams[1].firsts.firstDragon).toBe(true); // from events, not the per-type completedFirst flag
    expect(g.teams[1].players.every((p) => p.champ)).toBe(true);
    expect(g.teams[0].players[4].sig).toEqual({ cs: 30, jcs: 5, sup: true });
  });
  it('drops unfinished games', () => {
    const st = rawState();
    st.games[0].finished = false;
    expect(seriesFromState(st, { event: 'X - Y', stage: '', scheduled: '' }).games).toHaveLength(0);
  });
});

describe('FeedScanner', () => {
  const line = (obj: unknown) => JSON.stringify(obj);
  it('keeps the last full state per session and the first drake per game', () => {
    const sc = new FeedScanner();
    const full = (n: number) => line({ events: [{ type: 'x', includesFullState: true, seriesState: { ...rawState(), id: `v${n}`, draftActions: [] } }] });
    sc.push(line({ events: [{ type: 'grid-started-feed', includesFullState: true }] }));
    sc.push(full(1));
    sc.push(line({ events: [{ type: 'player-completed-slayOceanDrake', actor: { state: { teamId: 'B' } }, seriesStateDelta: { games: [{ id: 'G1' }] } }] }));
    sc.push(line({ events: [{ type: 'player-completed-slayCloudDrake', actor: { state: { teamId: 'A' } }, seriesStateDelta: { games: [{ id: 'G1' }] } }] }));
    sc.push(full(2));
    sc.push(line({ events: [{ type: 'grid-started-feed', includesFullState: true }] }));
    sc.push(line({ events: [{ type: 'player-killed-player', includesFullState: false }] }));
    const sessions = sc.finish();
    expect(sessions).toHaveLength(2);
    expect(sessions[0]?.id).toBe('v2');
    expect(sessions[0]?.firstDrakeByGame).toEqual({ G1: 'B' });
    expect(sessions[1]).toBeNull();
    expect(chooseSession(sessions)?.id).toBe('v2');
  });
  it('chooseSession prefers the last valid session with games', () => {
    const a = { ...rawState(), id: 'a' };
    const b = { ...rawState(), id: 'b', valid: false };
    expect(chooseSession([a, b])?.id).toBe('a');
    expect(chooseSession([null])).toBeNull();
  });
});

describe('LineSplitter', () => {
  it('splits lines across chunk boundaries, including multi-byte UTF-8 and CRLF', () => {
    const out: string[] = [];
    const ls = new LineSplitter((l) => out.push(l));
    const bytes = new TextEncoder().encode('{"n":"Kai\'Sa"}\r\n{"n":"Señor 🐉"}\nlast');
    for (let i = 0; i < bytes.length; i += 3) ls.push(bytes.subarray(i, i + 3));
    ls.push(new Uint8Array(0), true);
    expect(out).toEqual(['{"n":"Kai\'Sa"}', '{"n":"Señor 🐉"}', 'last']);
  });
});

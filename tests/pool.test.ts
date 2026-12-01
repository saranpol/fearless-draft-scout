import { describe, expect, it } from 'vitest';
import { teamGames } from '../src/core/dataset.ts';
import { DEFAULT_RULES } from '../src/core/fearless.ts';
import { forecastPools, seriesTimelines } from '../src/core/pool.ts';
import { makeSeries } from './fixtures.ts';

// Team A's TOP pool: Rumble x4, Gnar x2, Jax x1. Team B always plays Gnar top.
const tops = ['Rumble', 'Rumble', 'Rumble', 'Rumble', 'Gnar', 'Gnar', 'Jax'];
const series = tops.map((top, i) => makeSeries(`s${i}`, ['A', 'B'], [
  { fp: 'A', sp: 'B', picks: { A: [top, `J${i}`, `M${i}`, `B${i}`, `S${i}`], B: ['Ksante', `bj${i}`, `bm${i}`, `bb${i}`, `bs${i}`] }, winner: 'A' },
], { date: `2026-01-${10 + i}T10:00:00Z`, bestOf: 1 }));

describe('forecastPools', () => {
  const views = teamGames(series, 'A');
  const other = teamGames(series, 'B');
  it('applies real played games then projects the rest', () => {
    const fc = forecastPools({
      rules: { ...DEFAULT_RULES, bestOf: 3 }, teamId: 'A', otherTeamId: 'B', views, otherViews: other,
      played: [{ number: 1, picks: [{ teamId: 'B', champ: 'Rumble' }] }], // opponent took Rumble in G1
    });
    const top = fc.find((f) => f.role === 'TOP')!;
    expect(top.games.map((g) => +g.available.toFixed(3))).toEqual([1, +(3 / 7).toFixed(3), +(1 / 7).toFixed(3)]);
    expect(top.games[1].goneStaples).toEqual([{ champ: 'Rumble', reason: 'opponent played it in G1' }]);
    expect(top.games[1].expected).toBe('Gnar');
    expect(top.games[2].goneStaples.map((g) => g.champ)).toEqual(['Rumble', 'Gnar']);
    expect(top.games[2].goneStaples[1].reason).toMatch(/projected/);
  });
  it('soft fearless keeps champions the other team used', () => {
    const fc = forecastPools({ rules: { mode: 'soft', bestOf: 3, resetInFinalGame: false }, teamId: 'A', otherTeamId: 'B', views, otherViews: other, played: [{ number: 1, picks: [{ teamId: 'B', champ: 'Rumble' }] }] });
    expect(fc.find((f) => f.role === 'TOP')!.games[1].available).toBe(1);
  });
});

describe('seriesTimelines', () => {
  it('lists multi-game series with picks per role', () => {
    const s = makeSeries('x', ['A', 'B'], [1, 2, 3].map((n) => ({ fp: 'A', sp: 'B', picks: { A: [`T${n}`, `J${n}`, `M${n}`, `B${n}`, `S${n}`], B: [`t${n}`, `j${n}`, `m${n}`, `b${n}`, `s${n}`] }, winner: n === 2 ? 'B' : 'A' })));
    const tl = seriesTimelines(teamGames([s], 'A'));
    expect(tl).toHaveLength(1);
    expect(tl[0].result).toBe('2-1');
    expect(tl[0].games[2].picks[0]).toEqual({ role: 'TOP', champ: 'T3' });
  });
});

import { describe, expect, it } from 'vitest';
import { teamGames, filterSeries, coverageOf, comparePatch } from '../src/core/dataset.ts';
import { banPriority, championTable, fearlessShift, firstObjectives, firstPickPriority, offTableImpact, phase1RolePriority, previousSeriesPicks, rolePools, sideSplit, targetBans } from '../src/core/tendencies.ts';
import { A_POOL, B_POOL, makeDataset, makeSeries } from './fixtures.ts';

const ALT_A = ['Gwen', 'Xin Zhao', 'Ahri', 'Jinx', 'Leona'];
const ALT_B = ['Jax', 'Lee Sin', 'Syndra', 'Kalista', 'Rakan'];
const ALT2_A = ['Renekton', 'Nidalee', 'Taliyah', 'Kai\'Sa', 'Alistar'];
const ALT2_B = ['Sion', 'Trundle', 'Ryze', 'Corki', 'Braum'];

// Team A: always bans Ezreal first, first-picks Rumble (TOP) in game 1, wins game 1s.
const series = [1, 2, 3].map((i) => makeSeries(`s${i}`, ['A', 'B'], [
  { fp: 'A', sp: 'B', picks: { A: A_POOL, B: B_POOL }, bans: { A: ['Ezreal', 'Kalista', 'Poppy', 'Jhin', 'Lulu'], B: ['Ahri', 'Gwen', 'Corki', 'Ryze', 'Braum'] }, winner: 'A' },
  { fp: 'B', sp: 'A', picks: { A: ALT_A, B: ALT_B }, bans: { A: ['Ezreal', 'Xayah', 'Zeri', 'Lucian', 'Senna'], B: ['Rumble', 'Vi', 'Azir', 'Varus', 'Rell'] }, winner: 'B', blue: 'A' },
  { fp: 'A', sp: 'B', picks: { A: ALT2_A, B: ALT2_B }, winner: 'B' },
], { date: `2026-0${i}-10T10:00:00Z` }));
const ds = makeDataset(series);
const views = teamGames(filterSeries(ds), 'A');

describe('tendencies', () => {
  it('builds one view per game, oldest first', () => {
    expect(views).toHaveLength(9);
    expect(views[0].draftPos).toBe('FP');
    expect(views[1].draftPos).toBe('SP');
  });
  it('first-ban priority with sample size', () => {
    const fb = banPriority(views, 'first');
    expect(fb[0]).toMatchObject({ champ: 'Ezreal', count: 6, n: 9 });
    expect(banPriority(views, 'first', 'SP')[0]).toMatchObject({ champ: 'Ezreal', count: 3, n: 3 });
  });
  it('first-pick priority and role', () => {
    const fp = firstPickPriority(views, 'FP');
    expect(fp.champs.slice(0, 2).map((c) => `${c.champ} ${c.count}/${c.n}`)).toEqual(['Renekton 3/6', 'Rumble 3/6']);
    expect(fp.roles[0].champ).toBe('TOP');
    expect(phase1RolePriority(views)[0].share.n).toBe(9);
  });
  it('champion table and target bans', () => {
    const t = championTable(views);
    const rumble = t.find((r) => r.champ === 'Rumble')!;
    expect(rumble).toMatchObject({ picks: 3, wins: 3, bansAgainst: 3, roles: ['TOP'] });
    expect(rumble.presence).toBeCloseTo(6 / 9);
    expect(targetBans(views)[0].count).toBe(3);
  });
  it('role pools count games per champion', () => {
    const top = rolePools(views).find((p) => p.role === 'TOP')!;
    expect(top.games).toBe(9);
    expect(top.champs.map((c) => c.games)).toEqual([3, 3, 3]);
    expect(top.players[0]).toEqual({ name: 'ATOP', games: 9 });
  });
  it('fearless shift: game 1 vs game 2 vs game 3+', () => {
    const [g1, g2, g3] = fearlessShift(views);
    expect([g1.games, g2.games, g3.games]).toEqual([3, 3, 3]);
    expect(g1.wins.rate).toBe(1);
    expect(g3.wins.rate).toBe(0);
    // Each game uses its own champions, each played 3 times: all are top-3 comfort.
    expect(g1.comfortShare.rate).toBe(1);
    // Only the first series introduces new champions.
    expect(g1.newChampShare.k).toBe(5);
  });
  it('off-table impact counts fearless locks and bans as unavailable', () => {
    const imp = offTableImpact(views, 'Rumble', previousSeriesPicks(views));
    // Game 1s: available & picked (3 wins). Game 2s: banned (3 losses). Game 3s: locked by fearless (3 losses).
    expect(imp.on).toMatchObject({ k: 3, n: 3 });
    expect(imp.off).toMatchObject({ k: 0, n: 6 });
    expect(imp.picked.n).toBe(3);
  });
  it('side split and first objectives', () => {
    const ss = sideSplit(views);
    expect(ss.fp).toMatchObject({ k: 3, n: 6 });
    expect(ss.sp).toMatchObject({ k: 0, n: 3 });
    const fd = firstObjectives(views).find((o) => o.objective === 'firstDragon')!;
    expect(fd.winWhenTaken.rate).toBe(1);
    expect(fd.winWhenNot.rate).toBe(0);
  });
});

describe('dataset', () => {
  it('coverage and patch ordering', () => {
    const c = coverageOf(ds);
    expect(c).toMatchObject({ series: 3, games: 9, gamesWithFullDraft: 9 });
    expect(['16.10', '16.2', '15.24'].sort(comparePatch)).toEqual(['15.24', '16.2', '16.10']);
  });
  it('filters by league and date', () => {
    expect(filterSeries(ds, { from: '2026-02-01' })).toHaveLength(2);
    expect(filterSeries(ds, { leagues: ['LCK'] })).toHaveLength(0);
  });
});

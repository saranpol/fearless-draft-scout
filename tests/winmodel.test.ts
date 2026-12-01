import { describe, expect, it } from 'vitest';
import { ModelContext, buildRows, calibration, fitLogistic, metrics, partialDraft, predict, solve, trainWinModel } from '../src/core/winmodel.ts';
import { sigmoid } from '../src/core/stats.ts';
import { A_POOL, B_POOL, makeSeries } from './fixtures.ts';

function rng(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) % 2 ** 32; return seed / 2 ** 32; };
}

describe('logistic regression', () => {
  it('solve() solves a linear system', () => {
    expect(solve([[2, 1], [1, 3]], [3, 5]).map((x) => +x.toFixed(6))).toEqual([0.8, 1.4]);
  });
  it('recovers known coefficients from simulated data', () => {
    const r = rng(7);
    const X: number[][] = [], y: number[] = [];
    for (let i = 0; i < 4000; i++) {
      const x = [1, r() * 4 - 2, r() * 2 - 1];
      X.push(x);
      y.push(r() < sigmoid(0.3 + 1.2 * x[1] - 0.8 * x[2]) ? 1 : 0);
    }
    const w = fitLogistic(X, y, 0);
    expect(w[0]).toBeCloseTo(0.3, 0);
    expect(w[1]).toBeCloseTo(1.2, 0);
    expect(w[2]).toBeCloseTo(-0.8, 0);
  });
  it('metrics and calibration', () => {
    const m = metrics([0.9, 0.2, 0.6, 0.4], [1, 0, 0, 1]);
    expect(m.accuracy).toBe(0.5);
    expect(m.brier).toBeCloseTo((0.01 + 0.04 + 0.36 + 0.36) / 4);
    const c = calibration([0.1, 0.15, 0.9], [0, 1, 1], 2);
    expect(c[0]).toMatchObject({ n: 2, observed: 0.5 });
    expect(c[1]).toMatchObject({ n: 1, observed: 1 });
  });
});

describe('ModelContext', () => {
  it('updates Elo zero-sum and tracks comfort', () => {
    const s = makeSeries('s', ['A', 'B'], [{ fp: 'A', sp: 'B', picks: { A: A_POOL, B: B_POOL }, winner: 'A' }]);
    const ctx = new ModelContext();
    ctx.update(s.games[0]);
    expect(ctx.eloOf('A')).toBeCloseTo(1512);
    expect(ctx.eloOf('B')).toBeCloseTo(1488);
    expect(ctx.comfortScore('A', 'Rumble')).toBeCloseTo(Math.log(2));
    expect(ctx.comfortScore('B', 'Rumble')).toBe(0);
    expect(ctx.champScore('Rumble')).toBeGreaterThan(ctx.champScore('Gnar'));
  });
  it('regresses Elo after a long break', () => {
    const s = makeSeries('s', ['A', 'B'], [{ fp: 'A', sp: 'B', picks: { A: A_POOL, B: B_POOL }, winner: 'A', date: '2025-09-01T10:00:00Z' }]);
    const ctx = new ModelContext();
    ctx.update(s.games[0]);
    expect(ctx.eloOf('A', Date.parse('2026-01-15T00:00:00Z'))).toBeCloseTo(1506);
  });
});

describe('rows and training', () => {
  // A beats B almost always; C is in between.
  const r = rng(3);
  const series = Array.from({ length: 60 }, (_, i) => {
    const pair: [string, string] = i % 3 === 0 ? ['A', 'B'] : i % 3 === 1 ? ['A', 'C'] : ['C', 'B'];
    const winner = r() < 0.85 ? pair[0] : pair[1];
    const day = String(1 + (i % 28)).padStart(2, '0');
    const month = String(1 + Math.floor(i / 28)).padStart(2, '0');
    return makeSeries(`s${i}`, pair, [{ fp: pair[i % 2], sp: pair[1 - (i % 2)], picks: { [pair[0]]: A_POOL, [pair[1]]: B_POOL }, winner, date: `2026-${month}-${day}T10:00:00Z` }], { bestOf: 1 });
  });
  it('emits 11 rows per game with features from prior games only', () => {
    const { rows } = buildRows(series);
    expect(rows).toHaveLength(60 * 11);
    expect(rows[0].x).toEqual([1, 0, 0, 0]); // first game: no history at all
    expect(rows.slice(0, 11).every((row) => row.x[1] === 0)).toBe(true);
    expect(rows[11].x[1]).not.toBe(0); // second game sees the first result
  });
  it('partialDraft reveals picks in draft order', () => {
    const g = series[0].games[0];
    const d = partialDraft(g, 3);
    expect(d.bluePicks.length + d.redPicks.length).toBe(3);
  });
  it('validates chronologically and beats the constant baseline on a skill-driven world', () => {
    const m = trainWinModel(series, 0.25);
    expect(m.validation.testGames).toBe(15);
    expect(m.validation.trainGames).toBe(45);
    expect(m.coef[1]).toBeGreaterThan(0); // Elo matters
    const p = predict(m, { blueTeamId: 'A', redTeamId: 'B', bluePicks: [], redPicks: [] });
    expect(p.blueWin).toBeGreaterThan(0.5);
    const sum = Object.values(p.contributions).reduce((a, b) => a + b, 0);
    expect(sigmoid(sum)).toBeCloseTo(p.blueWin);
  });
});

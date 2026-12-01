// Transparent draft win-likelihood model.
//
// Logistic regression on four human-readable features, all computed only from
// games played BEFORE the game being predicted (no leakage):
//   side      : intercept = blue-side advantage
//   elo       : team Elo difference (blue - red) / 100, rolling over all prior games
//   champ     : sum over revealed picks of logit(shrunk recent pro win rate) (blue - red)
//   comfort   : sum over revealed picks of log(1 + team's recency-weighted games on it) (blue - red)
// Each game yields 11 training rows (0..10 picks revealed, in draft order) so one
// model can update pick by pick. Validation is chronological: the last 25% of games.

import { usableGames } from './dataset.ts';
import { logit, sigmoid } from './stats.ts';
import type { Game, Series } from './types.ts';

export const FEATURES = ['side', 'elo', 'champ', 'comfort'] as const;
export type FeatureName = (typeof FEATURES)[number];

const ELO_K = 24;
const ELO_START = 1500;
/** After a long break (off-season, roster changes) Elo is pulled halfway back to the mean. */
const ELO_BREAK = 60 * 86_400_000;
const ELO_REGRESS = 0.5;
const DAY = 86_400_000;
const CHAMP_HALF_LIFE = 120 * DAY;
const COMFORT_HALF_LIFE = 180 * DAY;
const CHAMP_PRIOR_GAMES = 20;

interface Decayed { v: number; w: number; t: number }

function decay(d: Decayed | undefined, t: number, halfLife: number): Decayed {
  if (!d) return { v: 0, w: 0, t };
  const f = Math.pow(0.5, Math.max(0, t - d.t) / halfLife);
  return { v: d.v * f, w: d.w * f, t };
}

/** Rolling state of the world: Elo, champion strength, team comfort. */
export class ModelContext {
  elo = new Map<string, number>();
  champ = new Map<string, Decayed>();
  comfort = new Map<string, Map<string, Decayed>>();
  gamesSeen = new Map<string, number>();
  lastPlayed = new Map<string, number>();
  now = 0;

  eloOf(team: string, t = this.now): number {
    const e = this.elo.get(team) ?? ELO_START;
    const last = this.lastPlayed.get(team);
    return last !== undefined && t - last > ELO_BREAK ? ELO_START + (e - ELO_START) * (1 - ELO_REGRESS) : e;
  }

  /** logit of the shrunk, recency-weighted pro win rate of a champion. */
  champScore(champ: string, t = this.now): number {
    const d = decay(this.champ.get(champ), t, CHAMP_HALF_LIFE);
    const p = (d.w + 0.5 * CHAMP_PRIOR_GAMES) / (d.v + CHAMP_PRIOR_GAMES);
    return logit(p);
  }

  /** log(1 + recency-weighted games the team played this champion). */
  comfortScore(team: string, champ: string, t = this.now): number {
    const d = decay(this.comfort.get(team)?.get(champ), t, COMFORT_HALF_LIFE);
    return Math.log1p(d.v);
  }

  update(game: Game): void {
    const t = Date.parse(game.startedAt) || this.now;
    this.now = Math.max(this.now, t);
    const [a, b] = game.teams;
    const ea = this.eloOf(a.teamId, t), eb = this.eloOf(b.teamId, t);
    const expA = 1 / (1 + Math.pow(10, (eb - ea) / 400));
    const sa = a.won ? 1 : 0;
    this.elo.set(a.teamId, ea + ELO_K * (sa - expA));
    this.elo.set(b.teamId, eb - ELO_K * (sa - expA));
    for (const team of game.teams) {
      this.lastPlayed.set(team.teamId, t);
      this.gamesSeen.set(team.teamId, (this.gamesSeen.get(team.teamId) ?? 0) + 1);
      const cm = this.comfort.get(team.teamId) ?? new Map<string, Decayed>();
      for (const p of team.players) {
        const d = decay(this.champ.get(p.champ), t, CHAMP_HALF_LIFE);
        this.champ.set(p.champ, { v: d.v + 1, w: d.w + (team.won ? 1 : 0), t });
        const c = decay(cm.get(p.champ), t, COMFORT_HALF_LIFE);
        cm.set(p.champ, { v: c.v + 1, w: c.w, t });
      }
      this.comfort.set(team.teamId, cm);
    }
  }
}

export interface DraftInput {
  blueTeamId: string;
  redTeamId: string;
  bluePicks: string[];
  redPicks: string[];
}

export function featuresFor(ctx: ModelContext, d: DraftInput, t = ctx.now): number[] {
  const sum = (team: string, picks: string[]) => picks.reduce(
    (acc, c) => [acc[0] + ctx.champScore(c, t), acc[1] + ctx.comfortScore(team, c, t)], [0, 0]);
  const [cb, kb] = sum(d.blueTeamId, d.bluePicks);
  const [cr, kr] = sum(d.redTeamId, d.redPicks);
  return [1, (ctx.eloOf(d.blueTeamId, t) - ctx.eloOf(d.redTeamId, t)) / 100, cb - cr, kb - kr];
}

export interface Row {
  x: number[];
  y: number;
  stage: number;
  gameId: string;
  date: string;
  league: string;
}

/** Picks revealed after `stage` picks of the draft, split by side. */
export function partialDraft(game: Game, stage: number): DraftInput {
  const blue = game.teams.find((t) => t.side === 'blue')!;
  const red = game.teams.find((t) => t.side === 'red')!;
  const picks = game.draft.filter((d) => d.type === 'pick').slice(0, stage);
  return {
    blueTeamId: blue.teamId,
    redTeamId: red.teamId,
    bluePicks: picks.filter((p) => p.teamId === blue.teamId).map((p) => p.champ),
    redPicks: picks.filter((p) => p.teamId === red.teamId).map((p) => p.champ),
  };
}

/** Walk every usable game chronologically, emitting leakage-free rows. */
export function buildRows(series: Series[]): { rows: Row[]; ctx: ModelContext } {
  const games: { g: Game; s: Series }[] = [];
  for (const s of series) for (const g of usableGames(s)) games.push({ g, s });
  games.sort((a, b) => (a.g.startedAt || a.s.scheduled).localeCompare(b.g.startedAt || b.s.scheduled));
  const ctx = new ModelContext();
  const rows: Row[] = [];
  for (const { g, s } of games) {
    const blue = g.teams.find((t) => t.side === 'blue');
    const red = g.teams.find((t) => t.side === 'red');
    if (blue && red) {
      const t = Date.parse(g.startedAt) || ctx.now;
      for (let stage = 0; stage <= 10; stage++) {
        rows.push({ x: featuresFor(ctx, partialDraft(g, stage), t), y: blue.won ? 1 : 0, stage, gameId: g.gameId, date: g.startedAt || s.scheduled, league: s.league });
      }
    }
    ctx.update(g);
  }
  return { rows, ctx };
}

/** L2-regularised logistic regression by Newton's method (tiny feature count). */
export function fitLogistic(X: number[][], y: number[], l2 = 1, iters = 50): number[] {
  const d = X[0]?.length ?? 0;
  let w = new Array(d).fill(0);
  for (let it = 0; it < iters; it++) {
    const g = new Array(d).fill(0);
    const H = Array.from({ length: d }, () => new Array(d).fill(0));
    for (let i = 0; i < X.length; i++) {
      const x = X[i];
      const p = sigmoid(dot(w, x));
      const r = p - y[i];
      const s = p * (1 - p);
      for (let j = 0; j < d; j++) {
        g[j] += r * x[j];
        for (let k = 0; k < d; k++) H[j][k] += s * x[j] * x[k];
      }
    }
    for (let j = 1; j < d; j++) { g[j] += l2 * w[j]; H[j][j] += l2; } // no penalty on intercept
    H[0][0] += 1e-9;
    const step = solve(H, g);
    w = w.map((wj, j) => wj - step[j]);
    if (Math.max(...step.map(Math.abs)) < 1e-8) break;
  }
  return w;
}

export function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** Gaussian elimination with partial pivoting. */
export function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const piv = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / piv;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / (M[i][i] || 1e-12));
}

export interface Metrics {
  n: number;
  accuracy: number;
  logLoss: number;
  brier: number;
}

export function metrics(ps: number[], ys: number[]): Metrics {
  const n = ps.length;
  let acc = 0, ll = 0, br = 0;
  for (let i = 0; i < n; i++) {
    const p = Math.min(1 - 1e-6, Math.max(1e-6, ps[i]));
    acc += (p >= 0.5 ? 1 : 0) === ys[i] ? 1 : 0;
    ll += -(ys[i] * Math.log(p) + (1 - ys[i]) * Math.log(1 - p));
    br += (p - ys[i]) ** 2;
  }
  return { n, accuracy: n ? acc / n : 0, logLoss: n ? ll / n : 0, brier: n ? br / n : 0 };
}

export interface CalibrationBin { lo: number; hi: number; n: number; predicted: number; observed: number }

export function calibration(ps: number[], ys: number[], bins = 5): CalibrationBin[] {
  const out: CalibrationBin[] = [];
  for (let b = 0; b < bins; b++) {
    const lo = b / bins, hi = (b + 1) / bins;
    const idx = ps.map((p, i) => [p, i] as const).filter(([p]) => p >= lo && (b === bins - 1 ? p <= hi : p < hi)).map(([, i]) => i);
    out.push({
      lo, hi, n: idx.length,
      predicted: idx.length ? idx.reduce((a, i) => a + ps[i], 0) / idx.length : 0,
      observed: idx.length ? idx.reduce((a, i) => a + ys[i], 0) / idx.length : 0,
    });
  }
  return out;
}

export interface Validation {
  trainGames: number;
  testGames: number;
  cutoff: string;
  /** Blue-side win rate in the training games (constant baseline). */
  trainBlueRate: number;
  baselineSide: Metrics;
  baselineElo: Metrics;
  preDraft: Metrics;
  fullDraft: Metrics;
  byStage: Metrics[];
  calibrationFull: CalibrationBin[];
}

export interface WinModel {
  coef: number[];
  ctx: ModelContext;
  validation: Validation;
}

/**
 * Train on the first (1 - testFraction) of games, report held-out metrics on the
 * rest, then refit on everything for live use (coefficients reported are the final fit).
 */
export function trainWinModel(series: Series[], testFraction = 0.25, l2 = 2): WinModel {
  const { rows, ctx } = buildRows(series);
  const gameIds = [...new Set(rows.map((r) => r.gameId))];
  const cut = Math.floor(gameIds.length * (1 - testFraction));
  const testIds = new Set(gameIds.slice(cut));
  const train = rows.filter((r) => !testIds.has(r.gameId));
  const test = rows.filter((r) => testIds.has(r.gameId));

  const coefTrain = fitLogistic(train.map((r) => r.x), train.map((r) => r.y), l2);
  const eloOnly = fitLogistic(train.filter((r) => r.stage === 0).map((r) => [1, r.x[1]]), train.filter((r) => r.stage === 0).map((r) => r.y), l2);

  const at = (stage: number) => test.filter((r) => r.stage === stage);
  const pred = (rs: Row[], w: number[]) => rs.map((r) => sigmoid(dot(w, r.x)));
  const trainBlue = train.filter((r) => r.stage === 0);
  const trainBlueRate = trainBlue.reduce((a, r) => a + r.y, 0) / (trainBlue.length || 1);
  const t0 = at(0), t10 = at(10);

  const validation: Validation = {
    trainGames: cut,
    testGames: gameIds.length - cut,
    cutoff: test[0]?.date ?? '',
    trainBlueRate,
    baselineSide: metrics(t0.map(() => trainBlueRate), t0.map((r) => r.y)),
    baselineElo: metrics(t0.map((r) => sigmoid(eloOnly[0] + eloOnly[1] * r.x[1])), t0.map((r) => r.y)),
    preDraft: metrics(pred(t0, coefTrain), t0.map((r) => r.y)),
    fullDraft: metrics(pred(t10, coefTrain), t10.map((r) => r.y)),
    byStage: Array.from({ length: 11 }, (_, s) => metrics(pred(at(s), coefTrain), at(s).map((r) => r.y))),
    calibrationFull: calibration(pred(t10, coefTrain), t10.map((r) => r.y)),
  };
  const coef = fitLogistic(rows.map((r) => r.x), rows.map((r) => r.y), l2);
  return { coef, ctx, validation };
}

export interface Prediction {
  blueWin: number;
  /** Log-odds contribution of each feature toward blue (positive = helps blue). */
  contributions: Record<FeatureName, number>;
}

export function predict(model: Pick<WinModel, 'coef' | 'ctx'>, d: DraftInput): Prediction {
  const x = featuresFor(model.ctx, d);
  const contributions = Object.fromEntries(FEATURES.map((f, i) => [f, model.coef[i] * x[i]])) as Record<FeatureName, number>;
  return { blueWin: sigmoid(dot(model.coef, x)), contributions };
}

import { FEATURES, type Metrics } from '../../core/winmodel.ts';
import type { Ctx } from '../state.ts';
import { Card, pct } from '../ui.tsx';

const DESC: Record<(typeof FEATURES)[number], string> = {
  side: 'Intercept: blue-side advantage.',
  elo: 'Team Elo difference / 100 (K=24, every prior game; pulled halfway to the mean after a 60-day break).',
  champ: 'Sum over revealed picks of the logit of each champion’s recent pro win rate (120-day half-life, shrunk with 20 pseudo-games).',
  comfort: 'Sum over revealed picks of log(1 + the team’s recency-weighted games on that champion) (180-day half-life).',
};

function Row({ label, m, best }: { label: string; m: Metrics; best?: boolean }) {
  return (
    <tr class={best ? 'hl' : ''}>
      <td>{label}</td>
      <td class="num">{pct(m.accuracy, 1)}</td>
      <td class="num">{m.logLoss.toFixed(3)}</td>
      <td class="num">{m.brier.toFixed(3)}</td>
      <td class="num">{m.n}</td>
    </tr>
  );
}

export function ModelView({ ctx }: { ctx: Ctx }) {
  const { coef, validation: v } = ctx.model;
  const maxStage = Math.max(...v.byStage.map((m) => m.accuracy));
  const minStage = Math.min(...v.byStage.map((m) => m.accuracy));
  return (
    <div class="view">
      <div class="view-h">
        <h2>Win model: what it is and how good it is</h2>
        <p class="muted">A four-feature logistic regression, trained in this browser on the loaded data. Every feature for a game uses only games played before it. Held-out test: the last 25% of games by date ({v.testGames} games from {v.cutoff.slice(0, 10)}); trained on the {v.trainGames} earlier games.</p>
      </div>
      <div class="grid2">
        <Card title="Held-out accuracy vs baselines">
          <table class="tbl">
            <thead><tr><th>Predictor (test set)</th><th class="num">Accuracy</th><th class="num">Log loss</th><th class="num">Brier</th><th class="num">n</th></tr></thead>
            <tbody>
              <Row label={`Constant: blue-side rate (${pct(v.trainBlueRate, 1)})`} m={v.baselineSide} />
              <Row label="Elo + side only" m={v.baselineElo} />
              <Row label="Model before the draft (0 picks)" m={v.preDraft} />
              <Row label="Model after the full draft (10 picks)" m={v.fullDraft} best />
            </tbody>
          </table>
          <p class="small">Honest reading: almost all the signal is team strength. Champion strength and comfort move accuracy by about one point ({pct(minStage, 1)}–{pct(maxStage, 1)} across draft stages) and do not improve log loss. Use the live number as a sanity check on how big a draft swing is, not as a verdict on the draft.</p>
        </Card>
        <Card title="Calibration (full draft, test set)" help="Predicted vs observed win rate per probability bucket">
          <table class="tbl">
            <thead><tr><th>Predicted</th><th class="num">Games</th><th class="num">Avg predicted</th><th class="num">Observed</th></tr></thead>
            <tbody>
              {v.calibrationFull.map((b) => (
                <tr><td>{pct(b.lo)}–{pct(b.hi)}</td><td class="num">{b.n}</td><td class="num">{b.n ? pct(b.predicted) : '–'}</td><td class="num">{b.n ? pct(b.observed) : '–'}</td></tr>
              ))}
            </tbody>
          </table>
          <div class="calib">
            {v.calibrationFull.filter((b) => b.n).map((b) => (
              <div class="calib-col" title={`${b.n} games`}>
                <span class="calib-pred" style={{ height: `${b.predicted * 100}%` }} />
                <span class="calib-obs" style={{ height: `${b.observed * 100}%` }} />
              </div>
            ))}
          </div>
          <p class="muted small"><span class="key pred" /> predicted <span class="key obs" /> observed</p>
        </Card>
      </div>
      <Card title="Accuracy as the draft is revealed (test set)">
        <div class="stages">
          {v.byStage.map((m, i) => (
            <div class="stage" title={`${i} picks: ${pct(m.accuracy, 1)} (n=${m.n})`}>
              <span style={{ height: `${((m.accuracy - 0.5) / 0.25) * 100}%` }} />
              <small>{i}</small>
            </div>
          ))}
        </div>
        <p class="muted small">Bars start at 50%; x-axis = picks revealed.</p>
      </Card>
      <Card title="Features and fitted coefficients (refit on all games)">
        <table class="tbl">
          <thead><tr><th>Feature</th><th class="num">Coefficient</th><th>Meaning</th></tr></thead>
          <tbody>{FEATURES.map((f, i) => <tr><td><code>{f}</code></td><td class="num">{coef[i].toFixed(3)}</td><td class="small">{DESC[f]}</td></tr>)}</tbody>
        </table>
      </Card>
    </div>
  );
}

// Train the win model on the local extract and print its held-out validation.
//   npm run validate:model
import fs from 'node:fs';
import path from 'node:path';
import { filterSeries } from '../src/core/dataset.ts';
import { FEATURES, trainWinModel } from '../src/core/winmodel.ts';
import type { Dataset } from '../src/core/types.ts';

const file = path.resolve(process.env.EXTRACT ?? 'data-local/drafts.json');
const ds = JSON.parse(fs.readFileSync(file, 'utf8')) as Dataset;
const model = trainWinModel(filterSeries(ds));
const v = model.validation;
const f = (m: { accuracy: number; logLoss: number; brier: number; n: number }) =>
  `acc ${(m.accuracy * 100).toFixed(1)}%  logloss ${m.logLoss.toFixed(3)}  brier ${m.brier.toFixed(3)}  (n=${m.n})`;
console.log(`train games ${v.trainGames}, test games ${v.testGames} (test starts ${v.cutoff.slice(0, 10)})`);
console.log(`blue-side rate in training: ${(v.trainBlueRate * 100).toFixed(1)}%`);
console.log(`baseline: constant blue-side rate   ${f(v.baselineSide)}`);
console.log(`baseline: Elo + side only            ${f(v.baselineElo)}`);
console.log(`model, before draft (0 picks)        ${f(v.preDraft)}`);
console.log(`model, full draft (10 picks)         ${f(v.fullDraft)}`);
console.log('by stage:', v.byStage.map((m, i) => `${i}:${(m.accuracy * 100).toFixed(1)}`).join(' '));
console.log('calibration (full draft):', v.calibrationFull.map((b) => `[${b.lo.toFixed(1)}-${b.hi.toFixed(1)}] n=${b.n} pred ${(b.predicted * 100).toFixed(0)}% obs ${(b.observed * 100).toFixed(0)}%`).join('  '));
console.log('final coefficients:', FEATURES.map((n, i) => `${n}=${model.coef[i].toFixed(3)}`).join(' '));

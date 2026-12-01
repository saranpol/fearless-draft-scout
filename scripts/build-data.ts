// Build the local draft extract from a clone of the GRID starter repo.
//
//   STL_DATA_DIR=../stl-hackathon-2026-grid-starter npm run build:data
//
// Output: data-local/drafts.json (git-ignored). It contains data derived from
// the licensed GRID feeds, so it must stay on this machine: never commit it,
// never deploy it. The web app loads it through a file picker or the dev server.

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { FeedScanner, chooseSession, parseSeriesIndex, parseTeams, seriesFromState } from '../src/core/parse.ts';
import { auditFearless } from '../src/core/fearless.ts';
import { coverageOf } from '../src/core/dataset.ts';
import { assignRoles, sortPlayersByRole } from '../src/core/roles.ts';
import type { Dataset, Series } from '../src/core/types.ts';

const DATA_DIR = path.resolve(process.env.STL_DATA_DIR ?? '../stl-hackathon-2026-grid-starter');
const OUT_DIR = path.resolve(process.env.OUT_DIR ?? 'data-local');
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 6);

async function scanFile(file: string): Promise<FeedScanner> {
  const scanner = new FeedScanner();
  const input = fs.createReadStream(file).pipe(zlib.createZstdDecompress());
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) scanner.push(line);
  return scanner;
}

async function main() {
  const indexPath = path.join(DATA_DIR, 'lol', 'series.csv');
  if (!fs.existsSync(indexPath)) {
    console.error(`Cannot find ${indexPath}. Set STL_DATA_DIR to your clone of stl-hackathon-2026-grid-starter.`);
    process.exit(1);
  }
  const index = parseSeriesIndex(fs.readFileSync(indexPath, 'utf8'));
  const teams = parseTeams(fs.readFileSync(path.join(DATA_DIR, 'meta', 'teams.csv'), 'utf8'));
  const series: Series[] = [];
  const problems: string[] = [];
  let next = 0;
  let done = 0;
  const t0 = Date.now();

  async function worker() {
    while (next < index.length) {
      const row = index[next++];
      const file = path.join(DATA_DIR, row.file);
      if (!fs.existsSync(file)) { problems.push(`missing file ${row.file}`); continue; }
      try {
        const states = (await scanFile(file)).finish();
        const state = chooseSession(states);
        if (!state) { problems.push(`no full state in ${row.file}`); continue; }
        series.push(seriesFromState(state, row));
      } catch (err) {
        problems.push(`${row.file}: ${(err as Error).message}`);
      }
      done++;
      if (done % 50 === 0) process.stdout.write(`  ${done}/${index.length} series (${((Date.now() - t0) / 1000).toFixed(0)} s)\n`);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  series.sort((a, b) => a.scheduled.localeCompare(b.scheduled) || a.seriesId.localeCompare(b.seriesId));
  const roleOrderBefore = roleOrderCheck(series);
  const roles = assignRoles(series);
  sortPlayersByRole(series);

  const dataset: Dataset = { schema: 1, builtAt: new Date().toISOString(), source: 'GRID LoL feeds (local build)', series, teams };
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const out = path.join(OUT_DIR, 'drafts.json');
  fs.writeFileSync(out, JSON.stringify(dataset));

  const cov = coverageOf(dataset);
  const audit = auditFearless(series);
  const report = { ...cov, fearlessAudit: audit, problems, roleOrderBefore, roles };
  fs.writeFileSync(path.join(OUT_DIR, 'coverage.json'), JSON.stringify(report, null, 2));
  console.log(`\nWrote ${out} (${(fs.statSync(out).size / 1e6).toFixed(1)} MB) in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  console.log(JSON.stringify({ ...report, problems: problems.slice(0, 10), byEvent: undefined }, null, 2));
}

/** How often each player sits in their most common GRID slot (shows GRID order is not a role order). */
function roleOrderCheck(series: Series[]) {
  const counts = new Map<string, Map<string, number>>();
  for (const s of series) for (const g of s.games) for (const t of g.teams) for (const p of t.players) {
    const m = counts.get(p.playerId) ?? new Map<string, number>();
    const slot = String(t.players.indexOf(p));
    m.set(slot, (m.get(slot) ?? 0) + 1);
    counts.set(p.playerId, m);
  }
  let total = 0, modal = 0;
  for (const m of counts.values()) {
    const vals = [...m.values()];
    total += vals.reduce((a, b) => a + b, 0);
    modal += Math.max(...vals);
  }
  return { playerGames: total, inModalRole: modal, share: total ? +(modal / total).toFixed(4) : 0 };
}

main().catch((e) => { console.error(e); process.exit(1); });

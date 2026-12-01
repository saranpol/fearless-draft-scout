// Print a text pre-match brief for one opponent from the local extract.
//   npm run brief -- "Team Liquid" [--since 2026-01-01] [--league LCS]
import fs from 'node:fs';
import path from 'node:path';
import { filterSeries, teamGames, teamSummaries } from '../src/core/dataset.ts';
import { buildInsights } from '../src/core/insights.ts';
import { banPriority, fearlessShift, firstPickPriority } from '../src/core/tendencies.ts';
import type { Dataset } from '../src/core/types.ts';

const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(k); return i === -1 ? undefined : args[i + 1]; };
const query = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'Team Liquid').toLowerCase();
const ds = JSON.parse(fs.readFileSync(path.resolve(process.env.EXTRACT ?? 'data-local/drafts.json'), 'utf8')) as Dataset;
const series = filterSeries(ds, { from: opt('--since'), leagues: opt('--league') ? [opt('--league')!] : undefined });
const team = teamSummaries(ds, series).filter((t) => t.name.toLowerCase().includes(query)).sort((a, b) => b.games - a.games)[0];
if (!team) { console.error(`No team matching "${query}"`); process.exit(1); }
const views = teamGames(series, team.teamId);
console.log(`# ${team.name} — ${views.length} games, ${team.leagues.join('/')}\n`);
for (const i of buildInsights(team.name, views)) console.log(`- [${i.kind}, n=${i.n}, ${i.confidence}] ${i.headline}\n  ${i.detail}\n`);
console.log('First bans:', banPriority(views, 'first').slice(0, 5).map((c) => `${c.champ} ${c.count}/${c.n}`).join(', '));
console.log('First pick (as FP):', firstPickPriority(views, 'FP').champs.slice(0, 5).map((c) => `${c.champ} ${c.count}/${c.n}`).join(', '));
for (const b of fearlessShift(views)) console.log(`${b.bucket}: ${b.games} games, win ${(b.wins.rate * 100).toFixed(0)}%, comfort ${(b.comfortShare.rate * 100).toFixed(0)}%, new ${(b.newChampShare.rate * 100).toFixed(0)}%`);
